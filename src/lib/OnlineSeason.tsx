// A season kept online: the same screens as a season kept in this browser, reading and writing
// Firestore. Loaded only for online seasons, so Firebase stays out of the local app.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { deviceId } from "./firebase";
import { getLeague, watchRole, type Role } from "./league";
import {
  deleteFromBin, deleteRecording, discardRecording, ensureShared, markFinished, publishSnapshot, pushRecording, restoreFromBin, saveSeasonOnline, watchBin, watchSeason,
  watchSynced, type Remote,
} from "./onlineSeason";
import { seasonSnapshot } from "./publicStats";
import { historyFromSeason } from "./history";
import { publishHistory } from "./onlineHistory";
import { assemble, recKey } from "./onlineShape";
import { rememberLeague } from "./recentLeagues";
import { todayIso } from "./format";
import { SeasonView, useSeason, type OnlineCtx } from "./SeasonContext";
import { weekOfDate, type Season } from "./season";
import { Loading } from "../components/Loading";

const message = (e: unknown) => {
  const code = (e as { code?: string }).code;
  return code === "permission-denied" ? "This device isn't unlocked for that. Enter the league's admin password on the league page." : (e as Error).message;
};

export default function OnlineSeasonProvider({ slug, sid, children }: { slug: string; sid: string; children: ReactNode }) {
  const [remote, setRemote] = useState<Remote | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // undefined until this device's access is known: it decides which copy of the season to read.
  const [role, setRole] = useState<Role | null | undefined>(undefined);
  const [uid, setUid] = useState("");
  const [saveError, setSaveError] = useState<string | null>(null);

  const remoteRef = useRef(remote);
  remoteRef.current = remote;
  // While this device records a game, updates (its own sends, mostly) wait: rebuilding the whole
  // season on each one would compete with the stat-taker's taps, and recording doesn't use it.
  const held = useRef(false), heldRemote = useRef<Remote | null>(null);
  // Stats entry reads the season without salaries; Full stats and admins read it whole; a locked
  // device reads nothing (it gets the public page instead).
  const reads = role === "stat" ? "shared" : role === "view" || role === "admin" ? "whole" : null;
  useEffect(() => {
    if (!reads) return;
    setRemote(null); setLoadError(null);
    return watchSeason(slug, sid, (r) => {
      if (held.current && remoteRef.current?.ready) heldRemote.current = r; else setRemote(r);
    }, (e) => setLoadError(message(e)), reads === "shared");
  }, [slug, sid, reads]);
  const holdUpdates = useCallback((on: boolean) => {
    held.current = on;
    if (!on && heldRemote.current) { setRemote(heldRemote.current); heldRemote.current = null; }
  }, []);
  useEffect(() => watchRole(slug, setRole), [slug]);
  useEffect(() => { deviceId().then(setUid).catch(() => {}); }, []);
  useEffect(() => { getLeague(slug).then((l) => l && rememberLeague(slug, l.name)).catch(() => {}); }, [slug]);

  const season = useMemo<Season | null>(() => (remote?.seasonDoc ? assemble(remote.seasonDoc, [...remote.recs.values()]) : null), [remote]);

  // Firestore shows a write at once (even offline) and sends it when it can; a refusal arrives later.
  const persist = useCallback(async (next: Season) => {
    if (role !== "admin") { setSaveError("This device isn't unlocked for changes. Enter the league's admin password on the league page."); return; }
    setSaveError(null);
    saveSeasonOnline(slug, next, remoteRef.current!).catch((e) => setSaveError(message(e)));
  }, [slug, role]);

  const online = useMemo<OnlineCtx>(() => {
    const live = new Set<string>(), owners = new Map<string, string>(), unfinished: OnlineCtx["unfinished"] = [];
    const today = todayIso();
    for (const r of remote?.recs.values() ?? []) {
      owners.set(recKey(r.date, r.team, r.opp), r.uid);
      const week = season ? weekOfDate(season.input.schedule, r.date) : null;
      if (r.status !== "live") continue;
      // Still "live" a day later means the tablet was closed without Finish.
      if (r.date < today) unfinished.push({ date: r.date, team: r.team, opp: r.opp });
      else if (week !== null) live.add(`${week}|${r.team}|${r.opp}`);
    }
    unfinished.sort((a, b) => recKey(a.date, a.team, a.opp).localeCompare(recKey(b.date, b.team, b.opp)));
    return {
      slug, role: role ?? null, uid, live, owners, unfinished,
      markFinished: (d) => markFinished(slug, sid, d),
      pushRecording: (d, status, finish) => pushRecording(slug, sid, d, status, finish),
      deleteRecording: (d) => deleteRecording(slug, sid, d),
      discardRecording: (d) => discardRecording(slug, sid, d),
      watchBin: (cb, err) => watchBin(slug, sid, cb, err),
      restoreFromBin: (item) => restoreFromBin(slug, sid, item, remote?.recs.get(item.recId) ?? null),
      deleteFromBin: (id) => deleteFromBin(slug, sid, id),
      watchSynced: (d, cb) => watchSynced(slug, sid, d, cb),
      holdUpdates,
    };
  }, [remote, season, slug, sid, role, uid, holdUpdates]);

  // A tablet keeps the public page current once its own game is finished, so the page catches up
  // after game night even if no admin opens the app. Mid-game, it leaves that to the admin.
  const ownLive = [...(remote?.recs.values() ?? [])].some((r) => r.uid === uid && r.status === "live");

  // A device that isn't unlocked sees what everyone sees: the season's public page.
  if (role === null) return <Navigate to={`/l/${slug}/p/${sid}`} replace />;
  if (loadError) return <p className="pad">{loadError} <a href={`#/l/${slug}`}>Back to the league</a></p>;
  if (role === undefined || !remote?.ready) return <Loading pad label="Loading season…" />;
  if (!season) return <p className="pad">This league has no season “{sid}”. <a href={`#/l/${slug}`}>Back to the league</a></p>;
  return (
    <SeasonView season={season} persist={persist} saveError={saveError} base={`/l/${slug}/s/${sid}`} draftKey={`l:${slug}:${sid}`}
      canAdmin={role === "admin"} canRecord={role === "admin" || role === "stat"} canSeeAll={role === "admin" || role === "view"} online={online}>
      {(role === "admin" || (role === "stat" && !ownLive)) && <PublishSnapshot slug={slug} sid={sid} />}
      {role === "admin" && <PublishHistory slug={slug} sid={sid} />}
      {role === "admin" && remote.seasonDoc && <EnsureShared slug={slug} sid={sid} seasonDoc={remote.seasonDoc} />}
      {children}
    </SeasonView>
  );
}

/**
 * While an admin or a tablet has the season open, it keeps the public page current: a few seconds
 * after the numbers change (an edit, or a recording arriving), it rebuilds the snapshot and writes
 * it if it differs from what's published. Every device builds the same snapshot from the same
 * documents, so it doesn't matter which one writes it.
 */
function PublishSnapshot({ slug, sid }: { slug: string; sid: string }) {
  const { season, input, result, provisional } = useSeason();
  const last = useRef<string | null>(null);
  useEffect(() => {
    const t = setTimeout(() => {
      publishSnapshot(slug, sid, seasonSnapshot(season.name, input, result, season.publicStats, provisional), last).catch(() => { last.current = null; });
    }, 3000);
    return () => clearTimeout(t);
  }, [slug, sid, season, input, result, provisional]);
  return null;
}

/** Admin: keeps stats entry's copy of the season (without salaries) in step with it. */
function EnsureShared({ slug, sid, seasonDoc }: { slug: string; sid: string; seasonDoc: Season }) {
  const last = useRef<string | null>(null);
  useEffect(() => {
    const t = setTimeout(() => { ensureShared(slug, sid, seasonDoc, last).catch(() => { last.current = null; }); }, 1500);
    return () => clearTimeout(t);
  }, [slug, sid, seasonDoc]);
  return null;
}

/**
 * While an admin has the season open, its record in the league's history follows it, the same way
 * the public page does (history is admins only, so a tablet never writes it).
 */
function PublishHistory({ slug, sid }: { slug: string; sid: string }) {
  const { season, input, result } = useSeason();
  const last = useRef<string | null>(null);
  useEffect(() => {
    const t = setTimeout(() => {
      publishHistory(slug, historyFromSeason(sid, season.name, input, result), last).catch(() => { last.current = null; });
    }, 4000);
    return () => clearTimeout(t);
  }, [slug, sid, season.name, input, result]);
  return null;
}
