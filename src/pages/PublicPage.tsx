import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { watchRole, type Role } from "../lib/league";
import { UnlockCard } from "./League";
import { PublicStatsView } from "../components/PublicStatsView";
import { SiteNav } from "../components/SiteNav";
import { watchPublic } from "../lib/onlineSeason";
import type { Snapshot } from "../lib/publicStats";
import { Loading } from "../components/Loading";

/** The player stats page for one season: standings, leaderboards and totals, kept current by the league's devices. */
export function PublicPage({ slug: slugProp, sid: sidProp }: { slug?: string; sid?: string }) {
  const params = useParams();
  const slug = slugProp ?? params.slug ?? "", sid = sidProp ?? params.sid ?? "";
  const [snap, setSnap] = useState<Snapshot | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => watchPublic(slug, sid, setSnap, (e) => setError(e.message)), [slug, sid]);

  return (
    <PublicShell>
      {error ? <p className="error">{error}</p>
        : snap === undefined ? <Loading label="Loading stats…" />
        : snap === null ? <p className="empty">No stats published for this season yet.</p>
        : <><FullStats slug={slug} sid={sid} /><PublicStatsView snapshot={snap} /></>}
    </PublicShell>
  );
}

/**
 * The way from the public page to the season with every stat and salary: straight there on a
 * device unlocked for Full stats or admin, otherwise after the Full stats (or admin) password.
 */
function FullStats({ slug, sid }: { slug: string; sid: string }) {
  const [role, setRole] = useState<Role | null | undefined>(undefined);
  const [asking, setAsking] = useState(false);
  const nav = useNavigate();
  const to = `/l/${slug}/s/${sid}`;
  const sees = role === "view" || role === "admin";
  useEffect(() => watchRole(slug, setRole), [slug]);
  useEffect(() => { if (asking && sees) nav(to); }, [asking, sees, nav, to]);
  return (
    <div className="pub-full">
      {sees ? <Link to={to} className="button-link">View full stats</Link>
        : !asking && <button onClick={() => setAsking(true)}>View full stats</button>}
      {!asking && <span className="muted small">Salaries and every stat, with the Full stats password</span>}
      {asking && !sees && <UnlockCard slug={slug} current={role ?? null} only={["view", "admin"]} />}
    </div>
  );
}

/** The public pages' band, with the way in for volunteers and admins. */
export function PublicShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="pub-shell">
      <header className="pub-band">
        <div className="pub-band-inner">
          <span className="brand-badge">EUPA</span>
          <span className="pub-band-name">Player stats</span>
          <SiteNav current="stats" />
        </div>
      </header>
      <main className="page">{children}</main>
    </div>
  );
}
