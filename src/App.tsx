import { Library } from "./views/Library";
import { Detail } from "./views/Detail";
import { useReindex } from "./api/hooks";

export default function App() {
  const reindex = useReindex();

  return (
    <div className="app">
      <header className="toolbar">
        <strong>Chronos</strong>
        <span className="view-label">Library</span>
        <button
          onClick={() => reindex.mutate()}
          disabled={reindex.isPending}
        >
          {reindex.isPending ? "Reindexing…" : "Reindex"}
        </button>
      </header>
      <div className="workspace">
        <main className="main-surface">
          <Library />
        </main>
        <aside className="detail-panel">
          <Detail />
        </aside>
      </div>
    </div>
  );
}
