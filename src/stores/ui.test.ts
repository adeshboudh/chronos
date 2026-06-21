import { describe, it, expect, beforeEach } from "vitest";
import { useUi } from "./ui";

// Reset store between tests
beforeEach(() => {
  useUi.setState({
    theme: "light",
    showProblems: false,
    search: "",
    editing: null,
  });
});

describe("theme", () => {
  it("toggles from light to dark", () => {
    useUi.getState().toggleTheme();
    expect(useUi.getState().theme).toBe("dark");
  });

  it("toggles back to light", () => {
    useUi.setState({ theme: "dark" });
    useUi.getState().toggleTheme();
    expect(useUi.getState().theme).toBe("light");
  });
});

describe("problems panel", () => {
  it("toggles showProblems", () => {
    useUi.getState().toggleProblems();
    expect(useUi.getState().showProblems).toBe(true);
    useUi.getState().toggleProblems();
    expect(useUi.getState().showProblems).toBe(false);
  });
});

describe("editing", () => {
  it("openCreate sets editing for all 5 kinds", () => {
    for (const kind of ["event", "document", "entity", "concept", "claim"] as const) {
      useUi.getState().openCreate(kind);
      expect(useUi.getState().editing).toEqual({ kind, editingId: null });
    }
  });

  it("openEdit sets kind and id", () => {
    useUi.getState().openEdit("concept", "containment");
    expect(useUi.getState().editing).toEqual({ kind: "concept", editingId: "containment" });
  });

  it("closeEditing clears editing", () => {
    useUi.getState().openCreate("event");
    useUi.getState().closeEditing();
    expect(useUi.getState().editing).toBeNull();
  });
});

describe("search", () => {
  it("setSearch updates search", () => {
    useUi.getState().setSearch("cuban");
    expect(useUi.getState().search).toBe("cuban");
  });
});

describe("graph", () => {
  it("setGraphDepth updates graphDepth", () => {
    useUi.getState().setGraphDepth(3);
    expect(useUi.getState().graphDepth).toBe(3);
  });
});
