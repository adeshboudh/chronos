import type { NodeSummary } from "../bindings";
import type { Viewport } from "./types";
import { dayToX } from "./viewport";

export interface RoleBand {
  role: string;
  x0: number;
  x1: number;
  ongoing: boolean;
}

export interface TrackRow {
  id: string;        // entity slug
  title: string;
  lifeX0: number | null;
  lifeX1: number | null;
  ongoing: boolean;  // lifespan ongoing (no death_date)
  bands: RoleBand[]; // role periods derived from entity.roles
  sortBirth: number | null;
}

interface RawRoleMeta {
  role?: string;
  start_sort_key?: number | null;
  end_sort_key?: number | null;
  ongoing?: boolean;
}

/** Derive role bands (x positions) from an entity's `meta.roles`. */
export function entityRoleBands(
  meta: Record<string, unknown>,
  vp: Viewport,
  todayDay: number,
): RoleBand[] {
  const raw = (meta.roles as RawRoleMeta[] | undefined) ?? [];
  return raw.flatMap((r) => {
    if (r.start_sort_key == null) return [];
    const ongoing = !!r.ongoing || r.end_sort_key == null;
    const x0 = dayToX(r.start_sort_key, vp);
    const x1 = dayToX(ongoing ? todayDay : r.end_sort_key!, vp);
    return [{ role: r.role ?? "", x0, x1, ongoing }];
  });
}

/**
 * Build per-entity Gantt rows for the timeline Tracks view. Each row is an entity
 * with a lifespan (birth→death) and role bands derived from its own `roles` — no
 * separate Event nodes, no linking.
 */
export function buildTracks(
  entities: NodeSummary[],
  vp: Viewport,
  todayDay: number,
): TrackRow[] {
  const rows: TrackRow[] = [];
  for (const en of entities) {
    const meta = (en.meta ?? {}) as Record<string, unknown>;
    const birthKey = meta.birth_sort_key as number | null | undefined;
    const deathKey = meta.death_sort_key as number | null | undefined;
    const bands = entityRoleBands(meta, vp, todayDay);
    if (birthKey == null && bands.length === 0) continue;
    rows.push({
      id: en.id,
      title: en.title,
      lifeX0: birthKey != null ? dayToX(birthKey, vp) : null,
      lifeX1: birthKey != null ? dayToX(deathKey ?? todayDay, vp) : null,
      ongoing: birthKey != null && deathKey == null,
      bands,
      sortBirth: birthKey ?? null,
    });
  }
  rows.sort((a, b) => (a.sortBirth ?? Infinity) - (b.sortBirth ?? Infinity));
  return rows;
}
