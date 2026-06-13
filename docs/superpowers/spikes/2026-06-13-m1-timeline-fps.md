# M1 Timeline Spike — FPS Gate (SD-8.3)

**Date:** 2026-06-13
**Vault:** 5,000 events (BCE→2026), `make gen-vault` seed 1, `/tmp/chronos-5k`
**Hardware:** <fill in: CPU / GPU / OS / display refresh rate>
**Build:** `make dev` (dev profile), Tauri webview

## Budgets (SD-8.3)
- Sustained pan ≥ 60 fps
- `query_timeline` round-trip < 30 ms
- `bucket + cluster + lane-pack` < 16 ms per frame's data

## Results

| Metric | Budget | century | decade | year |
| --- | --- | --- | --- | --- |
| Sustained pan fps | ≥ 60 | <x> | <x> | <x> |
| query_timeline round-trip | < 30 ms | <x> | <x> | <x> |
| buildRenderPlan / frame | < 16 ms | <x> | <x> | <x> |

## How to measure

```bash
CHRONOS_VAULT=/tmp/chronos-5k make dev
```

At each of three zoom levels:
- **Century-per-screen**: zoom out until ~4 centuries visible; drag-pan for ~5 seconds
- **Decade-per-screen**: zoom to ~40 years visible; drag-pan for ~5 seconds
- **Year-per-screen**: zoom to ~3-10 years visible; drag-pan for ~5 seconds

Record:
- **FPS**: from the dev overlay (top-right, shows `N fps`)
- **query_timeline round-trip**: from browser devtools Network panel (Tauri webview → right-click → Inspect → Network) — look for the IPC calls, record the round-trip time
- **buildRenderPlan / frame**: from browser console, look for `pipeline ms: N.NN marks: N` log lines

## Verdict

<PASS — frontend `raw` clustering meets all budgets; no Rust pivot needed. Proceed to Plan 3.>

— or —

<FAIL on <metric> at <zoom>. Per SD-2.1/SD-8.3 the next step is to move clustering to Rust behind
`mode="clustered"` (the `query_timeline` API already carries `mode`, so the contract is unchanged).
Scope that as a follow-up plan; the frontend pipeline stays as the render-only consumer.>

## Notes
<Observations: GC pauses, overlay DOM count at dense zoom, truncation hits (TimelineSlice.truncated), etc.>
