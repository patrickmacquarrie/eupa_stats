import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { HashRouter, Navigate, NavLink, Outlet, Route, Routes, useLocation, useNavigate, useParams } from "react-router-dom";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { adminCounts } from "./lib/review";
import { mayOpen } from "./lib/access";
import { ConfirmHost } from "./lib/confirm";
import { SeasonProvider, useSeason } from "./lib/SeasonContext";
import { downloadJson, listSeasons } from "./lib/store";
import { Loading } from "./components/Loading";

// Each screen loads when first opened, so the recorder on a tablet doesn't wait for the rest.
const GameDetail = lazy(() => import("./pages/GameDetail").then((m) => ({ default: m.GameDetail })));
const Games = lazy(() => import("./pages/Games").then((m) => ({ default: m.Games })));
const Home = lazy(() => import("./pages/Home").then((m) => ({ default: m.Home })));
const Names = lazy(() => import("./pages/Names").then((m) => ({ default: m.Names })));
const NewSeason = lazy(() => import("./pages/NewSeason").then((m) => ({ default: m.NewSeason })));
const Overview = lazy(() => import("./pages/Overview").then((m) => ({ default: m.Overview })));
const PlayerDetail = lazy(() => import("./pages/PlayerDetail").then((m) => ({ default: m.PlayerDetail })));
const Players = lazy(() => import("./pages/Players").then((m) => ({ default: m.Players })));
const Record = lazy(() => import("./pages/Record").then((m) => ({ default: m.Record })));
const Recordings = lazy(() => import("./pages/Recordings").then((m) => ({ default: m.Recordings })));
const Setup = lazy(() => import("./pages/Setup").then((m) => ({ default: m.Setup })));
const Stats = lazy(() => import("./pages/Stats").then((m) => ({ default: m.Stats })));
const AdminFrame = lazy(() => import("./pages/Admin").then((m) => ({ default: m.AdminFrame })));
const AdminReview = lazy(() => import("./pages/Admin").then((m) => ({ default: m.AdminReview })));
const NewLeague = lazy(() => import("./pages/League").then((m) => ({ default: m.NewLeague })));
const LeagueHome = lazy(() => import("./pages/League").then((m) => ({ default: m.LeagueHome })));
const MainPage = lazy(() => import("./pages/Entry").then((m) => ({ default: m.MainPage })));
const StatsEntry = lazy(() => import("./pages/Entry").then((m) => ({ default: m.StatsEntry })));
const AdminEntry = lazy(() => import("./pages/Entry").then((m) => ({ default: m.AdminEntry })));
const PublicPage = lazy(() => import("./pages/PublicPage").then((m) => ({ default: m.PublicPage })));
const OnlineSeasonProvider = lazy(() => import("./lib/OnlineSeason"));
const Subs = lazy(() => import("./pages/Subs").then((m) => ({ default: m.Subs })));
const Rankings = lazy(() => import("./pages/Rankings").then((m) => ({ default: m.Rankings })));
const Trades = lazy(() => import("./pages/Trades").then((m) => ({ default: m.Trades })));
const HistoryShell = lazy(() => import("./pages/History").then((m) => ({ default: m.HistoryShell })));
const HistoryAllTime = lazy(() => import("./pages/History").then((m) => ({ default: m.HistoryAllTime })));
const HistorySeasons = lazy(() => import("./pages/History").then((m) => ({ default: m.HistorySeasons })));
const HistorySeasonPage = lazy(() => import("./pages/History").then((m) => ({ default: m.HistorySeasonPage })));
const HistoryPlayerPage = lazy(() => import("./pages/History").then((m) => ({ default: m.HistoryPlayerPage })));
const HistoryMetaPage = lazy(() => import("./pages/History").then((m) => ({ default: m.HistoryMetaPage })));
const HistoryImport = lazy(() => import("./pages/History").then((m) => ({ default: m.HistoryImport })));

/** Catches crashes outside a season (Seasons, New season) and pages that fail to load; resets on navigation. */
function RouteBoundary({ children }: { children: ReactNode }) {
  return <ErrorBoundary reset={useLocation().pathname}>{children}</ErrorBoundary>;
}

// Hash routing keeps the build a plain folder of static files: no server rewrites needed.
export function App() {
  return (
    <HashRouter>
      <ConfirmHost />
      <RouteBoundary>
      <Suspense fallback={<Loading pad />}>
      <Routes>
        {/* The main page is the main season's player stats; tablets use /stats; /admin is the main
            league's page; /device the seasons kept only in this browser. */}
        <Route path="/" element={<MainPage />} />
        <Route path="/stats" element={<StatsEntry />} />
        <Route path="/admin" element={<AdminEntry />} />
        <Route path="/device" element={<Home />} />
        <Route path="/new" element={<NewSeason />} />
        <Route path="/new-league" element={<NewLeague />} />
        <Route path="/l/:slug" element={<LeagueHome />} />
        <Route path="/l/:slug/p/:sid" element={<PublicPage />} />
        {/* League history: admins only (the page asks for the admin password otherwise). */}
        <Route path="/l/:slug/history" element={<HistoryShell />}>
          <Route index element={<HistoryAllTime />} />
          <Route path="seasons" element={<HistorySeasons />} />
          <Route path="seasons/:hid" element={<HistorySeasonPage />} />
          <Route path="players/:name" element={<HistoryPlayerPage />} />
          <Route path="names" element={<HistoryMetaPage />} />
          <Route path="import" element={<HistoryImport />} />
        </Route>
        <Route path="/s/:id" element={<SeasonShell />}>{seasonRoutes()}</Route>
        <Route path="/l/:slug/s/:sid" element={<OnlineSeasonShell />}>{seasonRoutes()}</Route>
        <Route path="*" element={<p className="pad">Page not found. <a href="#/">Player stats</a> · <a href="#/admin">League</a></p>} />
      </Routes>
      </Suspense>
      </RouteBoundary>
    </HashRouter>
  );
}

/** The screens of a season, the same whether it's kept in this browser or online. */
function seasonRoutes() {
  return (
    <>
      <Route index element={<Overview />} />
      <Route path="record" element={<Record />} />
      <Route path="players" element={<Players />} />
      <Route path="players/:name" element={<PlayerDetail />} />
      <Route path="rankings" element={<Rankings />} />
      <Route path="games" element={<Games />} />
      <Route path="games/:week/:a/:b" element={<GameDetail />} />
      <Route path="stats" element={<Stats />} />
      {/* Admin screens are flat routes, not nested, so their "../games" links still reach the season. */}
      <Route path="admin" element={<AdminFrame><AdminReview /></AdminFrame>} />
      <Route path="admin/names" element={<AdminFrame><Names /></AdminFrame>} />
      <Route path="admin/subs" element={<AdminFrame><Subs /></AdminFrame>} />
      <Route path="admin/trades" element={<AdminFrame><Trades /></AdminFrame>} />
      <Route path="admin/recordings" element={<AdminFrame><Recordings /></AdminFrame>} />
      <Route path="admin/setup" element={<AdminFrame><Setup /></AdminFrame>} />
      {/* Old addresses, from bookmarks and earlier links. */}
      {["names", "subs", "recordings", "setup"].map((p) => <Route key={p} path={p} element={<Navigate to={`../admin/${p}`} replace />} />)}
    </>
  );
}

/** A season kept online. Firebase loads with it, not with the rest of the app. */
function OnlineSeasonShell() {
  const { slug = "", sid = "" } = useParams();
  const { pathname } = useLocation();
  return (
    <ErrorBoundary reset={`${slug}/${sid}`}>
      <Suspense fallback={<Loading pad label="Loading season…" />}>
        <OnlineSeasonProvider slug={slug} sid={sid}>
          <Header />
          <SeasonScreen reset={pathname} />
        </OnlineSeasonProvider>
      </Suspense>
    </ErrorBoundary>
  );
}

function SeasonShell() {
  const { id = "" } = useParams();
  const { pathname } = useLocation();
  return (
    <ErrorBoundary reset={id}>
      <SeasonProvider id={id}>
        <Header />
        <SeasonScreen reset={pathname} />
      </SeasonProvider>
    </ErrorBoundary>
  );
}

/** One screen's crash stays in that screen; the header and the season remain usable. */
function SeasonScreen({ reset }: { reset: string }) {
  const { season, base, canAdmin, canRecord, canSeeAll } = useSeason();
  const { pathname } = useLocation();
  // A page this device can't open (an old link, say) goes to its own first page instead.
  const page = pathname.startsWith(base) ? pathname.slice(base.length).replace(/^\//, "") : "";
  if (!mayOpen(page, { canAdmin, canRecord, canSeeAll })) return <Navigate to={base + (canSeeAll ? "" : "/games")} replace />;
  return (
    <ErrorBoundary reset={reset} onExport={canAdmin ? () => downloadJson(`${season.name}.json`, season) : undefined}>
      <Suspense fallback={<Loading pad />}><Outlet /></Suspense>
    </ErrorBoundary>
  );
}

function Header() {
  const { season, nameIssueCount, open, result, base, canAdmin, canRecord, canSeeAll, online: league } = useSeason();
  const online = useOnline();
  const admin = adminCounts(open, nameIssueCount, result.warnings.length, league?.unfinished.length).total;
  // Admins see every tab; Full stats every page without Admin; stats entry the games, each with its box score.
  const tabs: [string, string][] = canAdmin
    ? [["", "Overview"], ["/players", "Players"], ["/rankings", "Rankings"], ["/games", "Games"], ["/stats", "Public page"], ["/admin", "Admin"]]
    : canSeeAll ? [["", "Overview"], ["/players", "Players"], ["/rankings", "Rankings"], ["/games", "Games"]]
    : [["/games", "Games"]];
  return (
    <header className="app-header">
      <div className="header-bar">
        <div className="header-top">
          <BackButton />
          {/* The logo goes to the league's page (a season kept in this browser: this browser's seasons). */}
          <NavLink to={league ? `/l/${league.slug}` : "/device"} className="brand" aria-label={league ? "The league's page" : "Seasons on this device"}><span className="brand-badge">EUPA</span>Stats</NavLink>
          <SeasonSwitcher />
          <span className="grow" />
          {!online && <span className="offline-pill" title="Everything still saves on this device">Offline</span>}
          {/* What this device can do. */}
          {league?.role && <span className="role-pill" title="This device's access to the league">{{ admin: "Admin", view: "Full stats", stat: "Stats entry" }[league.role]}</span>}
          {/* The whole season, salaries and all, for an admin to keep or move. */}
          {canAdmin && <button className="small-btn" onClick={() => downloadJson(`${season.name}.json`, season)}>Export</button>}
        </div>
      </div>
      <div className="tab-bar">
        <div className="tab-row">
          <nav className="tabs">
            {tabs.map(([to, label]) => <NavLink key={to} to={base + to} end={to === ""}>
              {label}{to === "/admin" && admin > 0 && <span className="badge alert" aria-label={`${admin} to review`}>{admin}</span>}
            </NavLink>)}
            {league && canSeeAll && <NavLink to={`/l/${league.slug}/history`}>History</NavLink>}
          </nav>
          {canRecord && <NavLink to={base + "/record"} className="track-stats">Track Stats</NavLink>}
        </div>
      </div>
    </header>
  );
}

/**
 * The season's name, and with other seasons to go to (the league's, or this browser's), a menu of
 * them that opens the same page in the one picked.
 */
function SeasonSwitcher() {
  const { season, base, online } = useSeason();
  const nav = useNavigate();
  const [list, setList] = useState<{ id: string; name: string }[] | null>(null);
  const slug = online?.slug;
  useEffect(() => {
    let live = true;
    const got = (xs: { id: string; name: string }[]) => live && setList(xs);
    if (slug) import("./lib/league").then((m) => m.getLeague(slug)).then((l) => got(l ? [...l.seasons].reverse() : [])).catch(() => {});
    else listSeasons().then((ms) => got(ms.map(({ id, name }) => ({ id, name })))).catch(() => {});
    return () => { live = false; };
  }, [slug]);
  if (!list || !list.some((x) => x.id !== season.id)) return <span className="season-title">{season.name}</span>;
  // The page as the address has it now: right after a tab is tapped, while its screen loads, the
  // router still reports the previous one.
  const to = (id: string) => {
    const path = window.location.hash.replace(/^#/, "").split("?")[0];
    const page = path.startsWith(base) ? path.slice(base.length).replace(/^\//, "").split("/")[0] : "";
    return (slug ? `/l/${slug}/s/${id}` : `/s/${id}`) + (page ? `/${page}` : "");
  };
  const options = list.some((x) => x.id === season.id) ? list : [{ id: season.id, name: season.name }, ...list];
  return (
    <select className="season-title season-switch" aria-label="Season" value={season.id} onChange={(e) => nav(to(e.target.value))}>
      {options.map((x) => <option key={x.id} value={x.id}>{x.id === season.id ? season.name : x.name}</option>)}
    </select>
  );
}

/** One screen back, like the browser's Back; hidden on the first screen opened. */
function BackButton() {
  const nav = useNavigate();
  if (useLocation().key === "default") return null;
  return <button className="back-btn" onClick={() => nav(-1)} aria-label="Back" title="Back">←</button>;
}

function useOnline() {
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));
  useEffect(() => {
    const up = () => setOnline(true), down = () => setOnline(false);
    window.addEventListener("online", up); window.addEventListener("offline", down);
    return () => { window.removeEventListener("online", up); window.removeEventListener("offline", down); };
  }, []);
  return online;
}
