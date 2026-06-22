import "./styles/tokens.css";
import React from "react";
import ReactDOM from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { events } from "./api/client";
import { keys } from "./api/keys";
import App from "./App";

const qc = new QueryClient();

// SD-7.4: vault_changed → TanStack invalidations. Fires identically for
// app-driven edits and external ones (the file watcher, Phase 3) — payload
// shape and handling don't depend on `source`. A watcher-driven reindex can't
// cheaply name which ids changed, so this invalidates broadly rather than
// just the touched-id list (matching what the app's own mutation hooks
// already invalidate after a write).
events.vaultChanged.listen((e) => {
  for (const id of [...e.payload.changed, ...e.payload.removed]) {
    qc.invalidateQueries({ queryKey: keys.node(id) });
  }
  qc.invalidateQueries({ queryKey: ["list"] });
  qc.invalidateQueries({ queryKey: ["timeline"] });
  qc.invalidateQueries({ queryKey: ["fullGraph"] });
  qc.invalidateQueries({ queryKey: ["localGraph"] });
  qc.invalidateQueries({ queryKey: ["topConnected"] });
});
events.problemsUpdated.listen(() => {
  qc.invalidateQueries({ queryKey: keys.problems() });
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={qc}>
      <App />
    </QueryClientProvider>
  </React.StrictMode>,
);
