import "./styles/tokens.css";
import React from "react";
import ReactDOM from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { events } from "./api/client";
import { keys } from "./api/keys";
import App from "./App";

const qc = new QueryClient();

// SD-7.4: vault_changed → targeted TanStack invalidations
events.vaultChanged.listen((e) => {
  for (const id of [...e.payload.changed, ...e.payload.removed]) {
    qc.invalidateQueries({ queryKey: keys.node(id) });
  }
  qc.invalidateQueries({ queryKey: ["list"] });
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
