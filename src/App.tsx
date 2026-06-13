import { Library } from "./views/Library";
import { Timeline } from "./views/Timeline";
import { Detail } from "./views/Detail";
import { useReindex } from "./api/hooks";
import { useUi } from "./stores/ui";

export default function App() {
  const reindex = useReindex();
  const view = useUi((s) => s.view);
  const setView = useUi((s) => s.setView);

  return (
    <div className="app">
      <header className="toolbar">
        <strong>Chronos</strong>
        <button className={view === "library" ? "active" : ""} onClick={() => setView("library")}>
          Library
        </button>
        <button className={view === "timeline" ? "active" : ""} onClick={() => setView("timeline")}>
          Timeline
        </button>
        <button onClick={() => reindex.mutate()} disabled={reindex.isPending}>
          {reindex.isPending ? "Reindexing…" : "Reindex"}
        </button>
      </header>
      <div className="workspace">
        <main className="main-surface">
          {view === "timeline" ? <Timeline /> : <Library />}
        </main>
        <aside className="detail-panel">
          <Detail />
        </aside>
      </div>
    </div>
  );
}
