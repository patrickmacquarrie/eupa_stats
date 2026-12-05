import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { tabletCsvToEvents } from "../src/lib/csv";

const ROSTER = [
  "Player\tGender\tTeam\tStarting Salary",
  "Ann Arbour\tF\tTeam A\t$2,000,000", "Al Ames\tM\tTeam A\t$1,500,000", "Amy Ash\tF\tTeam A\t$1,000,000", "Art Aldo\tM\tTeam A\t$500,000", "Ada Alto\tF\tTeam A\t$500,000",
  "Bea Brook\tF\tTeam B\t$2,000,000", "Bo Birch\tM\tTeam B\t$1,500,000", "Bree Bell\tF\tTeam B\t$1,000,000", "Ben Bay\tM\tTeam B\t$500,000",
  "Casey Sub\tF\tSub\t",
].join("\n");

const tap = (page: Page, player: string, button: string) => page.click(`.prow:has(.pname:text-is("${player}")) >> button:text-is("${button}")`);
const score = async (page: Page) => (await page.locator(".score-team strong").allTextContents()).join("–");

/** Team B's tablet for the same game, recording A 2 – B 1 as A 3 – B 1 (an extra A point). */
function teamBTablet() {
  const rows = [
    ["19:00:10", "0", "0", "Touch", "Bea Brook"], ["19:00:20", "0", "1", "GSO", "Bo Birch"],
    ["19:01:00", "1", "1", "Touch", "Bree Bell"], ["19:01:10", "1", "1", "Point", "Bree Bell"],
    ["19:02:00", "1", "2", "GSO", "Ben Bay"], ["19:03:00", "1", "3", "GSO", "Bea Brook"],
  ];
  const head = '"date","time","statTeam","otherTeam","statTeamScore","otherTeamScore","action","player","lastPlayer","secLastPlayer"';
  return [head, ...rows.map(([t, us, them, a, p]) => `"Mon Jan 04 2027","${t} GMT-0700 (Mountain Standard Time)","Team B","Team A","${us}","${them}","${a}","${p}","",""`)].join("\n");
}

test("create season, record, refresh recovery, finish, dispute, correct, export and import", async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  // A stand-in for the tablet's "keep the screen on" request, which the tablet drops when it locks.
  await page.addInitScript(() => {
    const locks: any[] = ((window as any).__locks = []);
    Object.defineProperty(navigator, "wakeLock", { configurable: true, value: { request: () => {
      const l: any = { ls: [], addEventListener: (_: string, f: () => void) => l.ls.push(f), release: () => { l.ls.forEach((f: () => void) => f()); return Promise.resolve(); } };
      locks.push(l);
      return Promise.resolve(l);
    } } });
  });
  const locks = () => page.evaluate(() => (window as any).__locks.length as number);
  const setVisible = (v: boolean) => page.evaluate((v) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (v ? "visible" : "hidden") });
    if (!v) (window as any).__locks.at(-1)?.release();
    document.dispatchEvent(new Event("visibilitychange"));
  }, v);

  // 1. Create a season from a pasted roster.
  await page.goto("/#/device");
  await page.getByRole("link", { name: /New season/ }).click();
  await page.fill("#ns-name", "E2E Winter");
  await page.fill("#ns-roster", ROSTER);
  await expect(page.locator(".ns-teams tbody tr")).toHaveCount(3);
  // Team B is one short: add an F plug.
  await expect(page.locator(".plug-prompt")).toContainText("Team B has 4 players, the largest team has 5. Add a plug?");
  await page.locator(".plug-prompt").getByRole("button", { name: "Add plug" }).click();
  await expect(page.locator(".plug-prompt")).toHaveCount(0);
  await page.fill("#ns-first", "2027-01-04");
  await page.fill("#ns-weeks", "4");
  await page.click("text=Fill in weekly dates");
  await page.click("text=Create season");
  await expect(page.locator("h2", { hasText: "Standings" })).toBeVisible();

  // 2. Record Team A's side: A 2 – B 1.
  await page.click(".track-stats");
  await page.fill('input[type="date"]', "2027-01-04");
  // Plugs never show in Track Stats, not even in the sub search.
  await page.fill('input[placeholder="Start typing a name"]', "plug");
  await expect(page.locator(".addsub button", { hasText: "plug" })).toHaveCount(0);
  await page.fill('input[placeholder="Start typing a name"]', "");
  await page.click("text=Start recording");
  await tap(page, "Ann Arbour", "Touch");
  await tap(page, "Al Ames", "Point");                 // 1–0, assist Ann
  // A brief line confirms exactly what the tap recorded.
  await expect(page.locator(".tap-toast")).toHaveText("Point · Al Ames (assist Ann Arbour)");
  await tap(page, "Art Aldo", "GSO");                  // 1–1
  await tap(page, "Amy Ash", "Touch");
  await tap(page, "Amy Ash", "Throwaway");
  await page.click("text=Offensive error");
  await tap(page, "Ann Arbour", "Touch");
  // Undo says what it took back.
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator(".tap-toast")).toHaveText("Undid Touch · Ann Arbour");
  await tap(page, "Ann Arbour", "Touch");
  await tap(page, "Amy Ash", "Point");                 // 2–1
  expect(await score(page)).toBe("2–1");

  // The screen stays on while recording, and after the tablet locks and unlocks it asks again.
  await expect.poll(locks).toBe(1);
  await setVisible(false);
  await setVisible(true);
  await expect.poll(locks).toBe(2);
  expect(await score(page)).toBe("2–1");

  // 3. A refresh mid-game resumes exactly where it was.
  await page.reload();
  await expect(page.locator(".scorebar")).toBeVisible();
  expect(await score(page)).toBe("2–1");

  // 4. Finish: the CSV download is a valid tablet recording; save to the season.
  await page.click("text=Finish game");
  // Closing the browser on the Finish screen comes back to it, ticks and all.
  const ada = page.locator(".noplays label", { hasText: "Ada Alto" }).locator("input");
  await ada.check();
  await page.reload();
  await expect(page.getByRole("button", { name: "Save to season" })).toBeVisible();
  await expect(ada).toBeChecked();
  await ada.uncheck();
  const [csvDownload] = await Promise.all([page.waitForEvent("download"), page.click("text=Download CSV")]);
  const csvPath = testInfo.outputPath("teamA.csv");
  await csvDownload.saveAs(csvPath);
  const events = tabletCsvToEvents(readFileSync(csvPath, "utf8"));
  expect(events.at(-1)).toMatchObject({ statTeam: "Team A", statScore: 2, otherScore: 1, action: "Point", player: "Amy Ash", lastPlayer: "Ann Arbour" });
  await page.click("text=Save to season");
  await expect(page.locator("text=Saved")).toBeVisible();
  // Once it's in the season, the game page downloads the same file, byte for byte.
  await page.getByRole("link", { name: "Open the game" }).click();
  const [again] = await Promise.all([page.waitForEvent("download"), page.locator("section", { hasText: "From 10 tablet events" }).getByRole("button", { name: "Download CSV" }).click()]);
  const againPath = testInfo.outputPath("teamA-again.csv");
  await again.saveAs(againPath);
  expect(readFileSync(againPath, "utf8")).toBe(readFileSync(csvPath, "utf8"));

  // 5. Team B's tablet disagrees (3–1): the week goes provisional.
  await page.click("nav.tabs >> text=Admin");
  await page.click(".subtabs >> text=Recordings");
  await page.setInputFiles('label.file-drop input[type="file"]', { name: "teamB.csv", mimeType: "text/csv", buffer: Buffer.from(teamBTablet()) });
  await page.click("text=/Add 1 recording/");
  // The Recordings list downloads each recording as a CSV with the same plays as the upload.
  const [bDownload] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /Download Team B's .* recording as CSV/ }).click()]);
  const bPath = testInfo.outputPath("teamB-again.csv");
  await bDownload.saveAs(bPath);
  expect(tabletCsvToEvents(readFileSync(bPath, "utf8"))).toEqual(tabletCsvToEvents(teamBTablet()));
  await page.click("nav.tabs >> text=Admin");
  // The dispute, plus the roster's "Casey Sub", which Names flags as an old "Name Sub" record.
  await expect(page.locator(".tabs .badge.alert")).toHaveText("2");
  await expect(page.locator(".open-items h2")).toHaveText("Provisional: week 1");
  await expect(page.locator(".open-items summary")).toContainText("1 score difference");

  // 6. Settle it with an official score, then fix a possession in the editor.
  await page.click(".open-items >> text=/tablets disagree/");
  await expect(page.locator(".score-diff h2")).toHaveText("Score difference");
  await page.getByRole("button", { name: "Change" }).click();
  await page.fill('input[aria-label="Team A official score"]', "2");
  await page.fill('input[aria-label="Team B official score"]', "1");
  await page.click("text=Set official score");
  await expect(page.locator(".official p")).toContainText("Official score: Team A 2–1 Team B");
  await page.click("text=Edit possessions >> nth=0");
  await page.click(".poss-item >> nth=0 >> text=Edit");
  await page.selectOption('.spec-forms select[aria-label="Catch 1"]', "Amy Ash");
  await page.click(".spec-forms >> text=Apply");
  await expect(page.locator(".edit-effect")).toContainText("Amy Ash +1 A");
  await page.click(".editor-card >> button:text-is('Save')");
  // The edit changed a recording the official score was set against: it still applies, but needs confirming.
  await page.click("nav.tabs >> text=Admin");
  await expect(page.locator(".open-items summary")).toContainText("1 official score to reconfirm");
  await page.click(".open-items >> text=/official score was set/");
  await expect(page.locator(".official.stale")).toBeVisible();
  await page.getByRole("button", { name: "Confirm official score" }).click();
  await expect(page.locator(".official.stale")).toHaveCount(0);
  await page.click("nav.tabs >> text=Admin");
  await expect(page.locator(".open-items")).toHaveCount(0);
  await expect(page.locator(".tabs .badge.alert")).toHaveText("1");
  await expect(page.locator(".subtabs .badge.alert")).toHaveText("1");    // on Names

  // Ada didn't play; ticking "Was here" makes her an admin item, which the admin acknowledges.
  await page.click("nav.tabs >> text=Games");
  await page.click("text=Team A v Team B");
  // Back goes one screen back, to the games list.
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page).toHaveURL(/\/games$/);
  await page.click("text=Team A v Team B");
  await page.locator("tr", { hasText: "Ada Alto" }).locator("text=Was here").click();
  await page.click("nav.tabs >> text=Admin");
  await expect(page.locator(".tabs .badge.alert")).toHaveText("2");
  await expect(page.locator("#quiet-title + p + ul li")).toContainText("Ada Alto was marked present for Team A v Team B (week 1) but has no stats");
  await expect(page.locator(".open-items")).toHaveCount(0);                 // not provisional
  await page.getByRole("button", { name: "Acknowledge" }).click();
  await expect(page.locator(".tabs .badge.alert")).toHaveText("1");

  // 7. Export, delete, import: everything comes back.
  const [jsonDownload] = await Promise.all([page.waitForEvent("download"), page.click("header >> text=Export")]);
  const jsonPath = testInfo.outputPath("season.json");
  await jsonDownload.saveAs(jsonPath);
  await page.goto("/#/device");
  await page.click(".season-list li:has-text('E2E Winter') >> button:text-is('Delete')");
  await page.click(".modal >> button:text-is('Delete')");
  await expect(page.locator(".season-list li")).toHaveCount(0);
  await page.setInputFiles('label.file-drop input[type="file"]', { name: "E2E Winter.json", mimeType: "application/json", buffer: readFileSync(jsonPath) });
  await expect(page.locator("h2", { hasText: "Standings" })).toBeVisible();
  // Standings follow the official score: Team A 1–0, 2 for and 1 against.
  await expect(page.locator(".standings tbody tr").first()).toContainText("Team A");
  await expect(page.locator(".standings tbody tr").first().locator("td")).toHaveText(["1", "Team A", "", "1–0", "2", "1", "+1", /\$/]);
  await page.click("nav.tabs >> text=Games");
  await expect(page.locator(".pill")).toHaveText("official score set");
  await page.click("nav.tabs >> text=Public page");
  await expect(page.locator("main")).toContainText("Amy Ash");
  await expect(page.locator("main")).not.toContainText("plug");
  await page.click("nav.tabs >> text=Players");
  await expect(page.getByPlaceholder("Search players")).toBeVisible();
  await expect(page.locator("tr", { has: page.getByRole("link", { name: "Amy Ash" }) })).toBeVisible();

  expect(errors).toEqual([]);
});

test("works offline once loaded", async ({ page, context }) => {
  await page.goto("/#/device");
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload(); // now controlled by the service worker
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator("h1")).toHaveText("Seasons on this device");
  await page.getByRole("link", { name: /New season/ }).click();                 // a screen loaded on demand, from the cache
  await expect(page.locator("h1")).toHaveText("Start a new season");
});

test("on a phone, a 12-player team fits on one screen and the page can't be scrolled while recording", async ({ browser }) => {
  const { devices } = await import("@playwright/test");
  const ctx = await browser.newContext({ ...devices["iPhone 13"], defaultBrowserType: undefined } as any);
  const page = await ctx.newPage();
  const big = ["Player\tGender\tTeam\tStarting Salary",
    ...Array.from({ length: 12 }, (_, i) => `Alexandria Longname${i + 1}\t${i % 2 ? "M" : "F"}\tTeam A\t$1,000,000`),
    ...Array.from({ length: 12 }, (_, i) => `Bea B${i + 1}\t${i % 2 ? "M" : "F"}\tTeam B\t$1,000,000`)].join("\n");
  await page.goto("/#/device");
  await page.getByRole("link", { name: /New season/ }).click();
  await page.fill("#ns-name", "Phone");
  await page.fill("#ns-roster", big);
  await page.fill("#ns-first", "2027-01-04"); await page.fill("#ns-weeks", "4");
  await page.click("text=Fill in weekly dates");
  // The page stays phone-width (a wide table scrolls inside itself instead of zooming the page out).
  expect(await page.evaluate(() => innerWidth)).toBe(390);
  await page.getByRole("button", { name: "Create season" }).click();
  await page.click(".track-stats");
  await page.fill('input[type="date"]', "2027-01-04");
  await page.click("text=Start recording");

  const fits = () => page.evaluate(() => {
    const vh = innerHeight, rows = [...document.querySelectorAll(".roster .prow")];
    return {
      pageScrolls: document.documentElement.scrollHeight > vh,
      rows: rows.length,
      allOnScreen: rows.every((r) => { const b = r.getBoundingClientRect(); return b.top >= 0 && b.bottom <= vh; }),
      finishOnScreen: document.querySelector(".finish-btn")!.getBoundingClientRect().bottom <= vh,
      shortestButton: Math.min(...[...document.querySelectorAll(".roster .rbtn")].map((b) => b.getBoundingClientRect().height)),
    };
  });
  for (const phase of ["offense", "defense"]) {
    const f = await fits();
    expect(f, phase).toMatchObject({ pageScrolls: false, rows: 12, allOnScreen: true, finishOnScreen: true });
    expect(f.shortestButton, phase).toBeGreaterThanOrEqual(28);
    // A swipe or a scroll wheel doesn't move the page.
    await page.mouse.wheel(0, 600);
    await page.touchscreen.tap(200, 300).catch(() => {});
    expect(await page.evaluate(() => scrollY)).toBe(0);
    if (phase === "offense") {
      await tap(page, "Alexandria Longname1", "Touch");
      await tap(page, "Alexandria Longname2", "Point");
      await expect(page.locator(".poss-narrow")).toHaveText("Defense");
    }
  }
  // The possession log opens as a panel, where a possession can still be flagged.
  await page.getByRole("button", { name: "Log" }).click();
  await expect(page.locator(".log.open")).toBeVisible();
  await page.getByRole("button", { name: "Flag this possession" }).first().click();
  await page.locator(".log").getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("button", { name: /Log ⚑1/ })).toBeVisible();
  // Leaving the recording screen gives the page back its scrolling.
  await page.getByRole("button", { name: "Finish game" }).click();
  expect(await page.evaluate(() => document.documentElement.classList.contains("recording"))).toBe(false);
  // On the phone's Finish screen the flagged possession's note box is on screen without scrolling.
  const box = await page.getByLabel(/Note for the possession/).boundingBox();
  expect(box!.y + box!.height).toBeLessThanOrEqual(664);
  await ctx.close();
});

test("the setup can change until the first play", async ({ page }) => {
  await page.goto("/#/device");
  await page.getByRole("link", { name: /New season/ }).click();
  await page.fill("#ns-name", "Setup");
  await page.fill("#ns-roster", ROSTER);
  await page.locator(".plug-prompt").getByRole("button", { name: "Add plug" }).click();
  await page.fill("#ns-first", "2027-01-04"); await page.fill("#ns-weeks", "4");
  await page.click("text=Fill in weekly dates");
  await page.click("text=Create season");
  await page.click(".track-stats");
  await page.fill('input[type="date"]', "2027-01-04");
  await page.locator(".chip", { hasText: "Ada Alto" }).locator("input").uncheck();
  await page.click("text=Start recording");
  await expect(page.locator(".poss-narrow, .score-mid .poss").first()).toHaveText("Offense");

  // Started on offense by mistake: change it to defense without inventing a throwaway.
  await page.getByRole("button", { name: "Change setup" }).click();
  await expect(page.locator("h1")).toHaveText("Change setup");
  await expect(page.locator(".chip", { hasText: "Ada Alto" }).locator("input")).not.toBeChecked();   // pre-filled
  await expect(page.locator('input[type="date"]')).toHaveValue("2027-01-04");
  await page.getByLabel(/starts on/).selectOption("defense");
  await page.click("text=Save setup");
  await expect(page.locator(".score-mid .poss")).toHaveText("Defense");
  await expect(page.locator(".prow:has(.pname:text-is('Ann Arbour')) button")).toHaveText(["D-Play", "GSO"]);
  await expect(page.locator(".prow .pname", { hasText: "Ada Alto" })).toHaveCount(0);
  expect(await score(page)).toBe("0–0");

  // After the first play it's gone: fixes then go through the possession editor.
  await tap(page, "Ann Arbour", "D-Play");
  await expect(page.getByRole("button", { name: "Change setup" })).toHaveCount(0);
  // Undone back to zero, it's back.
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("button", { name: "Change setup" })).toBeVisible();
});

test("on a 10-inch tablet and a phone, 10 players and 2 subs fit with a slim score bar", async ({ browser }) => {
  const roster = ["Player\tGender\tTeam\tStarting Salary",
    ...Array.from({ length: 10 }, (_, i) => `Alexandria Longname${i + 1}\t${i % 2 ? "M" : "F"}\tTeam A\t$1,000,000`),
    ...Array.from({ length: 10 }, (_, i) => `Bea B${i + 1}\t${i % 2 ? "M" : "F"}\tTeam B\t$1,000,000`),
    "Sully Subwoman\tF\tSub\t", "Simon Subman\tM\tSub\t"].join("\n");
  // A 10" tablet full screen (installed) and in the browser, whose toolbars take height; a phone.
  const screens = [
    { name: "tablet landscape", viewport: { width: 1280, height: 800 }, tablet: true },
    { name: "tablet landscape in the browser", viewport: { width: 1280, height: 712 }, tablet: true },
    { name: "iPad landscape in Safari", viewport: { width: 1180, height: 740 }, tablet: true },
    { name: "tablet portrait", viewport: { width: 800, height: 1280 }, tablet: true },
    { name: "phone", viewport: { width: 390, height: 664 }, tablet: false },
  ];
  for (const sc of screens) {
    const ctx = await browser.newContext({ viewport: sc.viewport, isMobile: !sc.tablet, hasTouch: true });
    const page = await ctx.newPage();
    await page.goto("/#/device");
    await page.getByRole("link", { name: /New season/ }).click();
    await page.fill("#ns-name", "Tablet");
    await page.fill("#ns-roster", roster);
    await page.fill("#ns-first", "2027-01-04"); await page.fill("#ns-weeks", "4");
    await page.click("text=Fill in weekly dates");
    await page.getByRole("button", { name: "Create season" }).click();
    await page.click(".track-stats");
    await page.fill('input[type="date"]', "2027-01-04");
    for (const sub of ["Sully Subwoman", "Simon Subman"]) {
      await page.fill('input[placeholder="Start typing a name"]', sub.slice(0, 5));
      await page.locator(".addsub button", { hasText: new RegExp(`^${sub}`) }).click();
    }
    await page.click("text=Start recording");

    const measure = () => page.evaluate(() => {
      const vh = innerHeight, rows = [...document.querySelectorAll(".roster .prow")], list = document.querySelector(".roster")!;
      return {
        pageScrolls: document.documentElement.scrollHeight > vh,
        rows: rows.length,
        rosterScrolls: list.scrollHeight > list.clientHeight + 1,
        allOnScreen: rows.every((r) => { const b = r.getBoundingClientRect(); return b.top >= 0 && b.bottom <= Math.min(vh, list.getBoundingClientRect().bottom) + 0.5; }),
        finishOnScreen: document.querySelector(".finish-btn")!.getBoundingClientRect().bottom <= vh,
        scorebar: document.querySelector(".scorebar")!.getBoundingClientRect().height,
        row: Math.min(...rows.map((r) => r.getBoundingClientRect().height)),
      };
    });
    for (const phase of ["offense", "defense"]) {
      const m = await measure();
      const where = `${sc.name}, ${phase}`;
      expect(m, where).toMatchObject({ pageScrolls: false, rows: 12, rosterScrolls: false, allOnScreen: true, finishOnScreen: true });
      // The score bar is about half the height it was (108px), and the rows get what it gave up.
      if (sc.tablet) {
        expect(m.scorebar, where).toBeLessThanOrEqual(60);
        expect(m.row, where).toBeGreaterThanOrEqual(36);
      }
      if (phase === "offense") {
        await tap(page, "Alexandria Longname1", "Touch");
        await tap(page, "Alexandria Longname2", "Point");
      }
    }
    await ctx.close();
  }
});

test("trades and waivers: move players and cap space from a week, see the cap, undo", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/#/device");
  await page.getByRole("link", { name: /New season/ }).click();
  await page.fill("#ns-name", "Trades");
  await page.fill("#ns-roster", ROSTER);
  await page.locator(".plug-prompt").getByRole("button", { name: "Add plug" }).click();
  await page.fill("#ns-first", "2027-01-04"); await page.fill("#ns-weeks", "4");
  await page.click("text=Fill in weekly dates");
  await page.click("text=Create season");
  await page.click("nav.tabs >> text=Admin");
  await page.click(".subtabs >> text=Trades & waivers");
  await expect(page.locator(".deal-list, .empty").first()).toHaveText("No trades or waiver moves yet.");

  // A trade from week 2: Al Ames for Bo Birch, with $250,000 of cap space from Team B to Team A.
  await page.getByLabel("Takes effect from").selectOption({ label: "Week 2 (2027-01-11)" });
  await page.getByLabel("Player 1", { exact: true }).selectOption("Al Ames");
  await page.getByLabel("Where player 1 goes").selectOption("Team B");
  await page.getByRole("button", { name: "+ Add a player" }).click();
  await page.getByLabel("Player 2", { exact: true }).selectOption("Bo Birch");
  await page.getByLabel("Where player 2 goes").selectOption("Team A");
  await page.getByRole("button", { name: "+ Add cap space" }).click();
  await page.getByLabel("Cap space 1: from").selectOption("Team B");
  await page.getByLabel("Cap space 1: amount").fill("250000");
  await page.getByLabel("Cap space 1: to").selectOption("Team A");
  await expect(page.locator(".trade-effect tbody tr")).toHaveCount(2);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.locator(".deal")).toHaveCount(1);
  await expect(page.locator(".deal").first()).toContainText("Trade · from week 2");
  await expect(page.locator(".deal").first()).toContainText("Cap space: $250,000 from Team B to Team A");

  // Waivers: pick up Casey Sub at $3,000,000 (over the cap: a warning, still saved), drop Ada Alto at $300,000.
  await page.getByLabel("Player 1", { exact: true }).selectOption("Casey Sub");
  await page.getByLabel("Where player 1 goes").selectOption("Team A");
  await expect(page.getByLabel("Casey Sub's salary from week 2")).toBeVisible();
  await page.getByLabel("Casey Sub's salary from week 2").fill("3000000");
  await page.getByRole("button", { name: "+ Add a player" }).click();
  await page.getByLabel("Player 2", { exact: true }).selectOption("Ada Alto");
  await page.getByLabel("Where player 2 goes").selectOption("Sub pool");
  await page.getByLabel("Ada Alto's salary from week 2").fill("300000");
  await expect(page.locator(".over-warning")).toContainText("Team A would be over the cap by");
  // On a phone the form fits the width (the payroll table scrolls inside itself).
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.locator(".deal")).toHaveCount(2);
  await expect(page.locator(".deal").first()).toContainText("Waivers · from week 2");
  await expect(page.locator(".deal").first()).toContainText("Casey Sub: sub pool → Team A, salary $3,000,000");

  // Week 2's Team A: Bo Birch and Casey Sub in, Al Ames and Ada Alto out.
  await page.click(".track-stats");
  await page.fill('input[type="date"]', "2027-01-11");
  const names = () => page.locator(".checkin .chip").allTextContents();
  await expect.poll(async () => (await names()).join("|")).toContain("Bo Birch");
  expect((await names()).join("|")).toContain("Casey Sub");
  expect((await names()).join("|")).not.toContain("Al Ames");
  expect((await names()).join("|")).not.toContain("Ada Alto");
  // Week 1 is as it was.
  await page.fill('input[type="date"]', "2027-01-04");
  await expect.poll(async () => (await names()).join("|")).toContain("Al Ames");

  // Undo the trade: Al is back on Team A in week 2; the waiver moves stay.
  await page.goBack();
  await page.click("nav.tabs >> text=Admin");
  await page.click(".subtabs >> text=Trades & waivers");
  await page.getByRole("button", { name: "Undo the trade from week 2" }).click();
  await page.getByRole("button", { name: "Undo it" }).click();
  await expect(page.locator(".deal")).toHaveCount(1);
  await expect(page.locator(".deal").first()).toContainText("Waivers");
  expect(errors).toEqual([]);
});

test("finishing a game asks for a note on each flagged possession, without requiring one", async ({ page }) => {
  await page.goto("/#/device");
  await page.getByRole("link", { name: /New season/ }).click();
  await page.fill("#ns-name", "Flags");
  await page.fill("#ns-roster", ROSTER);
  await page.locator(".plug-prompt").getByRole("button", { name: "Add plug" }).click();
  await page.fill("#ns-first", "2027-01-04"); await page.fill("#ns-weeks", "4");
  await page.click("text=Fill in weekly dates");
  await page.click("text=Create season");
  await page.click(".track-stats");
  await page.fill('input[type="date"]', "2027-01-04");
  await page.click("text=Start recording");
  await tap(page, "Ann Arbour", "Touch");
  await tap(page, "Al Ames", "Point");
  await tap(page, "Art Aldo", "GSO");
  await tap(page, "Amy Ash", "Touch");
  await tap(page, "Amy Ash", "Throwaway");
  // Flag two possessions during the game (the log sits beside the roster on a tablet).
  await page.getByRole("button", { name: "Flag this possession" }).nth(0).click();
  await page.getByRole("button", { name: "Flag this possession" }).nth(1).click();
  await page.click("text=Finish game");

  // The Finish screen opens with them, above the box score, each with a note box.
  const section = page.locator(".flagged-notes");
  await expect(section.locator("h2")).toHaveText("⚑ You flagged 2 possessions");
  expect(await section.evaluate((s) => !!(s.compareDocumentPosition(document.querySelector("table.data")!) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
  await expect(section.locator("textarea")).toHaveCount(2);
  await expect(page.locator(".unnoted")).toContainText("The 2 flagged possessions have no note.");
  // "Add one" goes to the first empty note.
  await page.locator(".unnoted").getByRole("button", { name: "Add one" }).click();
  await page.keyboard.type("Al may have caught it out of bounds");
  await expect(section.locator("textarea").first()).toHaveValue("Al may have caught it out of bounds");
  await expect(page.locator(".unnoted")).toContainText("1 of 2 flagged possessions have no note.");

  // A note isn't required: save with one left blank. The note reaches the game page.
  await page.click("text=Save to season");
  await expect(page.locator("h1")).toHaveText("Saved");
  await page.getByRole("link", { name: "Open the game" }).click();
  await expect(page.locator("main")).toContainText("Al may have caught it out of bounds");
});

test("names: a “Sub” record merges into any player, and any two players can be merged", async ({ page }) => {
  await page.goto("/#/device");
  await page.getByRole("link", { name: /New season/ }).click();
  await page.fill("#ns-name", "Names");
  await page.fill("#ns-roster", ROSTER);
  await page.locator(".plug-prompt").getByRole("button", { name: "Add plug" }).click();
  await page.fill("#ns-first", "2027-01-04"); await page.fill("#ns-weeks", "4");
  await page.click("text=Fill in weekly dates");
  await page.click("text=Create season");
  await page.click("nav.tabs >> text=Admin");
  await page.click(".subtabs >> text=Names");

  // "Casey Sub" has no "Casey" to go to, so it would be renamed; pick the real person instead.
  const pick = page.getByLabel("Merge Casey Sub into");
  await expect(pick).toHaveValue("Casey");
  await pick.selectOption("Amy Ash");
  await page.locator(".sub-records").getByRole("button", { name: "Merge" }).click();
  await expect(page.locator("tr", { hasText: "Casey Sub" }).last()).toContainText("→ Amy Ash");
  await page.getByRole("button", { name: "Undo" }).click();

  // Any two records: Casey Sub into Bea Brook.
  await page.getByLabel("Merge this player").selectOption("Casey Sub");
  await page.getByLabel("Into this player").selectOption("Bea Brook");
  await page.locator(".merge-any").getByRole("button", { name: "Merge" }).click();
  await page.click(".modal >> button:text-is('Merge')");
  await expect(page.locator("tr", { hasText: "Casey Sub" }).last()).toContainText("→ Bea Brook");
  await expect(page.getByLabel("Merge Casey Sub into")).toHaveCount(0);
});

test("rankings: the master sheet's Rankings tab, sortable, downloads as Excel and CSV", async ({ page }) => {
  await page.goto("/#/device");
  await page.getByRole("link", { name: /New season/ }).click();
  await page.fill("#ns-name", "Rankings");
  await page.fill("#ns-roster", ROSTER);
  await page.locator(".plug-prompt").getByRole("button", { name: "Add plug" }).click();
  await page.fill("#ns-first", "2027-01-04"); await page.fill("#ns-weeks", "4");
  await page.click("text=Fill in weekly dates");
  await page.click("text=Create season");
  await page.click(".track-stats");
  await page.fill('input[type="date"]', "2027-01-04");
  await page.click("text=Start recording");
  await tap(page, "Ann Arbour", "Touch");
  await tap(page, "Al Ames", "Point");                 // Al: goal; Ann: assist
  await tap(page, "Art Aldo", "D-Play");
  await tap(page, "Amy Ash", "Touch");
  await tap(page, "Ann Arbour", "Point");              // Ann: goal; Amy: assist
  await page.click("text=Finish game");
  await page.click("text=Save to season");
  await page.getByRole("link", { name: "Open the game" }).click();

  await page.click("nav.tabs >> text=Rankings");
  const table = page.locator(".rankings-table");
  await expect(table.locator("thead th")).toHaveCount(28);
  // A cell by player and column header, as the table shows it.
  const cell = (n: string, label: string) => table.evaluate((t, [n, label]) => {
    const i = [...t.querySelectorAll("thead th")].findIndex((th) => th.textContent!.replace(/[▲▼]/g, "").trim() === label);
    const tr = [...t.querySelectorAll("tbody tr")].find((r) => r.querySelector("td")!.textContent!.trim() === n);
    return tr?.querySelectorAll("td")[i]?.textContent?.trim();
  }, [n, label]);
  expect(await cell("Ann Arbour", "Points")).toBe("1");
  expect(await cell("Ann Arbour", "Assists")).toBe("1");
  expect(await cell("Ann Arbour", "Games Played")).toBe("1");
  expect(await cell("Art Aldo", "Blocks")).toBe("1");
  expect(await cell("Ann Arbour", "GM")).not.toBe("Sub");

  // Sort by Points: the scorers first.
  await table.locator("thead th", { hasText: /^Points$/ }).getByRole("button").click();
  const first2 = (await table.locator("tbody td.name-col").allTextContents()).slice(0, 2).sort();
  expect(first2).toEqual(["Al Ames", "Ann Arbour"]);

  const xlsx = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download Excel" }).click();
  const x = await xlsx;
  expect(x.suggestedFilename()).toBe("Rankings - Rankings through week 1.xlsx");
  expect(readFileSync(await x.path()).subarray(0, 2).toString()).toBe("PK");   // a real .xlsx (zip)
  const csv = page.waitForEvent("download");
  await page.getByRole("button", { name: "CSV" }).click();
  const c = readFileSync(await (await csv).path(), "utf8");
  expect(c.split("\n")[0]).toMatch(/^Player,Salary,Player Growth,Sub Growth,Total Growth,Games Played,Wins,Points,/);
});

test("the old github.io address forwards to eupa-stats.web.app, unless something is saved only there", async ({ browser }) => {
  // Serve this build as if it were the GitHub Pages copy, and stand in for the new address.
  const ctx = await browser.newContext({ serviceWorkers: "block" });
  await ctx.route("https://patrickmacquarrie.github.io/eupa_stats/**", async (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^\/eupa_stats\//, "/");
    route.fulfill({ response: await ctx.request.get(`http://localhost:4180${path}`) });
  });
  await ctx.route("https://eupa-stats.web.app/**", (route) => route.fulfill({ contentType: "text/html", body: "<h1>new address</h1>" }));
  const page = await ctx.newPage();

  // Nothing saved here: straight on, keeping the rest of the link.
  await page.goto("https://patrickmacquarrie.github.io/eupa_stats/#/l/eupa/stats");
  await page.waitForURL("https://eupa-stats.web.app/#/l/eupa/stats");
  await expect(page.locator("h1")).toHaveText("new address");

  // A game still being recorded in this browser: it says so before forwarding.
  await page.addInitScript(() => {
    if (location.hostname.endsWith("github.io"))
      localStorage.setItem("draft:s1", JSON.stringify({ savedAt: 1, draft: { team: "Team A", opp: "Team B", date: "2027-01-04", events: [{}] } }));
  });
  await page.goto("https://patrickmacquarrie.github.io/eupa_stats/#/device");
  await expect(page.locator("h1")).toHaveText("EUPA Stats has moved");
  await expect(page.getByText("Team A v Team B, 2027-01-04")).toBeVisible();
  await page.getByRole("button", { name: "Stay here for now" }).click();
  await expect(page.locator("h1")).toHaveText("Seasons on this device");
  await ctx.close();
});

test("on an iPad, Download CSV opens the share sheet with the game's recording", async ({ browser }) => {
  const { devices } = await import("@playwright/test");
  const ctx = await browser.newContext({ ...devices["iPad (gen 7)"], defaultBrowserType: undefined } as any);
  // Chromium has no share sheet: stand in for Safari's, keeping what it was given.
  await ctx.addInitScript(() => {
    const w = window as unknown as { shared: { name: string; text: Promise<string> }[] };
    w.shared = [];
    Object.assign(navigator, {
      canShare: (d: { files?: File[] }) => !!d.files?.length,
      share: async (d: { files: File[] }) => { for (const f of d.files) w.shared.push({ name: f.name, text: f.text() }); },
    });
  });
  const page = await ctx.newPage();
  let downloads = 0;
  page.on("download", () => downloads++);
  await page.goto("/#/device");
  await page.getByRole("link", { name: /New season/ }).click();
  await page.fill("#ns-name", "iPad");
  await page.fill("#ns-roster", ROSTER);
  await page.fill("#ns-first", "2027-01-04"); await page.fill("#ns-weeks", "4");
  await page.click("text=Fill in weekly dates");
  await page.getByRole("button", { name: "Create season" }).click();
  await page.click(".track-stats");
  await page.fill('input[type="date"]', "2027-01-04");
  await page.click("text=Start recording");
  await tap(page, "Ann Arbour", "Touch");
  await tap(page, "Al Ames", "Point");
  await page.click("text=Finish game");
  await page.click("text=Download CSV");
  const shared = await page.evaluate(async () => {
    const w = window as unknown as { shared: { name: string; text: Promise<string> }[] };
    return Promise.all(w.shared.map(async (f) => ({ name: f.name, text: await f.text })));
  });
  expect(shared).toHaveLength(1);
  expect(shared[0].name).toMatch(/\.csv$/);
  // The point comes with the scorer's own touch.
  expect(tabletCsvToEvents(shared[0].text).map((e) => `${e.action} ${e.player}`)).toEqual(["Touch Ann Arbour", "Touch Al Ames", "Point Al Ames"]);
  expect(downloads).toBe(0);
  await ctx.close();
});
