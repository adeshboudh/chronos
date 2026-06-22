# Plan: M3 — Retrieval & Polish

> Derived from `docs/chronos_system_design.md` v0.1 (SD-6.3, SD-7.2, SD-8.6,
> SD-9.3, SD-9.4, SD-10) and `chronos_vision.md` §8.4, §10.2, §12. Status as of
> 2026-06-22: M3 ~30%. **Done:** Problems panel UI (`ProblemsPanel.tsx`), dark
> theme (beyond the single-theme spec). **Remaining:** the four pieces below plus
> security/build hardening. Sequenced so each ships independently and dogfoods.

The order is deliberate: **Search first** (highest daily value, backend nearly
free), then **Lenses** (builds on the shared `Filters`), then **File watcher**
(the only piece touching async/threads), then **hardening**.

---

## Phase 1 — Search (FTS) · the cheap win

The expensive half is already built: `node_fts` (fts5, `unicode61
remove_diacritics 2`) is created in `schema.rs` and populated by the indexer on
every upsert and full build (title/body/tags/aliases), with tests asserting
`MATCH` works. **Missing: the query, the command, and a real results UI.** Today
the toolbar search box (`ui.search`, App.tsx:50) only does a client-side
title-`includes` filter inside Library (Library.tsx:39-41) — no body, no aliases,
no ranking, no cross-view.

### 1A. Index query (SD-6.3)
- `crates/chronos-index/src/queries.rs`: add
  ```
  pub struct SearchHit { id, kind, title, snippet: String, score: f64 }
  pub fn search(&self, query: &str, kinds: Option<Vec<Kind>>, limit: i64)
      -> Result<Vec<SearchHit>, IndexError>
  ```
  SQL: `node_fts MATCH ?` ranked by `bm25(node_fts, 8.0, 2.0, 1.0, 4.0)` (title
  and aliases above body), `snippet(node_fts, …)` for context, optional kind
  filter via join to `nodes`, `LIMIT 50`. Escape/quote the user query to avoid
  fts5 syntax errors on bare punctuation (wrap terms in `"…"` or strip operators).
- Tests: title hit ranks above body-only hit; alias hit works; diacritic-folded
  match ("nehru" finds "Nehrū"); empty/garbage query returns `[]` not an error.

### 1B. Command (SD-7.2)
- `commands.rs`: `search_impl(h, query, kinds?, limit) -> Vec<SearchHit>` +
  `#[tauri::command] search`. Register in `main.rs`. `make bindings`.

### 1C. Frontend
- `src/api/hooks.ts`: `useSearch(query, kinds?)` — `useQuery` keyed
  `['search', q, kinds]`, `enabled: q.trim().length > 0`, debounced upstream.
- Toolbar (App.tsx): the existing search box drives a **results dropdown/overlay**
  (kind glyph + title + highlighted snippet); click → `select(id)` + switch to the
  node's natural view. Keep ⌘K-style focus if cheap.
- Library keeps its instant client-side filter for the *currently listed* set;
  the global box becomes vault-wide FTS. Document the split in a comment.
- Budget: search < 100 ms (§12) — already within reach on 10k; spot-check on the
  5k synthetic vault.

### 1D. Tests
- vitest: `useSearch` disabled on empty query; results render snippet.
- criterion (optional, SD-9.2): FTS query bench on the 10k vault to pin <100 ms.

---

## Phase 2 — Lenses (SD-8.6, §10.2)

A Lens = `{ name, filters: Filters, view }`. The `Filters` struct
(tags/entities/concepts) already exists and is shared by `list_nodes` /
`query_timeline` / `search`, so a Lens is just *persisted filter state + a view*.
Storage is `.vault/lenses.yaml` (D15 — user data, files outlive the app, never in
`index.db`).

### 2A. Core/IO
- New `crates/chronos-core/src/lens.rs` (or fold into `vault.rs`):
  `struct Lens { name, filters, view: String }`; read/write `.vault/lenses.yaml`
  (serde_yaml_ng), upsert-by-name, delete-by-name. Atomic write (temp+rename,
  reuse the vault pattern). Missing file ⇒ empty list.
- `Filters` must be `specta::Type` already (it crosses the command boundary) —
  confirm; add derive if absent.

### 2B. Commands (SD-7.2)
- `commands.rs`: `lens_list() -> Vec<Lens>`, `lens_save(lens) -> Vec<Lens>`,
  `lens_delete(name) -> Vec<Lens>` (each returns the full list, like the spec).
  These touch files only under the write mutex; no index involvement. Register +
  `make bindings`.

### 2C. Frontend (SD-8.6)
- `src/api/hooks.ts`: `useLenses`, `useSaveLens`, `useDeleteLens`.
- Toolbar **Lens switcher** (near FilterBar): dropdown of saved lenses; selecting
  one applies `filters` to the active view's query and switches `view`. A
  "Save current as lens…" item captures the live FilterBar state.
- Zustand `ui.ts`: the FilterBar already compiles to `Filters`; wire "apply lens"
  to set that state + `setView`.

### 2D. Tests
- core: lenses.yaml round-trip; upsert-by-name replaces; delete removes; missing
  file ⇒ `[]`.
- vitest: switcher applies filters (mock the hooks).

---

## Phase 3 — File watcher (SD-6.1, SD-13 #4, remediation #5)

The only async/threaded piece in v1. Until now write-through covers app edits;
this covers vaults edited *externally while open* (Obsidian, git pull, text
editor). `notify` is not yet a dependency.

### 3A. Backend
- Add `notify` 6 to `src-tauri/Cargo.toml`.
- New `src-tauri/src/watcher.rs`: watch the five kind dirs (recursive off; they
  are flat). Debounce 250 ms, batch by path (D6). On a batch:
  1. `index.incremental(&vault)` (mtime+size diff already implemented).
  2. Revalidate cross-ref problems (incremental already does).
  3. Emit `vault_changed { changed, removed, source: "external" }` +
     `problems_updated`.
- Wire startup in `main.rs setup()`; tie the watcher lifetime to the open vault
  (re-arm on `open_vault`, drop the old watch). Guard against the watcher firing
  on Chronos's *own* atomic writes — debounce + mtime diff makes these no-ops, but
  confirm no feedback loop (a self-write that changes nothing reindexes to 0).

### 3B. Frontend
- The invalidation map already turns `vault_changed` into TanStack invalidations
  (it's how app edits refresh). External-sourced events use the same path — verify
  `source: "external"` is handled identically (it should be; the payload shape is
  unchanged). Optional: a subtle "vault changed on disk" toast for external edits.

### 3C. Tests
- Integration (`watcher.rs` or `commands.rs`): write a file directly to disk
  (bypassing the command), trigger one debounced cycle, assert the node appears
  in `list_nodes` and an event would emit. Use a short debounce in test config.
- Manual: edit a `.md` in an external editor while the app is open → node updates
  within ~250 ms; delete a file → it vanishes; introduce a YAML error → it shows
  in Problems, no crash (SD-5.4 index policy).

---

## Phase 4 — Hardening & polish

Small, independent items. Each is a self-contained commit.

### 4A. `open_vault` path validation (SD-10, remediation #8) — security
- `state.rs::open_vault` accepts an arbitrary JS-supplied path. Constrain:
  canonicalize the path, require it exists and is a directory, and (per SD-10)
  ensure every later file op resolves under the vault root. Reject with a clear
  `ApiError::Io`. Add a test that a non-dir / nonexistent path errors cleanly.

### 4B. Markdown rendering (remediation #6)
- Detail.tsx renders the body as plain text while EditModal labels it
  "· markdown". Either drop the label (cheap) **or** render via `marked` +
  **DOMPurify** (sanitize — the body is user/hand-edited content). Prefer
  rendering; it's the spec intent. Scope: read-only render in Detail only;
  CodeMirror stays the editor.

### 4C. Bundle metadata (remediation #7)
- Fill `tauri.conf.json` identifier/product name/version/icons so packaged builds
  aren't generic. 15-min config task.

### 4D. Cross-platform build validation (SD-9.4)
- Linux is dev/dogfood. Validate Windows + macOS Tauri builds compile and launch
  (no platform code paths expected — notify/rusqlite/Tauri abstract them). This is
  a gate at M3 close, not a code change; capture results in a build-matrix note.

---

## Sequencing & gates

1. **Search** → dogfood: find any node by body text in <100 ms across the vault.
2. **Lenses** → dogfood: save "India · timeline · party=INC" and one-click apply.
3. **Watcher** → dogfood: edit in Obsidian, see Chronos update live.
4. **Hardening** → security review of `open_vault` + `attach_file`; markdown
   render; bundle; cross-platform build matrix.

v1-done (vision §11) is reached when Phases 1–3 dogfood clean and Phase 4
security items pass. The global all-nodes graph non-goal was already reversed
(vision v0.4); no other scope change is implied here.

## Critical files

- `crates/chronos-index/src/queries.rs` — `search`, `SearchHit`.
- `crates/chronos-core/src/lens.rs` *(new)* — lenses.yaml IO.
- `src-tauri/src/watcher.rs` *(new)* — notify + debounce.
- `src-tauri/src/commands.rs` — `search`, `lens_*`; register all in `main.rs`.
- `src-tauri/src/state.rs` — `open_vault` path validation.
- `src/api/hooks.ts` — `useSearch`, `useLenses`/`useSaveLens`/`useDeleteLens`.
- `src/App.tsx` — search results overlay + Lens switcher.
- `src/views/Detail.tsx` — markdown render.
- `src/bindings.ts` — regenerated after each command batch.
- `tauri.conf.json` — bundle metadata.
