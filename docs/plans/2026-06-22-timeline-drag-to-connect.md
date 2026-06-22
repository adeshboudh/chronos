# Timeline Drag-to-Connect Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a user create a typed edge between two timeline chips by dragging from a hover handle on one chip to another, then picking the relation + optional confidence in a popup.

**Architecture:** Stream mode only. Two new Rust commands — `relations_for_pair` (read-only, the popup's valid-relation source) and `add_link` (lossless server-side edge write, mirroring `attach_file_impl`). Frontend adds a pure `resolveEdge` orientation helper, a canvas hover-handle + rubber-band drag in the existing pointer state machine, and a `ConnectPopup` component. Direction is auto-oriented from the kind table; same-kind (event↔event) preserves drag direction.

**Tech Stack:** Rust (chronos-core, chronos-app/Tauri), `specta`/`tauri-specta` bindings, React + TypeScript, Vitest, canvas 2D.

## Global Constraints

- Rust owns all file I/O and the index; React holds UI state only and never touches files (vision §9).
- Node ID = filename stem; link targets are slugs (vision §8.5).
- One canonical direction per relation; storing both directions of one fact is a validation error (vision §5).
- Edge metadata optional; a bare `{to, relation}` link is valid (vision §8.5).
- Bindings are generated, never hand-edited: regenerate with `make bindings` (runs `cargo test -p chronos-app --bin chronos-app export_bindings`).
- Rust must stay clippy-clean: `make lint` is `clippy -D warnings`.
- Relation wire names (serde snake_case): `causes, influences, supports, contradicts, mentions, involves, part_of, responds_to, concerns, related_to`.
- Kind wire names (serde lowercase): `event, document, entity, concept, claim`.
- Confidence wire names: `established, likely, disputed, speculative`.
- Direction table (`Relation::allowed(from, to)`, model.rs): causes/part_of = Event→Event; influences = Event|Concept→Event; supports/contradicts = Document→Event|Claim; mentions = Document→Entity|Concept; involves = Event→Entity; responds_to = Event|Document→Event; concerns = Claim→Event|Entity|Concept; related_to = any↔any.

---

### Task 1: Backend — `relations_for_pair` command

**Files:**
- Modify: `crates/chronos-core/src/model.rs` (add `Relation::ALL` const, ~line 66 after the enum)
- Modify: `src-tauri/src/commands.rs` (add `relations_for_pair_impl` + `#[tauri::command]`)
- Modify: `src-tauri/src/main.rs:96` (register command in `generate_handler!`)
- Test: inline `#[cfg(test)]` in `crates/chronos-core/src/model.rs` and `src-tauri/src/commands.rs`

**Interfaces:**
- Produces (chronos-core): `pub const Relation::ALL: [Relation; 10]`
- Produces (chronos-app): `relations_for_pair_impl(from: &str, to: &str) -> Vec<String>` and the command `relations_for_pair(from: String, to: String) -> Vec<String>`
- Produces (bindings): `commands.relationsForPair(from: string, to: string): Promise<...>` returning `string[]`

- [ ] **Step 1: Write the failing test (core — `Relation::ALL` covers every variant)**

In `crates/chronos-core/src/model.rs`, inside the existing `#[cfg(test)] mod tests` block, add:

```rust
#[test]
fn relation_all_lists_every_variant() {
    use Relation::*;
    assert_eq!(Relation::ALL.len(), 10);
    for r in [Causes, Influences, Supports, Contradicts, Mentions, Involves, PartOf, RespondsTo, Concerns, RelatedTo] {
        assert!(Relation::ALL.contains(&r), "{:?} missing from ALL", r);
    }
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cargo test -p chronos-core relation_all_lists_every_variant`
Expected: FAIL — `no associated item named ALL found for enum Relation`.

- [ ] **Step 3: Add the `ALL` const**

In `crates/chronos-core/src/model.rs`, inside `impl Relation` (after `from_str`, before the closing brace near line 131), add:

```rust
    /// Every relation variant, for callers that need to enumerate the set
    /// (e.g. computing the valid relations for a node-kind pair).
    pub const ALL: [Relation; 10] = [
        Relation::Causes,
        Relation::Influences,
        Relation::Supports,
        Relation::Contradicts,
        Relation::Mentions,
        Relation::Involves,
        Relation::PartOf,
        Relation::RespondsTo,
        Relation::Concerns,
        Relation::RelatedTo,
    ];
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cargo test -p chronos-core relation_all_lists_every_variant`
Expected: PASS.

- [ ] **Step 5: Write the failing test (app — `relations_for_pair_impl`)**

In `src-tauri/src/commands.rs`, inside the existing `#[cfg(test)] mod tests` block, add:

```rust
#[test]
fn relations_for_pair_returns_valid_set_with_related_to_floor() {
    // Document → Event: supports, contradicts, responds_to, related_to
    let mut got = relations_for_pair_impl("document", "event");
    got.sort();
    assert_eq!(got, vec!["contradicts", "related_to", "responds_to", "supports"]);

    // Event → Entity: involves, related_to
    let mut got = relations_for_pair_impl("event", "entity");
    got.sort();
    assert_eq!(got, vec!["involves", "related_to"]);

    // Entity → Entity: only related_to (the floor)
    assert_eq!(relations_for_pair_impl("entity", "entity"), vec!["related_to"]);

    // Unknown kind → empty (no panic)
    assert!(relations_for_pair_impl("bogus", "event").is_empty());
}
```

- [ ] **Step 6: Run test to verify it fails**

Run: `cargo test -p chronos-app --lib relations_for_pair`
Expected: FAIL — `cannot find function relations_for_pair_impl`.

- [ ] **Step 7: Implement `relations_for_pair_impl` + command**

In `src-tauri/src/commands.rs`, add after `search_impl` (around line 98):

```rust
/// Wire names of every relation valid for the (from_kind, to_kind) pair
/// (single source of truth for the timeline connect popup). Unknown kinds
/// yield an empty list — never a panic. `related_to` is always present for any
/// valid pair, so the popup never dead-ends.
pub fn relations_for_pair_impl(from: &str, to: &str) -> Vec<String> {
    let (Some(from), Some(to)) = (Kind::from_str(from), Kind::from_str(to)) else {
        return vec![];
    };
    chronos_core::model::Relation::ALL
        .iter()
        .filter(|r| r.allowed(from, to))
        .map(|r| r.as_str().to_string())
        .collect()
}
```

Then add the command near the other `#[tauri::command]` fns (after `search`, around line 438+). It needs no vault — it is pure:

```rust
#[tauri::command]
#[specta::specta]
pub fn relations_for_pair(from: String, to: String) -> Vec<String> {
    relations_for_pair_impl(&from, &to)
}
```

- [ ] **Step 8: Register the command**

In `src-tauri/src/main.rs`, add to the single `collect_commands![ ... ]` macro (main.rs:81; the `commands::*` list is at lines 82–99, after `commands::search` at line 96):

```rust
            commands::relations_for_pair,
```

Note: this one `collect_commands!` list feeds BOTH the runtime handler and the `export_bindings` test — there is no second list to update.

- [ ] **Step 9: Run app test to verify it passes**

Run: `cargo test -p chronos-app --lib relations_for_pair`
Expected: PASS.

- [ ] **Step 10: Regenerate bindings**

Run: `make bindings`
Expected: `src/bindings.ts` gains `relationsForPair` under `commands`. Confirm:
Run: `grep -n relationsForPair src/bindings.ts`
Expected: a match.

- [ ] **Step 11: Lint + commit**

Run: `make lint`
Expected: no warnings.

```bash
git add crates/chronos-core/src/model.rs src-tauri/src/commands.rs src-tauri/src/main.rs src/bindings.ts
git commit -m "feat(timeline): relations_for_pair command for connect popup"
```

---

### Task 2: Backend — `add_link` command

**Files:**
- Modify: `crates/chronos-core/src/model.rs` (add `Node::links_mut`, after `links()` ~line 458)
- Modify: `src-tauri/src/commands.rs` (add `add_link_impl` + `#[tauri::command]`)
- Modify: `src-tauri/src/main.rs` (register command)
- Test: inline `#[cfg(test)]` in `src-tauri/src/commands.rs`

**Interfaces:**
- Consumes: existing `VaultHandle`, `assemble`, `crate::events::emit_changed`, `crate::events::emit_problems`, `chronos_core::model::{Node, Link, Relation, Confidence}`, `chronos_core::validate::validate_node`.
- Produces (chronos-core): `pub fn Node::links_mut(&mut self) -> &mut Vec<Link>`
- Produces (chronos-app): `add_link_impl(h: &VaultHandle, from_id: String, to_id: String, relation: String, confidence: Option<String>, emit: Option<&tauri::AppHandle>) -> Result<NodeDetail, ApiError>` and command `add_link(state, app, from_id, to_id, relation, confidence) -> Result<NodeDetail, ApiError>`
- Produces (bindings): `commands.addLink(fromId, toId, relation, confidence)`

- [ ] **Step 1: Write the failing test (core — `links_mut`)**

In `crates/chronos-core/src/model.rs` test module, add:

```rust
#[test]
fn node_links_mut_allows_push() {
    let mut node = Node::Event(Event {
        id: "a".into(),
        title: "A".into(),
        date: crate::model::EventDate::Point("1960".into()),
        tags: vec![],
        concepts: vec![],
        links: vec![],
        body: String::new(),
        color: None,
        extra: Default::default(),
    });
    node.links_mut().push(Link { to: "b".into(), relation: Relation::Causes, role: None, confidence: None, note: None, sources: vec![] });
    assert_eq!(node.links().len(), 1);
    assert_eq!(node.links()[0].to, "b");
}
```

Note: the `Event` struct (model.rs:332) fields are exactly: `id, title, date, tags, concepts, links, body, color, extra` — `extra: Extras` is `BTreeMap<String, serde_yaml_ng::Value>` (`#[specta(skip)]`), so `extra: Default::default()` is correct. The point of the test is only that `links_mut().push(..)` mutates `links()`.

- [ ] **Step 2: Run test to verify it fails**

Run: `cargo test -p chronos-core node_links_mut_allows_push`
Expected: FAIL — `no method named links_mut`.

- [ ] **Step 3: Add `links_mut`**

In `crates/chronos-core/src/model.rs`, inside `impl Node`, directly after the `links()` method (~line 458):

```rust
    pub fn links_mut(&mut self) -> &mut Vec<Link> {
        match self {
            Node::Event(n) => &mut n.links,
            Node::Document(n) => &mut n.links,
            Node::Entity(n) => &mut n.links,
            Node::Concept(n) => &mut n.links,
            Node::Claim(n) => &mut n.links,
        }
    }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cargo test -p chronos-core node_links_mut_allows_push`
Expected: PASS.

- [ ] **Step 5: Write the failing test (app — `add_link_impl`)**

In `src-tauri/src/commands.rs` test module, add. Reuse the existing test scaffolding pattern in this file (grep for how other `_impl` tests build a `VaultHandle` — typically a `tempfile::tempdir`, write `.md` files, `VaultHandle::bootstrap`). Mirror that exactly; the assertion is what matters:

```rust
#[test]
fn add_link_writes_edge_and_is_idempotent() {
    let (_dir, h) = make_handle(&[
        ("events/a.md", "---\nkind: event\ntitle: A\ndate: \"1960\"\n---\n"),
        ("events/b.md", "---\nkind: event\ntitle: B\ndate: \"1961\"\n---\n"),
    ]);

    let detail = add_link_impl(&h, "a".into(), "b".into(), "causes".into(), Some("likely".into()), None).unwrap();
    let edge = detail.outbound.iter().find(|l| l.other_id == "b").expect("edge written");
    assert_eq!(edge.relation, "causes");
    assert_eq!(edge.confidence.as_deref(), Some("likely"));

    // idempotent: adding the same edge again does not duplicate it
    let detail2 = add_link_impl(&h, "a".into(), "b".into(), "causes".into(), Some("likely".into()), None).unwrap();
    assert_eq!(detail2.outbound.iter().filter(|l| l.other_id == "b" && l.relation == "causes").count(), 1);
}

#[test]
fn add_link_blocks_relation_invalid_for_from_kind() {
    let (_dir, h) = make_handle(&[
        ("entities/x.md", "---\nkind: entity\nname: X\ntype: org\n---\n"),
        ("events/e.md", "---\nkind: event\ntitle: E\ndate: \"1970\"\n---\n"),
    ]);
    // `involves` is Event→Entity; from an entity it is invalid file-locally.
    let err = add_link_impl(&h, "x".into(), "e".into(), "involves".into(), None, None).unwrap_err();
    assert!(matches!(err, ApiError::Validation { .. }));
}
```

`make_handle(files: &[(&str, &str)]) -> (tempfile::TempDir, VaultHandle)` is the existing helper in this test module (commands.rs:6) — use it directly.

- [ ] **Step 6: Run test to verify it fails**

Run: `cargo test -p chronos-app --lib add_link`
Expected: FAIL — `cannot find function add_link_impl`.

- [ ] **Step 7: Implement `add_link_impl`**

In `src-tauri/src/commands.rs`, add after `attach_file_impl` (around line 375). This mirrors `attach_file_impl`'s structure:

```rust
/// Append a typed link from `from_id` to `to_id` and persist it (timeline
/// drag-to-connect). Server-side and lossless — reads the from-side Node from
/// its file, pushes the Link, writes it back, reindexes. The caller (frontend)
/// is responsible for orienting the edge to the canonical direction before
/// calling, so `from_id` is always the relation's from-side.
///
/// An exact duplicate (same to_id + relation already present) is a no-op.
/// File-local validation errors (relation invalid for the from-kind) block the
/// write; the cross-file inverse-edge case is an index-time Problems warning,
/// consistent with the rest of the app.
pub fn add_link_impl(
    h: &VaultHandle,
    from_id: String,
    to_id: String,
    relation: String,
    confidence: Option<String>,
    emit: Option<&tauri::AppHandle>,
) -> Result<NodeDetail, ApiError> {
    use chronos_core::model::{Link, Relation, Confidence, Node};
    tracing::info!(from = from_id, to = to_id, relation, "add_link");

    let rel = Relation::from_str(&relation)
        .ok_or_else(|| ApiError::Io { message: format!("unknown relation '{relation}'") })?;
    // Confidence has no from_str (only as_str), so map the wire names inline.
    let conf = match confidence.as_deref() {
        None | Some("") => None,
        Some("established") => Some(Confidence::Established),
        Some("likely") => Some(Confidence::Likely),
        Some("disputed") => Some(Confidence::Disputed),
        Some("speculative") => Some(Confidence::Speculative),
        Some(c) => return Err(ApiError::Io { message: format!("unknown confidence '{c}'") }),
    };

    {
        let vault = h.vault.lock();
        let entries = vault.scan()?;
        let entry = entries.iter().find(|e| e.id == from_id)
            .ok_or_else(|| ApiError::NotFound { id: from_id.clone() })?;
        let mut node = vault.read_node(entry)?.node.ok_or_else(|| ApiError::Io {
            message: format!("cannot link from unparseable file {}", entry.rel_path),
        })?;

        // exact-duplicate no-op
        let dup = node.links().iter().any(|l| l.to == to_id && l.relation == rel);
        if !dup {
            node.links_mut().push(Link {
                to: to_id.clone(),
                relation: rel,
                role: None,
                confidence: conf,
                note: None,
                sources: vec![],
            });

            // file-local validation (relation valid for from-kind, etc.)
            let file_path = format!("{}/{}.md", node.kind().dir(), from_id);
            let problems = chronos_core::validate::validate_node(&node, &file_path);
            if problems.iter().any(|p| p.severity == chronos_core::Severity::Error) {
                return Err(ApiError::Validation { problems });
            }
            vault.write_node(&node)?;
        }
    }
    {
        let vault = h.vault.lock();
        let mut index = h.index.lock();
        index.incremental(&vault)?;
    }

    let detail = {
        let vault = h.vault.lock();
        let index = h.index.lock();
        assemble(&vault, &index, &from_id)?.ok_or_else(|| ApiError::NotFound { id: from_id.clone() })?
    };

    tracing::info!(from = from_id, "add_link ok");
    if let Some(app) = emit {
        crate::events::emit_changed(app, vec![from_id], vec![]);
        crate::events::emit_problems(app, h);
    }
    Ok(detail)
}
```

Note: `Kind::dir()` exists and is used by `upsert_node_impl` at commands.rs:139, so `node.kind().dir()` is valid. `Confidence` is mapped inline above (no `from_str` on it). `Relation::from_str` exists (model.rs:85).

- [ ] **Step 8: Add the command + register it**

In `src-tauri/src/commands.rs`, near the other commands:

```rust
#[tauri::command]
#[specta::specta]
pub fn add_link(
    state: State<'_, AppState>,
    app: tauri::AppHandle,
    from_id: String,
    to_id: String,
    relation: String,
    confidence: Option<String>,
) -> Result<NodeDetail, ApiError> {
    let h = state.current_vault()?;
    add_link_impl(&h, from_id, to_id, relation, confidence, Some(&app))
}
```

In `src-tauri/src/main.rs`, add `commands::add_link,` to the same `collect_commands![ ... ]` list (main.rs:81) — one list, feeds both runtime and bindings.

- [ ] **Step 9: Run app tests to verify they pass**

Run: `cargo test -p chronos-app --lib add_link`
Expected: PASS (both tests).

- [ ] **Step 10: Regenerate bindings**

Run: `make bindings`
Run: `grep -n "addLink" src/bindings.ts`
Expected: a match.

- [ ] **Step 11: Lint + commit**

Run: `make lint`
Expected: no warnings.

```bash
git add crates/chronos-core/src/model.rs src-tauri/src/commands.rs src-tauri/src/main.rs src/bindings.ts
git commit -m "feat(timeline): add_link command for drag-to-connect persistence"
```

---

### Task 3: Frontend — `resolveEdge` orientation helper

**Files:**
- Create: `src/timeline/edge.ts`
- Test: `src/timeline/edge.test.ts`

**Interfaces:**
- Produces: `resolveEdge(aKind: string, aId: string, bKind: string, bId: string, relation: string): { fromId: string; toId: string }`

The rule: `relation` is one returned by `relations_for_pair(aKind, bKind)` OR `relations_for_pair(bKind, aKind)` (the popup queries both orientations and unions them — see Task 5). `resolveEdge` decides which node owns the link row. It does NOT re-validate; it only orients. Logic:

- If the relation is valid in the drag direction (a is a legal from-side for it given b's kind) → `fromId = aId, toId = bId`.
- Else → `fromId = bId, toId = aId`.

Since the canonical from-side check is the same table as the backend, mirror just the from/to *orientation* (not full validity) here using a small table keyed by relation. For same-kind pairs both orientations are "valid from-side", so the first branch wins → drag direction preserved. For cross-kind, only one orientation has a legal from-side → that one wins regardless of drag direction.

- [ ] **Step 1: Write the failing test**

Create `src/timeline/edge.test.ts`:

```typescript
import { describe, it, expect } from "vitest";
import { resolveEdge } from "./edge";

describe("resolveEdge", () => {
  it("preserves drag direction for same-kind event->event causes", () => {
    expect(resolveEdge("event", "a", "event", "b", "causes")).toEqual({ fromId: "a", toId: "b" });
    expect(resolveEdge("event", "b", "event", "a", "causes")).toEqual({ fromId: "b", toId: "a" });
  });

  it("auto-orients cross-kind involves to event->entity regardless of drag direction", () => {
    // drag event -> entity
    expect(resolveEdge("event", "e", "entity", "x", "involves")).toEqual({ fromId: "e", toId: "x" });
    // drag entity -> event (reversed) still stores event involves entity
    expect(resolveEdge("entity", "x", "event", "e", "involves")).toEqual({ fromId: "e", toId: "x" });
  });

  it("auto-orients document->event supports regardless of drag direction", () => {
    expect(resolveEdge("event", "ev", "document", "doc", "supports")).toEqual({ fromId: "doc", toId: "ev" });
    expect(resolveEdge("document", "doc", "event", "ev", "supports")).toEqual({ fromId: "doc", toId: "ev" });
  });

  it("treats related_to as drag-direction (symmetric, but stable)", () => {
    expect(resolveEdge("entity", "p", "entity", "q", "related_to")).toEqual({ fromId: "p", toId: "q" });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/timeline/edge.test.ts`
Expected: FAIL — cannot resolve `./edge`.

- [ ] **Step 3: Implement `resolveEdge`**

Create `src/timeline/edge.ts`:

```typescript
// Orients a drag-created edge to its canonical storage direction. The popup
// only offers relations valid for the (a,b) OR (b,a) kind pair; this decides
// which endpoint owns the link row. Mirrors the from-side of Rust's
// Relation::allowed (model.rs) — same-kind keeps the drag direction, cross-kind
// snaps to the one legal orientation. The backend re-validates; this only orients.

type Kind = "event" | "document" | "entity" | "concept" | "claim";

// Legal from-side kinds per relation (Relation::allowed_from, model.rs).
const ALLOWED_FROM: Record<string, Kind[]> = {
  causes: ["event"],
  part_of: ["event"],
  involves: ["event"],
  influences: ["event", "concept"],
  supports: ["document"],
  contradicts: ["document"],
  mentions: ["document"],
  responds_to: ["event", "document"],
  concerns: ["claim"],
  related_to: ["event", "document", "entity", "concept", "claim"],
};

export function resolveEdge(
  aKind: string,
  aId: string,
  bKind: string,
  bId: string,
  relation: string,
): { fromId: string; toId: string } {
  const froms = ALLOWED_FROM[relation] ?? [];
  // drag direction (a -> b) is canonical if a is a legal from-side.
  if (froms.includes(aKind as Kind)) return { fromId: aId, toId: bId };
  // otherwise the reverse orientation is the only legal one.
  return { fromId: bId, toId: aId };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/timeline/edge.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add src/timeline/edge.ts src/timeline/edge.test.ts
git commit -m "feat(timeline): resolveEdge orientation helper"
```

---

### Task 4: Frontend hooks — `useRelationsForPair`, `useAddLink`

**Files:**
- Modify: `src/api/hooks.ts` (add two hooks after `useSearch`, ~line 188)

**Interfaces:**
- Consumes: `commands.relationsForPair`, `commands.addLink` (Task 1, 2 bindings), existing `unwrap`, `keys`, `useMutation`, `useQuery`, `useQueryClient`.
- Produces: `useRelationsForPair(fromKind, toKind)` returning `string[]`; `useAddLink()` mutation `{ fromId, toId, relation, confidence }`.

This task has no standalone unit test (thin wrappers over generated bindings; the commands themselves are tested in Tasks 1–2 and exercised end-to-end in Task 7's manual verification). It is folded here as a deliverable Task 6 consumes.

- [ ] **Step 1: Add the hooks**

In `src/api/hooks.ts`, after `useSearch` (line ~188), add. Match the existing hook style in this file (look at `useSearch` and `useUpsert` for the exact `unwrap`/`useQuery`/`useMutation` imports and the query-invalidation set used by mutations):

```typescript
export function useRelationsForPair(fromKind: string | null, toKind: string | null) {
  return useQuery({
    queryKey: ["relationsForPair", fromKind, toKind],
    queryFn: () => unwrap(commands.relationsForPair(fromKind!, toKind!)),
    enabled: !!fromKind && !!toKind,
  });
}

export function useAddLink() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { fromId: string; toId: string; relation: string; confidence: string | null }) =>
      unwrap(commands.addLink(vars.fromId, vars.toId, vars.relation, vars.confidence)),
    onSuccess: (detail: NodeDetail) => {
      qc.setQueryData(keys.node(detail.id), detail);
      qc.invalidateQueries({ queryKey: ["list"] });
      qc.invalidateQueries({ queryKey: ["timeline"] });
      qc.invalidateQueries({ queryKey: ["fullGraph"] });
      qc.invalidateQueries({ queryKey: ["localGraph"] });
      qc.invalidateQueries({ queryKey: ["topConnected"] });
    },
  });
}
```

Confirm `NodeDetail` is already imported at the top of `hooks.ts` (it is used by `useUpsert`). If `addLink` in bindings has a different camelCase arg order, match the generated signature exactly.

- [ ] **Step 2: Typecheck**

Run: `make check`
Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add src/api/hooks.ts
git commit -m "feat(timeline): useRelationsForPair + useAddLink hooks"
```

---

### Task 5: Frontend — `ConnectPopup` component

**Files:**
- Create: `src/components/ConnectPopup.tsx`
- Test: `src/components/ConnectPopup.test.tsx`

**Interfaces:**
- Consumes: `useRelationsForPair` (Task 4), `Confidence`/`Relation` types from `../bindings`.
- Produces: `ConnectPopup` component with props:
  ```typescript
  {
    aKind: string; bKind: string;          // drag-source + drop-target kinds
    x: number; y: number;                   // screen position to anchor the popup
    onConfirm: (relation: string, confidence: string | null) => void;
    onCancel: () => void;
    error?: string | null;                  // backend validation error to show inline
  }
  ```

The popup computes the union of `relations_for_pair(aKind,bKind)` and `relations_for_pair(bKind,aKind)` (so a relation valid only in the reverse drag direction is still offered — `resolveEdge` will orient it). It shows that relation list, an optional confidence chip row (default none), and Confirm/Cancel. `related_to` is always present (backend floor).

- [ ] **Step 1: Write the failing test**

Create `src/components/ConnectPopup.test.tsx`. Mock `../api/client` so `relationsForPair` returns a fixed set, mirroring the EditModal test's mock style:

```typescript
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ConnectPopup } from "./ConnectPopup";

vi.mock("../api/client", () => ({
  commands: {
    // event(a) -> entity(b): forward = [involves, related_to]; reverse entity->event = [related_to]
    relationsForPair: (from: string) =>
      Promise.resolve({
        status: "ok",
        data: from === "event" ? ["involves", "related_to"] : ["related_to"],
      }),
  },
}));

function Wrapper({ children }: { children: React.ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

describe("ConnectPopup", () => {
  it("lists the union of valid relations and confirms with relation + confidence", async () => {
    const onConfirm = vi.fn();
    render(
      <Wrapper>
        <ConnectPopup aKind="event" bKind="entity" x={0} y={0} onConfirm={onConfirm} onCancel={() => {}} />
      </Wrapper>,
    );
    await waitFor(() => expect(screen.getByText("involves")).toBeTruthy());
    expect(screen.getByText("related_to")).toBeTruthy();

    fireEvent.click(screen.getByText("involves"));
    fireEvent.click(screen.getByText("likely"));      // a confidence chip
    fireEvent.click(screen.getByText("Connect"));      // confirm button

    expect(onConfirm).toHaveBeenCalledWith("involves", "likely");
  });

  it("fires onCancel and not onConfirm when cancelled", async () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <Wrapper>
        <ConnectPopup aKind="event" bKind="entity" x={0} y={0} onConfirm={onConfirm} onCancel={onCancel} />
      </Wrapper>,
    );
    await waitFor(() => expect(screen.getByText("involves")).toBeTruthy());
    fireEvent.click(screen.getByText("Cancel"));
    expect(onCancel).toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/components/ConnectPopup.test.tsx`
Expected: FAIL — cannot resolve `./ConnectPopup`.

- [ ] **Step 3: Implement `ConnectPopup`**

Create `src/components/ConnectPopup.tsx`. Use the project's CSS variables (`--surface`, `--line`, `--ink`, `--accent`) seen throughout `EditModal.tsx`/`Detail.tsx` for styling. Query both orientations and union them:

```tsx
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { commands } from "../api/client";
import { unwrap } from "../api/hooks";

const CONFIDENCES = ["established", "likely", "disputed", "speculative"] as const;

function useRelationsUnion(aKind: string, bKind: string) {
  const fwd = useQuery({
    queryKey: ["relationsForPair", aKind, bKind],
    queryFn: () => unwrap(commands.relationsForPair(aKind, bKind)),
  });
  const rev = useQuery({
    queryKey: ["relationsForPair", bKind, aKind],
    queryFn: () => unwrap(commands.relationsForPair(bKind, aKind)),
  });
  return useMemo(() => {
    const set = new Set<string>([...(fwd.data ?? []), ...(rev.data ?? [])]);
    return [...set];
  }, [fwd.data, rev.data]);
}

export function ConnectPopup({
  aKind, bKind, x, y, onConfirm, onCancel, error,
}: {
  aKind: string;
  bKind: string;
  x: number;
  y: number;
  onConfirm: (relation: string, confidence: string | null) => void;
  onCancel: () => void;
  error?: string | null;
}) {
  const relations = useRelationsUnion(aKind, bKind);
  const [relation, setRelation] = useState<string | null>(null);
  const [confidence, setConfidence] = useState<string | null>(null);

  return (
    <div
      style={{
        position: "absolute", left: x, top: y, zIndex: 50,
        background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 8,
        padding: 10, minWidth: 200, boxShadow: "0 6px 24px rgba(0,0,0,0.18)",
        fontSize: 12, color: "var(--ink)",
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div style={{ fontWeight: 700, marginBottom: 6 }}>Connect</div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 8 }}>
        {relations.length === 0 && <span style={{ color: "var(--ink-3)" }}>…</span>}
        {relations.map((r) => (
          <button
            key={r}
            onClick={() => setRelation(r)}
            style={{
              padding: "3px 8px", borderRadius: 5, cursor: "pointer",
              border: `1px solid ${relation === r ? "var(--accent)" : "var(--line)"}`,
              background: relation === r ? "var(--accent)" : "transparent",
              color: relation === r ? "#fff" : "var(--ink)", fontFamily: "inherit", fontSize: 11,
            }}
          >
            {r}
          </button>
        ))}
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 8 }}>
        {CONFIDENCES.map((c) => (
          <button
            key={c}
            onClick={() => setConfidence(confidence === c ? null : c)}
            style={{
              padding: "2px 6px", borderRadius: 5, cursor: "pointer",
              border: `1px solid ${confidence === c ? "var(--accent)" : "var(--line)"}`,
              background: "transparent",
              color: confidence === c ? "var(--accent)" : "var(--ink-2)", fontFamily: "inherit", fontSize: 10,
            }}
          >
            {c}
          </button>
        ))}
      </div>

      {error && <div style={{ color: "var(--c-claim, #c0392b)", marginBottom: 6 }}>{error}</div>}

      <div style={{ display: "flex", justifyContent: "flex-end", gap: 6 }}>
        <button onClick={onCancel} style={{ padding: "3px 10px", fontFamily: "inherit", cursor: "pointer" }}>
          Cancel
        </button>
        <button
          disabled={!relation}
          onClick={() => relation && onConfirm(relation, confidence)}
          style={{
            padding: "3px 10px", fontFamily: "inherit",
            cursor: relation ? "pointer" : "default", opacity: relation ? 1 : 0.5,
            background: "var(--accent)", color: "#fff", border: "none", borderRadius: 5,
          }}
        >
          Connect
        </button>
      </div>
    </div>
  );
}
```

Confirm `unwrap` is exported from `src/api/hooks.ts`; if it is module-private, export it, or replace with the local unwrap pattern used elsewhere.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/components/ConnectPopup.test.tsx`
Expected: PASS (2 tests).

- [ ] **Step 5: Typecheck + commit**

Run: `make check`
Expected: no errors.

```bash
git add src/components/ConnectPopup.tsx src/components/ConnectPopup.test.tsx
git commit -m "feat(timeline): ConnectPopup relation + confidence picker"
```

---

### Task 6: Canvas — hover handle + rubber-band line in `scene.ts`

**Files:**
- Modify: `src/timeline/scene.ts` (extend `SceneInput`, draw handle on hovered chip, draw connect rubber-band, return a handle `HitRect`)
- Test: `src/timeline/scene.test.ts` (create if absent; otherwise add to the existing scene/render test file)

**Interfaces:**
- Consumes: existing `drawScene`, `HitRect`, `live`/`nodePos` anchor logic.
- Produces:
  - `SceneInput` gains: `hoveredId: string | null` and `connect: { fromId: string; toX: number; toY: number } | null` (toX/toY in screen space — the live cursor).
  - `HitRect` gains an optional `handle?: boolean` flag; the hovered chip emits a second `HitRect` with `handle: true`, a small (`HANDLE_R*2` square) rect centered on the chip's top-center anchor, id equal to the chip id.
  - Exported `export const HANDLE_R = 5;`

The handle is drawn at the chip's axis-facing anchor (the same `live[id]` point already computed per chip). When `connect` is set, draw a straight line from the source chip's anchor to `(connect.toX, connect.toY)`.

- [ ] **Step 1: Write the failing test**

Create `src/timeline/scene.test.ts` (or append to the existing scene test). Reuse the `fakeCtx()` pattern from `src/timeline/render.test.ts` (copy it in). Build a minimal `SceneInput` with one below-axis point chip in `layout.chips` and assert that, with `hoveredId` set to that chip, `drawScene` returns a hit with `handle === true`:

```typescript
import { describe, it, expect, vi } from "vitest";
import { drawScene, type SceneInput } from "./scene";

function fakeCtx() {
  return {
    canvas: { width: 1000, height: 400 },
    clearRect: vi.fn(), fillRect: vi.fn(), strokeRect: vi.fn(), beginPath: vi.fn(),
    arc: vi.fn(), fill: vi.fn(), stroke: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(),
    fillText: vi.fn(), roundRect: vi.fn(), save: vi.fn(), restore: vi.fn(), clip: vi.fn(),
    rect: vi.fn(), setLineDash: vi.fn(), translate: vi.fn(), rotate: vi.fn(),
    set fillStyle(_v: unknown) {}, set strokeStyle(_v: unknown) {}, set lineWidth(_v: unknown) {},
    set font(_v: unknown) {}, set textAlign(_v: unknown) {}, set textBaseline(_v: unknown) {},
    set globalAlpha(_v: unknown) {},
  } as unknown as CanvasRenderingContext2D;
}

const colors = {
  grid: "#000", gridStrong: "#000", axis: "#000", ink: "#000", ink2: "#000", ink3: "#000",
  surface: "#fff", line: "#ccc", accent: "#00f", kind: { event: "#0a0" }, kindBg: { event: "#efe" },
};

function baseInput(over: Partial<SceneInput>): SceneInput {
  return {
    ctx: fakeCtx(), width: 1000, height: 400, axisY: 160, eraStripH: 80,
    offset: 0, scrollY: 0, scrollYEra: 0, laneOverride: {}, drag: null, stream: true,
    ticks: [],
    layout: {
      chips: [{ id: "p", kind: "event", title: "P", x: 300, x1: 300, lane: 0, isAbove: false, isSpan: false, fuzzy: false } as never],
      eraBands: [], claimMarks: [], clusters: [],
    } as never,
    lifespans: [], colors: colors as never, selectedId: null,
    dim: () => 1, edges: [], nodePos: {}, edgeDash: {},
    hoveredId: null, connect: null,
    ...over,
  };
}

describe("drawScene connect handle", () => {
  it("emits a handle hit for the hovered chip", () => {
    const hits = drawScene(baseInput({ hoveredId: "p" }));
    expect(hits.some((h) => h.id === "p" && h.handle === true)).toBe(true);
  });

  it("emits no handle hit when nothing is hovered", () => {
    const hits = drawScene(baseInput({ hoveredId: null }));
    expect(hits.some((h) => (h as { handle?: boolean }).handle === true)).toBe(false);
  });
});
```

Note: the `ChipData` literal fields (`isAbove`, `isSpan`, `x1`, `fuzzy`, etc.) must match the real `ChipData` type from `domLayout.ts` — open it and copy the exact required fields. The `as never` casts keep the test compiling without the full type; adjust if tsc complains.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/timeline/scene.test.ts`
Expected: FAIL — `hoveredId`/`connect` not on `SceneInput`, or no `handle` hit returned.

- [ ] **Step 3: Extend `SceneInput` and `HitRect`**

In `src/timeline/scene.ts`:

Add to the `HitRect` interface (after `draggable?`):
```typescript
  handle?: boolean; // the connect-handle hit for a hovered chip (id = chip id)
```

Add to the `SceneInput` interface (after `edgeDash`):
```typescript
  hoveredId: string | null; // chip currently hovered → draw its connect handle
  connect: { fromId: string; toX: number; toY: number } | null; // live drag rubber-band (screen space)
```

Add the constant near the other render constants:
```typescript
export const HANDLE_R = 5;
```

- [ ] **Step 4: Draw the handle + emit its hit**

At the end of `drawScene`, after the selection-connections loop and before `return hits;`, add. This uses the `live` map (already populated per drawn chip with the axis-facing anchor):

```typescript
  // ── connect handle (hovered chip) ───────────────────────────────────────────
  if (s.hoveredId) {
    const a = live[s.hoveredId] ?? s.nodePos[s.hoveredId];
    if (a) {
      const hx = a.cx + ox;
      const hy = a.cy;
      ctx.globalAlpha = 1;
      ctx.fillStyle = colors.accent;
      ctx.strokeStyle = colors.surface;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(hx, hy, HANDLE_R, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // hit is in layout space (hitTest subtracts offset), so store a.cx not hx.
      hits.push({ id: s.hoveredId, x: a.cx - HANDLE_R, y: a.cy - HANDLE_R, w: HANDLE_R * 2, h: HANDLE_R * 2, handle: true });
    }
  }

  // ── connect rubber-band (active drag) ───────────────────────────────────────
  if (s.connect) {
    const a = live[s.connect.fromId] ?? s.nodePos[s.connect.fromId];
    if (a) {
      ctx.globalAlpha = 0.8;
      ctx.strokeStyle = colors.accent;
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(a.cx + ox, a.cy);
      ctx.lineTo(s.connect.toX, s.connect.toY);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
  ctx.globalAlpha = 1;
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npx vitest run src/timeline/scene.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 6: Typecheck**

Note: adding required fields `hoveredId`/`connect` to `SceneInput` will break `Timeline.tsx`'s `drawScene` call until Task 7. To keep this task independently green, give them safe defaults at the call site now (a one-line stopgap Task 7 replaces):

In `src/views/Timeline.tsx`, in the `drawScene({ ... })` call inside `drawAll`, add `hoveredId: null, connect: null,` to the object. (Task 7 wires the real values.)

Run: `make check`
Expected: no errors.

- [ ] **Step 7: Commit**

```bash
git add src/timeline/scene.ts src/timeline/scene.test.ts src/views/Timeline.tsx
git commit -m "feat(timeline): canvas connect handle + rubber-band in scene"
```

---

### Task 7: Wire the connect gesture into `Timeline.tsx`

**Files:**
- Modify: `src/views/Timeline.tsx` (hover hit-test, `connect` gesture in the pointer machine, popup state + render, `add_link` call)

**Interfaces:**
- Consumes: `resolveEdge` (Task 3), `useAddLink` (Task 4), `ConnectPopup` (Task 5), the `handle` HitRect + `hoveredId`/`connect` SceneInput fields (Task 6), existing `hitTest`, `sceneRef`, `drawAll`, pointer handlers.

This task is integration-level (canvas + pointer events + async write) and is verified manually (Step 8) rather than by unit test — the pure pieces it composes are already covered by Tasks 3, 5, 6. Keep each edit small.

- [ ] **Step 1: Add imports + state**

At the top of `src/views/Timeline.tsx`, add imports:
```typescript
import { resolveEdge } from "../timeline/edge";
import { useAddLink } from "../api/hooks";
import { ConnectPopup } from "../components/ConnectPopup";
```

Inside the component, add state/refs near the other interaction refs (~line 330):
```typescript
  const addLink = useAddLink();
  const hoveredRef = useRef<string | null>(null);       // chip under cursor (no press)
  const connectRef = useRef<{ fromId: string; fromKind: string; toX: number; toY: number } | null>(null);
  const [popup, setPopup] = useState<
    | { x: number; y: number; aKind: string; aId: string; bKind: string; bId: string; error: string | null }
    | null
  >(null);
```

- [ ] **Step 2: Feed hover + connect into the scene**

In the `sceneRef.current = { ... }` assignment (~line 262), the `drawScene` call reads from `sceneRef`. Add the two fields to BOTH the `useRef({...})` initializer and the `sceneRef.current = {...}` reassignment:
```typescript
    hoveredId: hoveredRef.current,
    connect: connectRef.current
      ? { fromId: connectRef.current.fromId, toX: connectRef.current.toX, toY: connectRef.current.toY }
      : null,
```
And in `drawAll`'s `drawScene({...})` call, replace the Task-6 stopgap `hoveredId: null, connect: null,` with:
```typescript
      hoveredId: sc.hoveredId,
      connect: sc.connect,
```
(Add `hoveredId` and `connect` to the `sceneRef` object's type inference by including them in both the initializer and reassignment, matching the pattern of the other fields.)

- [ ] **Step 3: Hover detection (pointermove without a press)**

A chip needs to know it is hovered so the handle draws. Add a hover branch at the TOP of `onPointerMove`, before the `const p = press.current` early logic — only when there is no active press:
```typescript
    if (!press.current) {
      const rect = containerRef.current?.getBoundingClientRect();
      const hit = rect ? hitTest(hitsRef.current, e.clientX - rect.left, e.clientY - rect.top, panOffsetPx) : null;
      // only chips/lifespans (draggable) get a handle; ignore clusters/handles themselves
      const id = hit && hit.draggable ? hit.id : null;
      if (id !== hoveredRef.current) {
        hoveredRef.current = id;
        drawAll(panOffsetPx);
      }
      return;
    }
```

- [ ] **Step 4: Start the connect gesture on handle press**

In `onPointerDown`, after computing `hit`, branch: if the hit is a handle, start connect mode instead of the normal press flow. Replace the body of `onPointerDown` so that:
```typescript
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
    const rect = containerRef.current?.getBoundingClientRect();
    const sx = rect ? e.clientX - rect.left : e.clientX;
    const sy = rect ? e.clientY - rect.top : e.clientY;
    const hit = rect ? hitTest(hitsRef.current, sx, sy, panOffsetPx) : null;
    // handle press → start a connect drag (4th gesture)
    if (hit?.handle) {
      const fromKind = kindOf(hit.id);
      if (fromKind) {
        connectRef.current = { fromId: hit.id, fromKind, toX: sx, toY: sy };
        mode.current = "none"; // not pan/chip; connect is tracked via connectRef
        press.current = null;
        setDragging(true);
        drawAll(panOffsetPx);
        return;
      }
    }
    press.current = { x: e.clientX, y: e.clientY, offset: panOffsetPx, hit };
    mode.current = "none";
    dragMoved.current = false;
  };
```

Add a `kindOf` helper near the component top that resolves a chip id to its kind from the loaded data:
```typescript
  const kindOf = useCallback((id: string): string | null => {
    const m = data?.marks.find((mk) => mk.id === id);
    if (m) return m.kind;
    const en = entityList?.items.find((x) => x.id === id);
    return en ? en.kind : null;
  }, [data, entityList]);
```

- [ ] **Step 5: Track the connect drag in pointermove**

In `onPointerMove`, after the hover branch and before/around the existing press handling, add a connect branch that runs while `connectRef` is set:
```typescript
    if (connectRef.current) {
      const rect = containerRef.current?.getBoundingClientRect();
      connectRef.current.toX = rect ? e.clientX - rect.left : e.clientX;
      connectRef.current.toY = rect ? e.clientY - rect.top : e.clientY;
      if (panRaf.current == null) {
        panRaf.current = requestAnimationFrame(() => { panRaf.current = null; drawAll(panOffsetPx); });
      }
      return;
    }
```
Place this immediately after the `if (!press.current) { ... }` hover block (a connect drag has no `press.current`, so guard the hover block to skip when `connectRef.current` is set — change its condition to `if (!press.current && !connectRef.current)`).

- [ ] **Step 6: Finish the connect gesture on pointerup**

In `commitGesture`, handle the connect case FIRST (before the `m === "chip"` / `m === "pan"` branches), since connect is tracked via `connectRef`, not `mode`:
```typescript
    if (connectRef.current) {
      const c = connectRef.current;
      connectRef.current = null;
      setDragging(false);
      try { (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId); } catch { /* already released */ }
      const rect = containerRef.current?.getBoundingClientRect();
      const sx = rect ? e.clientX - rect.left : e.clientX;
      const sy = rect ? e.clientY - rect.top : e.clientY;
      const target = rect ? hitTest(hitsRef.current, sx, sy, panOffsetPx) : null;
      // drop on empty / self / a handle-only hit → cancel
      if (target && target.draggable && target.id !== c.fromId) {
        const bKind = kindOf(target.id);
        if (bKind) {
          setPopup({ x: sx, y: sy, aKind: c.fromKind, aId: c.fromId, bKind, bId: target.id, error: null });
        }
      }
      drawAll(panOffsetPx);
      return;
    }
```
(Keep the existing `panRaf` cancel line at the top of `commitGesture` as-is.)

- [ ] **Step 7: Render the popup + perform the write**

Before the closing `</div>` of the timeline container (after the FPS block, ~line 619), render the popup when set:
```tsx
      {popup && (
        <ConnectPopup
          aKind={popup.aKind}
          bKind={popup.bKind}
          x={popup.x}
          y={popup.y}
          error={popup.error}
          onCancel={() => setPopup(null)}
          onConfirm={(relation, confidence) => {
            const { fromId, toId } = resolveEdge(popup.aKind, popup.aId, popup.bKind, popup.bId, relation);
            addLink.mutate(
              { fromId, toId, relation, confidence },
              {
                onSuccess: () => setPopup(null),
                onError: (err) =>
                  setPopup((p) => (p ? { ...p, error: err instanceof Error ? err.message : String(err) } : p)),
              },
            );
          }}
        />
      )}
```

- [ ] **Step 8: Typecheck + full frontend tests**

Run: `make check`
Expected: no errors.
Run: `make test-frontend`
Expected: all pass, including the new edge/ConnectPopup/scene tests.

- [ ] **Step 9: Manual verification (Stream mode, india-politics vault)**

Run: `make dev` (set `CHRONOS_VAULT` to the india-politics vault path). Then:
1. Switch to Timeline, **Stream** mode.
2. Hover an event chip → a small accent dot appears at its top-center (axis-facing edge).
3. Press the dot and drag → a dashed rubber-band line follows the cursor.
4. Release over an entity chip → popup lists `involves` + `related_to`.
5. Pick `involves` + `likely`, click **Connect** → popup closes, the timeline refreshes, and the edge shows when the event is selected.
6. Open the event's `.md` file → confirm `links:` contains `- to: <entity>` / `relation: involves` / `confidence: likely`.
7. Drag event→event and pick `causes` → confirm the link is stored in the drag direction (open the source event file).
8. Drag onto empty canvas → no popup. Drag onto the same chip → no popup. Pressing the chip BODY still selects / lane-drags as before.

- [ ] **Step 10: Commit**

```bash
git add src/views/Timeline.tsx
git commit -m "feat(timeline): drag-to-connect gesture, popup wiring, add_link call"
```

---

## Self-Review Notes

- **Spec coverage:** Trigger/handle (Task 6 draw + Task 7 gesture); rubber-band (Task 6); drop popup relation+confidence (Task 5); valid-relation filtering (Task 1 + Task 5 union); auto-orient (Task 3); persistence via add_link incl. validation/no-op (Task 2); Stream-only (Task 7 gated by existing `s.stream`/`timelineMode`); hooks (Task 4). Tracks mode + note/sources explicitly out of scope.
- **Type consistency:** `resolveEdge(aKind,aId,bKind,bId,relation)` signature identical across Tasks 3 and 7. `add_link(fromId,toId,relation,confidence)` identical across Tasks 2, 4, 7. `SceneInput` gains `hoveredId`/`connect`; `HitRect` gains `handle` — consumed in Task 7 exactly as produced in Task 6. `ConnectPopup` props match between Tasks 5 and 7.
- **Verification caveats baked in:** several steps say "confirm exact field set / helper name by grepping" because the plan author could not see every struct literal (Event fields, the commands.rs test helper name, ChipData required fields). These are explicit lookups, not placeholders — the surrounding code is fully specified.
