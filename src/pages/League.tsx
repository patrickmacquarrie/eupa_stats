import { lazy, Suspense, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { createLeague, lock, unlock, watchLeague, watchRole, type League, type Role } from "../lib/league";
import { watchMain, type MainSeason } from "../lib/site";
import { staysLoggedIn } from "../lib/autoLock";
import { SiteNav } from "../components/SiteNav";
import { newLeagueProblem, slugFrom } from "../lib/leagueForm";
import { rememberLeague } from "../lib/recentLeagues";
import { ROLE_LABEL, ROLE_NOTE } from "./LeagueSettings";

const LeagueSettings = lazy(() => import("./LeagueSettings"));
import { Loading } from "../components/Loading";

/** Create a league: a name, a link name, and its passwords (Full stats can wait). */
export function NewLeague() {
  const nav = useNavigate();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [stat, setStat] = useState("");
  const [admin, setAdmin] = useState("");
  const [admin2, setAdmin2] = useState("");
  const [view, setView] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const link = slugTouched ? slug : slugFrom(name);
  const problem = newLeagueProblem({ name, slug: link, stat, admin, admin2, view });

  return (
    <main className="page narrow">
      <p className="crumbs"><Link to="/device">Seasons on this device</Link> /</p>
      <h1>Create a league online</h1>
      <p className="muted">Anyone with the league's link can see its standings, results and player stats. The stats-entry password lets a tablet record games; the Full stats password shows every stat and salary without changing anything; the admin password allows everything. You can change any of them later.</p>
      <section className="card">
        <div className="fields">
          <label className="field"><span>League name</span><input id="lg-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="EUPA Fall League" /></label>
          <label className="field"><span>Link name</span>
            <input id="lg-slug" value={link} onChange={(e) => { setSlugTouched(true); setSlug(e.target.value.toLowerCase()); }} placeholder="eupa-fall" />
            <small className="muted">The league's address ends in <code>/l/{link || "…"}</code>.</small></label>
          <label className="field"><span>Stats-entry password</span><input id="lg-stat" type="password" autoComplete="new-password" value={stat} onChange={(e) => setStat(e.target.value)} />
            <small className="muted">For the volunteers with the tablets.</small></label>
          <label className="field"><span>Admin password</span><input id="lg-admin" type="password" autoComplete="new-password" value={admin} onChange={(e) => setAdmin(e.target.value)} /></label>
          <label className="field"><span>Admin password again</span><input id="lg-admin2" type="password" autoComplete="new-password" value={admin2} onChange={(e) => setAdmin2(e.target.value)} /></label>
          <label className="field"><span>Full stats password <span className="muted">(optional)</span></span><input id="lg-view" type="password" autoComplete="new-password" value={view} onChange={(e) => setView(e.target.value)} />
            <small className="muted">{ROLE_NOTE.view} You can set it later.</small></label>
        </div>
        {(error || (problem && (stat || admin))) && <p className="error">{error ?? problem}</p>}
        <button className="primary" aria-busy={busy} disabled={!!problem || busy} onClick={async () => {
          setBusy(true); setError(null);
          try { await createLeague(link, name, stat, admin, view); rememberLeague(link, name.trim()); nav(`/l/${link}`); }
          catch (e) { setError((e as Error).message); setBusy(false); }
        }}>{busy ? "Creating…" : "Create league"}</button>
      </section>
    </main>
  );
}

/**
 * A league's page, the place everyone starts from (/admin comes here for the main league): the
 * season being played, every season, History, and unlocking. Admins also get New season and the
 * league's settings. What each link opens depends on what this device is unlocked for.
 */
export function LeagueHome({ slug: slugProp }: { slug?: string }) {
  const params = useParams();
  const slug = slugProp ?? params.slug ?? "";
  const [league, setLeague] = useState<League | null | undefined>(undefined);
  const [role, setRole] = useState<Role | null | undefined>(undefined);
  const [main, setMainSeason] = useState<MainSeason | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    // Live, so a season added or renamed shows at once.
    const stopLeague = watchLeague(slug, (l) => { if (!live) return; setLeague(l); if (l) rememberLeague(slug, l.name); }, (e) => live && setError((e as Error).message));
    const stopRole = watchRole(slug, (r) => live && setRole(r));
    const stopMain = watchMain((m) => live && setMainSeason(m), () => {});
    return () => { live = false; stopLeague(); stopRole(); stopMain(); };
  }, [slug]);

  const band = (
    <header className="pub-band"><div className="pub-band-inner">
      <Link to={`/l/${slug}`} className="brand-badge brand-link">EUPA</Link>
      <span className="pub-band-name">{league?.name ?? "League"}</span>
      <SiteNav current="admin" />
    </div></header>
  );
  if (error) return <>{band}<main className="page narrow"><p className="error">{error}</p><Link to="/device">Seasons on this device</Link></main></>;
  if (league === undefined) return <>{band}<Loading pad label="Loading league…" /></>;
  if (league === null) return <>{band}<main className="page narrow"><p>There's no league called “{slug}”.</p><Link to="/device">Seasons on this device</Link></main></>;

  /** Where a season opens for this device: the admin's or Full stats' Overview, stats entry's games, everyone else's public page. */
  const open = (sid: string) => (role === "admin" || role === "view" ? `/l/${slug}/s/${sid}` : role === "stat" ? `/l/${slug}/s/${sid}/games` : `/l/${slug}/p/${sid}`);
  const current = main?.league === slug ? league.seasons.find((x) => x.id === main.season) : undefined;
  const others = [...league.seasons].reverse().filter((x) => x.id !== current?.id);

  return (
    <>{band}
    <main className="page narrow league-hub">
      <h1>{league.name}</h1>
      <p className="muted">
        {role ? <>This device is unlocked for <strong>{ROLE_LABEL[role].toLowerCase()}</strong>{role === "admin" && staysLoggedIn(slug) ? ", and stays logged in" : ". It locks itself after 3 hours without use"}.</>
          : role === null ? "Anyone with this link can see the standings, results and player stats." : ""}
        {role && <> <button className="link" onClick={() => lock(slug)}>Lock this device</button></>}
      </p>

      {current && (
        <section className="card current-season" aria-labelledby="current-title">
          <p className="muted small" id="current-title">Season being played · on the main page</p>
          <h2><Link to={open(current.id)}>{current.name}</Link></h2>
          <div className="row gap-sm wrap">
            {(role === "stat" || role === "admin") && <Link to={`/l/${slug}/s/${current.id}/record`} className="button-link primary">Track Stats</Link>}
            {role && <Link to={open(current.id)} className="button-link">{role === "stat" ? "Games" : "Open the season"}</Link>}
            <Link to={`/l/${slug}/p/${current.id}`} className="button-link">Public page</Link>
          </div>
        </section>
      )}

      <section className="card">
        <div className="toolbar">
          <h2 className="grow">{current ? "Other seasons" : "Seasons"}</h2>
          {role === "admin" && <Link to={`/new?league=${encodeURIComponent(slug)}`} className="button-link">New season</Link>}
        </div>
        {others.length ? (
          <ul className="plain season-links">{others.map((x) => (
            <li key={x.id}><Link to={open(x.id)}>{x.name}</Link>{role && <> · <Link to={`/l/${slug}/p/${x.id}`} className="small">Public page</Link></>}</li>
          ))}</ul>
        ) : <p className="muted">{league.seasons.length ? "None." : "No seasons online yet."}{role === "admin" && !league.seasons.length ? " Start one with New season." : ""}</p>}
      </section>

      {(role === "admin" || role === "view") && (
        <section className="card">
          <h2>History</h2>
          <p><Link to={`/l/${slug}/history`}>Past seasons, careers and all-time leaders</Link> <span className="muted small">Full stats and admins</span></p>
        </section>
      )}

      {role !== "admin" && role !== undefined && <UnlockCard slug={slug} current={role} />}
      {role === "admin" && <Suspense fallback={null}><LeagueSettings slug={slug} /></Suspense>}

      <p className="muted small device-link"><Link to="/device">Seasons on this device</Link> · kept only in this browser, demos, importing a file, and other leagues</p>
    </main>
    </>
  );
}

/** `only` limits the choice (History asks for Full stats or admin). */
export function UnlockCard({ slug, current, only }: { slug: string; current: Role | null; only?: Role[] }) {
  const roles = (["stat", "view", "admin"] as Role[]).filter((r) => r !== current && (!only || only.includes(r)));
  const [picked, setWhich] = useState<Role>(roles[0] ?? "admin");
  // Once this device unlocks, its own role leaves the choice.
  const which = roles.includes(picked) ? picked : roles[0] ?? "admin";
  const [password, setPassword] = useState("");
  const [stay, setStay] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <section className="card">
      <h2>Unlock this device</h2>
      <p className="muted small">It stays unlocked while it's being used, and locks itself after 3 hours without use.</p>
      <div className="seg" role="group" aria-label="Unlock for">
        {roles.map((r) => <button key={r} aria-pressed={which === r} onClick={() => setWhich(r)}>{ROLE_LABEL[r]}</button>)}
      </div>
      <p className="muted small">{ROLE_NOTE[which]}</p>
      <div className="row gap-sm wrap unlock-row">
        <input type="password" aria-label={`${ROLE_LABEL[which]} password`} placeholder="Password" value={password}
          onChange={(e) => { setPassword(e.target.value); setError(null); }} />
        <button className="primary" aria-busy={busy} disabled={!password || busy} onClick={async () => {
          setBusy(true);
          try { await unlock(slug, which, password, which === "admin" && stay); setPassword(""); setError(null); }
          catch (e) { setError((e as Error).message); }
          setBusy(false);
        }}>Unlock</button>
      </div>
      {which === "admin" && (
        <label className="check small"><input type="checkbox" checked={stay} onChange={(e) => setStay(e.target.checked)} /> Stay logged in as admin on this device
          <span className="muted"> (only on your own device: it won't lock itself)</span></label>
      )}
      {error && <p className="error">{error}</p>}
    </section>
  );
}
