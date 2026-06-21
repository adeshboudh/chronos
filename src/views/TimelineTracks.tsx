import { useUi } from "../stores/ui";
import { NodeGlyph } from "../components/NodeGlyph";
import type { TrackRow } from "../timeline/tracks";

const ROW_H = 34;
const TOP_GAP = 16;     // below the axis before first row
const BOTTOM_GAP = 28;  // above the pan hint
const BAND_H = 16;
const LIFE_H = 4;
const LABEL_MAX = 150;

export function TimelineTracks({
  rows,
  axisY,
  width,
  height,
}: {
  rows: TrackRow[];
  axisY: number;
  width: number;
  height: number;
}) {
  const select = useUi((s) => s.select);
  const selectedId = useUi((s) => s.selectedId);

  const containerTop = axisY + TOP_GAP;
  const containerH = Math.max(height - containerTop - BOTTOM_GAP, 0);

  return (
    <div
      className="tracks-scroll"
      style={{
        position: "absolute",
        left: 0,
        top: containerTop,
        width,
        height: containerH,
        overflowY: "auto",
        overflowX: "hidden",
        pointerEvents: "auto",
        userSelect: "none",
        zIndex: 6,
      }}
    >
      {rows.length === 0 && (
        <div style={{ padding: 24, color: "var(--ink-3)", fontSize: 13, fontStyle: "italic" }}>
          No entities with a lifespan or roles in view.
        </div>
      )}

      {rows.map((row) => {
        const rowSelected = row.id === selectedId;
        return (
          <div
            key={row.id}
            style={{
              position: "relative",
              height: ROW_H,
              borderBottom: "1px solid var(--line)",
              background: rowSelected ? "var(--surface-2)" : "transparent",
            }}
          >
            {/* Pannable layer: lifespan + role bands (labels stay pinned). */}
            <div className="track-shift" style={{ position: "absolute", inset: 0 }}>
            {/* Lifespan base bar */}
            {row.lifeX0 != null && row.lifeX1 != null && (
              <div
                style={{
                  position: "absolute",
                  left: Math.max(row.lifeX0, 0),
                  width: Math.max(Math.min(row.lifeX1, width) - Math.max(row.lifeX0, 0), 2),
                  top: (ROW_H - LIFE_H) / 2,
                  height: LIFE_H,
                  background: "var(--ink-3)",
                  opacity: 0.32,
                  borderRadius: 2,
                  borderRight: row.ongoing ? "2px dashed var(--ink-3)" : undefined,
                }}
              />
            )}

            {/* Role bands */}
            {row.bands.map((b, i) => {
              const naturalW = b.x1 - b.x0;
              if (b.x0 + Math.max(naturalW, 4) < 0 || b.x0 > width) return null;
              // Very short tenures (< 24px natural width) render as a vertical notch
              // marker so they stay visually distinct when zoomed out instead of
              // collapsing into adjacent bands.
              const isNotch = naturalW < 24;
              if (isNotch) {
                return (
                  <div
                    key={`band-${row.id}-${i}`}
                    data-chip="1"
                    title={`${b.role} (brief)`}
                    onClick={() => select(row.id)}
                    style={{
                      position: "absolute",
                      left: b.x0,
                      width: 3,
                      top: (ROW_H - BAND_H - 4) / 2,
                      height: BAND_H + 4,
                      background: "var(--accent)",
                      opacity: rowSelected ? 1 : 0.9,
                      borderRadius: 2,
                      cursor: "pointer",
                    }}
                  />
                );
              }
              return (
                <div
                  key={`band-${row.id}-${i}`}
                  data-chip="1"
                  title={b.role}
                  onClick={() => select(row.id)}
                  style={{
                    position: "absolute",
                    left: b.x0,
                    width: naturalW,
                    top: (ROW_H - BAND_H) / 2,
                    height: BAND_H,
                    background: "var(--accent)",
                    opacity: rowSelected ? 1 : 0.85,
                    borderRadius: 4,
                    borderRight: b.ongoing ? "2px dashed var(--accent-ink)" : undefined,
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    padding: "0 6px",
                    overflow: "hidden",
                    fontSize: 9,
                    fontWeight: 700,
                    color: "var(--accent-ink)",
                    whiteSpace: "nowrap",
                    boxSizing: "border-box",
                  }}
                >
                  {naturalW > 44 ? b.role : null}
                </div>
              );
            })}
            </div>

            {/* Floating left-pinned label pill */}
            <div
              data-chip="1"
              onClick={() => select(row.id)}
              style={{
                position: "absolute",
                left: 8,
                top: (ROW_H - 20) / 2,
                maxWidth: LABEL_MAX,
                height: 20,
                display: "flex",
                alignItems: "center",
                gap: 5,
                padding: "0 8px",
                background: "var(--surface)",
                border: `1px solid ${rowSelected ? "var(--c-entity)" : "var(--line)"}`,
                borderRadius: 6,
                fontSize: 11,
                fontWeight: 600,
                color: "var(--ink)",
                cursor: "pointer",
                opacity: 0.94,
                overflow: "hidden",
                whiteSpace: "nowrap",
                textOverflow: "ellipsis",
                pointerEvents: "auto",
              }}
            >
              <NodeGlyph kind="entity" size={8} />
              <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{row.title}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
