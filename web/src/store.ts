import { create } from "zustand";
import type { Decision } from "./api/types";

interface UI {
  selectedId: string | null;
  filter: Decision | "all";
  selectedSpan: number | null;
  select: (id: string | null) => void;
  setFilter: (f: Decision | "all") => void;
  selectSpan: (i: number | null) => void;
}

export const useUI = create<UI>((set) => ({
  selectedId: null,
  filter: "all",
  selectedSpan: null,
  select: (selectedId) => set({ selectedId, selectedSpan: null }),
  setFilter: (filter) => set({ filter }),
  selectSpan: (selectedSpan) => set({ selectedSpan }),
}));
