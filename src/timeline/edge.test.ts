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
