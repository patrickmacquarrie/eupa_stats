// Reading and writing a season online. See onlineShape.ts for how a season maps to documents.
import {
  arrayUnion, collection, deleteDoc, doc, getDoc, onSnapshot, runTransaction, serverTimestamp, setDoc, updateDoc, writeBatch,
} from "firebase/firestore";
import { binId, binProblems, fromBin, losesPlays, toBin, type BinDoc } from "./bin";
import type { Draft } from "./recorder";
import { deviceId, firebase } from "./firebase";
import { getLeague, leagueRef } from "./league";
import { recId, split, stable, withoutSalaries, type RecordingBody, type RecordingDoc } from "./onlineShape";
import type { Snapshot } from "./publicStats";
import { SEASON_SCHEMA, type SavedFlag, type Season } from "./season";

const seasonRef = (slug: string, sid: string) => doc(firebase().db, "leagues", slug, "seasons", sid);
/** The season without salaries, which stats entry reads (see withoutSalaries). */
const sharedRef = (slug: string, sid: string) => doc(firebase().db, "leagues", slug, "seasons", sid, "shared", "season");
const recsRef = (slug: string, sid: string) => collection(firebase().db, "leagues", slug, "seasons", sid, "recordings");
const recRef = (slug: string, sid: string, id: string) => doc(recsRef(slug, sid), id);
const binRef = (slug: string, sid: string, id: string) => doc(firebase().db, "leagues", slug, "seasons", sid, "bin", id);

export interface Remote {
  seasonDoc: Season | null;
  recs: Map<string, RecordingDoc>;
  /** False until both the season and its recordings have loaded (from the server or this device's copy). */
  ready: boolean;
}

/**
 * Live view of a season and its recordings. Works offline from this device's copy. With
 * `salaryFree` (stats entry), it reads the season's copy without salaries.
 */
export function watchSeason(slug: string, sid: string, onChange: (r: Remote) => void, onError: (e: Error) => void, salaryFree = false) {
  let seasonDoc: Season | null = null, recs = new Map<string, RecordingDoc>();
  let gotSeason = false, gotRecs = false;
  const emit = () => onChange({ seasonDoc, recs, ready: gotSeason && gotRecs });
  const useDoc = (d: Season | null) => { gotSeason = true; seasonDoc = d && salaryFree ? withoutSalaries(d) : d; emit(); };
  let a: () => void;
  if (!salaryFree) a = onSnapshot(seasonRef(slug, sid), (s) => useDoc(s.exists() ? (s.data() as Season) : null), onError);
  else {
    // A season whose copy no admin device has written yet is read whole, as the rules allow until
    // the copy exists (salaries are dropped here all the same). Once it exists, the copy is used.
    let whole: (() => void) | null = null;
    const stopWhole = () => { whole?.(); whole = null; };
    const stopShared = onSnapshot(sharedRef(slug, sid), (s) => {
      if (s.exists()) { stopWhole(); useDoc(s.data() as Season); return; }
      whole ??= onSnapshot(seasonRef(slug, sid), (f) => useDoc(f.exists() ? (f.data() as Season) : null), (e) => {
        // Refused once the copy appears: the copy's own update follows.
        stopWhole();
        if ((e as { code?: string }).code !== "permission-denied") onError(e);
      });
    }, onError);
    a = () => { stopShared(); stopWhole(); };
  }
  // Only the recordings that changed are read again: a tablet's send touches one of dozens.
  const b = onSnapshot(recsRef(slug, sid), (q) => {
    gotRecs = true;
    recs = new Map(recs);
    for (const c of q.docChanges()) {
      if (c.type === "removed") { recs.delete(c.doc.id); continue; }
      const x = c.doc.data() as RecordingDoc & { updatedAt?: unknown };
      delete x.updatedAt;
      recs.set(c.doc.id, x);
    }
    emit();
  }, onError);
  return () => { a(); b(); };
}

/** Writes in batches Firestore accepts (at most 500 operations each). */
async function inBatches(ops: ((b: ReturnType<typeof writeBatch>) => void)[]) {
  for (let i = 0; i < ops.length; i += 400) {
    const b = writeBatch(firebase().db);
    ops.slice(i, i + 400).forEach((op) => op(b));
    await b.commit();
  }
}

const bodyOf = (r: RecordingDoc | RecordingBody): RecordingBody =>
  ({ date: r.date, team: r.team, opp: r.opp, events: r.events ?? [], newPlayers: r.newPlayers ?? [], present: r.present ?? [], flags: r.flags ?? [] });

/**
 * Admin: saves a changed season, writing only the documents that changed. A tablet's first-time
 * subs move into the season's players here, so their recordings' lists are emptied.
 */
export async function saveSeasonOnline(slug: string, next: Season, remote: Remote) {
  const uid = await deviceId();
  const sid = next.id;
  const { seasonDoc, recs } = split({ ...next, schemaVersion: SEASON_SCHEMA });
  const ops: ((b: ReturnType<typeof writeBatch>) => void)[] = [];
  // The copy without salaries changes with it, in the same write.
  if (!remote.seasonDoc || stable(seasonDoc) !== stable(remote.seasonDoc)) {
    ops.push((b) => b.set(seasonRef(slug, sid), seasonDoc));
    ops.push((b) => b.set(sharedRef(slug, sid), withoutSalaries(seasonDoc)));
  }
  const now = Date.now();
  for (const [id, body] of recs) {
    const old = remote.recs.get(id);
    if (old && stable(bodyOf(old)) === stable(body)) continue;
    // A change that drops plays (an edit, a re-uploaded file) keeps the version it replaces in the bin.
    if (old && losesPlays(old.events, body.events)) ops.push((b) => b.set(binRef(slug, sid, binId(id, now)), toBin(old, "replaced", uid, now)));
    // Merged, so what only the tablet knows (its check-in list) stays.
    ops.push((b) => b.set(recRef(slug, sid, id), { uid: old?.uid ?? uid, status: old?.status ?? "finished", ...body, updatedAt: serverTimestamp() }, { merge: true }));
  }
  for (const [id, old] of remote.recs) {
    if (recs.has(id)) continue;
    // Deleted: into the bin with it, in the same write.
    if (old.events?.length) ops.push((b) => b.set(binRef(slug, sid, binId(id, now)), toBin(old, "deleted", uid, now)));
    ops.push((b) => b.delete(recRef(slug, sid, id)));
  }
  if (!ops.length) return;
  await inBatches(ops);
  // Keep the league's season list's name current.
  const league = await getLeague(slug);
  if (league && league.seasons.find((s) => s.id === sid)?.name !== next.name) {
    await updateDoc(leagueRef(slug), { seasons: [...league.seasons.filter((s) => s.id !== sid), { id: sid, name: next.name }] });
  }
}

/** Admin: puts a season that exists only in this browser online, in the league. */
export async function moveSeasonOnline(slug: string, season: Season) {
  if ((await getDoc(seasonRef(slug, season.id))).exists()) throw new Error("This season is already online in that league.");
  await saveSeasonOnline(slug, season, { seasonDoc: null, recs: new Map(), ready: true });
  await updateDoc(leagueRef(slug), { seasons: arrayUnion({ id: season.id, name: season.name }) });
}

/** Track Stats: the recording as it stands, written while recording and again at Finish. */
export async function pushRecording(slug: string, sid: string, d: Draft, status: RecordingDoc["status"], extra?: { present?: string[]; flags?: SavedFlag[] }) {
  const uid = await deviceId();
  await setDoc(recRef(slug, sid, recId(d.date, d.team, d.opp)), {
    uid, status, date: d.date, team: d.team, opp: d.opp, events: d.events, newPlayers: d.newPlayers, checkIn: d.present, subs: d.subs,
    ...(extra ?? {}), updatedAt: serverTimestamp(),
  }, { merge: true });
}

/** Admin: marks a recording finished when its tablet was closed without pressing Finish. */
export async function markFinished(slug: string, sid: string, d: Pick<Draft, "date" | "team" | "opp">) {
  await updateDoc(recRef(slug, sid, recId(d.date, d.team, d.opp)), { status: "finished", updatedAt: serverTimestamp() });
}

/** Track Stats: removes this device's empty recording (its game moved to other teams or a date before the first play). */
export async function deleteRecording(slug: string, sid: string, d: Pick<Draft, "date" | "team" | "opp">) {
  await deleteDoc(recRef(slug, sid, recId(d.date, d.team, d.opp)));
}

/**
 * Track Stats: Discard. The recording goes into the bin, as this tablet has it, in the same write
 * that removes it, so an admin can restore it. Works offline: both wait to be sent together.
 */
export async function discardRecording(slug: string, sid: string, d: Draft) {
  const uid = await deviceId(), now = Date.now(), id = recId(d.date, d.team, d.opp);
  const b = writeBatch(firebase().db);
  if (d.events.length) {
    const rec: RecordingDoc = { uid, status: "live", date: d.date, team: d.team, opp: d.opp, events: d.events, newPlayers: d.newPlayers, present: [], flags: [], checkIn: d.present, subs: d.subs };
    b.set(binRef(slug, sid, binId(id, now)), toBin(rec, "discarded", uid, now));
  }
  b.delete(recRef(slug, sid, id));
  await b.commit();
}

/** Admin: the season's deleted recordings, newest first, live. Damaged copies are left out. */
export function watchBin(slug: string, sid: string, onBin: (items: (BinDoc & { id: string })[]) => void, onError: (e: Error) => void) {
  return onSnapshot(collection(firebase().db, "leagues", slug, "seasons", sid, "bin"), (q) => {
    onBin(q.docs.map((d) => ({ ...(d.data() as BinDoc), id: d.id })).filter((x) => !binProblems(x).length).sort((a, b) => b.binnedAtMs - a.binnedAtMs));
  }, onError);
}

/**
 * Admin: puts a deleted recording back. A recording now in its place goes into the bin first, so
 * restoring never loses anything either.
 */
export async function restoreFromBin(slug: string, sid: string, item: BinDoc & { id: string }, current: RecordingDoc | null) {
  const uid = await deviceId(), now = Date.now();
  const b = writeBatch(firebase().db);
  if (current?.events?.length) b.set(binRef(slug, sid, binId(item.recId, now)), toBin(current, "replaced", uid, now));
  b.set(recRef(slug, sid, item.recId), { ...fromBin(item), updatedAt: serverTimestamp() });
  b.delete(binRef(slug, sid, item.id));
  await b.commit();
}

/** Admin: removes a deleted recording for good. */
export const deleteFromBin = (slug: string, sid: string, id: string) => deleteDoc(binRef(slug, sid, id));

/** Whether this device's writes to a recording have reached the server: true synced, false waiting. */
export function watchSynced(slug: string, sid: string, d: Pick<Draft, "date" | "team" | "opp">, onSynced: (synced: boolean) => void) {
  return onSnapshot(recRef(slug, sid, recId(d.date, d.team, d.opp)), { includeMetadataChanges: true },
    (s) => onSynced(s.exists() && !s.metadata.hasPendingWrites), () => onSynced(false));
}

/**
 * Admin: makes sure stats entry's copy of the season (without salaries) matches the season. Seasons
 * saved before the copy existed get it the first time an admin opens them; after that, every save
 * writes both. A transaction, so it only writes when the server's copy really differs.
 */
export async function ensureShared(slug: string, sid: string, seasonDoc: Season, last: { current: string | null }) {
  const want = withoutSalaries(seasonDoc), key = stable(want);
  if (key === last.current) return;
  await runTransaction(firebase().db, async (t) => {
    const now = await t.get(sharedRef(slug, sid));
    if (!now.exists() || stable(now.data()) !== key) t.set(sharedRef(slug, sid), want);
  });
  last.current = key;
}

const publicRef = (slug: string, sid: string) => doc(firebase().db, "leagues", slug, "public", sid);

/**
 * Admin or tablet: the public page's snapshot, written only when its numbers change. A transaction,
 * because it needs the server: a device without a signal fails here instead of queueing a snapshot
 * that would overwrite newer numbers when it reconnects.
 */
export async function publishSnapshot(slug: string, sid: string, snapshot: Snapshot, last: { current: string | null }) {
  const key = stable({ ...snapshot, generatedAt: null });
  if (key === last.current) return;
  await runTransaction(firebase().db, async (t) => {
    const now = await t.get(publicRef(slug, sid));
    if (now.exists() && stable({ ...now.data(), generatedAt: null }) === key) return;
    t.set(publicRef(slug, sid), snapshot);
  });
  last.current = key;
}

/** The public page: the published snapshot, live. */
export function watchPublic(slug: string, sid: string, onSnap: (s: Snapshot | null) => void, onError: (e: Error) => void) {
  return onSnapshot(publicRef(slug, sid), (d) => onSnap(d.exists() ? (d.data() as Snapshot) : null), onError);
}
