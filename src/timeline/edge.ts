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
