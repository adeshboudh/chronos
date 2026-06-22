# Plan: M2 Completion — Reasoning Layer Gaps

> Derived from `docs/chronos_system_design.md` v0.1 (SD-7.2, SD-8.5) and
> `chronos_vision.md` §5.6. Status as of 2026-06-22: M2 is ~70% — `local_graph`
> + Graph view shipped (and over-delivered), Claims forms + status done, but two
> spec'd pieces remain. This plan closes them.

## Context — what is actually missing

Audited against the running code, not the milestone table:

1. **Link editor edge metadata** (SD-8.5, §5.6). `EditModal.tsx` models links as
   `{ to, relation, role }` only. On save (`wireLinks`, EditModal.tsx:178) it
   hardcodes `sources: []` and never sets `confidence` or `note`. The backend
   (`Link` in `model.rs`, `links` table) already stores all of these, and the
   Graph view already *styles* edges by confidence (SD-8.4) — so the data path
   exists end-to-end; only the authoring UI is absent. Today confidence/note/
   sources can only be added by hand-editing frontmatter.

2. **`attach_file` command** (SD-7.2, command #11). `chronos-core` has
   `Vault::attach_asset` (vault.rs:166, copy-into-`assets/` with collision
   suffix, tested) but no Tauri command wraps it and no UI calls it. Document
   `file_path` is currently a free-text input in EditModal — users type a path
   that may point at nothing (the `W_ASSET_MISSING` warning exists for exactly
   this). `attach_file` makes the artifact self-contained per §8.1.

Everything else attributed to M2 is done: claim kind + status select + date
(EditModal.tsx:66/127/239), `local_graph`, MiniGraph, full Graph view.

## Phase A — Link editor edge metadata

Goal: author `confidence`, `note`, `sources` per link in the form; round-trip
through the existing save path with zero backend change.

### A1. EditModal link state
- `src/components/EditModal.tsx`: extend the link row state from
  `{ to; relation; role }` to `{ to; relation; role; confidence?; note?; sources: string[] }`.
- Hydration (the `existingNode` effect, EditModal.tsx:133): read `l.confidence`,
  `l.note`, `l.sources` off each `ResolvedLink` (they already exist on the
  binding type — confirm in `bindings.ts`).
- `wireLinks` (EditModal.tsx:178): replace `sources: []` with the row's sources;
  add `confidence: row.confidence ?? null`, `note: row.note?.trim() || null`.
  Keep the `role` rule (only meaningful on `involves`).

### A2. Link row UI
- Per non-`involves` link row, add a compact expandable "metadata" disclosure
  (keep the collapsed row clean — most links are bare `{to, relation}`):
  - **confidence**: 4-way segmented control (`established | likely | disputed |
    speculative`) + an unset state; mirrors `CONF_COLORS` already in `Detail.tsx`.
  - **note**: single-line text input.
  - **sources**: reuse the existing link-target typeahead (`linkQuery`/
    `suggestions` pattern in this file), filtered to `kind === "document"`,
    rendering selected docs as removable chips.
- `involves` rows keep showing only the `role` field (current behavior).

### A3. Validation surface
- No new rules — `validate.rs` already covers `E_RELATION_KIND`, and
  `E_LINK_DANGLING` flags a `sources` id that doesn't exist. The dry-run
  `upsert_node(dry_run=true)` the form already fires will surface these inline.
- Confirm the relation dropdown stays filtered to relations whose canonical
  direction admits the two endpoint kinds (SD-8.5) — verify current behavior,
  fix if the filter is missing.

### A4. Tests
- `EditModal.test.tsx`: add a case that fills confidence + note + a source, saves,
  and asserts the `Draft` passed to `upsert` carries them on the right link.
- Component-level only; the serialization is already covered in core
  (`frontmatter.rs` link round-trip).

## Phase B — `attach_file` command + Document asset UI

### B1. DTO + command
- `src-tauri/src/commands.rs`:
  - `attach_file_impl(h, node_id, src_path, emit) -> Result<NodeDetail, ApiError>`:
    1. Resolve node via index; error `NotFound` if absent, error `Validation`/`Io`
       if `kind != document` (only documents carry `file_path`, SD-5.5).
    2. Under the write mutex: `vault.attach_asset(Path::new(&src_path))` →
       returns `assets/<name>`.
    3. Read the document node, set `file_path = Some(rel)`, `write_node`,
       `incremental` reindex.
    4. Emit `vault_changed { changed: [id] }`, return fresh `NodeDetail`.
  - `#[tauri::command] attach_file(state, app, node_id, src_path)` wrapper.
- Register in `main.rs` `collect_commands!`.
- `make bindings` → `attachFile` appears in `bindings.ts`.

### B2. Security (SD-10)
- `attach_file` reads a foreign path — the one command that legitimately does.
  It only *reads* `src_path` and *writes* under `assets/`. No traversal risk on
  the write side (filename-only via `attach_asset`). Leave `src_path` read as-is
  (user-chosen via the OS file dialog), but document this in the command comment.

### B3. UI
- `EditModal.tsx`, document kind: next to the `file_path` text input add an
  **"Attach…"** button → `tauri-plugin-dialog` open-file picker → `attachFile`
  mutation → on success set the `file_path` field to the returned `assets/…`
  path. Keep the text input for manual entry / clearing.
- New hook `useAttachFile` in `src/api/hooks.ts` (mirror `useUpsert`
  invalidations: node + list).

### B4. Tests
- `commands.rs`: `attach_file_copies_into_assets_and_sets_path` — create a
  document, attach a temp file, assert `assets/<name>` exists and the reindexed
  node's `file_path` points at it; assert attaching to a non-document errors.

## Critical files

- `src/components/EditModal.tsx` — link metadata UI + attach button.
- `src/api/hooks.ts` — `useAttachFile`.
- `src-tauri/src/commands.rs` — `attach_file_impl` + command + tests.
- `src-tauri/src/dto.rs` — reuse `NodeDetail` (no new DTO needed).
- `src-tauri/src/main.rs` — register `attach_file`.
- `src/bindings.ts` — regenerated.

## Verification

1. `make test-rust` (attach_file command test) · `make check` · `make lint`.
2. `make test-frontend` (EditModal metadata test).
3. App dogfood (india-politics vault):
   - Edit an event's `causes` link → set confidence `disputed` + a note → save →
     reopen: values persist; Graph view renders the edge dashed (disputed style).
   - Add a `supports` link on a document with a `sources: [some-doc]` → Detail
     panel shows it; deleting the source doc surfaces an `E_LINK_DANGLING` warning.
   - On a document, Attach… a local PDF → `assets/<file>` written, `file_path`
     set, `W_ASSET_MISSING` does not fire.

## Out of scope (follow-ups)

- Asset orphan-sweep on document delete (SD-13 #6 — deliberately deferred).
- Drag-a-file-onto-a-document-to-attach (nice-to-have; the dialog covers v1).
