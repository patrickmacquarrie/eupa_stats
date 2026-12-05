import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { Moved, onOldAddress } from "./pages/Moved";
import { watchForUpdates } from "./lib/updates";
import { startAutoLock } from "./lib/autoLock";
import "./styles.css";

// The old GitHub Pages address forwards to eupa-stats.web.app (after offering to export anything saved only there).
createRoot(document.getElementById("root")!).render(<StrictMode>{onOldAddress() ? <Moved app={<App />} /> : <App />}</StrictMode>);

// A device unused for 3 hours locks itself (src/lib/autoLock.ts).
startAutoLock();

// Offline use in the field: cache the app once it has loaded. Hosts that don't allow service
// workers (e.g. an embedded preview) simply refuse; the app works the same online.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => { navigator.serviceWorker.register("./sw.js").catch(() => {}); });
  watchForUpdates();
}
