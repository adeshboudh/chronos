# Design: Drag-to-Connect on the Timeline (Stream mode, v1)

**Date:** 2026-06-22
**Status:** Approved (brainstorm)
**Scope:** v1 — Stream mode only. Tracks mode deferred.

## Problem

Creating a typed link between two nodes today requires opening the EditModal,
finding the target by typing a slug into a link typeahead, and picking a
relation. On the timeline — where the user is already looking at the two things
they want to relate — there is no direct way to connect them. This is friction
against Chronos's "an edge is a margin note" philosophy (vision §5): linking
should be as cheap as the thought.

## Goal

Let the user draw a typed edge directly on the timeline: hover a chip, grab a
connection handle, drag to another chip, release, pick the relation (and
optionally a confidence), and the edge is written to the vault.

## Decisions (confirmed in brainstorm)

- **Stream mode only for v1.** Tracks rows are entities and its bands are
  derived role-periods (server-computed aggregates of `involves`+`role` links),
  not standalone nodes — so Tracks-mode connect could only ever produce
  entity→entity `related_to`. Deferred until bands can resolve to their
  underlying event (a larger backend change).
- **Smart filter + auto-orient** for relation direction.
- **Popup captures relation + optional confidence.** Note/sources are left to
  the existing EditModal link editor.
- **Relation-validity rules come from a new Rust command** (single source of
  truth), not a TS-mirrored table.

## Interaction

### Trigger & disambiguation

Hovering a chip fades in a small **connection handle** (filled dot, ~7px) at the
chip's top-center. The handle is its own hit target, separate from the chip body:

- **Press on the handle** → start the *connect* gesture.
- **Press on the chip body** → select / lane-drag, exactly as today (unchanged).

No modifier key. The existing pointer state machine (`mode: none | pan | chip`)
gains a fourth value, `connect`, resolved at `onPointerDown` by testing the
handle hit before the body hit.

### Drag

While connecting, a **rubber-band line** follows the cursor from the source
handle, drawn on the canvas via the existing edge-draw path. The valid target
chip under the cursor highlights; non-targets dim, reusing the existing
`dimOpacity` selection treatment. Releasing over empty space or over the source
chip itself **cancels** — no popup, no write.

### Drop → relation popup

On release over a target chip, a small popup (`ConnectPopup`) opens at the drop
point:

- **Relation** — a list of *only* the relations valid for the
  source-kind / target-kind pair, fetched from the backend (see below).
  `related_to` is always present as a floor, so there is never a dead-end.
- **Confidence** — optional chip row (established / likely / disputed /
  speculative); default none.
- **Confirm / Cancel.**

## Direction (auto-orient)

Relations have a canonical direction fixed by the kind pair
(`Relation::allowed(from, to)` in `crates/chronos-core/src/model.rs`). Verified:

| relation              | from → to                         |
|-----------------------|-----------------------------------|
| causes, part_of       | Event → Event                     |
| influences            | Event / Concept → Event           |
| supports, contradicts | Document → Event / Claim          |
| mentions              | Document → Entity / Concept       |
| involves              | Event → Entity                    |
| responds_to           | Event / Document → Event          |
| concerns              | Claim → Event / Entity / Concept  |
| related_to            | anything ↔ anything (symmetric)   |

- **Cross-kind pairs** have exactly one canonical direction (no relation ever
  points *into* a Document or Entity, etc.), so the stored direction is
  determined by kind regardless of which chip the drag started from. Drag
  entity→event *or* event→entity both store `event involves entity`.
- **Same-kind pairs** — only Event↔Event is non-trivial (causes / part_of /
  influences / responds_to). Both directions are valid and mean different things,
  so the **drag direction is preserved** ("A causes B"). Entity↔Entity,
  Doc↔Doc, etc. allow only the symmetric `related_to`, so direction is moot.

The from-side of the relation **owns the link row**, so the node that gets
edited is the canonical from-side node — not necessarily the chip the drag
started on.

A pure resolver function captures this:

```
resolveEdge(aKind, aId, bKind, bId, relation) -> { fromId, toId }
```

where `a` is the drag-source chip and `b` is the drop-target chip.

## Persistence

A dedicated backend command writes the edge — *not* a frontend Draft
reconstruction. `upsert_node` requires a complete `Draft` (every required field
per kind), so reusing it would force the frontend to losslessly rebuild a Draft
from `NodeDetail`, risking silent loss of any field the Draft type doesn't
model. The backend already has the full `Node` model with a lossless
`write_node` round-trip, so the write stays server-side:

```
add_link(from_id, to_id, relation, confidence) -> NodeDetail
```

`add_link_impl` mirrors `attach_file_impl` exactly: under the write mutex, read
the from-side `Node` from its file, push the `Link`, `write_node`,
`incremental()` reindex, re-`assemble` the detail, emit `vault_changed`. The
frontend resolves `{ from_id, to_id }` via `resolveEdge` and calls this with the
chosen relation + confidence.

Validation: `add_link_impl` runs `validate_node` on the mutated from-side node
(file-local rules — relation valid for the from-kind, no exact duplicate link in
the same file) and blocks on errors (`ApiError::Validation`), surfaced inline in
the popup. The cross-file inverse-edge case (the same fact stored in both
directions across two files) is an **index-time Problems-panel warning**, the
same as everywhere else in the app — not a write blocker — because a single-file
write cannot see the other file's links. An exact duplicate of an existing link
on the same from-node is a no-op (returns the current detail unchanged).

## Backend

Two new commands, exposed through bindings:

```
relations_for_pair(from: Kind, to: Kind) -> Vec<String>   // read-only
add_link(from_id, to_id, relation, confidence) -> NodeDetail   // mutating
```

`relations_for_pair` returns the wire names of every relation `r` where
`r.allowed(from, to)`. The popup calls it for the resolved (source, target) kind
pair. Single source of truth — the frontend never mirrors the rule table.
`add_link` is described under Persistence.

EditModal's existing `allowed_from` TS mirror is left as-is: it is file-local
and from-side only (it cannot know a target's kind until a slug is typed), so it
serves a different need and does not duplicate this command.

## Touched files

- `crates/chronos-core/src/model.rs` — `Relation::ALL` const; `Node::links_mut`
  accessor (the rules `allowed`/`allowed_from` already exist).
- `src-tauri/src/commands.rs`, `main.rs` — `relations_for_pair` + `add_link`
  commands + registration.
- `src/bindings.ts` — regenerated (`make bindings`).
- `src/api/hooks.ts` — `useRelationsForPair`, `useAddLink`.
- `src/timeline/scene.ts` — draw the hover handle and rubber-band line; return
  the handle as a `HitRect` variant.
- `src/views/Timeline.tsx` — hover hit-test (new pointermove-without-press
  branch), the `connect` gesture branch in the pointer machine, popup state.
- `src/timeline/edge.ts` *(new)* — pure `resolveEdge` + the valid-relation
  helper consumers; unit-tested.
- `src/components/ConnectPopup.tsx` *(new)* — relation + confidence picker.

## Out of scope (v1)

- Tracks-mode connect (bands are not nodes).
- Note / sources in the popup (use EditModal).
- Editing or deleting an existing edge by dragging.

## Testing

- **Rust:** `relations_for_pair` returns the exact set for representative pairs
  (e.g. Document→Event = {supports, contradicts, responds_to, related_to};
  Document→Entity = {mentions, related_to}; Event→Entity = {involves,
  related_to}), and that every pair includes `related_to`.
- **TS unit (`edge.ts`):** `resolveEdge` table-driven across all kind pairs,
  asserting cross-kind canonical orientation and same-kind direction
  preservation.
- **Component (`ConnectPopup`):** renders only the relations passed in; confirm
  fires with the chosen relation + confidence; cancel fires nothing.
- **Manual:** drag event→entity in the india-politics vault, confirm `involves`
  written to the *event* file; drag event→event for `causes`, confirm direction
  matches the drag; attempt a drop that would duplicate an inverse edge, confirm
  inline error and no write.
