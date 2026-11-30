// The league's own settings, on the league page for its admins: its name, its three passwords, and
// locking this device. Which season is on the main page is set from that season's Admin → Setup.
// Loaded only with Firebase.
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { changePassword, getLeague, lock, passwordProblem, renameLeague, type Role } from "../lib/league";
import { rememberLeague } from "../lib/recentLeagues";
import { setMain, watchMain, type MainSeason } from "../lib/site";

export const ROLE_LABEL: Record<Role, string> = { stat: "Stats entry", view: "Full stats", admin: "League admin" };
/** What each password opens, in a few words. */
export const ROLE_NOTE: Record<Role, string> = {
  stat: "Track Stats and the games' box scores. For the volunteers with the tablets.",
  view: "Every page with every stat and salary, read-only. For anyone who wants the full numbers.",
  admin: "Everything, including changes.",
};

export default function LeagueSettings({ slug }: { slug: string }) {
  const nav = useNavigate();
  const [name, setName] = useState<string | null>(null);
  const [saved, setSaved] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { getLeague(slug).then((l) => { if (l) { setName(l.name); setSaved(l.name); } }).catch(() => {}); }, [slug]);

  return (
    <section className="card league-settings" aria-labelledby="league-title">
      <h2 id="league-title">League settings</h2>
      <p className="muted small">At the link name <code>{slug}</code>. These apply to all its seasons.</p>
      {name !== null && (
        <div className="row gap-sm wrap unlock-row">
          <label className="field inline"><span>League name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} /></label>
          <button disabled={!name.trim() || name.trim() === saved} onClick={async () => {
            setMsg(null); setError(null);
            try { await renameLeague(slug, name); setSaved(name.trim()); rememberLeague(slug, name.trim()); setMsg("League renamed."); }
            catch (e) { setError((e as Error).message); }
          }}>Rename</button>
        </div>
      )}
      <Passwords slug={slug} onMessage={(m, e) => { setMsg(m); setError(e); }} />
      {msg && <p className="ok-text">{msg}</p>}
      {error && <p className="error">{error}</p>}
      <p className="small">
        <button className="link" onClick={async () => { await lock(slug); nav(`/l/${slug}`); }}>Lock this device</button>
        <span className="muted"> · it'll need a password again to record or change anything.</span>
      </p>
    </section>
  );
}

/** Admin → Setup of an online season: whether it's on the main page, and where the league's settings are. */
export function MainPageCard({ slug, sid }: { slug: string; sid: string }) {
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <section className="card main-page-card" aria-labelledby="main-page-title">
      <h2 id="main-page-title">Main page</h2>
      <MainPageSetting slug={slug} sid={sid} onMessage={(m, e) => { setMsg(m); setError(e); }} />
      {msg && <p className="ok-text">{msg}</p>}
      {error && <p className="error">{error}</p>}
      <p className="muted small">The league's name and passwords are on the <Link to={`/l/${slug}`}>league page</Link>.</p>
    </section>
  );
}

/** Whether this season is the one at the site's main address (and where /stats sends tablets). */
function MainPageSetting({ slug, sid, onMessage }: { slug: string; sid: string; onMessage: (msg: string | null, error: string | null) => void }) {
  const [main, setMainState] = useState<MainSeason | null | undefined>(undefined);
  useEffect(() => watchMain(setMainState, () => setMainState(null)), []);
  if (main === undefined) return null;
  const here = main?.league === slug && main.season === sid;
  return (
    <>
      {here ? (
        <p className="small">This season is on the main page: player stats at the site's address, and Track Stats at <code>/stats</code>.</p>
      ) : (
        <div className="row gap-sm wrap">
          <p className="small grow">{main ? "Another season is on the main page." : "No season is on the main page yet."} The main page shows its player stats, and tablets at <code>/stats</code> record into it.</p>
          <button onClick={() => setMain({ league: slug, season: sid }).then(() => onMessage("This season is now on the main page.", null))
            .catch((e) => onMessage(null, (e as { code?: string }).code === "permission-denied" ? "Another league's season is on the main page; only its admin can change that." : (e as Error).message))}>
            Show this season on the main page</button>
        </div>
      )}
    </>
  );
}

/** Change any of the passwords. Devices that unlocked with the old one are locked out at once. */
export function Passwords({ slug, onMessage }: { slug: string; onMessage: (msg: string | null, error: string | null) => void }) {
  const [pw, setPw] = useState<Record<Role, string>>({ stat: "", view: "", admin: "" });
  const change = async (role: Role) => {
    onMessage(null, null);
    try {
      await changePassword(slug, role, pw[role]);
      setPw({ ...pw, [role]: "" });
      onMessage(`${ROLE_LABEL[role]} password changed. Every device that used the old one has to enter the new one.`, null);
    } catch (e) { onMessage(null, (e as Error).message); }
  };
  return (
    <>
      <h3>Passwords</h3>
      <p className="muted small">Changing a password locks out every device that unlocked with the old one. Full stats works once you set its password here.</p>
      {(["stat", "view", "admin"] as Role[]).map((r) => (
        <div key={r} className="row gap-sm wrap unlock-row">
          <label className="field inline"><span>New {ROLE_LABEL[r].toLowerCase()} password</span>
            <input type="password" autoComplete="new-password" value={pw[r]} onChange={(e) => setPw({ ...pw, [r]: e.target.value })} />
            <small className="muted">{ROLE_NOTE[r]}</small></label>
          <button disabled={!!passwordProblem(pw[r])} onClick={() => change(r)}>{r === "view" ? "Save" : "Change"}</button>
        </div>
      ))}
    </>
  );
}
