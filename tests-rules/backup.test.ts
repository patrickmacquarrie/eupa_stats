// The daily backup, against the Firestore emulator and the real rules: npm run test:rules
import { initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, type Firestore } from "firebase/firestore";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";
import { backupAll } from "../scripts/backup";
import { split, stable } from "../src/lib/onlineShape";
import { seasonFromFixture, seasonFromJson } from "../src/lib/season";

let env: RulesTestEnvironment;
beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-eupa-stats",
    firestore: { rules: readFileSync("firestore.rules", "utf8"), host: "127.0.0.1", port: 8085 },
  });
});
afterAll(async () => { await env?.cleanup(); });

const SALT = "s4lt";
const key = (pw: string) => createHash("sha256").update(`${SALT}:${pw}`).digest("hex");

async function seed() {
  const fall = { ...seasonFromFixture(JSON.parse(readFileSync("fixtures/fall-2026.json", "utf8")), "Fall 2026").season, id: "fall26" };
  const { seasonDoc, recs } = split(fall);
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore() as unknown as Firestore;
    await setDoc(doc(db, "leagues/eupa"), { slug: "eupa", name: "EUPA", salt: SALT, seasons: [{ id: "fall26", name: "Fall 2026" }] });
    await setDoc(doc(db, "leagues/eupa/secrets/keys"), { statKey: key("stat"), adminKey: key("admin"), viewKey: key("full-stats") });
    await setDoc(doc(db, "leagues/eupa/members/tablet"), { role: "stat", key: key("stat") });
    await setDoc(doc(db, "leagues/eupa/seasons/fall26"), seasonDoc);
    for (const [id, body] of recs) await setDoc(doc(db, "leagues/eupa/seasons/fall26/recordings", id), { uid: "tablet", status: "finished", ...body, updatedAt: new Date() });
    await setDoc(doc(db, "leagues/eupa/seasons/fall26/bin/x__1"), { uid: "tablet", binnedBy: "tablet", recId: "x", binnedAtMs: 1, why: "discarded", date: "2026-11-26", team: "A", opp: "B", events: [] });
    await setDoc(doc(db, "leagues/eupa/public/fall26"), { v: 1, season: "Fall 2026", rows: [] });
    await setDoc(doc(db, "leagues/eupa/history/sheet-1"), { v: 1, id: "sheet-1", name: "2025 S1", source: "sheet", players: [], teams: [] });
  });
  return fall;
}

it("with the Full stats password, saves every season in the app's export format, the bin and the history, then locks again", async () => {
  const fall = await seed();
  const { files, publicOnly } = await backupAll(env.authenticatedContext("backup").firestore() as unknown as Firestore, { uid: "backup", password: "full-stats" });
  expect(publicOnly).toEqual([]);
  expect(files.map((f) => f.path).sort()).toEqual(["eupa/Fall 2026 (fall26) deleted recordings.json", "eupa/Fall 2026 (fall26).json", "eupa/history.json", "eupa/league.json"]);
  expect(files.find((f) => f.path.includes("deleted"))!.data).toEqual([expect.objectContaining({ id: "x__1", why: "discarded" })]);
  expect(files.find((f) => f.path.endsWith("history.json"))!.data).toEqual(expect.objectContaining({ kind: "eupa-history", seasons: [expect.objectContaining({ id: "sheet-1" })] }));
  expect(JSON.stringify(files)).not.toContain(key("admin"));

  // The season file imports, with every play.
  const data = JSON.parse(JSON.stringify(files.find((f) => f.path.includes("fall26)."))!.data));
  const { season } = seasonFromJson(data, "x");
  expect(season.name).toBe("Fall 2026");
  expect(season.input.events.map((e) => stable(e)).sort()).toEqual(fall.input.events.map((e) => stable(e)).sort());

  // Its unlock is gone afterwards.
  let member = true;
  await env.withSecurityRulesDisabled(async (c) => { member = (await getDoc(doc(c.firestore(), "leagues/eupa/members/backup"))).exists(); });
  expect(member).toBe(false);
});

it("without a password that opens the league, saves only what anyone can see", async () => {
  await seed();
  for (const unlock of [undefined, { uid: "backup", password: "wrong" }]) {
    const { files, publicOnly } = await backupAll(env.authenticatedContext("backup").firestore() as unknown as Firestore, unlock);
    expect(publicOnly).toEqual(["eupa"]);
    expect(files.map((f) => f.path).sort()).toEqual(["eupa/league.json", "eupa/public/fall26.json"]);
  }
});
