// Leagues online: a league has a name, a link name ("eupa-fall") and seasons. Anyone can read its
// name and its public pages. Three passwords unlock more: stats entry (Track Stats and the games),
// Full stats (every stat and salary, read-only) and admin (everything). See firestore.rules for how
// the passwords are checked without a server.
import {
  collection, deleteDoc, doc, getDoc, getDocFromServer, getDocs, onSnapshot, query, serverTimestamp, setDoc, updateDoc, waitForPendingWrites, where, writeBatch,
} from "firebase/firestore";
import { forgetUnlock, rememberUnlock } from "./autoLock";
import { deviceId, firebase } from "./firebase";
import { passwordProblem, slugProblem } from "./leagueForm";

export type Role = "stat" | "view" | "admin";
/** The field in secrets/keys that holds each role's key. */
const KEY_FIELD: Record<Role, string> = { stat: "statKey", view: "viewKey", admin: "adminKey" };
export interface League { slug: string; name: string; salt: string; seasons: { id: string; name: string }[] }

export { passwordProblem, slugProblem } from "./leagueForm";

/** The key stored for a password: sha256 of the league's salt and the password, as hex. */
export async function keyOf(salt: string, password: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${salt}:${password}`));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const randomSalt = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");

export const leagueRef = (slug: string) => doc(firebase().db, "leagues", slug);
const keysRef = (slug: string) => doc(firebase().db, "leagues", slug, "secrets", "keys");
const memberRef = (slug: string, uid: string) => doc(firebase().db, "leagues", slug, "members", uid);

export async function getLeague(slug: string): Promise<League | null> {
  const s = await getDoc(leagueRef(slug));
  return s.exists() ? (s.data() as League) : null;
}

/** A league's details, live (null when there's no such league). Works offline from this device's copy. */
export function watchLeague(slug: string, onLeague: (l: League | null) => void, onError: (e: Error) => void) {
  return onSnapshot(leagueRef(slug), (s) => onLeague(s.exists() ? (s.data() as League) : null), onError);
}

/**
 * Creates the league, its passwords, and makes this device its first admin, in one write. The Full
 * stats password is optional here; an admin can set it later.
 */
export async function createLeague(slug: string, name: string, statPassword: string, adminPassword: string, viewPassword = "") {
  const problem = slugProblem(slug) ?? passwordProblem(statPassword) ?? passwordProblem(adminPassword) ?? (viewPassword ? passwordProblem(viewPassword) : null);
  if (problem) throw new Error(problem);
  if (new Set([statPassword, adminPassword, ...(viewPassword ? [viewPassword] : [])]).size < (viewPassword ? 3 : 2)) throw new Error("Use a different password for each kind of access.");
  const uid = await deviceId();
  if (await getLeague(slug)) throw new Error(`There's already a league called “${slug}”. Choose another link name.`);
  const salt = randomSalt();
  const [statKey, adminKey, viewKey] = await Promise.all([keyOf(salt, statPassword), keyOf(salt, adminPassword), viewPassword ? keyOf(salt, viewPassword) : null]);
  const b = writeBatch(firebase().db);
  b.set(leagueRef(slug), { slug, name: name.trim(), salt, seasons: [], createdAt: serverTimestamp() });
  b.set(keysRef(slug), viewKey ? { statKey, adminKey, viewKey } : { statKey, adminKey });
  b.set(memberRef(slug, uid), { role: "admin", key: adminKey, at: serverTimestamp() });
  await b.commit();
  rememberUnlock(slug, "admin", false);
}

/** Unlocks this device for a role. A wrong password is refused by the rules. */
/**
 * Unlocks this device. It locks again after 3 hours without use (src/lib/autoLock.ts) unless it's
 * an admin who chose `stay`.
 */
export async function unlock(slug: string, role: Role, password: string, stay = false) {
  const league = await getLeague(slug);
  if (!league) throw new Error("That league doesn't exist.");
  const uid = await deviceId();
  try {
    await setDoc(memberRef(slug, uid), { role, key: await keyOf(league.salt, password), at: serverTimestamp() });
  } catch (e) {
    if ((e as { code?: string }).code === "permission-denied") throw new Error("That password isn't right.");
    throw e;
  }
  rememberUnlock(slug, role, stay);
}

/** Forgets this device's unlock. */
export async function lock(slug: string) {
  await deleteDoc(memberRef(slug, await deviceId()));
  forgetUnlock(slug);
}

/**
 * Auto-lock (src/lib/autoLock.ts): locks this device in each of these leagues, and the main
 * season's, unless it's an admin in `stay`. Asks the server, so only with a signal; anything this
 * device recorded offline is sent first. False when it couldn't finish; it's tried again later.
 */
export async function lockIdle(slugs: string[], stay: Set<string>): Promise<boolean> {
  const db = firebase().db;
  const uid = await deviceId();
  const all = new Set(slugs);
  try {
    const main = await getDocFromServer(doc(db, "site", "main"));
    if (main.exists()) all.add(main.data().league as string);
  } catch { return false; }
  for (const slug of all) {
    let mine;
    try { mine = await getDocFromServer(memberRef(slug, uid)); } catch { return false; }
    if (!mine.exists() || (stay.has(slug) && mine.data().role === "admin")) continue;
    const sent = await Promise.race([waitForPendingWrites(db).then(() => true), new Promise<boolean>((r) => setTimeout(() => r(false), 10_000))]);
    if (!sent) return false;
    await deleteDoc(memberRef(slug, uid));
  }
  return true;
}

/**
 * Admin: changes one password. Devices unlocked with the old one stop working at once (the rules
 * compare keys); their records are also removed so they're asked for the new password.
 */
export async function changePassword(slug: string, role: Role, password: string) {
  const problem = passwordProblem(password);
  if (problem) throw new Error(problem);
  const league = await getLeague(slug);
  if (!league) throw new Error("That league doesn't exist.");
  const uid = await deviceId();
  const key = await keyOf(league.salt, password);
  const old = await getDocs(query(collection(firebase().db, "leagues", slug, "members"), where("role", "==", role)));
  const b = writeBatch(firebase().db);
  b.update(keysRef(slug), { [KEY_FIELD[role]]: key });
  for (const m of old.docs) if (m.id !== uid) b.delete(m.ref);
  // An admin changing the admin password stays unlocked with the new one.
  if (role === "admin") b.set(memberRef(slug, uid), { role, key, at: serverTimestamp() });
  await b.commit();
}

/** Admin: renames the league (its link name stays). */
export async function renameLeague(slug: string, name: string) {
  if (!name.trim()) throw new Error("Give the league a name.");
  await updateDoc(leagueRef(slug), { name: name.trim() });
}

/** This device's role in a league, live: "admin", "view", "stat", or null when locked. */
export function watchRole(slug: string, onRole: (r: Role | null) => void) {
  let stop = () => {};
  let live = true;
  deviceId().then((uid) => {
    if (!live) return;
    // Only what the server has accepted: an unlock with a wrong password shows up locally for a
    // moment before the rules refuse it.
    stop = onSnapshot(memberRef(slug, uid), { includeMetadataChanges: true }, (s) => {
      if (s.metadata.hasPendingWrites) return;
      onRole(s.exists() ? (s.data().role as Role) : null);
    }, () => onRole(null));
  });
  return () => { live = false; stop(); };
}
