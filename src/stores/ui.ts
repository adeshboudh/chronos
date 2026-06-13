import { create } from "zustand";

export type View = "library" | "timeline";
export type DraftMode = { kind: "event" | "document"; editingId: string | null } | null;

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
  draft: DraftMode;
  viewport: ViewportState;
  setView: (v: View) => void;
  select: (id: string | null) => void;
  setViewport: (vp: ViewportState) => void;
  openCreate: (kind: "event" | "document") => void;
  openEdit: (kind: "event" | "document", id: string) => void;
  closeDraft: () => void;
}

export const useUi = create<UiState>((set) => ({
  view: "library",
  selectedId: null,
  draft: null,
  viewport: DEFAULT_VIEWPORT,
  setView: (view) => set({ view }),
  select: (id) => set({ selectedId: id, draft: null }),
  setViewport: (viewport) => set({ viewport }),
  openCreate: (kind) => set({ draft: { kind, editingId: null } }),
  openEdit: (kind, id) => set({ draft: { kind, editingId: id }, selectedId: id }),
  closeDraft: () => set({ draft: null }),
}));
