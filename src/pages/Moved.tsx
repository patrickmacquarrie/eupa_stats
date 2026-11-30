// The app's old address (GitHub Pages) forwards to its one address, eupa-stats.web.app. Each
// address keeps its own saved seasons and unlocks, so before forwarding, a browser with seasons
// or a game saved only here gets the chance to export them.
import { useEffect, useState, type ReactNode } from "react";
import { downloadJson, listSeasons, loadSeason } from "../lib/store";
import type { SeasonMeta } from "../lib/season";

export const HOME = "https://eupa-stats.web.app/";
const STAY = "eupa:stay-on-old-address";

/** True on the retired address, unless this browser chose to stay for now. */
export const onOldAddress = () => /\.github\.io$/i.test(location.hostname) && !sessionStorage.getItem(STAY);

/** Games still being recorded in this browser (each tablet keeps one per season). */
function localGames() {
  const out: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i) ?? "";
    if (!k.startsWith("draft:")) continue;
    try {
      const d = JSON.parse(localStorage.getItem(k) ?? "null")?.draft;
      if (d?.events?.length) out.push(`${d.team} v ${d.opp}, ${d.date}`);
    } catch { /* not a draft */ }
  }
  return out;
}

export function Moved({ app }: { app: ReactNode }) {
  const [seasons, setSeasons] = useState<SeasonMeta[] | null>(null);
  const [stay, setStay] = useState(false);
  const games = localGames();
  const target = HOME + location.hash;
  // Seasons already moved online are there; only ones kept just in this browser need a download.
  useEffect(() => {
    listSeasons()
      .then((ms) => Promise.all(ms.map(async (m) => ((await loadSeason(m.id).catch(() => null))?.movedOnline ? null : m))))
      .then((ms) => setSeasons(ms.filter((m): m is SeasonMeta => !!m)))
      .catch(() => setSeasons([]));
  }, []);
  useEffect(() => { if (seasons && !seasons.length && !games.length) location.replace(target); }, [seasons]); // eslint-disable-line react-hooks/exhaustive-deps

  if (stay) return <>{app}</>;
  if (seasons === null || (!seasons.length && !games.length)) return <main className="page narrow"><p className="muted">Opening eupa-stats.web.app…</p></main>;
  const exportOne = async (m: SeasonMeta) => { const s = await loadSeason(m.id); if (s) downloadJson(`${s.name}.json`, s); };
  return (
    <main className="page narrow">
      <h1>EUPA Stats has moved</h1>
      <p>The app now lives at one address: <a href={target}>eupa-stats.web.app</a>. Online leagues and their seasons are already there; you'll just enter your league password once on that address.</p>
      {seasons.length > 0 && (
        <section className="card">
          <h2>Saved only in this browser</h2>
          <p className="muted small">These seasons were never put online, so they don't move by themselves. Download each one, then use Import a season file on the new address.</p>
          <ul className="plain">{seasons.map((m) => (
            <li key={m.id} className="row gap-sm"><span className="grow">{m.name}</span><button className="small-btn" onClick={() => exportOne(m)}>Download</button></li>
          ))}</ul>
        </section>
      )}
      {games.length > 0 && (
        <section className="card">
          <h2>A game being recorded here</h2>
          <p className="muted small">{games.join("; ")}. Finish it on this address first (a game for an online league has already sent its plays), then switch.</p>
        </section>
      )}
      <div className="row gap wrap">
        <a className="button-link primary" href={target}>Go to eupa-stats.web.app</a>
        <button onClick={() => { sessionStorage.setItem(STAY, "1"); setStay(true); }}>Stay here for now</button>
      </div>
    </main>
  );
}
