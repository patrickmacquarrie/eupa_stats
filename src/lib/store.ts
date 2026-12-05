// Seasons live in the browser's IndexedDB. Event logs run to tens of thousands of rows,
// well past what localStorage holds.
import { del, get, set } from "idb-keyval";
import type { Draft } from "./recorder";
import { SEASON_SCHEMA, migrateSeason, type Season, type SeasonMeta } from "./season";

const INDEX = "seasons";

/** A storage failure in words an administrator can act on. */
export function storageMessage(e: unknown): string {
  const name = (e as any)?.name ?? "";
  if (name === "QuotaExceededError" || /quota/i.test(String((e as any)?.message))) return "This browser's storage for the app is full.";
  if (name === "InvalidStateError" || name === "SecurityError" || /indexeddb|not allowed|denied/i.test(String((e as any)?.message)))
    return "This browser isn't letting the app store data (a private window, or site data blocked in settings).";
  return `The browser refused to save (${(e as any)?.message ?? name ?? "unknown error"}).`;
}

/** Wraps a storage call so failures reach the screen as a plain message. */
async function guarded<T>(what: string, f: () => Promise<T>): Promise<T> {
  try { return await f(); } catch (e) { throw new Error(`${what}: ${storageMessage(e)}`); }
}
const key = (id: string) => `season:${id}`;

export async function listSeasons(): Promise<SeasonMeta[]> {
  return guarded("Couldn't read your seasons", async () => ((await get<SeasonMeta[]>(INDEX)) ?? []).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
}

export async function loadSeason(id: string): Promise<Season | undefined> {
  const raw = await guarded("Couldn't read this season", () => get<Season>(key(id)));
  return raw ? migrateSeason(raw) : undefined;
}

export async function saveSeason(s: Season): Promise<Season> {
  const next = { ...s, schemaVersion: SEASON_SCHEMA, updatedAt: new Date().toISOString() };
  return guarded("Not saved", async () => {
    await set(key(s.id), next);
    const idx = ((await get<SeasonMeta[]>(INDEX)) ?? []).filter((m) => m.id !== s.id);
    idx.push({ id: next.id, name: next.name, source: next.source, updatedAt: next.updatedAt });
    await set(INDEX, idx);
    return next;
  });
}

export async function deleteSeason(id: string) {
  await guarded("Couldn't delete the season", async () => {
    await del(key(id));
    await set(INDEX, ((await get<SeasonMeta[]>(INDEX)) ?? []).filter((m) => m.id !== id));
  });
}

export function downloadJson(filename: string, data: unknown) {
  saveFile(filename, new Blob([JSON.stringify(data)], { type: "application/json" }));
}

/**
 * iPads and iPhones: a plain download there often does nothing, above all in the app added to the
 * home screen, or lands somewhere nobody looks. The share sheet ("Save to Files", AirDrop, email)
 * works everywhere on them. An iPad says it's a Mac, so it's told apart by its touch screen.
 */
export const shareFirst = (userAgent: string, maxTouchPoints: number) =>
  /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);

/** Saves a file this device's way: the share sheet on an iPad or iPhone, a download elsewhere. */
export function saveFile(filename: string, blob: Blob) {
  const file = new File([blob], filename, { type: blob.type });
  if (shareFirst(navigator.userAgent, navigator.maxTouchPoints) && navigator.canShare?.({ files: [file] })) {
    // Called straight from the tap, as the share sheet requires. Cancelling it is fine; a refusal
    // falls back to a download.
    navigator.share({ files: [file], title: filename }).catch((e: Error) => { if (e.name !== "AbortError") downloadBlob(filename, blob); });
    return;
  }
  downloadBlob(filename, blob);
}

function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: filename, rel: "noopener" });
  a.style.display = "none";
  // In the page, as some browsers need, and the file kept long enough for a slow tablet to save it.
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// A game being recorded on this device, saved on every tap so a refresh or a dead tablet
// doesn't lose it; one live game per season per device. IndexedDB writes finish after the tap
// returns, so each save also goes to localStorage, which is written before the next line runs;
// on load, whichever copy is newer wins.
type Stored = { savedAt: number; draft: Draft | null };
const draftKey = (seasonId: string) => `draft:${seasonId}`;
function readLocal(seasonId: string): Stored | null {
  try { const v = localStorage.getItem(draftKey(seasonId)); return v ? JSON.parse(v) : null; } catch { return null; }
}
function writeLocal(seasonId: string, v: Stored): boolean {
  try { localStorage.setItem(draftKey(seasonId), JSON.stringify(v)); return true; } catch { return false; }
}
export async function loadDraft(seasonId: string): Promise<Draft | null> {
  const local = readLocal(seasonId);
  let idb: Stored | null = null;
  try { idb = (await get<Stored>(draftKey(seasonId))) ?? null; } catch { /* fall back to local */ }
  const best = [local, idb].filter((x): x is Stored => !!x && typeof x.savedAt === "number").sort((a, b) => b.savedAt - a.savedAt)[0];
  return best?.draft ?? null;
}
/** Where a draft save landed. Either copy is enough to resume; neither means the game isn't safe. */
export interface DraftSaved { local: boolean; db: boolean }

export async function saveDraft(d: Draft): Promise<DraftSaved> {
  const v: Stored = { savedAt: Date.now(), draft: d };
  const local = writeLocal(d.seasonId, v);
  let db = true;
  try { await set(draftKey(d.seasonId), v); } catch { db = false; }
  return { local, db };
}
export function clearDraft(seasonId: string) {
  const v: Stored = { savedAt: Date.now(), draft: null };
  writeLocal(seasonId, v);
  return set(draftKey(seasonId), v);
}

export function downloadText(filename: string, text: string, type = "text/csv") {
  saveFile(filename, new Blob([text], { type }));
}
