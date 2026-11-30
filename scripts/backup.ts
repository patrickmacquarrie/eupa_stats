// Daily backup of every online league: `npm run backup -- <folder>` (run by .github/workflows/backup.yml).
//
// Seasons, recordings, deleted recordings and history are behind the league's passwords, so the
// backup unlocks each league as Full stats with BACKUP_PASSWORD (read-only: it can't change
// anything), saves everything, and locks again. A league that password doesn't open is saved as
// anyone sees it: its details and public pages. Each season is written in the app's export format,
// so restoring one is "Import" on Seasons on this device (#/device). With FIRESTORE_EMULATOR_HOST set, it uses the
// emulators.
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth, signInAnonymously } from "firebase/auth";
import { collection, connectFirestoreEmulator, deleteDoc, doc, getDoc, getDocs, getFirestore, setDoc, type Firestore } from "firebase/firestore";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { config } from "../src/lib/firebaseConfig";
import { assemble, type RecordingDoc } from "../src/lib/onlineShape";
import type { Season } from "../src/lib/season";

export interface BackupFile { path: string; data: unknown }
export interface Backup { files: BackupFile[]; /** Leagues saved as the public sees them, because the password didn't open them. */ publicOnly: string[] }

const fileName = (s: string) => s.replace(/[^\p{L}\p{N} ._-]+/gu, "-").trim() || "season";
const keyOf = (salt: string, password: string) => createHash("sha256").update(`${salt}:${password}`).digest("hex");

/**
 * Every league's details and every season, assembled the way the app exports it. `uid` is the
 * signed-in device the backup unlocks as; without it or a password, only public pages are saved.
 */
export async function backupAll(db: Firestore, unlock?: { uid: string; password: string }): Promise<Backup> {
  const files: BackupFile[] = [], publicOnly: string[] = [];
  for (const league of (await getDocs(collection(db, "leagues"))).docs) {
    const slug = league.id, { salt } = league.data() as { salt: string };
    files.push({ path: `${slug}/league.json`, data: league.data() });
    const me = unlock && doc(db, "leagues", slug, "members", unlock.uid);
    const opened = !!me && await setDoc(me, { role: "view", key: keyOf(salt, unlock!.password), at: new Date() }).then(() => true, () => false);
    try {
      if (!opened) {
        publicOnly.push(slug);
        for (const p of (await getDocs(collection(db, "leagues", slug, "public"))).docs) files.push({ path: `${slug}/public/${p.id}.json`, data: p.data() });
        continue;
      }
      for (const s of (await getDocs(collection(db, "leagues", slug, "seasons"))).docs) {
        const recs = (await getDocs(collection(db, "leagues", slug, "seasons", s.id, "recordings"))).docs.map((d) => {
          const r = d.data() as RecordingDoc & { updatedAt?: unknown };
          delete r.updatedAt;
          return r;
        });
        const season = assemble(s.data() as Season, recs);
        files.push({ path: `${slug}/${fileName(season.name)} (${s.id}).json`, data: season });
        // Deleted recordings, as they sit in the bin (each restores from Admin → Recordings while it's there).
        const bin = (await getDocs(collection(db, "leagues", slug, "seasons", s.id, "bin"))).docs.map((d) => ({ id: d.id, ...d.data() }));
        if (bin.length) files.push({ path: `${slug}/${fileName(season.name)} (${s.id}) deleted recordings.json`, data: bin });
      }
      // History, in the format its Seasons tab downloads and imports.
      const history = (await getDocs(collection(db, "leagues", slug, "history"))).docs.map((d) => d.data());
      if (history.length) {
        const names = (await getDoc(doc(db, "leagues", slug, "meta", "history"))).data();
        files.push({ path: `${slug}/history.json`, data: { kind: "eupa-history", v: 1, league: slug, exportedAt: new Date().toISOString(), seasons: history, ...(names ? { names } : {}) } });
      }
    } finally {
      // Lock again, so the backup's device doesn't stay unlocked.
      if (opened) await deleteDoc(me!).catch(() => {});
    }
  }
  return { files, publicOnly };
}

async function main(out: string) {
  const emulator = process.env.FIRESTORE_EMULATOR_HOST;
  const app = initializeApp(emulator ? { ...config, projectId: "demo-eupa-stats", apiKey: "demo-key" } : config);
  const db = getFirestore(app);
  if (emulator) { const [host, port] = emulator.split(":"); connectFirestoreEmulator(db, host, Number(port)); }
  const password = process.env.BACKUP_PASSWORD ?? "";
  let unlock: { uid: string; password: string } | undefined;
  if (password) {
    const auth = getAuth(app);
    if (process.env.FIREBASE_AUTH_EMULATOR_HOST) connectAuthEmulator(auth, `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`, { disableWarnings: true });
    // Signed in like a browser (anonymously), so it can unlock the way a device does.
    const user = await signInAnonymously(auth).then((c) => c.user, (e) => { console.log(`::warning title=Backup couldn't sign in::${(e as Error).message}`); return null; });
    if (user) unlock = { uid: user.uid, password };
  }
  const { files, publicOnly } = await backupAll(db, unlock);
  for (const f of files) {
    mkdirSync(join(out, f.path, ".."), { recursive: true });
    writeFileSync(join(out, f.path), JSON.stringify(f.data, null, 2));
  }
  const seasons = files.filter((f) => /\(.+\)\.json$/.test(f.path)).length;
  console.log(`Backed up ${files.filter((f) => f.path.endsWith("/league.json")).length} league(s) and ${seasons} season(s) to ${out}.`);
  if (publicOnly.length) {
    // A GitHub Actions warning, shown on the run's page.
    const why = !password ? "BACKUP_PASSWORD isn't set, so this saved only the public pages of" : unlock ? "BACKUP_PASSWORD doesn't open" : "It couldn't sign in, so this saved only the public pages of";
    console.log(`::warning title=Backup incomplete::${why} ${publicOnly.join(", ")}. Set the repository secret BACKUP_PASSWORD to the league's Full stats password (README, "Who owns what").`);
  }
  process.exit(0);   // Firestore keeps its connection open otherwise
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main(process.argv[2] ?? "backup").catch((e) => { console.error(e); process.exit(1); });
}
