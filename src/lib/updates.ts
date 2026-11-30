// New versions, picked up without the error screen. The service worker swaps in a new version as
// soon as it's published, which can leave an open page asking for files that no longer exist.
// So: check for a new version now and then, and reload into it at a quiet moment (never mid-game:
// on Track Stats the reload waits until the device leaves it; a game in progress is saved anyway).
const RELOADED = "eupa:reloaded-for-update";
const recording = () => /\/record(?:$|[/?])/.test(location.hash);

export function watchForUpdates() {
  if (!("serviceWorker" in navigator)) return;
  const sw = navigator.serviceWorker;
  // The first install also "changes controller"; only a replacement means a new version.
  const hadController = !!sw.controller;
  let pending = false;
  const reloadWhenFree = () => { if (recording()) pending = true; else location.reload(); };
  sw.addEventListener("controllerchange", () => { if (hadController) reloadWhenFree(); });
  window.addEventListener("hashchange", () => { if (pending && !recording()) location.reload(); });
  // Look for a new version every 30 minutes while the app is open and visible.
  setInterval(() => {
    if (document.visibilityState === "visible") sw.getRegistration().then((r) => r?.update()).catch(() => {});
  }, 30 * 60_000);
  // A screen's code went missing (a new version replaced it): reload once into the new version.
  window.addEventListener("vite:preloadError", (e) => {
    if (sessionStorage.getItem(RELOADED)) return;
    e.preventDefault();
    sessionStorage.setItem(RELOADED, "1");
    location.reload();
  });
  setTimeout(() => sessionStorage.removeItem(RELOADED), 30_000);
}
