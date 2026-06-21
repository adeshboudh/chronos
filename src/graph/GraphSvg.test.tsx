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

  it("renders a hollow dot at the source and a filled dot at the target", () => {
    const { container } = render(<GraphSvg layout={layout} focusId="a" onSelect={() => {}} />);
    const edgeColor = "var(--c-involves, var(--accent))";

    // source is node "b" at (120, 0): hollow — surface fill + stroke
    const sourceDot = container.querySelector('circle[cx="120"][cy="0"]');
    expect(sourceDot).not.toBeNull();
    expect(sourceDot?.getAttribute("fill")).toBe("var(--surface)");
    expect(sourceDot?.getAttribute("stroke")).toBe(edgeColor);

    // target is node "a" at (0, 0): filled with the relation color
    const targetDot = container.querySelector('circle[cx="0"][cy="0"]');
    expect(targetDot).not.toBeNull();
    expect(targetDot?.getAttribute("fill")).toBe(edgeColor);
  });

  it("resolves the relation color via the var(--c-<relation>, var(--accent)) convention", () => {
    const { container } = render(<GraphSvg layout={layout} focusId="a" onSelect={() => {}} />);
    const line = container.querySelector("line");
    expect(line?.getAttribute("stroke")).toBe("var(--c-involves, var(--accent))");
  });

  it("renders an edge label when the edge touches the focus node", () => {
    const { container } = render(<GraphSvg layout={layout} focusId="a" onSelect={() => {}} />);
    const labelText = Array.from(container.querySelectorAll("text")).find((t) => t.textContent === "involves");
    expect(labelText).not.toBeUndefined();
  });

  it("does not render an edge label when the edge does not touch focus and is not hovered", () => {
    const offFocusLayout: GraphLayout = {
      ...layout,
      nodes: [
        { id: "a", kind: "entity", title: "A", depth: 0, x: 0, y: 0, isFocus: false },
        { id: "b", kind: "event", title: "B", depth: 1, x: 120, y: 0, isFocus: false },
        { id: "c", kind: "entity", title: "C", depth: 0, x: 0, y: 120, isFocus: true },
      ],
      edges: [{ from: "b", to: "a", relation: "involves", role: null, confidence: null, note: null }],
    };
    const { container } = render(<GraphSvg layout={offFocusLayout} focusId="c" onSelect={() => {}} />);
    const labelText = Array.from(container.querySelectorAll("text")).find((t) => t.textContent === "involves");
    expect(labelText).toBeUndefined();
  });
});
