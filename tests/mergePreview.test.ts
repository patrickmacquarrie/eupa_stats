// Admin → Names: the "Salary effect" a merge previews matches what the merge actually does.
import { expect, it } from "vitest";
import type { LeagueInput, PlayEvent } from "../engine/types";
import { computeWithAutoMatch } from "../src/lib/autoMatch";
import { resolveInput } from "../src/lib/names";
import { EUPA_RULES, weeklySchedule } from "../src/lib/newSeason";
import type { Season } from "../src/lib/season";
import { effectOf } from "../src/pages/Names";

const schedule = weeklySchedule("2027-01-04", 2);
const ev = (team: string, opp: string, us: number, action: string, player: string, lastPlayer: string | null = null): PlayEvent =>
  ({ date: schedule[0].date, clock: "19:00:00", statTeam: team, otherTeam: opp, statScore: us, otherScore: 0, action, player, lastPlayer, secLastPlayer: null });

it("previews no change for giving a sub's short name their full name, when the sub was matched automatically", () => {
  // Amy misses the game; Sid, a sub entered by first name only, plays for A and is matched to her automatically.
  const input: LeagueInput = {
    rules: { ...EUPA_RULES, teamsForCapAverage: 2 },
    teams: [{ name: "A", gm: "" }, { name: "B", gm: "" }],
    players: [
      { name: "Ann", gender: "F", initialSalary: 1_000_000, team: "A", isSub: false },
      { name: "Al", gender: "M", initialSalary: 1_000_000, team: "A", isSub: false },
      { name: "Amy", gender: "F", initialSalary: 2_000_000, team: "A", isSub: false },
      { name: "Bea", gender: "F", initialSalary: 1_000_000, team: "B", isSub: false },
      { name: "Bo", gender: "M", initialSalary: 1_000_000, team: "B", isSub: false },
      { name: "Sid", gender: "F", initialSalary: 0, team: null, isSub: true },
      { name: "Sid Fullname", gender: "F", initialSalary: 0, team: null, isSub: true },
    ],
    schedule, throughWeek: 1, events: [ev("A", "B", 0, "Touch", "Ann"), ev("A", "B", 1, "Point", "Sid", "Ann"), ev("A", "B", 1, "D-Play", "Sid")],
    subAssignments: [], trades: [], capTrades: [],
  } as unknown as LeagueInput;
  const season = { id: "s", name: "S", input, aliases: [] } as unknown as Season;
  const before = computeWithAutoMatch(resolveInput(input, [])).result.salary;
  expect(effectOf(season, [{ from: "Sid", to: "Sid Fullname" }], before)).toEqual([]);
});
