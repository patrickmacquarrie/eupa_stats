// What each kind of device gets: stats entry's season without salaries, the pages each may open,
// and a public page with no salaries or negatives on it.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { computeLeague } from "../engine/compute";
import { mayOpen } from "../src/lib/access";
import { computeWithAutoMatch } from "../src/lib/autoMatch";
import { gamesOf } from "../src/lib/games";
import { resolveInput } from "../src/lib/names";
import { assemble, split, stable, withoutSalaries } from "../src/lib/onlineShape";
import { DEFAULT_PUBLIC, buildSnapshot, parseSnapshot, seasonSnapshot, snapshotProblems } from "../src/lib/publicStats";
import { openItems, provisionalWeeks } from "../src/lib/review";
import { seasonFromFixture, type Season } from "../src/lib/season";

const load = (f: string) => seasonFromFixture(JSON.parse(readFileSync(`fixtures/${f}.json`, "utf8"))).season;

/** The public page a device builds from the season it has, the way the app does. */
function publicPage(season: Season) {
  const { input, result } = computeWithAutoMatch(resolveInput(season.input, season.aliases));
  const provisional = provisionalWeeks(openItems(season, input, result, gamesOf(result.recordings), "2100-01-01"));
  return { ...seasonSnapshot(season.name, input, result, season.publicStats, provisional), generatedAt: "" };
}

describe("stats entry's copy of a season", () => {
  it("has no salary anywhere", () => {
    const { seasonDoc } = split(load("pl-2025"));
    expect(seasonDoc.input.trades.some((t) => t.setSalary !== undefined || t.playerAdd !== undefined)).toBe(true);
    const shared = withoutSalaries(seasonDoc);
    expect(shared.input.players.every((p) => p.initialSalary === 0)).toBe(true);
    expect(shared.input.trades.some((t) => "setSalary" in t || "playerAdd" in t)).toBe(false);
    expect(shared.input.capTrades).toEqual([]);
    // Who is on which team is untouched.
    expect(shared.input.players.map((p) => [p.name, p.team])).toEqual(seasonDoc.input.players.map((p) => [p.name, p.team]));
    expect(shared.input.trades.map((t) => [t.player, t.toTeam, t.afterWeek])).toEqual(seasonDoc.input.trades.map((t) => [t.player, t.toTeam, t.afterWeek]));
  });

  // Tablets and admins both keep the public page current: they must build the same one, or they'd
  // overwrite each other's.
  it("builds exactly the public page the whole season does", () => {
    for (const f of ["fall-2026", "thursday-s1-2026", "pl-2025"]) {
      const season = load(f);
      const { seasonDoc, recs } = split(season);
      const docs = [...recs.values()].map((r) => ({ uid: "t", status: "finished" as const, ...r }));
      const whole = assemble(seasonDoc, docs), salaryFree = assemble(withoutSalaries(seasonDoc), docs);
      expect(stable(publicPage(salaryFree)), f).toBe(stable(publicPage(whole)));
    }
  }, 60_000);   // six full engine runs with auto-match
});

describe("which pages each device opens", () => {
  const admin = { canAdmin: true, canRecord: true, canSeeAll: true };
  const full = { canAdmin: false, canRecord: false, canSeeAll: true };
  const stat = { canAdmin: false, canRecord: true, canSeeAll: false };
  const pages = ["", "players", "players/Ann", "rankings", "games", "games/1/A/B", "stats", "record", "admin", "admin/setup", "names"];
  it("admins: all of them", () => {
    expect(pages.filter((p) => mayOpen(p, admin))).toEqual(pages);
  });
  it("Full stats: every page but Admin and Track Stats", () => {
    expect(pages.filter((p) => mayOpen(p, full))).toEqual(["", "players", "players/Ann", "rankings", "games", "games/1/A/B", "stats", "names"]);
  });
  it("stats entry: Track Stats and the games", () => {
    expect(pages.filter((p) => mayOpen(p, stat))).toEqual(["games", "games/1/A/B", "record"]);
  });
});

describe("the public page", () => {
  const fall = () => { const season = load("fall-2026"); return { season, result: computeLeague(season.input) }; };

  it("has every game's score and each side's positive stats, and nothing else about the game", () => {
    const { season, result } = fall();
    const s = buildSnapshot("Fall", season.input, result, DEFAULT_PUBLIC);
    expect(s.games!.length).toBe(gamesOf(result.recordings).filter((g) => g.week <= season.input.throughWeek).length);
    const g = s.games![0];
    expect(g.resultA === 1 ? g.scoreA! > g.scoreB! : g.resultA === 0 ? g.scoreA! < g.scoreB! : g.scoreA === g.scoreB).toBe(true);
    for (const line of s.games!.flatMap((x) => [...(x.sideA ?? []), ...(x.sideB ?? [])]))
      expect(Object.keys(line).filter((k) => !["player", "sub"].includes(k)).sort()).toEqual(["assists", "blocks", "goals", "secondAssists", "touches"]);
    // A game's lines add up to the season's.
    const leo = s.games!.flatMap((x) => [...(x.sideA ?? []), ...(x.sideB ?? [])]).filter((l) => l.player === "Leopold Ashgrove" && !l.sub);
    expect(leo.reduce((n, l) => n + l.goals, 0)).toBe(s.rows.find((r) => r.name === "Leopold Ashgrove")!.goals);
    expect(snapshotProblems(s)).toEqual([]);
    expect(parseSnapshot(JSON.stringify(s))).toEqual(s);
  });

  it("leaves drops, throwaways and GSOs out unless the admin put them on the page", () => {
    const { season, result } = fall();
    const hidden = buildSnapshot("Fall", season.input, result, DEFAULT_PUBLIC);
    expect(hidden.rows.every((r) => r.drops === 0 && r.throwaways === 0 && r.gso === 0)).toBe(true);
    const shown = buildSnapshot("Fall", season.input, result, { ...DEFAULT_PUBLIC, columns: [...DEFAULT_PUBLIC.columns, "drops"] });
    expect(shown.rows.some((r) => r.drops > 0)).toBe(true);
    expect(shown.rows.every((r) => r.throwaways === 0)).toBe(true);
  });

  it("refuses damaged games", () => {
    const { season, result } = fall();
    const s = buildSnapshot("Fall", season.input, result, DEFAULT_PUBLIC);
    expect(snapshotProblems({ ...s, games: [{ ...s.games![0], resultA: 2 }] })).toContain("The snapshot's games are damaged.");
    expect(snapshotProblems({ ...s, games: [{ ...s.games![0], sideA: [{ player: "X", goals: -1, assists: 0, secondAssists: 0, blocks: 0, touches: 0 }] }] })).toContain("The snapshot's games are damaged.");
  });
});
