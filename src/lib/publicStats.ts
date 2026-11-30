// The player-facing stats: what goes on the public page, and nothing else. A snapshot holds
// per-player totals and each game's score and positive stats (no salaries, rules, recordings, or
// drops and throwaways unless the admin put those columns on the page), so it can be shared with anyone.
import { gamesOf } from "./games";
import { standings } from "./standings";
import type { EngineResult, GameLine, LeagueInput } from "../../engine/types";
import { genderOf } from "../../engine/pairing";

export type ColumnKey =
  | "gp" | "wins" | "goals" | "assists" | "points" | "secondAssists" | "blocks" | "stats" | "touches"
  | "drops" | "throwaways" | "gso" | "pointsPg" | "statsPg" | "touchesPg";
export type BoardKey = "goalsPg" | "assistsPg" | "blocksPg" | "touchesPg" | "secondAssistsPg" | "statsPg" | "pointsPg";

export interface PublicSettings {
  columns: ColumnKey[];
  leaderboards: BoardKey[];
  topN: number;
  /** Count games a player subbed into for another team. Off matches the master sheet. */
  includeSubGames: boolean;
  /** Leave players with fewer games than this off the leaderboards (per-game stats swing on one game). */
  minGames: number;
}

export interface PublicRow {
  name: string; group: string; team: string | null;
  gp: number; wins: number;
  goals: number; assists: number; secondAssists: number; blocks: number; touches: number;
  drops: number; throwaways: number; gso: number;
}

export interface Snapshot {
  v: 1;
  season: string;
  throughWeek: number;
  generatedAt: string;
  settings: PublicSettings;
  rows: PublicRow[];
  /** Weeks included here whose numbers could still change (disputes, flags and so on still open). */
  provisionalWeeks?: number[];
  /** Team standings through `throughWeek` (snapshots made before standings existed have none). */
  standings?: { team: string; wins: number; losses: number; ties: number; goalsFor: number; goalsAgainst: number }[];
  /** Every game through `throughWeek` (snapshots made before games were published have none). */
  games?: PublicGame[];
}

/** One player's positive stats in one game. */
export interface PublicLine { player: string; sub?: boolean; goals: number; assists: number; secondAssists: number; blocks: number; touches: number }

/** A game on the public page: its score and, for each side that was recorded, its players' positive stats. */
export interface PublicGame {
  week: number; date?: string;
  /** Teams in a stable order (alphabetical), as everywhere else. */
  a: string; b: string;
  /** Team a's result: 1 win, 0.5 tie, 0 loss. */
  resultA: number;
  /** The score, when it's known (a box score can carry only a result). */
  scoreA?: number; scoreB?: number;
  sideA?: PublicLine[]; sideB?: PublicLine[];
}

/** Drops, throwaways and GSOs stay off the public page unless the admin chose those columns. */
const NEGATIVE: [ColumnKey, "drops" | "throwaways" | "gso"][] = [["drops", "drops"], ["throwaways", "throwaways"], ["gso", "gso"]];

/** The season's games through `w`, for the public page. */
export function publicGames(input: LeagueInput, result: EngineResult, w: number): PublicGame[] {
  const dates = new Map(input.schedule.map((s) => [s.week, s.date]));
  const side = (week: number, team: string, opp: string): PublicLine[] => result.lines
    .filter((l) => l.week === week && l.team === team && l.opp === opp && l.role !== "absent")
    .sort((x, y) => Number(x.role === "sub") - Number(y.role === "sub") || x.player.localeCompare(y.player))
    .map((l) => ({ player: l.player, ...(l.role === "sub" ? { sub: true } : {}), goals: l.goals, assists: l.assists, secondAssists: l.secondAssists, blocks: l.blocks, touches: l.touches }));
  const out: PublicGame[] = [];
  for (const g of gamesOf(result.recordings)) {
    if (g.week > w) continue;
    const own = g.recA, other = g.recB;
    const resultA = own ? own.result : other ? 1 - other.result : null;
    if (resultA === null) continue;
    const scoreA = own ? own.finalScore : other!.finalOppScore, scoreB = own ? own.finalOppScore : other!.finalScore;
    out.push({
      week: g.week, ...(dates.get(g.week) ? { date: dates.get(g.week) } : {}), a: g.a, b: g.b, resultA,
      ...(Number.isFinite(scoreA) && Number.isFinite(scoreB) ? { scoreA, scoreB } : {}),
      ...(g.recA ? { sideA: side(g.week, g.a, g.b) } : {}),
      ...(g.recB ? { sideB: side(g.week, g.b, g.a) } : {}),
    });
  }
  return out;
}

type Def = { key: string; label: string; short?: string; value: (r: PublicRow) => number | null; perGame?: boolean };
const per = (n: number, r: PublicRow) => (r.gp ? n / r.gp : null);
const statsOf = (r: PublicRow) => r.goals + r.assists + r.secondAssists + r.blocks;

/** Columns in the order the master sheet shows them. */
export const COLUMNS: (Def & { key: ColumnKey })[] = [
  { key: "gp", label: "Games Played", short: "GP", value: (r) => r.gp },
  { key: "wins", label: "Wins", value: (r) => r.wins },
  { key: "goals", label: "Goals", value: (r) => r.goals },
  { key: "assists", label: "Assists", value: (r) => r.assists },
  { key: "points", label: "Total Points", value: (r) => r.goals + r.assists },
  { key: "secondAssists", label: "2nd Assists", value: (r) => r.secondAssists },
  { key: "blocks", label: "Blocks", value: (r) => r.blocks },
  { key: "stats", label: "Total Stats", value: statsOf },
  { key: "touches", label: "Touches", value: (r) => r.touches },
  { key: "drops", label: "Drops", value: (r) => r.drops },
  { key: "throwaways", label: "Throwaways", value: (r) => r.throwaways },
  { key: "gso", label: "GSO", value: (r) => r.gso },
  { key: "pointsPg", label: "Points/Game", value: (r) => per(r.goals + r.assists, r), perGame: true },
  { key: "statsPg", label: "Stats/Game", value: (r) => per(statsOf(r), r), perGame: true },
  { key: "touchesPg", label: "Touches/Game", value: (r) => per(r.touches, r), perGame: true },
];

export const BOARDS: (Def & { key: BoardKey })[] = [
  { key: "goalsPg", label: "Goals/Game", value: (r) => per(r.goals, r), perGame: true },
  { key: "assistsPg", label: "Assists/Game", value: (r) => per(r.assists, r), perGame: true },
  { key: "blocksPg", label: "D-Plays/Game", value: (r) => per(r.blocks, r), perGame: true },
  { key: "touchesPg", label: "Touches/Game", value: (r) => per(r.touches, r), perGame: true },
  { key: "secondAssistsPg", label: "2nd Assists/Game", value: (r) => per(r.secondAssists, r), perGame: true },
  { key: "statsPg", label: "Stats/Game", short: "goals + assists + 2nd assists + blocks", value: (r) => per(statsOf(r), r), perGame: true },
  { key: "pointsPg", label: "Points/Game", short: "goals + assists", value: (r) => per(r.goals + r.assists, r), perGame: true },
];

/** The master sheet's player-stats page: positive stats only, plus the per-game columns. */
export const DEFAULT_PUBLIC: PublicSettings = {
  columns: ["gp", "wins", "goals", "assists", "points", "secondAssists", "blocks", "stats", "touches", "pointsPg", "statsPg", "touchesPg"],
  leaderboards: ["goalsPg", "assistsPg", "blocksPg", "touchesPg", "secondAssistsPg", "statsPg"],
  topN: 5,
  includeSubGames: false,
  minGames: 1,
};

/** "F" → "F+", as the league labels its divisions; an open league has one board. */
export const groupLabel = (g: string) => (g === "F" ? "F+" : g === "M" ? "M+" : g === "X" || g === "?" ? "Open" : g);

export function buildSnapshot(name: string, input: LeagueInput, result: EngineResult, settings: PublicSettings): Snapshot {
  const w = input.throughWeek;
  const counted = (l: GameLine) => l.week <= w && (l.role === "rostered" || (settings.includeSubGames && l.role === "sub"));
  const rows = new Map<string, PublicRow>();
  const row = (player: string) => {
    let r = rows.get(player);
    if (!r) {
      const p = input.players.find((x) => x.name === player);
      r = { name: player, group: genderOf(p?.gender), team: result.teamOf(player, w + 1) ?? result.teamOf(player, w),
        gp: 0, wins: 0, goals: 0, assists: 0, secondAssists: 0, blocks: 0, touches: 0, drops: 0, throwaways: 0, gso: 0 };
      rows.set(player, r);
    }
    return r;
  };
  // Everyone on a roster appears, even with no games yet (a waiver pickup included; the sub pool isn't a roster).
  const real = new Set(input.teams.filter((t) => !t.isSubTeam).map((t) => t.name));
  const onTeam = (n: string, wk: number) => { const t = result.teamOf(n, wk); return t !== null && real.has(t); };
  for (const p of input.players) if (!p.isPlug && (onTeam(p.name, w) || onTeam(p.name, w + 1))) row(p.name);
  for (const l of result.lines) {
    if (!counted(l)) continue;
    const r = row(l.player);
    // A tie counts as half a win, as on the master sheet (whose display rounds 3.5 up to 4).
    r.gp++; r.wins += l.result ?? 0;
    r.goals += l.goals; r.assists += l.assists; r.secondAssists += l.secondAssists; r.blocks += l.blocks;
    r.touches += l.touches; r.drops += l.drops; r.throwaways += l.throwaways; r.gso += l.gso;
  }
  const teams = input.teams.filter((t) => !t.isSubTeam).map((t) => t.name);
  const hidden = NEGATIVE.filter(([c]) => !settings.columns.includes(c)).map(([, k]) => k);
  return {
    v: 1, season: name, throughWeek: w, generatedAt: new Date().toISOString(), settings,
    standings: standings(teams, gamesOf(result.recordings), w).map(({ team, wins, losses, ties, goalsFor, goalsAgainst }) => ({ team, wins, losses, ties, goalsFor, goalsAgainst })),
    games: publicGames(input, result, w),
    rows: [...rows.values()].filter((r) => !input.players.find((p) => p.name === r.name)?.isPlug).sort((a, b) => a.name.localeCompare(b.name))
      .map((r) => (hidden.length ? { ...r, ...Object.fromEntries(hidden.map((k) => [k, 0])) } : r)),
  };
}

export interface Board { key: BoardKey; label: string; note?: string; top: { name: string; value: number }[] }
export interface GroupBoards { group: string; label: string; boards: Board[] }

/** Top N per gender group for each chosen per-game stat. */
export function leaderboards(s: Snapshot): GroupBoards[] {
  const groups = [...new Set(s.rows.map((r) => r.group))].sort((a, b) => (a === "F" ? -1 : b === "F" ? 1 : a.localeCompare(b)));
  return groups.map((g) => ({
    group: g, label: groupLabel(g),
    boards: BOARDS.filter((b) => s.settings.leaderboards.includes(b.key)).map((b) => ({
      key: b.key, label: b.label, note: b.short,
      top: s.rows.filter((r) => r.group === g && r.gp >= Math.max(1, s.settings.minGames))
        .map((r) => ({ name: r.name, value: b.value(r) ?? 0 }))
        .sort((x, y) => y.value - x.value || x.name.localeCompare(y.name))
        .slice(0, s.settings.topN),
    })),
  }));
}

const NOT_STATS = "That isn't the copied stats. Copy them again from the Player stats tab and paste the whole thing.";

/** Checks a snapshot's shape and values before the public page shows or publishes it. */
export function snapshotProblems(d: any): string[] {
  const out: string[] = [];
  if (!d || typeof d !== "object" || d.v !== 1) return ["Not a stats snapshot (or one from a newer version of the app)."];
  if (typeof d.season !== "string" || !d.season.trim()) out.push("The snapshot has no season name.");
  if (!Number.isInteger(d.throughWeek) || d.throughWeek < 0) out.push("The snapshot's week isn't a week number.");
  if (Number.isNaN(Date.parse(d.generatedAt))) out.push("The snapshot has no valid date.");
  const st = d.settings;
  if (!st || !Array.isArray(st.columns) || !Array.isArray(st.leaderboards)) out.push("The snapshot's page settings are missing.");
  else {
    if (st.columns.some((c: string) => !COLUMNS.some((x) => x.key === c))) out.push("The snapshot asks for a column this page doesn't know.");
    if (st.leaderboards.some((c: string) => !BOARDS.some((x) => x.key === c))) out.push("The snapshot asks for a leaderboard this page doesn't know.");
    if (!Number.isInteger(st.topN) || st.topN < 1 || st.topN > 50) out.push("Players per leaderboard must be 1 to 50.");
    if (!Number.isInteger(st.minGames) || st.minGames < 1) out.push("The minimum games must be at least 1.");
  }
  if (d.provisionalWeeks !== undefined && (!Array.isArray(d.provisionalWeeks) || d.provisionalWeeks.some((w: unknown) => !Number.isInteger(w) || (w as number) < 1))) out.push("The snapshot's provisional weeks aren't week numbers.");
  if (d.standings !== undefined && (!Array.isArray(d.standings) || d.standings.some((r: any) => !r || typeof r.team !== "string"
    || ["wins", "losses", "ties", "goalsFor", "goalsAgainst"].some((k) => !Number.isFinite(r[k]) || r[k] < 0)))) out.push("The snapshot's standings are damaged.");
  if (d.games !== undefined && (!Array.isArray(d.games) || d.games.some((g: any) => !g || !Number.isInteger(g.week) || typeof g.a !== "string" || typeof g.b !== "string"
    || ![0, 0.5, 1].includes(g.resultA)
    || [g.sideA, g.sideB].some((side) => side !== undefined && (!Array.isArray(side) || side.some((l: any) => !l || typeof l.player !== "string"
      || ["goals", "assists", "secondAssists", "blocks", "touches"].some((k) => !Number.isInteger(l[k]) || l[k] < 0))))))) out.push("The snapshot's games are damaged.");
  if (!Array.isArray(d.rows)) return [...out, "The snapshot has no players."];
  const seen = new Set<string>();
  d.rows.forEach((r: any, i: number) => {
    if (!r || typeof r.name !== "string" || !r.name.trim()) { out.push(`Player ${i + 1} has no name.`); return; }
    if (seen.has(r.name)) out.push(`${r.name} appears twice.`);
    seen.add(r.name);
    if (typeof r.group !== "string") out.push(`${r.name} has no division.`);
    for (const k of ["gp", "goals", "assists", "secondAssists", "blocks", "touches", "drops", "throwaways", "gso"]) {
      if (!Number.isInteger(r[k]) || r[k] < 0) { out.push(`${r.name}: ${k} isn't a whole number.`); break; }
    }
    if (typeof r.wins !== "number" || !Number.isFinite(r.wins) || r.wins < 0 || r.wins > r.gp || (r.wins * 2) % 1 !== 0) out.push(`${r.name}: wins isn't a count of wins and half-wins.`);
  });
  return out;
}

/** Checks pasted text is a snapshot before it replaces what the public page shows. */
export function parseSnapshot(text: string): Snapshot {
  let d: any;
  try { d = JSON.parse(text); } catch { throw new Error(NOT_STATS); }
  if (d?.v !== 1 || !Array.isArray(d?.rows)) throw new Error(NOT_STATS);
  const problems = snapshotProblems(d);
  if (problems.length) throw new Error(`These stats can't be published: ${problems.slice(0, 4).join(" ")}${problems.length > 4 ? ` …and ${problems.length - 4} more.` : ""}`);
  return d as Snapshot;
}

/** Whole numbers plain, per-game stats and half wins to one decimal. */
export const fmtStat = (v: number | null, perGame?: boolean) =>
  v === null ? "–" : perGame || !Number.isInteger(v) ? v.toFixed(1) : String(v);

/** The snapshot for a season as it stands, marking the weeks that can still change. */
export function seasonSnapshot(name: string, input: LeagueInput, result: EngineResult, settings: PublicSettings | undefined, provisional: number[]): Snapshot {
  const s = buildSnapshot(name, input, result, settings ?? DEFAULT_PUBLIC);
  const weeks = provisional.filter((w) => w <= input.throughWeek);
  return weeks.length ? { ...s, provisionalWeeks: weeks } : s;
}
