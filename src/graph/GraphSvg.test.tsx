import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { GraphSvg } from "./GraphSvg";
import type { GraphLayout } from "./layout";

const layout: GraphLayout = {
  minX: -190, minY: -190, width: 380, height: 380,
  nodes: [
    { id: "a", kind: "entity", title: "A", depth: 0, x: 0, y: 0, isFocus: true },
    { id: "b", kind: "event", title: "B", depth: 1, x: 120, y: 0, isFocus: false },
  ],
  edges: [{ from: "b", to: "a", relation: "involves", role: null, confidence: null, note: null }],
};

describe("GraphSvg", () => {
  it("renders one element per node", () => {
    render(<GraphSvg layout={layout} focusId="a" onSelect={() => {}} />);
    expect(document.querySelectorAll("[data-node-id]").length).toBe(2);
  });

  it("calls onSelect with the node id on click", () => {
    const onSelect = vi.fn();
    render(<GraphSvg layout={layout} focusId="a" onSelect={onSelect} />);
    (document.querySelector('[data-node-id="b"]') as SVGElement).dispatchEvent(
      new MouseEvent("click", { bubbles: true }),
    );
    expect(onSelect).toHaveBeenCalledWith("b");
  });
});
