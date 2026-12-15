import { expect, test } from "@playwright/test";
import { fakeMasterSheetXlsx } from "../tests/masterSheetFixture";

// Two devices (separate browser contexts) on one league, against the Firebase emulators.
test("create a league, unlock a tablet with the stats password, and lock it out by changing it", async ({ browser }) => {
  const slug = `e2e-${Date.now().toString(36)}`;
  const admin = await (await browser.newContext()).newPage();
  const tablet = await (await browser.newContext()).newPage();
  const errors: string[] = [];
  for (const p of [admin, tablet]) p.on("pageerror", (e) => errors.push(e.message));

  // The admin creates the league and is unlocked as its admin.
  await admin.goto("/#/new-league");
  await admin.fill("#lg-name", "E2E League");
  await admin.fill("#lg-slug", slug);
  await admin.fill("#lg-stat", "tablet-pass");
  await admin.fill("#lg-admin", "admin-pass");
  await admin.fill("#lg-admin2", "admin-pass");
  await admin.click("text=Create league");
  await expect(admin.locator("h1")).toHaveText("E2E League");
  await expect(admin.locator("main")).toContainText("unlocked for league admin");

  // Another device can read the league but isn't unlocked; a wrong password is refused.
  await tablet.goto(`/#/l/${slug}`);
  await expect(tablet.locator("main")).toContainText("Anyone with this link can see");
  await tablet.fill('input[aria-label="Stats entry password"]', "nope");
  await tablet.getByRole("button", { name: "Unlock", exact: true }).click();
  await expect(tablet.locator(".error")).toHaveText("That password isn't right.");
  await tablet.fill('input[aria-label="Stats entry password"]', "tablet-pass");
  await tablet.getByRole("button", { name: "Unlock", exact: true }).click();
  await expect(tablet.locator("main")).toContainText("unlocked for stats entry");
  // The stats password doesn't open admin.
  await tablet.getByRole("button", { name: "League admin" }).click();
  await tablet.fill('input[aria-label="League admin password"]', "tablet-pass");
  await tablet.getByRole("button", { name: "Unlock", exact: true }).click();
  await expect(tablet.locator(".error")).toHaveText("That password isn't right.");

  // The admin changes the stats password: the tablet is locked out at once.
  await admin.getByLabel("New stats entry password").fill("new-tablet-pass");
  await admin.locator(".unlock-row", { hasText: "stats entry" }).getByRole("button", { name: "Change" }).click();
  await expect(admin.locator(".ok-text")).toContainText("Stats entry password changed");
  await expect(tablet.locator("main")).toContainText("Anyone with this link can see");

  // The league is listed on each device's own page.
  await tablet.goto("/#/device");
  await expect(tablet.locator(".leagues-online")).toContainText("E2E League");

  // A device unused for 3 hours locks itself the next time it's opened with a signal.
  const idle = (p: typeof admin) => p.evaluate(() => localStorage.setItem("eupa:last-use", String(Date.now() - 4 * 3600_000)));
  await tablet.goto(`/#/l/${slug}`);
  await tablet.fill('input[aria-label="Stats entry password"]', "new-tablet-pass");
  await tablet.getByRole("button", { name: "Unlock", exact: true }).click();
  await expect(tablet.locator("main")).toContainText("It locks itself after 3 hours without use");
  await idle(tablet); await tablet.reload();
  await expect(tablet.locator("main")).toContainText("Anyone with this link can see", { timeout: 15_000 });
  // An admin who ticked "Stay logged in" stays.
  await admin.getByRole("button", { name: "Lock this device" }).first().click();
  await admin.getByRole("button", { name: "League admin" }).click();
  await admin.fill('input[aria-label="League admin password"]', "admin-pass");
  await admin.getByLabel(/Stay logged in as admin/).check();
  await admin.getByRole("button", { name: "Unlock", exact: true }).click();
  await expect(admin.locator("main")).toContainText("unlocked for league admin, and stays logged in");
  await idle(admin); await admin.reload();
  await admin.waitForTimeout(3000);
  await expect(admin.locator("main")).toContainText("unlocked for league admin, and stays logged in");
  expect(errors).toEqual([]);
});

const ROSTER = ["Player\tGender\tTeam\tStarting Salary",
  "Ann Arbour\tF\tTeam A\t$2,000,000", "Al Ames\tM\tTeam A\t$1,500,000",
  "Bea Brook\tF\tTeam B\t$2,000,000", "Bo Birch\tM\tTeam B\t$1,500,000"].join("\n");
const tap = (page: import("@playwright/test").Page, player: string, button: string) =>
  page.click(`.prow:has(.pname:text-is("${player}")) >> button:text-is("${button}")`);

test("a season moved online gets a tablet's recording live, with and without a signal", async ({ browser }) => {
  const slug = `sync-${Date.now().toString(36)}`;
  const adminCtx = await browser.newContext(), tabletCtx = await browser.newContext();
  const admin = await adminCtx.newPage(), tablet = await tabletCtx.newPage();
  const errors: string[] = [];
  for (const p of [admin, tablet]) p.on("pageerror", (e) => errors.push(e.message));

  // A season made in the admin's browser, moved online into a league created in the same step.
  await admin.goto("/#/device");
  await admin.getByRole("link", { name: /New season/ }).click();
  await admin.fill("#ns-name", "Winter Online");
  await admin.fill("#ns-roster", ROSTER);
  await admin.fill("#ns-first", "2027-01-04"); await admin.fill("#ns-weeks", "4");
  await admin.click("text=Fill in weekly dates");
  await admin.click("text=Create season");
  await admin.click("nav.tabs >> text=Admin"); await admin.click(".subtabs >> text=Setup");
  await expect(admin.getByRole("button", { name: "Create a new league" })).toHaveAttribute("aria-pressed", "true");
  await admin.fill("#mv-name", "Sync League"); await admin.fill("#mv-slug", slug);
  await admin.fill("#mv-stat", "tablet-pass"); await admin.fill("#mv-admin", "admin-pass"); await admin.fill("#mv-admin2", "admin-pass");
  await admin.getByRole("button", { name: "Create the league and move this season" }).click();
  await expect(admin).toHaveURL(new RegExp(`/l/${slug}/s/`));
  await expect(admin.locator(".role-pill")).toHaveText("Admin");
  // The first season online goes on the main page (Admin → Setup).
  await admin.click("nav.tabs >> text=Admin"); await admin.click(".subtabs >> text=Setup");
  await expect(admin.locator(".main-page-card")).toContainText("This season is on the main page");
  // The logo leads to the league's page, with the league's settings.
  await admin.click(".brand");
  await expect(admin).toHaveURL(new RegExp(`/l/${slug}$`));
  await expect(admin.locator(".league-settings")).toContainText("New stats entry password");
  await admin.getByLabel("League name").fill("Sync League Online");
  await admin.getByRole("button", { name: "Rename" }).click();
  await expect(admin.locator(".league-settings .ok-text")).toHaveText("League renamed.");
  // The season being played comes first.
  await expect(admin.locator(".current-season")).toContainText("Winter Online");
  await admin.locator(".current-season").getByRole("link", { name: "Open the season" }).click();
  await expect(admin).toHaveURL(new RegExp(`/l/${slug}/s/[^/]+$`));

  // A browser that has never opened the league goes from /admin to its page, ready to unlock.
  const fresh = await (await browser.newContext()).newPage();
  fresh.on("pageerror", (e) => errors.push(e.message));
  await fresh.goto("/#/admin");
  await expect(fresh).toHaveURL(new RegExp(`/l/${slug}$`), { timeout: 15_000 });
  await expect(fresh.locator(".current-season")).toContainText("Winter Online");
  await expect(fresh.locator('input[type="password"]')).toBeVisible();
  await fresh.close();

  // The tablet opens /stats, unlocks once with the stats-entry password and lands in Track Stats,
  // with the Games tab beside it and nothing else.
  await tablet.goto("/#/stats");
  await tablet.getByLabel("Stats entry password").fill("tablet-pass");
  await tablet.getByRole("button", { name: "Unlock", exact: true }).click();
  await expect(tablet).toHaveURL(new RegExp(`/l/${slug}/s/[^/]+/record$`));
  await expect(tablet.locator(".role-pill")).toHaveText("Stats entry");
  await expect(tablet.locator("nav.tabs a")).toHaveText(["Games"]);

  // Started on the wrong date: Change setup moves the game before the first play, and the empty
  // recording already sent for the wrong date goes, so no phantom game is left behind.
  const recordingDates = async () => {
    const sid = tablet.url().match(/\/s\/([^/]+)\/record/)![1];
    const r = await fetch(`http://127.0.0.1:8085/v1/projects/demo-eupa-stats/databases/(default)/documents/leagues/${slug}/seasons/${sid}/recordings`,
      { headers: { Authorization: "Bearer owner" } });
    const j = (await r.json()) as { documents?: { fields: { date: { stringValue: string } } }[] };
    return (j.documents ?? []).map((d) => d.fields.date.stringValue).sort();
  };
  await tablet.fill('input[type="date"]', "2027-01-11");
  await tablet.click("text=Start recording");
  await expect.poll(recordingDates, { timeout: 15_000 }).toEqual(["2027-01-11"]);
  await tablet.getByRole("button", { name: "Change setup" }).click();
  await tablet.fill('input[type="date"]', "2027-01-04");
  await tablet.click("text=Save setup");
  await expect.poll(recordingDates, { timeout: 15_000 }).toEqual(["2027-01-04"]);

  // Record: each tap is saved on the tablet and synced to the league.
  await tap(tablet, "Ann Arbour", "Touch");
  await tap(tablet, "Al Ames", "Point");
  await expect(tablet.locator("[data-sync]")).toHaveText("Synced", { timeout: 15_000 });
  await admin.click("nav.tabs >> text=Games");
  await expect(admin.locator(".pill")).toHaveText("live", { timeout: 15_000 });

  // No signal: taps still save on the tablet and wait to sync.
  await tabletCtx.setOffline(true);
  await tap(tablet, "Ann Arbour", "D-Play");                 // on defense after the point: a block
  await tap(tablet, "Al Ames", "Touch");
  await tap(tablet, "Ann Arbour", "Point");
  await expect(tablet.locator("[data-sync]")).toHaveText("will sync when online", { timeout: 15_000 });
  await tablet.reload();                                        // even a reload keeps the game
  await expect(tablet.locator(".score-team strong").first()).toHaveText("2");
  await tabletCtx.setOffline(false);
  await expect(tablet.locator("[data-sync]")).toHaveText("Synced", { timeout: 20_000 });

  // The admin closes the season, so only the tablet can bring the public page up to date.
  const seasonUrl = admin.url(), publicUrl = seasonUrl.replace(/\/s\/([^/]+).*$/, "/p/$1");
  await admin.goto(`/#/l/${slug}`);
  await tap(tablet, "Ann Arbour", "D-Play");
  await tap(tablet, "Al Ames", "Touch");
  await tap(tablet, "Al Ames", "Point");                       // 3–0, after the admin left

  // Finish: a visitor with no password sees the public page, kept current by the tablet:
  // standings and player stats, never salaries.
  await tablet.click("text=Finish game");
  await tablet.click("text=Save to season");
  await expect(tablet.locator("h1")).toHaveText("Saved");
  const visitor = await (await browser.newContext()).newPage();
  visitor.on("pageerror", (e) => errors.push(e.message));
  await visitor.goto(publicUrl);
  await expect(visitor.locator(".pub-standings tbody tr").first()).toContainText("Team A", { timeout: 15_000 });
  await expect(visitor.locator(".pub-standings tbody tr").first()).toContainText("1–0");
  await expect(visitor.locator(".pub-standings tbody tr").first().locator("td").nth(2)).toHaveText("3", { timeout: 15_000 });
  await expect(visitor.locator(".pub")).toContainText("Ann Arbour");
  await expect(visitor.locator("body")).not.toContainText("$");
  // Each game's score, and each side's box score with positive stats only.
  await expect(visitor.locator(".pub-game summary").first()).toHaveText("Team A3–0Team B");
  await visitor.locator(".pub-game summary").first().click();
  await expect(visitor.locator(".pub-sides thead").first()).toHaveText("PlayerGA2ADTch");
  await expect(visitor.locator(".pub-sides").first()).toContainText("Al Ames");
  await expect(visitor.locator(".pub")).not.toContainText(/Throwaway|Drop/);
  // Without a password, the season itself isn't readable: its address shows this public page.
  await visitor.goto(seasonUrl);
  await expect(visitor).toHaveURL(new RegExp(`/l/${slug}/p/`));
  await expect(visitor.locator(".pub-standings")).toBeVisible();
  // The site's main address shows the same page.
  await visitor.goto("/");
  await expect(visitor.locator(".pub-standings tbody tr").first()).toContainText("1–0");
  // The header leads to stats entry and admin.
  await expect(visitor.locator(".site-nav a")).toHaveText(["Track Stats", "Admin"]);
  await visitor.locator(".site-nav").getByRole("link", { name: "Admin" }).click();
  await expect(visitor.locator("h1")).toHaveText("Sync League Online");
  await expect(visitor.locator(".site-nav a")).toHaveText(["Player stats", "Track Stats"]);

  // The tablet sees the game's box score, as stats entry does: plays per player, no salaries.
  await tablet.getByRole("link", { name: "Open the game" }).click();
  await expect(tablet.locator(".game-summary").first()).toContainText("Team A3–0 W");
  await expect(tablet.locator(".game-summary thead").first()).toHaveText("PlayerPointAssistTouchD-PlayThrowawayDropGSO+/-+/- (w/o GSO)");
  await expect(tablet.locator("main")).not.toContainText("$");

  // The admin sees the finished game, and the standings follow it.
  await admin.goto(seasonUrl);
  await admin.click("nav.tabs >> text=Games");
  await expect(admin.locator(".pill")).toHaveText("one side only", { timeout: 15_000 });
  await admin.click("nav.tabs >> text=Overview");
  await expect(admin.locator(".standings tbody tr").first()).toContainText("Team A");
  await expect(admin.locator(".standings tbody tr").first()).toContainText("1–0");
  await admin.click("nav.tabs >> text=Public page");
  await expect(admin.getByRole("link", { name: "Open the public page" })).toHaveAttribute("href", new RegExp(`/l/${slug}/p/`));

  // Team B's side, recorded on the same tablet: a flag with a note made during the game, then the
  // tablet is closed without Finish. Nothing is lost.
  await tablet.click(".track-stats");
  await tablet.fill('input[type="date"]', "2027-01-04");
  await tablet.getByLabel("Recording for").selectOption("Team B");
  await tablet.getByLabel("Against").selectOption("Team A");
  await tablet.click("text=Start recording");
  await tap(tablet, "Bea Brook", "Touch");
  await tap(tablet, "Bo Birch", "Point");
  // Finish sits beside "Add a sub".
  await expect(tablet.locator(".roster-actions")).toContainText("Finish game");
  await tablet.getByRole("button", { name: "Flag this possession" }).first().click();
  await tablet.locator(".flag-note").fill("Bo may have caught it out");
  await expect(tablet.locator("[data-sync]")).toHaveText("Synced", { timeout: 15_000 });
  await tablet.close();

  // The tablet reopens at the site's main address: its open game is one tap away, as it was.
  const reopened = await tabletCtx.newPage();
  reopened.on("pageerror", (e) => errors.push(e.message));
  await reopened.goto("/");
  await expect(reopened.locator(".continue-game")).toContainText("Team B v Team A");
  await reopened.getByRole("link", { name: "Continue recording" }).click();
  await expect(reopened.locator(".score-team strong").first()).toHaveText("1");
  await expect(reopened.locator(".flag-note")).toHaveValue("Bo may have caught it out");
  await reopened.close();

  // Two days later an admin sees the game wasn't finished, with its plays and the flag's note in.
  const later = await (await browser.newContext()).newPage();
  later.on("pageerror", (e) => errors.push(e.message));
  await later.clock.setFixedTime(new Date("2027-01-06T12:00:00"));
  await later.goto(`/#/l/${slug}`);
  await later.getByRole("button", { name: "League admin" }).click();
  await later.getByLabel("League admin password").fill("admin-pass");
  await later.getByRole("button", { name: "Unlock", exact: true }).click();
  await expect(later.locator("main")).toContainText("unlocked for league admin");
  await later.goto(seasonUrl.replace(/\/games$/, "/admin"));
  await expect(later.locator("#unfinished-title + p + ul li")).toContainText("Team B's recording v Team A, 2027-01-04");
  await expect(later.locator(".tabs .badge.alert")).toContainText(/\d/);
  await later.click("text=Team B's recording v Team A, 2027-01-04");
  await expect(later.locator("main")).toContainText("Bo may have caught it out");
  await later.click("nav.tabs >> text=Games");
  await expect(later.locator(".pill")).toHaveText("not finished");
  await later.click("nav.tabs >> text=Admin");
  await later.getByRole("button", { name: "Mark finished" }).click();
  await expect(later.locator("#unfinished-title")).toHaveCount(0, { timeout: 15_000 });
  await later.click("nav.tabs >> text=Games");
  await expect(later.locator(".pill")).not.toHaveText("not finished");

  // Full stats: once an admin sets its password, a device unlocked with it sees every page with
  // salaries, and the history, but no Admin, Export or Track Stats.
  await later.goto(`/#/l/${slug}`);
  await later.getByLabel("New full stats password").fill("full-pass");
  await later.locator(".unlock-row", { hasText: "full stats" }).getByRole("button", { name: "Save" }).click();
  await expect(later.locator(".league-settings .ok-text")).toContainText("Full stats password changed");
  const fan = await (await browser.newContext()).newPage();
  fan.on("pageerror", (e) => errors.push(e.message));
  // From the public page: View full stats asks for the password, then opens the season.
  await fan.goto(seasonUrl.replace(/\/s\/([^/]+)\/games$/, "/p/$1"));
  await fan.getByRole("button", { name: "View full stats" }).click();
  await fan.getByLabel("Full stats password").fill("full-pass");
  await fan.getByRole("button", { name: "Unlock", exact: true }).click();
  await expect(fan).toHaveURL(new RegExp(`/l/${slug}/s/[^/]+$`));
  await expect(fan.locator(".role-pill")).toHaveText("Full stats");
  await expect(fan.locator("nav.tabs a")).toHaveText(["Overview", "Players", "Rankings", "Games", "History"]);
  await expect(fan.locator(".track-stats")).toHaveCount(0);
  await expect(fan.getByRole("button", { name: "Export" })).toHaveCount(0);
  await fan.click("nav.tabs >> text=Players");
  await expect(fan.locator("main")).toContainText(/\$\d/);
  // An admin page sends it to the Overview instead.
  await fan.goto(seasonUrl.replace(/\/games$/, "/admin/setup"));
  await expect(fan).toHaveURL(new RegExp(`/l/${slug}/s/[^/]+$`));
  await expect(fan.locator(".standings")).toBeVisible();
  // History reads, but there's nothing to import or merge.
  await fan.locator("nav.tabs").getByRole("link", { name: "History" }).click();
  await expect(fan.locator("nav.tabs a")).toHaveText(["All-time", "Seasons"]);
  expect(errors).toEqual([]);
});

test("deleted recordings: a tablet's discard and an admin's delete land in the bin, and come back", async ({ browser }) => {
  const slug = `bin-${Date.now().toString(36)}`;
  const admin = await (await browser.newContext()).newPage(), tablet = await (await browser.newContext()).newPage();
  const errors: string[] = [];
  for (const p of [admin, tablet]) p.on("pageerror", (e) => errors.push(e.message));

  await admin.goto("/#/device");
  await admin.getByRole("link", { name: /New season/ }).click();
  await admin.fill("#ns-name", "Bin Season");
  await admin.fill("#ns-roster", ROSTER);
  await admin.fill("#ns-first", "2027-01-04"); await admin.fill("#ns-weeks", "4");
  await admin.click("text=Fill in weekly dates");
  await admin.click("text=Create season");
  await admin.click("nav.tabs >> text=Admin"); await admin.click(".subtabs >> text=Setup");
  await admin.fill("#mv-name", "Bin League"); await admin.fill("#mv-slug", slug);
  await admin.fill("#mv-stat", "tablet-pass"); await admin.fill("#mv-admin", "admin-pass"); await admin.fill("#mv-admin2", "admin-pass");
  await admin.getByRole("button", { name: "Create the league and move this season" }).click();
  await expect(admin).toHaveURL(new RegExp(`/l/${slug}/s/`));
  const sid = admin.url().match(/\/s\/([^/?#]+)/)![1];
  const docs = async (sub: string) => {
    const r = await fetch(`http://127.0.0.1:8085/v1/projects/demo-eupa-stats/databases/(default)/documents/leagues/${slug}/seasons/${sid}/${sub}`,
      { headers: { Authorization: "Bearer owner" } });
    const j = (await r.json()) as { documents?: { fields: Record<string, { stringValue?: string }> }[] };
    return (j.documents ?? []).map((d) => `${d.fields.team?.stringValue}:${d.fields.why?.stringValue ?? d.fields.status?.stringValue}`).sort();
  };

  // A tablet records a game, then throws it away at Finish: it leaves the season, into the bin.
  await tablet.goto(`/#/l/${slug}`);
  await tablet.getByLabel("Stats entry password").fill("tablet-pass");
  await tablet.getByRole("button", { name: "Unlock", exact: true }).click();
  await expect(tablet.locator("main")).toContainText("unlocked for stats entry");
  await tablet.goto(`/#/l/${slug}/s/${sid}/record`);
  await tablet.fill('input[type="date"]', "2027-01-04");
  await tablet.click("text=Start recording");
  await tap(tablet, "Ann Arbour", "Touch");
  await tap(tablet, "Al Ames", "Point");
  await expect(tablet.locator("[data-sync]")).toHaveText("Synced", { timeout: 15_000 });
  await tablet.click("text=Finish game");
  await tablet.getByRole("button", { name: "Discard", exact: true }).click();
  await expect(tablet.getByRole("alertdialog")).toContainText("a league admin can bring it back");
  await tablet.getByRole("alertdialog").getByRole("button", { name: "Discard", exact: true }).click();
  await expect.poll(() => docs("recordings"), { timeout: 15_000 }).toEqual([]);
  await expect.poll(() => docs("bin"), { timeout: 15_000 }).toEqual(["Team A:discarded"]);

  // The admin restores it from Admin → Recordings.
  await admin.click("nav.tabs >> text=Admin"); await admin.click(".subtabs >> text=Recordings");
  const bin = admin.locator(".deleted-recordings");
  await expect(bin.locator("tbody tr")).toHaveCount(1, { timeout: 15_000 });
  await expect(bin).toContainText("Discarded on a tablet");
  await bin.getByRole("button", { name: "Restore", exact: true }).click();
  await expect(bin).toContainText("Nothing deleted.", { timeout: 15_000 });
  await expect.poll(() => docs("recordings"), { timeout: 15_000 }).toEqual(["Team A:finished"]);

  // An admin's Delete goes to the bin too; only "Delete for good" removes it.
  const saved = admin.locator("section.card", { hasText: "Recordings in this season" });
  await expect(saved.locator("tbody tr")).toHaveCount(1, { timeout: 15_000 });
  await saved.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(admin.getByRole("alertdialog")).toContainText("moves to Deleted recordings");
  await admin.getByRole("alertdialog").getByRole("button", { name: "Delete", exact: true }).click();
  await expect(bin).toContainText("Deleted by an admin", { timeout: 15_000 });
  await expect.poll(() => docs("recordings"), { timeout: 15_000 }).toEqual([]);
  await bin.getByRole("button", { name: "Delete for good", exact: true }).click();
  await admin.getByRole("alertdialog").getByRole("button", { name: "Delete for good", exact: true }).click();
  await expect(bin).toContainText("Nothing deleted.", { timeout: 15_000 });
  await expect.poll(() => docs("bin"), { timeout: 15_000 }).toEqual([]);
  expect(errors).toEqual([]);
});

// Stress: 200 random taps on a tablet with undos, reloads, screen locks and lost signal thrown in.
// After every disruption the game must be exactly where it was, and at the end the league's copy
// must match the tablet's, byte for byte.
test("history: a season in the app joins on its own, a past season imports from its sheet, and only unlocked devices see it", async ({ browser }) => {
  const slug = `hist-${Date.now().toString(36)}`;
  const admin = await (await browser.newContext()).newPage();
  const errors: string[] = [];
  admin.on("pageerror", (e) => errors.push(e.message));

  await admin.goto("/#/device");
  await admin.getByRole("link", { name: /New season/ }).click();
  await admin.fill("#ns-name", "Winter Online");
  await admin.fill("#ns-roster", ROSTER);
  await admin.fill("#ns-first", "2027-01-04"); await admin.fill("#ns-weeks", "4");
  await admin.click("text=Fill in weekly dates");
  await admin.click("text=Create season");
  await admin.click("nav.tabs >> text=Admin"); await admin.click(".subtabs >> text=Setup");
  await admin.fill("#mv-name", "History League"); await admin.fill("#mv-slug", slug);
  await admin.fill("#mv-stat", "tablet-pass"); await admin.fill("#mv-admin", "admin-pass"); await admin.fill("#mv-admin2", "admin-pass");
  await admin.getByRole("button", { name: "Create the league and move this season" }).click();
  await expect(admin).toHaveURL(new RegExp(`/l/${slug}/s/`));
  await expect(admin.locator(".role-pill")).toHaveText("Admin");

  // While the admin has the season open, its history record is written.
  const sid = admin.url().match(/\/s\/([^/?#]+)/)![1];
  const historyDoc = async () => (await fetch(`http://127.0.0.1:8085/v1/projects/demo-eupa-stats/databases/(default)/documents/leagues/${slug}/history/${sid}`,
    { headers: { Authorization: "Bearer owner" } })).status;
  await expect.poll(historyDoc, { timeout: 20_000 }).toBe(200);

  await admin.locator("nav.tabs").getByRole("link", { name: "History", exact: true }).click();
  await expect(admin).toHaveURL(new RegExp(`/l/${slug}/history$`));
  await admin.locator("nav.tabs").getByRole("link", { name: "Import" }).click();
  await admin.setInputFiles('input[type="file"]', {
    name: "2025_Test_4v4_S1_-__Master_Sheet_-_Working.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: await fakeMasterSheetXlsx(),
  });
  await expect(admin.locator(".import-card input.title-in")).toHaveValue("2025 Test 4v4 S1");
  await expect(admin.locator(".import-card")).toContainText("Team 1 (X) 1–0–1");
  await admin.getByRole("button", { name: "Save to history" }).click();
  await expect(admin.locator(".import-card .ok-text")).toContainText("Saved");

  await admin.locator("nav.tabs").getByRole("link", { name: "Seasons" }).click();
  await expect(admin.locator(".history-table")).toContainText("2025 Test 4v4 S1");
  await expect(admin.locator(".history-table")).toContainText("Winter Online");
  await admin.locator("nav.tabs").getByRole("link", { name: "All-time" }).click();
  await expect(admin.locator(".history-table")).toContainText("Ada Alpha");
  await expect(admin.locator(".history-table")).toContainText("Ann Arbour");

  // Two spellings of one person, merged on the Names tab.
  await admin.locator("nav.tabs").getByRole("link", { name: /Names/ }).click();
  await admin.getByLabel("Name to merge").fill("Fay Walkon");
  await admin.getByLabel("Name to keep").fill("Ann Arbour");
  await admin.getByRole("button", { name: "Merge", exact: true }).click();
  await expect(admin.locator("table")).toContainText("Fay Walkon");
  await admin.goto(`/#/l/${slug}/history/players/Fay%20Walkon`);
  await expect(admin.locator("h1")).toHaveText("Ann Arbour");

  // A device that isn't unlocked as admin gets the admin password, not the history.
  const other = await (await browser.newContext()).newPage();
  other.on("pageerror", (e) => errors.push(e.message));
  await other.goto(`/#/l/${slug}/history`);
  await expect(other.locator("main")).toContainText("need History League's Full stats or admin password");
  await expect(other.locator(".history-table")).toHaveCount(0);
  await other.getByRole("button", { name: "League admin" }).click();
  await other.getByLabel("League admin password").fill("admin-pass");
  await other.getByRole("button", { name: "Unlock", exact: true }).click();
  await expect(other.locator(".history-table")).toContainText("Ada Alpha", { timeout: 15_000 });

  // A season started from the league's page goes straight online; the header switches between them.
  await admin.goto(`/#/l/${slug}`);
  await admin.getByRole("link", { name: "New season" }).click();
  await expect(admin.locator("main")).toContainText(`It goes online in the league ${slug}`);
  await admin.fill("#ns-name", "Spring Online");
  await admin.fill("#ns-roster", ROSTER);
  await admin.fill("#ns-first", "2027-04-05"); await admin.fill("#ns-weeks", "4");
  await admin.click("text=Fill in weekly dates");
  await admin.click("text=Create season");
  await expect(admin).toHaveURL(new RegExp(`/l/${slug}/s/[^/]+$`), { timeout: 15_000 });
  await expect(admin.locator(".season-switch option")).toHaveText(["Spring Online", "Winter Online"]);
  await admin.click("nav.tabs >> text=Players");
  await expect(admin.getByPlaceholder("Search players")).toBeVisible();
  await admin.locator(".season-switch").selectOption({ label: "Winter Online" });
  await expect(admin).toHaveURL(new RegExp(`/l/${slug}/s/${sid}/players$`));
  await expect(admin.locator(".season-switch")).toHaveValue(sid);
  expect(errors).toEqual([]);
});

test("stress: a tablet survives 200 random taps with reloads, locks and lost signal", async ({ browser }, testInfo) => {
  test.setTimeout(240_000);
  const slug = `stress-${Date.now().toString(36)}`;
  const adminCtx = await browser.newContext({ acceptDownloads: true }), tabletCtx = await browser.newContext({ acceptDownloads: true });
  const admin = await adminCtx.newPage(), tablet = await tabletCtx.newPage();
  const errors: string[] = [];
  for (const p of [admin, tablet]) p.on("pageerror", (e) => errors.push(e.message));

  await admin.goto("/#/device");
  await admin.getByRole("link", { name: /New season/ }).click();
  await admin.fill("#ns-name", "Stress Season");
  await admin.fill("#ns-roster", ROSTER);
  await admin.fill("#ns-first", "2027-01-04"); await admin.fill("#ns-weeks", "4");
  await admin.click("text=Fill in weekly dates");
  await admin.click("text=Create season");
  await admin.click("nav.tabs >> text=Admin"); await admin.click(".subtabs >> text=Setup");
  await admin.fill("#mv-name", "Stress League"); await admin.fill("#mv-slug", slug);
  await admin.fill("#mv-stat", "tablet-pass"); await admin.fill("#mv-admin", "admin-pass"); await admin.fill("#mv-admin2", "admin-pass");
  await admin.getByRole("button", { name: "Create the league and move this season" }).click();
  await expect(admin).toHaveURL(new RegExp(`/l/${slug}/s/`));
  const seasonUrl = admin.url().replace(/#.*$/, "") + "#" + new URL(admin.url()).hash.slice(1).replace(/\/$/, "");

  await tablet.goto(`/#/l/${slug}`);
  await tablet.getByLabel("Stats entry password").fill("tablet-pass");
  await tablet.getByRole("button", { name: "Unlock", exact: true }).click();
  await expect(tablet.locator("main")).toContainText("unlocked for stats entry");
  await tablet.goto(`${seasonUrl}/record`);
  await tablet.fill('input[type="date"]', "2027-01-04");
  await tablet.click("text=Start recording");

  // A seeded generator, so a failure replays the same taps.
  let seed = 20261001;
  const rand = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const snapshot = async () => ({
    us: await tablet.locator(".score-team strong").first().textContent(),
    them: await tablet.locator(".score-team strong").last().textContent(),
    plays: (await tablet.locator(".live-foot").textContent())?.match(/(\d+) plays/)?.[1],
    phase: await tablet.locator(".score-mid .poss").textContent(),
  });
  let offline = false;
  const did = { reloads: 0, locks: 0, signal: 0, undos: 0, taps: 0 };
  for (let i = 0; i < 200; i++) {
    const roll = rand(100);
    if (roll < 4) {
      // Reload: everything comes back as it was.
      const before = await snapshot();
      await tablet.reload(); did.reloads++;
      await expect(tablet.locator(".scorebar")).toBeVisible();
      expect(await snapshot(), `tap ${i}: after a reload`).toEqual(before);
    } else if (roll < 8) {
      // The screen locks and unlocks.
      const before = await snapshot();
      await tablet.evaluate(() => {
        for (const v of ["hidden", "visible"]) {
          Object.defineProperty(document, "visibilityState", { configurable: true, get: () => v });
          document.dispatchEvent(new Event("visibilitychange"));
        }
      });
      expect(await snapshot(), `tap ${i}: after a screen lock`).toEqual(before);
      did.locks++;
    } else if (roll < 12) {
      offline = !offline;
      await tabletCtx.setOffline(offline); did.signal++;
    } else if (roll < 20) {
      const undo = tablet.getByRole("button", { name: "Undo" });
      if (await undo.isEnabled()) { await undo.click(); did.undos++; }
    } else {
      const buttons = tablet.locator(".prow .rbtn:enabled, .live-top .rbtn.turnover");
      const n = await buttons.count();
      await buttons.nth(rand(n)).click(); did.taps++;
    }
  }
  // The run really did all of it.
  for (const [what, n] of Object.entries(did)) expect(n, what).toBeGreaterThan(what === "taps" ? 100 : 3);
  if (offline) await tabletCtx.setOffline(false);
  // Make sure the game has at least one play to finish.
  const touch = tablet.locator(".prow .rbtn:enabled").first();
  await touch.click();
  await expect(tablet.locator("[data-sync]")).toHaveText("Synced", { timeout: 30_000 });
  const final = await snapshot();

  // Finish on the tablet, keeping its CSV.
  await tablet.click("text=Finish game");
  const [tDl] = await Promise.all([tablet.waitForEvent("download"), tablet.click("text=Download CSV")]);
  const tPath = testInfo.outputPath("stress-tablet.csv");
  await tDl.saveAs(tPath);
  await tablet.click("text=Save to season");
  await expect(tablet.locator("h1")).toHaveText("Saved");

  // The league has every play, the same score, and the same file.
  await admin.goto(`${seasonUrl}/games`);
  await admin.locator("tbody a").first().click();
  const side = admin.locator("section", { hasText: `From ${final.plays} tablet events` });
  await expect(side).toBeVisible({ timeout: 20_000 });
  await expect(side.locator(".score")).toContainText(`${final.us}–${final.them}`);
  const [aDl] = await Promise.all([admin.waitForEvent("download"), side.getByRole("button", { name: "Download CSV" }).click()]);
  const aPath = testInfo.outputPath("stress-admin.csv");
  await aDl.saveAs(aPath);
  const { readFileSync } = await import("node:fs");
  expect(readFileSync(aPath, "utf8")).toBe(readFileSync(tPath, "utf8"));
  expect(errors).toEqual([]);
});
