import { create } from "zustand";

export type View = "library";
export type DraftMode = { kind: "event" | "document"; editingId: string | null } | null;

interface UiState {
  view: View;
  selectedId: string | null;
  draft: DraftMode;
  select: (id: string | null) => void;
  openCreate: (kind: "event" | "document") => void;
  openEdit: (kind: "event" | "document", id: string) => void;
  closeDraft: () => void;
}

export const useUi = create<UiState>((set) => ({
  view: "library",
  selectedId: null,
  draft: null,
  select: (id) => set({ selectedId: id, draft: null }),
  openCreate: (kind) => set({ draft: { kind, editingId: null } }),
  openEdit: (kind, id) => set({ draft: { kind, editingId: id }, selectedId: id }),
  closeDraft: () => set({ draft: null }),
}));
