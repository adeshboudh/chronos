# Chronos — Gaps & Security Remediation Plan

Status legend: ☐ todo · ◐ in progress · ☑ done

## P0 — Correctness / shippability

### 1. `attach_file` broken + dead ☑ (chose: remove)
**Problem:** `attach_file_impl` copied the file into `assets/` but discarded the
returned `assets/<name>` path — never written into the node's frontmatter, so the
asset was orphaned. Command was also never invoked from the frontend.
**Resolution:** removed the `attach_file` command + `attach_file_impl` + handler
registration + binding. Kept `Vault::attach_asset` (tested vault primitive) for
when a real attach UI is built (option b below).
- *(deferred option b)* finish: scope to Document → set `file_path = assets/<name>`,
  write node, reindex, add Detail/EditModal button.

## P1 — Robustness / data loss

### 2. Mutex poison cascade ☑
**Problem:** `lock().unwrap()` in `state.rs`/`commands.rs`/`events.rs`. Any panic holding
a vault/index lock poisoned it → every later command panicked → app dead until restart.
**Resolution:** `std::sync::Mutex` → `parking_lot::Mutex` (no poisoning); dropped every
`.unwrap()` on `.lock()`. `Cargo.toml` += `parking_lot = "0.12"`.

### 3. mtime second-granularity reindex gap ☑
**Problem:** `incremental` skipped a file when `mtime == stored`; mtime stored as whole
seconds. Two writes same second → second edit not reindexed.
**Resolution:** `ScanEntry`/`FileRecord`/`nodes` table now carry **ms mtime + byte size**;
incremental treats a file unchanged only when BOTH match. `INDEX_SCHEMA_VERSION` bumped
1→2 → stale index auto-drops + full-rebuilds on next open. 124 workspace tests green.
**Files:** `vault.rs`, `indexer.rs`, `schema.rs`.

## P2 — Perf / polish / deferred

### 4. Library list not virtualized ☑
**Problem:** `Library.tsx` rendered every card (`items.map`). 5k vault → 5k DOM nodes →
jank, breaks 60fps / cold-start budgets.
**Resolution:** row virtualization via `@tanstack/react-virtual` (^3.14). Column count
tracked from the scroll container width (ResizeObserver) → responsive grid preserved;
rows virtualized with `measureElement` so wrapped titles don't overlap. DOM now ~visible
rows only. `tsc` clean, 72 frontend tests green.
**Files:** `Library.tsx`, `package.json`.

### 5. File watcher missing ☐ (M3)
**Problem:** `VaultChanged` event + `notify` planned but unwired. External edits don't
refresh until manual reindex.
**Fix:** `notify` watcher on 5 kind dirs → debounce → `incremental` → emit
`VaultChanged`/`ProblemsUpdated` → frontend invalidates queries.
**Files:** new `src-tauri/src/watcher.rs`, `main.rs`, frontend listener. **Effort:** ~3 h.

### 6. Markdown label mismatch ☐
**Problem:** EditModal labels body "· markdown"; body rendered plain text (Detail.tsx).
**Fix:** (a) drop label, or (b) render markdown via `marked` + **DOMPurify sanitize**
(new XSS surface). Recommend (a) now. **Effort:** (a) 2 min.

### 7. Bundle metadata ☐
**Fix:** add `category`, `longDescription`, optional `deb.depends` to `tauri.conf.json`
bundle. **Effort:** 15 min.

### 8. `open_vault` accepts arbitrary path from JS (low) ☐
**Fix (optional):** validate path is an existing dir before bootstrap → fail clean.
Low risk (local single-user, native dialog). **Effort:** 15 min.

### 9. Timeline performance at 5k (canvas renderer) ☑
**Problem:** rendering each mark as a DOM chip could not hold 60fps at 5k. Tried, in
order: rAF-coalesced pan, layout/pan decoupling (stable layout viewport + CSS-var
translateX), removed per-frame `getComputedStyle`, `will-change` GPU layers, halved
prefetch band, release build — each helped but DOM-per-mark stayed the wall.
**Resolution:** rewrote the mark layer onto **canvas 2D** (`src/timeline/scene.ts`).
All marks (points, spans, era bands, claims, clusters, lifespans, ticks, selection
arrows) draw on the same canvas as the grid; click selection via a returned hit-rect
list. Pan/scroll = imperative canvas redraw at a pixel offset — zero React, zero DOM,
zero layout rebuild. Cost is now O(1)/frame regardless of mark count.
- Vertical scroll: wheel over below-axis → event/entity lanes; over above-axis → era
  strip (concepts/entity ranges). Both clamped, imperative. Axis raised to 40% above.
- Generator patched: concepts get era dates, entities get birth/death → they render.
**Dropped (canvas v1, re-add if needed):** chip lane drag; hover states; selection
arrow doesn't track era-strip scroll (cosmetic).
**Files:** `src/timeline/scene.ts` *(new)*, `src/views/Timeline.tsx` (rewritten render),
`crates/chronos-devtools/src/generator.rs`.

## Suggested sequence
P0 #1 → P1 #2 → P1 #3 → P2 #4 → #9 → #6/#7 → #5 (M3).
