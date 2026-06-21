import { useCallback } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { commands } from "./client";
import { keys } from "./keys";
import type { Draft, NodeDetail, Filters, TimelineWindow, LocalGraph, FullGraph } from "./client";
import type { VaultInfo } from "../bindings";

// unwrap the tauri-specta Result envelope
async function unwrap<T>(
  p: Promise<{ status: "ok"; data: T } | { status: "error"; error: unknown }>,
): Promise<T> {
  const r = await p;
  if (r.status === "ok") return r.data;
  throw r.error;
}

export function useVaultInfo() {
  return useQuery<VaultInfo | null>({
    queryKey: ["vault-info"],
    queryFn: () => commands.getVaultInfo(),
    staleTime: Infinity,
  });
}

export function useOpenVault() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (path: string) => unwrap(commands.openVault(path)),
    onSuccess: (info: VaultInfo) => {
      qc.setQueryData(["vault-info"], info);
      qc.invalidateQueries();
    },
  });
}

// Default limit is high enough to return the whole vault in one page: callers
// (Library, Sidebar/StatusBar counts, EditModal link typeahead) all expect the
// full set, and the backend's 200 default was silently truncating them. Library
// virtualizes the render, so a large page is cheap.
export function useListNodes(kind?: string, limit = 100_000) {
  return useQuery({
    queryKey: keys.list(kind, `lim:${limit}`),
    queryFn: () => unwrap(commands.listNodes(kind ?? null, null, limit, null)),
  });
}

export function useNode(id: string | null) {
  return useQuery({
    queryKey: keys.node(id ?? ""),
    queryFn: () => unwrap(commands.getNode(id!)),
    enabled: !!id,
  });
}

export function useProblems() {
  return useQuery({
    queryKey: keys.problems(),
    queryFn: () => unwrap(commands.listProblems()),
  });
}

export function useUpsert() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { draft: Draft; dryRun: boolean }) =>
      unwrap(commands.upsertNode(vars.draft, vars.dryRun)),
    onSuccess: (detail: NodeDetail, vars) => {
      if (!vars.dryRun) {
        qc.setQueryData(keys.node(detail.id), detail);
        qc.invalidateQueries({ queryKey: ["list"] });
        qc.invalidateQueries({ queryKey: ["timeline"] });
        qc.invalidateQueries({ queryKey: ["fullGraph"] });
        qc.invalidateQueries({ queryKey: ["localGraph"] });
        qc.invalidateQueries({ queryKey: ["topConnected"] });
      }
    },
  });
}

export function useDelete() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => unwrap(commands.deleteNode(id)),
    onSuccess: (report) => {
      qc.removeQueries({ queryKey: keys.node(report.id) });
      qc.invalidateQueries({ queryKey: ["list"] });
      qc.invalidateQueries({ queryKey: ["timeline"] });
      qc.invalidateQueries({ queryKey: ["fullGraph"] });
      qc.invalidateQueries({ queryKey: ["localGraph"] });
      qc.invalidateQueries({ queryKey: ["topConnected"] });
    },
  });
}

export function useReindex() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(commands.reindex(false)),
    onSuccess: () => qc.invalidateQueries(),
  });
}

/**
 * Returns a callback that computes the full-vault date extent (min/max in days
 * from epoch) for framing the timeline (Fit). Nodes without a `sort_key` (undated)
 * are ignored; returns null when no dated node exists. Fetches all summaries with
 * a large limit — cheap enough for a rare button click.
 */
export function useTimelineExtent() {
  return useCallback(async (): Promise<{ min: number; max: number } | null> => {
    const page = await unwrap(commands.listNodes(null, null, 1_000_000, 0));
    let min = Infinity;
    let max = -Infinity;
    for (const n of page.items) {
      if (n.sort_key == null) continue;
      min = Math.min(min, n.sort_key);
      max = Math.max(max, n.sort_key_end ?? n.sort_key);
    }
    return Number.isFinite(min) ? { min, max } : null;
  }, []);
}

export function useTimeline(window: TimelineWindow, filters?: Filters, enabled = true) {
  return useQuery({
    queryKey: keys.timeline(window, filters ? JSON.stringify(filters) : ""),
    queryFn: () => unwrap(commands.queryTimeline(window, filters ?? null, "raw")),
    enabled,
    // keepPreviousData (v5): show the last slice while the next window loads → no flicker on pan.
    placeholderData: (prev) => prev,
  });
}

export function useLocalGraph(id: string | null, depth: number) {
  return useQuery({
    queryKey: ["localGraph", id, depth],
    queryFn: () => unwrap(commands.localGraph(id!, depth)),
    enabled: !!id,
  });
}

export function useTopConnected(limit = 10) {
  return useQuery({
    queryKey: ["topConnected", limit],
    queryFn: () => unwrap(commands.topConnected(limit)),
  });
}

export function useFullGraph() {
  return useQuery<FullGraph>({
    queryKey: ["fullGraph"],
    queryFn: () => unwrap(commands.fullGraph()),
  });
}
