import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { commands } from "./client";
import { keys } from "./keys";
import type { Draft, NodeDetail, Filters, TimelineWindow } from "./client";

// unwrap the tauri-specta Result envelope
async function unwrap<T>(
  p: Promise<{ status: "ok"; data: T } | { status: "error"; error: unknown }>,
): Promise<T> {
  const r = await p;
  if (r.status === "ok") return r.data;
  throw r.error;
}

export function useListNodes(kind?: string) {
  return useQuery({
    queryKey: keys.list(kind),
    queryFn: () => unwrap(commands.listNodes(kind ?? null, null, null, null)),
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

export function useTimeline(window: TimelineWindow, filters?: Filters, enabled = true) {
  return useQuery({
    queryKey: keys.timeline(window, filters ? JSON.stringify(filters) : ""),
    queryFn: () => unwrap(commands.queryTimeline(window, filters ?? null, "raw")),
    enabled,
    // keepPreviousData (v5): show the last slice while the next window loads → no flicker on pan.
    placeholderData: (prev) => prev,
  });
}
