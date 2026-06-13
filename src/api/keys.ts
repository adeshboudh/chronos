export const keys = {
  list: (kind?: string, filtersHash = "") => ["list", kind ?? "all", filtersHash] as const,
  node: (id: string) => ["node", id] as const,
  problems: () => ["problems"] as const,
};
