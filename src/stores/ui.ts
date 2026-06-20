import { create } from "zustand";
import { persist } from "zustand/middleware";

export type View = "library" | "timeline";
export type TimelineMode = "stream" | "tracks";
export type EditingKind = "event" | "document" | "entity" | "concept" | "claim";
export type EditingState = { kind: EditingKind; editingId: string | null; entityType?: string } | null;

/** Logical timeline viewport (SD-8.1). Width/height are measured by the component each frame. */
export interface ViewportState {
  centerDay: number; // days from epoch at screen center
  dpp: number;       // days per pixel
}

// Default: centered on year 2000 (day 10957), ~30 days/px (≈ 80 yr across a 1000 px canvas).
const DEFAULT_VIEWPORT: ViewportState = { centerDay: 10_957, dpp: 30 };

interface UiState {
  view: View;
  timelineMode: TimelineMode;
  selectedId: string | null;
  editing: EditingState;
  viewport: ViewportState;
  timelineWidth: number; // last canvas width measured by Timeline (for Fit framing)
  theme: "light" | "dark";
  showProblems: boolean;
  search: string;
  // App shell
  sidebarCollapsed: boolean;
  detailWidth: number;
  libraryKind: EditingKind | null; // kind filter driven by the sidebar nav

  setView: (v: View) => void;
  setTimelineMode: (m: TimelineMode) => void;
  select: (id: string | null) => void;
  setViewport: (vp: ViewportState) => void;
  setTimelineWidth: (w: number) => void;
  openCreate: (kind: EditingKind, entityType?: string) => void;
  openEdit: (kind: EditingKind, id: string) => void;
  closeEditing: () => void;
  toggleTheme: () => void;
  toggleProblems: () => void;
  setSearch: (s: string) => void;
  toggleSidebar: () => void;
  setDetailWidth: (w: number) => void;
  setLibraryKind: (k: EditingKind | null) => void;
  chipLaneOverrides: Record<string, number>;
  setChipLaneOverride: (id: string, lane: number) => void;

  showRolesPanel: boolean;
  toggleRolesPanel: () => void;
}

export const useUi = create<UiState>()(persist((set) => ({
  view: "library",
  timelineMode: "stream",
  selectedId: null,
  editing: null,
  viewport: DEFAULT_VIEWPORT,
  timelineWidth: 1000,
  theme: "light",
  showProblems: false,
  search: "",
  sidebarCollapsed: false,
  detailWidth: 384,
  libraryKind: null,
  chipLaneOverrides: {},
  showRolesPanel: false,

  setView: (view) => set({ view }),
  setTimelineMode: (timelineMode) => set({ timelineMode }),
  select: (id) => set({ selectedId: id, editing: null }),
  setViewport: (viewport) => set({ viewport }),
  setTimelineWidth: (timelineWidth) => set({ timelineWidth }),
  openCreate: (kind, entityType) => set({ editing: { kind, editingId: null, entityType } }),
  openEdit: (kind, id) => set({ editing: { kind, editingId: id }, selectedId: id }),
  closeEditing: () => set({ editing: null }),
  toggleTheme: () => set((s) => ({ theme: s.theme === "light" ? "dark" : "light" })),
  toggleProblems: () => set((s) => ({ showProblems: !s.showProblems })),
  setSearch: (search) => set({ search }),
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  setDetailWidth: (detailWidth) => set({ detailWidth: Math.max(280, Math.min(detailWidth, 640)) }),
  setLibraryKind: (libraryKind) => set({ libraryKind, view: "library" }),
  setChipLaneOverride: (id, lane) => set((s) => ({ chipLaneOverrides: { ...s.chipLaneOverrides, [id]: lane } })),
  toggleRolesPanel: () => set((s) => ({ showRolesPanel: !s.showRolesPanel })),
}), {
  name: "chronos-ui-layout",
  partialize: (s) => ({ chipLaneOverrides: s.chipLaneOverrides }),
}));
