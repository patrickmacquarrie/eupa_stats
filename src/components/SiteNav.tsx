import { Link } from "react-router-dom";

/**
 * The site's three places, in the band's right corner: player stats, Track Stats and admin. On the
 * public pages, Track Stats is the bright button, for the volunteers with the tablets.
 */
export function SiteNav({ current }: { current: "stats" | "entry" | "admin" }) {
  const items: [typeof current, string, string][] = [["stats", "/", "Player stats"], ["entry", "/stats", "Track Stats"], ["admin", "/admin", "Admin"]];
  return (
    <nav className="site-nav" aria-label="EUPA Stats">
      {items.filter(([k]) => k !== current).map(([k, to, label]) => (
        <Link key={k} to={to} className={current === "stats" && k === "entry" ? "track-stats" : undefined}>{label}</Link>
      ))}
    </nav>
  );
}
