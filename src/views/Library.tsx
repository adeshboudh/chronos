import { useState } from "react";
import { useListNodes } from "../api/hooks";
import { useUi } from "../stores/ui";

const ALL_KINDS = ["event", "document", "entity", "concept", "claim"];

export function Library() {
  const [kind, setKind] = useState<string | undefined>(undefined);
  const { data, isLoading, error } = useListNodes(kind);
  const select = useUi((s) => s.select);
  const selectedId = useUi((s) => s.selectedId);

  return (
    <div className="library">
      <div className="filter-bar">
        <button
          className={kind === undefined ? "active" : ""}
          onClick={() => setKind(undefined)}
        >
          all
        </button>
        {ALL_KINDS.map((k) => (
          <button
            key={k}
            className={kind === k ? "active" : ""}
            onClick={() => setKind(k)}
          >
            {k}
          </button>
        ))}
      </div>
      {isLoading && <p>Loading…</p>}
      {error && <p className="error">Failed to load nodes</p>}
      <ul>
        {data?.items.map((n) => (
          <li
            key={n.id}
            className={n.id === selectedId ? "selected" : ""}
            onClick={() => select(n.id)}
          >
            <span className={`kind-dot ${n.kind}`} />
            <span className="title">{n.title}</span>
            {n.date_raw && <span className="date">{n.date_raw}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
