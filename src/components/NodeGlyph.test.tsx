import { render } from "@testing-library/react";
import { NodeGlyph } from "./NodeGlyph";
import { describe, it, expect } from "vitest";

describe("NodeGlyph", () => {
  it("renders a span for event kind", () => {
    const { container } = render(<NodeGlyph kind="event" />);
    const el = container.querySelector("span");
    expect(el).not.toBeNull();
    expect(el!.getAttribute("data-kind")).toBe("event");
  });

  it("renders a span for every kind without throwing", () => {
    for (const kind of ["event", "document", "entity", "concept", "claim"]) {
      expect(() => render(<NodeGlyph kind={kind} />)).not.toThrow();
    }
  });

  it("applies custom size", () => {
    const { container } = render(<NodeGlyph kind="event" size={20} />);
    const el = container.querySelector("span") as HTMLElement;
    expect(el.style.width).toBe("20px");
  });

  it("unknown kind renders without throwing", () => {
    expect(() => render(<NodeGlyph kind="unknown" />)).not.toThrow();
  });
});
