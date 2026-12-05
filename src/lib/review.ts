// What still needs an administrator before a week's numbers are final. A week with any open
// item is provisional: its salaries and stats can still change.
import type { EngineResult, LeagueInput } from "../../engine/types";
import { todayIso } from "./format";
import { nameKey } from "./names";
import { needsReconfirming } from "./official";
import { differenceLabel, recommend } from "./scoreDiff";
import type { Season } from "./season";
import { weekOfDate } from "./season";
import type { Game } from "./SeasonContext";

export type OpenKind = "dispute" | "official" | "flag" | "oneside" | "twonights" | "name" | "sub" | "quiet";
export interface OpenItem {
  week: number; kind: OpenKind; label: string;
  /** Route relative to the season. */
  to: string;
  /** For "quiet" items: the key the admin acknowledges it under. */
  quietKey?: string;
  /** For "oneside" items: the key an admin accepts the missing side under (no recording exists). */
  ackKey?: string;
  /** A score difference's recommended score, which the admin can approve in one click. */
  approve?: { a: string; b: string; scoreA: number; scoreB: number; conflicts: number };
}

const gameLink = (week: number, a: string, b: string) => {
  const [x, y] = [a, b].sort();
  return `games/${week}/${encodeURIComponent(x)}/${encodeURIComponent(y)}`;
};

/** Both tablets recorded the game and their final scores differ, with no official score set. */
export const isDisputed = (g: Game) =>
  !!(g.recA && g.recB && g.recA.eventCount && g.recB.eventCount && !g.recA.official && !g.recB.official &&
    (g.recA.finalScore !== g.recB.finalOppScore || g.recA.finalOppScore !== g.recB.finalScore));

/** The key an admin accepts a game's missing side under (kept with the acknowledged items). */
export const sideKey = (week: number, team: string, opp: string) => `side|${week}|${team}|${opp}`;

/** `input` is the alias-resolved input the engine ran on. */
export function openItems(season: Season, input: LeagueInput, result: EngineResult, games: Game[], today = todayIso()): OpenItem[] {
  const w = input.throughWeek;
  const out: OpenItem[] = [];
  // The same side recorded on two nights that fall in one week: only one of them counts, so the
  // other night's stats are left out. It means the later night isn't on the schedule yet.
  const nights = new Map<string, Set<string>>(), weekOn = new Map<string, number | null>();
  for (const e of input.events) {
    if (!weekOn.has(e.date)) weekOn.set(e.date, weekOfDate(input.schedule, e.date));
    const wk = weekOn.get(e.date)!;
    if (wk === null) continue;
    const k = `${wk}|${[e.statTeam, e.otherTeam].sort().join("|")}`;
    if (!nights.has(k)) nights.set(k, new Set());
    nights.get(k)!.add(e.date);
  }
  for (const [k, dates] of nights) {
    if (dates.size < 2) continue;
    const [wk, a, b] = k.split("|"), ds = [...dates].sort();
    out.push({ week: Number(wk), kind: "twonights", to: "admin/setup",
      label: `${a} v ${b}, week ${wk}: recorded on ${ds.join(" and ")}, and only one night counts. Add ${ds[ds.length - 1]} to the schedule in Setup` });
  }
  // A game with only one team's side, once its night is over: the other side's stats are missing
  // until an admin adds a box score (or accepts that none exists).
  const acked = new Set(season.acknowledgedQuiet ?? []);
  const nightOf = new Map(input.schedule.map((s) => [s.week, s.date]));
  for (const g of games) {
    if (g.week > w || (nightOf.get(g.week) ?? "") >= today) continue;
    const has = (r?: Game["recA"]) => !!r && r.eventCount > 0;
    if (has(g.recA) === has(g.recB)) continue;
    const [present, missing] = has(g.recA) ? [g.a, g.b] : [g.b, g.a];
    const key = sideKey(g.week, missing, present);
    if (acked.has(key)) continue;
    out.push({ week: g.week, kind: "oneside", ackKey: key, to: gameLink(g.week, g.a, g.b),
      label: `${present} v ${missing}, week ${g.week}: only ${present}'s side was recorded, so ${missing}'s players have no stats for it` });
  }
  for (const g of games) {
    if (g.week > w || !isDisputed(g)) continue;
    const r = recommend(input, g.week, g.a, g.b);
    out.push(r
      ? { week: g.week, kind: "dispute", label: differenceLabel(r), to: gameLink(g.week, g.a, g.b),
          approve: { a: r.first, b: r.second, scoreA: r.score[0], scoreB: r.score[1], conflicts: r.conflicts.length } }
      : { week: g.week, kind: "dispute", label: `${g.a} v ${g.b}, week ${g.week}: the tablets disagree on the score`, to: gameLink(g.week, g.a, g.b) });
  }
  // Checked against the stored input: aliases don't change a score, so a merge doesn't unsettle one.
  for (const o of season.input.officialScores ?? []) {
    if (o.week <= w && needsReconfirming(season.input, o)) out.push({ week: o.week, kind: "official", label: `${o.a} v ${o.b}: the recordings changed after the official score was set`, to: gameLink(o.week, o.a, o.b) });
  }
  for (const f of season.flags ?? []) {
    const week = weekOfDate(input.schedule, f.date);
    if (!f.resolved && week !== null && week <= w) out.push({ week, kind: "flag", label: `${f.team}'s tablet flagged a possession at ${f.clock}`, to: gameLink(week, f.team, f.opp) });
  }
  const known = new Set(input.players.map((p) => nameKey(p.name)));
  const ignored = new Set((season.ignoredNames ?? []).map(nameKey));
  const unknown = new Map<number, Set<string>>();
  const note = (week: number | null, n: string | null | undefined) => {
    if (week === null || week > w || !n || known.has(nameKey(n)) || ignored.has(nameKey(n))) return;
    (unknown.get(week) ?? unknown.set(week, new Set()).get(week)!).add(n.trim());
  };
  for (const e of input.events) {
    const week = weekOfDate(input.schedule, e.date);
    for (const n of [e.player, e.lastPlayer, e.secLastPlayer]) note(week, n);
  }
  for (const b of input.boxScores ?? []) for (const l of b.lines) note(b.week, l.player);
  for (const [week, names] of unknown) for (const n of names) out.push({ week, kind: "name", label: `“${n}” isn't in the player list`, to: "admin/names" });
  // Every sub needs a match: who they covered, or "nobody" (an extra player). With auto-match on,
  // only the subs it couldn't place are left; with it off, every sub without a saved pick.
  const decided = new Set(input.subAssignments.map((a) => `${a.week}|${a.team}|${a.opp}|${nameKey(a.sub)}`));
  const auto = season.autoMatchSubs !== false;
  for (const l of result.lines) {
    if (l.week > w || l.role !== "sub" || l.subbedFor || decided.has(`${l.week}|${l.team}|${l.opp}|${nameKey(l.player)}`)) continue;
    const anyAbsent = result.lines.some((x) => x.week === l.week && x.team === l.team && x.opp === l.opp && x.role === "absent");
    const why = !anyAbsent ? "nobody on the roster is absent (an extra player, or a missed check-in?)"
      : auto ? "no absent player of the same gender is left to cover" : "isn't matched to an absent player yet";
    out.push({ week: l.week, kind: "sub", label: `${l.player} played for ${l.team} v ${l.opp}, but ${why}`.replace(", but isn't", " but isn't"), to: "admin/subs" });
  }
  // Marked present (at Finish, or "Was here" on the game page) but no stats recorded. Worth a
  // look, but the salary outcome is already decided, so it doesn't make the week provisional.
  const STATS = ["goals", "assists", "secondAssists", "blocks", "drops", "throwaways", "gso", "touches"] as const;
  for (const x of input.presentWithoutPlays ?? []) {
    if (x.week > w) continue;
    const key = quietKey(x.week, x.team, x.opp, x.player);
    if (acked.has(key)) continue;
    const line = result.lines.find((l) => l.week === x.week && l.team === x.team && l.opp === x.opp && nameKey(l.player) === nameKey(x.player));
    if (line && STATS.some((k) => line[k] > 0)) continue;
    out.push({ week: x.week, kind: "quiet", quietKey: key, to: gameLink(x.week, x.team, x.opp),
      label: `${x.player} was marked present for ${x.team} v ${x.opp} (week ${x.week}) but has no stats` });
  }
  return out.sort((a, b) => a.week - b.week || a.kind.localeCompare(b.kind));
}

export const quietKey = (week: number, team: string, opp: string, player: string) => `${week}|${team}|${opp}|${nameKey(player)}`;

/** Weeks whose salaries can still change. A "quiet" item doesn't count: its outcome is decided. */
export const provisionalWeeks = (items: OpenItem[]) => [...new Set(items.filter((i) => i.kind !== "quiet").map((i) => i.week))].sort((a, b) => a - b);

const NOUN: Record<OpenKind, [string, string]> = {
  dispute: ["score difference", "score differences"], official: ["official score to reconfirm", "official scores to reconfirm"], flag: ["flagged possession", "flagged possessions"],
  oneside: ["game missing a side", "games missing a side"],
  twonights: ["matchup recorded on two nights", "matchups recorded on two nights"],
  name: ["unknown name", "unknown names"], sub: ["unmatched sub", "unmatched subs"],
  quiet: ["player present with no stats", "players present with no stats"],
};
/** "1 score dispute, 2 unmatched subs" */
export function describeItems(items: OpenItem[]) {
  const counts = new Map<OpenKind, number>();
  for (const i of items) counts.set(i.kind, (counts.get(i.kind) ?? 0) + 1);
  return [...counts].map(([k, n]) => `${n} ${NOUN[k][n === 1 ? 0 : 1]}`).join(", ");
}

/**
 * What the Admin tab's red bubbles count. Unknown names are counted once, by the Names tab's
 * own list, rather than once per week here.
 */
export function adminCounts(items: OpenItem[], nameIssues: number, warnings: number, unfinished = 0) {
  const review = items.filter((i) => i.kind !== "name" && i.kind !== "sub").length + warnings + unfinished;
  const subs = items.filter((i) => i.kind === "sub").length;
  return { review, names: nameIssues, subs, total: review + nameIssues + subs };
}
