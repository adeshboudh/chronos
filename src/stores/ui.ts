import { create } from "zustand";

export type View = "library" | "timeline";
export type EditingKind = "event" | "document" | "entity" | "concept" | "claim";
export type EditingState = { kind: EditingKind; editingId: string | null } | null;

/** Logical timeline viewport (SD-8.1). Width/height are measured by the component each frame. */
export interface ViewportState {
  centerDay: number; // days from epoch at screen center
  dpp: number;       // days per pixel
}

// Default: centered on year 2000 (day 10957), ~30 days/px (≈ 80 yr across a 1000 px canvas).
const DEFAULT_VIEWPORT: ViewportState = { centerDay: 10_957, dpp: 30 };

interface UiState {
  view: View;
  selectedId: string | null;
  editing: EditingState;
  viewport: ViewportState;
  theme: "light" | "dark";
  showProblems: boolean;
  search: string;

  setView: (v: View) => void;
  select: (id: string | null) => void;
  setViewport: (vp: ViewportState) => void;
  openCreate: (kind: EditingKind) => void;
  openEdit: (kind: EditingKind, id: string) => void;
  closeEditing: () => void;
  toggleTheme: () => void;
  toggleProblems: () => void;
  setSearch: (s: string) => void;
}

export const useUi = create<UiState>((set) => ({
  view: "library",
  selectedId: null,
  editing: null,
  viewport: DEFAULT_VIEWPORT,
  theme: "light",
  showProblems: false,
  search: "",

  setView: (view) => set({ view }),
  select: (id) => set({ selectedId: id, editing: null }),
  setViewport: (viewport) => set({ viewport }),
  openCreate: (kind) => set({ editing: { kind, editingId: null } }),
  openEdit: (kind, id) => set({ editing: { kind, editingId: id }, selectedId: id }),
  closeEditing: () => set({ editing: null }),
  toggleTheme: () => set((s) => ({ theme: s.theme === "light" ? "dark" : "light" })),
  toggleProblems: () => set((s) => ({ showProblems: !s.showProblems })),
  setSearch: (search) => set({ search }),
}));
