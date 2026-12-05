// Locking a device that hasn't been used for 3 hours, so a phone or tablet doesn't stay unlocked
// for whoever picks it up next. Any tap, key or scroll counts as use, so it never happens while
// someone is using the app. An admin can choose to stay logged in on their own device.
//
// It only locks when the device is online: unlocking again needs a signal, and a tablet opened at
// a field with none must still be able to record. A recording made offline is sent first.
import { recentLeagues } from "./recentLeagues";

export const IDLE_MS = 3 * 60 * 60 * 1000;
const LAST_USE = "eupa:last-use";
const UNLOCKED = "eupa:unlocked";
const STAY = "eupa:stay-admin";

const list = (key: string): string[] => { try { return JSON.parse(localStorage.getItem(key) ?? "[]"); } catch { return []; } };
const save = (key: string, xs: string[]) => { try { localStorage.setItem(key, JSON.stringify([...new Set(xs)])); } catch { /* storage blocked: no auto-lock bookkeeping */ } };

/** After unlocking: which league, and whether an admin chose to stay logged in on this device. */
export function rememberUnlock(slug: string, role: string, stay: boolean) {
  save(UNLOCKED, [...list(UNLOCKED), slug]);
  save(STAY, role === "admin" && stay ? [...list(STAY), slug] : list(STAY).filter((s) => s !== slug));
}

/** After locking. */
export function forgetUnlock(slug: string) {
  save(UNLOCKED, list(UNLOCKED).filter((s) => s !== slug));
  save(STAY, list(STAY).filter((s) => s !== slug));
}

/** An admin who chose "Stay logged in" on this device. */
export const staysLoggedIn = (slug: string) => list(STAY).includes(slug);

/** Unused for long enough to lock. A device with no record yet starts its clock instead. */
export const idleTooLong = (lastUse: number | null, now: number) => lastUse !== null && now - lastUse >= IDLE_MS;

function lastUse() {
  const v = Number(localStorage.getItem(LAST_USE));
  return Number.isFinite(v) && v > 0 ? v : null;
}
function setLastUse(t: number) { try { localStorage.setItem(LAST_USE, String(t)); } catch { /* see save */ } }

/** Starts watching for use, and checks on opening, on coming back to the app, and every 5 minutes. */
export function startAutoLock() {
  let written = 0, running = false;
  const use = () => {
    const now = Date.now();
    if (now - written < 60_000) return;
    written = now;
    setLastUse(now);
  };
  const check = async () => {
    if (running || document.visibilityState !== "visible") return;
    const last = lastUse();
    if (last === null) { setLastUse(Date.now()); return; }
    if (!idleTooLong(last, Date.now()) || !navigator.onLine) return;
    const slugs = [...new Set([...list(UNLOCKED), ...recentLeagues().map((l) => l.slug)])];
    running = true;
    try {
      // Firebase loads only now, on a device that's been idle.
      const { lockIdle } = await import("./league");
      if (await lockIdle(slugs, new Set(list(STAY)))) {
        for (const s of slugs) if (!staysLoggedIn(s)) forgetUnlock(s);
        setLastUse(Date.now());
      }
    } catch { /* tried again at the next check */ } finally { running = false; }
  };
  for (const ev of ["pointerdown", "keydown", "wheel"]) addEventListener(ev, use, { capture: true, passive: true });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") void check(); });
  setInterval(() => void check(), 5 * 60_000);
  void check();
}
