import { Fragment, useMemo, useState } from "react";
import { COLUMNS, fmtStat, groupLabel, leaderboards, type ColumnKey, type PublicGame, type PublicLine, type Snapshot } from "../lib/publicStats";

/** What players see: leaderboards by gender group, then every player's line. */
export function PublicStatsView({ snapshot }: { snapshot: Snapshot }) {
  const [q, setQ] = useState("");
  const [group, setGroup] = useState<string>("all");
  const [sort, setSort] = useState<{ k: ColumnKey | "name"; desc: boolean }>({ k: "name", desc: false });
  const boards = useMemo(() => leaderboards(snapshot), [snapshot]);
  const cols = COLUMNS.filter((c) => snapshot.settings.columns.includes(c.key));
  const groups = boards.map((g) => g.group); // same order as the leaderboards (F+ first)

  const rows = snapshot.rows
    .filter((r) => (group === "all" || r.group === group) && r.name.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => {
      if (sort.k === "name") return sort.desc ? b.name.localeCompare(a.name) : a.name.localeCompare(b.name);
      const c = COLUMNS.find((x) => x.key === sort.k)!;
      const d = (c.value(a) ?? -1) - (c.value(b) ?? -1);
      return (sort.desc ? -d : d) || a.name.localeCompare(b.name);
    });
  const th = (k: ColumnKey | "name", label: string, num = true) => (
    <th className={num ? "num" : "name-col"} aria-sort={sort.k === k ? (sort.desc ? "descending" : "ascending") : "none"}>
      <button className="sort" onClick={() => setSort({ k, desc: sort.k === k ? !sort.desc : num })}>{label}{sort.k === k ? (sort.desc ? " ↓" : " ↑") : ""}</button>
    </th>
  );

  return (
    <div className="pub">
      <header className="pub-head">
        <h1>{snapshot.season}</h1>
        <p className="muted">Player stats through week {snapshot.throughWeek} · updated {new Date(snapshot.generatedAt).toLocaleDateString("en-CA", { month: "long", day: "numeric", year: "numeric" })}</p>
        {snapshot.provisionalWeeks?.length ? (
          <p className="note attn-note small">Week {snapshot.provisionalWeeks.join(", ")} {snapshot.provisionalWeeks.length > 1 ? "are" : "is"} still being checked, so these numbers may change.</p>
        ) : null}
      </header>

      {snapshot.standings && snapshot.standings.length > 0 && (() => {
        const ties = snapshot.standings.some((r) => r.ties > 0);
        return (
          <section aria-labelledby="st-title" className="pub-standings">
            <h2 id="st-title">Standings</h2>
            <table className="data">
              <thead><tr><th>Team</th><th className="num">{ties ? "W–L–T" : "W–L"}</th><th className="num">GF</th><th className="num">GA</th></tr></thead>
              <tbody>{snapshot.standings.map((r) => (
                <tr key={r.team}><td>{r.team}</td><td className="num strong">{r.wins}–{r.losses}{ties ? `–${r.ties}` : ""}</td><td className="num">{r.goalsFor}</td><td className="num">{r.goalsAgainst}</td></tr>
              ))}</tbody>
            </table>
          </section>
        );
      })()}

      {snapshot.games && snapshot.games.length > 0 && <Results games={snapshot.games} />}

      {groups.length > 1 && (
        <div className="seg division" role="group" aria-label="Division">
          {["all", ...groups].map((g) => (
            <button key={g} aria-pressed={group === g} onClick={() => setGroup(g)}>{g === "all" ? "Everyone" : groupLabel(g)}</button>
          ))}
        </div>
      )}

      {boards.some((g) => g.boards.length) && (
        <section aria-labelledby="lb-title">
          <h2 id="lb-title">Leaderboard</h2>
          {snapshot.settings.minGames > 1 && <p className="muted small">Players with at least {snapshot.settings.minGames} games.</p>}
          {boards.filter((g) => group === "all" || g.group === group).map((g) => (
            <div key={g.group} className="lb-group">
              {boards.length > 1 && <h3 className="lb-label">{g.label}</h3>}
              <div className="lb-grid">
                {g.boards.map((b) => (
                  <div key={b.key} className="lb-card">
                    <div className="lb-title" title={b.note}>{b.label}</div>
                    <ol>
                      {b.top.map((t, i) => (
                        <li key={t.name}><span className="lb-rank">{i + 1}</span><span className="lb-name">{t.name}</span><span className="lb-val">{t.value.toFixed(1)}</span></li>
                      ))}
                      {b.top.length === 0 && <li className="muted small">No games yet</li>}
                    </ol>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </section>
      )}

      <section aria-labelledby="all-title">
        <div className="row wrap gap-sm pub-tools">
          <h2 id="all-title" className="grow">All players</h2>
          <input id="pub-search" type="search" placeholder="Find a player" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find a player" />
        </div>
        <div className="pub-table scroll-x">
          <table className="data">
            <thead><tr>{th("name", "Name", false)}{cols.map((c) => <Fragment key={c.key}>{th(c.key, c.label)}</Fragment>)}</tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.name}>
                  <td className="name-col">{r.name}</td>
                  {cols.map((c) => <td key={c.key} className="num">{fmtStat(c.value(r), c.perGame)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && <p className="empty">No players match.</p>}
        </div>
      </section>
    </div>
  );
}

const LINE_COLS: [keyof Omit<PublicLine, "player" | "sub">, string, string][] = [
  ["goals", "G", "Goals"], ["assists", "A", "Assists"], ["secondAssists", "2A", "2nd assists"], ["blocks", "D", "D-plays"], ["touches", "Tch", "Touches"],
];

/** Each week's games, newest first: the score, and each side's players with their positive stats. */
function Results({ games }: { games: PublicGame[] }) {
  const weeks = [...new Set(games.map((g) => g.week))].sort((x, y) => y - x);
  const [picked, setWeek] = useState(weeks[0]);
  const week = weeks.includes(picked) ? picked : weeks[0];
  const shown = games.filter((g) => g.week === week);
  const date = shown.find((g) => g.date)?.date;
  const mark = (r: number) => (r === 1 ? "W" : r === 0 ? "L" : "T");
  return (
    <section aria-labelledby="res-title" className="pub-results">
      <div className="row wrap gap-sm pub-tools">
        <h2 id="res-title" className="grow">Results</h2>
        <label className="row gap-sm small">Week
          <select value={week} onChange={(e) => setWeek(Number(e.target.value))} aria-label="Week">
            {weeks.map((w) => <option key={w} value={w}>{w}</option>)}
          </select></label>
      </div>
      {date && <p className="muted small">{new Date(date + "T12:00:00").toLocaleDateString("en-CA", { weekday: "long", month: "long", day: "numeric" })}</p>}
      <div className="pub-games">
        {shown.map((g) => {
          const score = g.scoreA !== undefined && g.scoreB !== undefined;
          return (
            <details key={`${g.a}|${g.b}`} className="pub-game">
              <summary>
                <span className={g.resultA === 1 ? "strong" : ""}>{g.a}</span>
                <span className="pub-score">{score ? `${g.scoreA}–${g.scoreB}` : `${mark(g.resultA)}–${mark(1 - g.resultA)}`}</span>
                <span className={g.resultA === 0 ? "strong" : ""}>{g.b}</span>
              </summary>
              <div className="pub-sides">
                {([[g.a, g.sideA], [g.b, g.sideB]] as const).map(([team, lines]) => (
                  <div key={team} className="scroll-x">
                    <h3>{team}</h3>
                    {!lines ? <p className="muted small">No box score for this side.</p> : (
                      <table className="data compact">
                        <thead><tr><th>Player</th>{LINE_COLS.map(([k, short, long]) => <th key={k} className="num" title={long}>{short}</th>)}</tr></thead>
                        <tbody>{lines.map((l) => (
                          <tr key={l.player}><td>{l.player}{l.sub && <span className="tag">sub</span>}</td>
                            {LINE_COLS.map(([k]) => <td key={k} className="num">{l[k]}</td>)}</tr>
                        ))}</tbody>
                      </table>
                    )}
                  </div>
                ))}
              </div>
            </details>
          );
        })}
      </div>
    </section>
  );
}
