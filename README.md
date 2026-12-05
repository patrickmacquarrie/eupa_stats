# EUPA Stats

A web app for running a salary-cap ultimate league from tablet stat recordings. It runs the
league stats engine (below) in the browser: load a season, add each game's tablet CSVs, settle
sub matches and score differences, and every salary, box score and cap figure is recalculated
from the raw plays.

```
npm install
npm run dev          # http://localhost:5173, with the demo seasons
npm test             # unit tests, incl. Fall 2026 rebuilt to the sheet's exact 180/180 salaries,
                     # and Track Stats stress tests (tests/recorderStress.test.ts)
npm run typecheck
npm run validate     # engine vs the three master sheets; fails if any result differs from scripts/validate-baseline.json
npm run build        # production site in dist/ (hash routing, relative paths: host it anywhere)
npm run build:demo   # the same, plus the three demo seasons and sample CSVs
npm run build:share  # the shareable player stats page, one file in dist-share/
npm run e2e          # browser test: create a season, record, refresh mid-game, finish,
                     # settle a dispute, export and re-import, then reload offline
npm run test:rules   # Firestore security rules, in the Firebase emulator (needs Java)
npm run e2e:online   # two devices on one online league, in the Firebase emulators: passwords,
                     # moving a season online, a tablet recording live and with no signal
```

The site has three addresses:

| Address | Who | What |
|---|---|---|
| https://eupa-stats.web.app | Everyone | The main season's public page: standings, each week's results with positive box scores, leaderboards and totals; no salaries, drops or throwaways. Track Stats and Admin buttons at the top, and View full stats, which asks for the Full stats password and opens the season with every stat and salary |
| …/stats | Stat-takers | Unlock once with the stats-entry password, then straight to Track Stats, with a Games tab of each game's box score |
| …/admin | Everyone in the league | The main league's page: the season being played (with Track Stats for stat-takers), every other season, History, unlocking, and for admins New season and the league's settings |

Each league has three passwords. A device that's entered one locks itself after 3 hours without
use (any tap, key or scroll counts as use, so never while someone is using it). It only locks
when it has a signal, since unlocking again needs one, so a tablet opened at a field with no signal
can still record; anything recorded offline is sent first (`src/lib/autoLock.ts`). An admin can tick
"Stay logged in" on their own device. Stats entry: Track Stats and the
games' box scores, never salaries. Full stats: every page of every season with every stat and
salary, and the History, but nothing to change, no Admin and no Export. Admin: everything. A
device with no password sees only the public pages; a season's own address sends it there.

The main season is the first season moved online; an admin can switch it in Admin → Setup ("Show
this season on the main page"), or when starting a season from the league's page. `/stats` and
`/admin` are Firebase Hosting redirects to the app's `#/stats` and `#/admin`. Seasons kept only in
one browser (demos, imported files, a season not yet online) are at `#/device`, linked at the foot
of the league's page.

Getting around: the logo in a season's header goes to its league's page, and the season's name is
a menu of the league's other seasons that opens the same page in the one picked.

Track Stats is the most sensitive part, so it has its own stress tests. `tests/recorderStress.test.ts` runs 300 seeded games of random taps (wrong buttons, undos, flags, reloads, clock changes) checking every invariant after every press, 200 simulated games recorded by both teams' tablets that must agree on every score and every player's line, a 3,000-press game for speed, and the real tablet files downloaded back byte for byte. `tests/storage.test.ts` fails the tablet's two saved copies at random over 1,000 saves. In the browser, `e2e/online.spec.ts` makes 200 random taps on a tablet with reloads, screen locks and lost signal, checking nothing moved after each one, and that the league's copy downloads identical to the tablet's.

What's in the app (`src/`). An admin's header has six tabs (Overview, Players, Rankings, Games, Public page, Admin), a History tab in an online league, and, on the right, **Track Stats** for stat-takers. Admin's red bubble counts everything waiting on an admin. A Full stats device has Overview, Players, Rankings, Games and History; stats entry has Games and Track Stats. `src/lib/access.ts` decides which pages each may open; any other address sends it to its first page.

| Screen | What it does |
|---|---|
| League page (/admin, `/l/<league>`) and Seasons on this device (`#/device`) | Start a new season (from the league's page it goes straight online; from this device's page it stays in the browser until moved online) by pasting the roster from a spreadsheet (player, gender, team, starting salary), setting the weekly schedule (with a Skip for holidays) and choosing the rules (a short team is offered a plug: "Team 2 has 9 players, the largest team has 10. Add a plug?"); or start from one of the three demo seasons, import a season export or a master-sheet fixture, export, delete |
| Overview | Team standings after any week: record, goals for and against, goal difference and salary (over-cap salaries in red), with the cap as a footnote; salary-by-week chart |
| Players | Sortable salary and stat table by team and week; each player has a salary chart and game log |
| Rankings | The master sheet's Rankings tab: every player's salary, growth from games played and games missed, games, wins, stats, retention, +/- and the per-game and per-touch rates, in the sheet's columns and order (a player's sub appearances are a separate "(sub)" row). Any week, filter by team, sort by any column, download as Excel (the sheet's formats, header and frozen first row and column) or CSV |
| Games | Every game with both tablets' scores; when the tablets' finals differ, the game page shows a recommended score with a plain-language reason for every goal only one tablet has (a missed tap, a tablet that stopped recording, O-Error tapped instead of scored-on, two quick scores) and any goal the other tablet contradicts; an admin clicks Approve or Change, and nothing settles on its own. The page also shows the official score, a "Was here" box for rostered players with no plays (otherwise they count as absent), stat-takers' flagged possessions, and a possession editor for either side's recording: edit a possession's catches and how it ended, insert possessions (in pairs, so the teams keep alternating), or delete a pair. The editor previews the stat, score and salary effect before saving. A side can also be replaced with a box score. "Download CSV" gives a side's tablet recording in the old app's format, byte for byte what the tablet wrote (stats entry gets it too, on its read-only game page) |
| Public page | What players see: leaderboards (top N per gender group, per game) and every rostered player's totals, with the columns chosen in Setup. "Copy stats for the public page" copies a snapshot for the shareable page |
| Admin → Needs attention | Provisional weeks and what keeps each one open (score differences, each with its recommended score and an Approve button; official scores to reconfirm; flagged possessions; unmatched subs); players marked present with no stats, which count in the bubble but don't make a week provisional and can be acknowledged; games counted, engine warnings |
| Admin → Names | Recorded spellings that match no player, with a suggested match (typos like Katelyn/Katelynn, short first names like Jess/Jessica); the sheet's old "Name Sub" records, merged in one click; likely duplicate player records. Merges are aliases applied when computing, so recordings keep the tablet's spelling and every merge can be undone; any “Sub” record merges into the player you pick, and “Merge two players” merges any two records (e.g. a sub added as “Jess Sub” into Jessica Van Os) |
| Admin → Subs | Who each sub covered. With auto-match subs on (Setup), every sub is matched automatically and tagged "auto-matched"; any match can be overridden, including "Nobody (extra player)", and "Clear override" hands it back to auto-match. A filter shows only overrides and unmatched subs |
| Admin → Trades & waivers | Record what the league decided: players moving between teams, waiver pickups from the sub pool and drops to it (each at the salary the admin sets), players leaving the league, and cap space one team sends another, all from a chosen week. Shows each affected team's payroll against its cap before saving (a warning, not a block); every past move can be undone |
| Admin → Recordings | Upload tablet CSVs (one per team per game), preview problems and the cross-check before saving, download any recording as a CSV, delete recordings |
| Admin → Setup | Edit the league rules with a live preview of who moves before saving; schedule, counted-through week, game length, auto-match subs, add players, add plugs per team (once games exist, a plug comes off a team on Trades & waivers), public stats columns. For a season kept in the browser, "Move this season online" (into a league it creates there, or one already opened); for an online season, whether it's on the main page. The league's name, its passwords and "Lock this device" are on the league's page |
| History (Full stats and league admins) | `/l/<league>/history`, linked from the league page and the History tab in an online season's header. Past seasons imported from their master sheets (download each as .xlsx; the importer finds columns by their headers, so the Rankings tab's moving columns don't matter) and every season in the app, which follows its season whenever an admin has it open. All-time: leaders per division (games, goals, assists, blocks, stats and win % per game with a minimum), and every person's career totals with last and peak salary, with or without games subbing for another team. Each season: standings and every player's line with start and end salary. Each person: season by season, with an end-of-season salary chart. Names: likely spellings of one person (“Jess”/“Jessica”, a first name for a sub, a typo, a last initial) to merge or mark as different people; merges are aliases, so the seasons keep their spellings and a merge can be undone. Seasons → Download history saves everything as a file that Import takes back |
| Track Stats | Live stat entry for one team's side, on a tablet: online, the setup screen first lists the night's games and which sides already have a tablet, so a side nobody picked shows before play starts (and a second tablet on the same side is warned); then check in who's here, add subs, then record with buttons behind each name, like the old tablet app: Touch / Point / Drop on offense (Drop becomes Throwaway on the row of whoever has the disc), D-Play / GSO on defense, plus an Offensive error button. Point on a receiver records the catch and the point in one press. Undo reverts a whole press. Beside the roster is a log of recent possessions; flagging one (⚑) sends it to the game page for the admin, with a note typed right there. Saved on every tap; a refresh, a locked screen or a closed browser comes back to the same place, Finish screen included, and the main page offers "Continue recording" on a tablet with a game open. The screen is kept on while recording, asked again each time the tablet unlocks. While recording, the screen is one fixed panel: the page can't scroll, pull to refresh or zoom, and the player rows share the height, so a 12-player team fits on a phone (one line per player; the possession log opens from a Log button). Only on the smallest phones does the roster scroll, inside itself. The clock starts with the first play. Finish (beside "+ Add a sub") shows the box score and lists checked-in players with no plays (absent unless ticked), then saves to the season and/or downloads the old app's CSV. Online, a tablet closed without Finish loses nothing: its plays are sent when it sleeps or closes, and again when Track Stats reopens; the game shows as "not finished" until an admin marks it finished under Needs attention |

The shareable player stats page is a separate single-file page (`npm run build:share` → `dist-share/stats-page.html`) containing only the stats view and a snapshot of player totals, so sharing its link exposes nothing else. Its owner updates it by pasting a snapshot from the Player stats tab; the page republishes itself with the new numbers.

**Leagues online** (Firebase project `eupa-stats`). A league has a name, a link name (`/l/eupa-fall`)
and seasons. Anyone with the link can read its name, its season list and each season's public
page. Everything else is behind one of three passwords: stats entry (the recordings, and the
season without salaries), Full stats (everything, read-only) and admin (everything, and changes).
A device enters a password once and remembers it. There are no accounts and no server: each
password is stored as a salted SHA-256 key in a document no browser can read, a device unlocks by
writing its own member record with the key, and `firestore.rules` allows that write only when the
key matches. Every check compares the device's key with the current one, so changing a password
(on the league's page) locks out every device that used the
old one. A league made before Full stats existed has no Full stats password until an admin sets
one. `tests-rules/` covers the rules against the emulator.

Salaries are in the season document, which only Full stats and admins can read. Stats entry reads
`seasons/<season>/shared/season`, the same document with every salary taken out
(`withoutSalaries` in `src/lib/onlineShape.ts`): starting salaries are 0 and the salary parts of
trades and waivers are left out. An admin's save writes both in one batch, and an admin's device
writes the copy for any season that doesn't have it yet; until then the rules let stats entry read
the season itself, so tablets keep working through the switch. A tablet and an admin build the
same public page from their copies (`tests/access.test.ts` checks it on every fixture), so either
can keep it current.

An online season is one season document (rules, players, schedule, overrides; no plays) and one
document per recording (one team's side of one game: its plays, check-in list, subs, first-time
subs, ticked no-play players and flags). Stat-takers write only their own recordings; the app
reassembles the season from the documents (`src/lib/onlineShape.ts`), so every screen works the
same as for a season kept in a browser, and an admin's change is written back as only the
documents it touched. Track Stats still saves every tap on the tablet first, sends the recording
to the league within 8 seconds of a tap (at once when the tablet sleeps or closes), and shows "Saved on this tablet · Synced" or "· will sync when
online"; Firestore keeps the device's own copy, so the season opens and records with no signal and
catches up when one returns. While a game is being recorded, the tablet doesn't rebuild the
season on each send (it's applied when recording stops), so taps never wait on the engine. The admin's Games page shows each game as "live" while it's being
recorded. A season kept in a browser has "Move this season online" in Admin → Setup (admin
password needed); the browser's copy stays, marked as moved. Admin → Recordings keeps CSV upload
and download as a backup.

History is stored apart from the seasons, as one document per season (`leagues/<league>/history/<id>`:
each player's own-team and sub totals, division, team, start and end salary, and the standings) and
the merged spellings (`leagues/<league>/meta/history`). Because it carries salaries, Full stats and
admins read it and only admins change it (import, rename, merge, leave out); a season in the app
rebuilds its own record whenever an admin opens it.

Seasons are stored in the browser's IndexedDB, one per key, so nothing leaves the device. Export a
season to back it up or hand it to another admin. There is no server or login yet. If the
browser refuses to store (full, private window, site data blocked) the app says so in a bar with
an Export button rather than failing quietly; a crash in any screen shows a recovery screen
with the same Export.

Saved seasons and exports carry a `schemaVersion`. Older files are migrated on load; a file from
a newer version of the app is refused rather than half-read. Every import (tablet CSV, season
export, master-sheet fixture, public snapshot) is checked before it's saved: problems that would
corrupt salaries block the import, oddities real recordings contain are shown as warnings.

A week with an open item is marked provisional on the Overview and on the public page. Open
items are: a score the tablets disagree on with no official score set; an official score whose
game has changed since it was set; a flagged possession; a name (in a tablet recording or a box
score) that isn't in the player list; a sub nobody has decided on; a game from an earlier night with
only one team's side recorded (add a box score for the other side, or "Accept as missing"); the
same matchup recorded on two nights that fall in one week, which means the later night isn't on
the schedule (only one of the two counts until it's added in Setup).

Setting an official score on the game page settles a dispute for both sides. It stores a
fingerprint of the game's recordings and box scores; if any of them change afterwards (a
re-upload, a deleted recording, a possession edit, a box score), the score keeps applying but
the game page asks you to confirm, change or clear it. Undoing the change settles it again.

Auto-match subs (on by default, switched in Setup) matches each sub to an absent player of the
same gender: the sub with the best night covers the highest-paid absent player, and so on down,
using salaries from before that week (earlier weeks' matches included). Only the admin's
overrides are stored, so a stat edit re-matches automatically. A sub it can't match (no absent
player of their gender, or nobody absent) stays an open item until the admin picks one or
"Nobody (extra player)". With it off, every sub needs a pick on the Subs tab.

The production build works offline once it has loaded (a service worker caches the app; fonts
are bundled, see `src/assets/fonts/OFL.txt`) and shows an Offline pill in the header. An open
app checks for a new version every 30 minutes and reloads into it, except while a game is being
recorded, when it waits until the tablet leaves Track Stats (`src/lib/updates.ts`). The demo
fixtures are only in `build:demo` / `dev`, so a production build carries no real league data.

The production build is published to https://patrickmacquarrie.github.io/eupa_stats/ by
`.github/workflows/pages.yml`, and to Firebase Hosting (https://eupa-stats.web.app) with the
Firestore security rules by `.github/workflows/firebase.yml`, on every change to `main`.
eupa-stats.web.app is the address to use. The GitHub Pages copy sends visitors there, keeping the
rest of the link; a device that still has a season or an unfinished game saved in that copy's
browser storage is shown them first, with a download for each, so nothing is stranded
(`src/pages/Moved.tsx`). Browser storage belongs to one address, so a tablet unlocks once more on
the new one. Once no device uses the old address, the Pages workflow can be removed and the
repository made private.

The Firebase deploy needs a key, stored as the GitHub secret `FIREBASE_SERVICE_ACCOUNT`; until
it's set, that workflow skips itself. To make one (as the Google account that owns the project):
in the Google Cloud console for project `eupa-stats`, IAM & Admin → Service accounts → Create
service account (`github-deploy`), with the roles Firebase Hosting Admin, Firebase Rules Admin,
API Keys Viewer and Service Usage Consumer; then on that account, Keys → Add key → JSON. In
GitHub, Settings → Secrets and variables → Actions → New repository secret, named
`FIREBASE_SERVICE_ACCOUNT`, with the whole JSON file as its value. Delete the downloaded file.

The public player stats page for an online season is `/l/<league>/p/<season>`. Whichever
unlocked device has the season open (an admin, or a tablet once its own game is finished)
rebuilds the snapshot a few seconds after the numbers change and writes it if it differs, so the
page catches up after game night without an admin opening the app. The write needs a signal: a
device offline skips it rather than queueing old numbers. The page reads the snapshot live and
marks provisional weeks. The copy-and-paste shareable page (`npm run build:share`) remains
for seasons kept in a browser, and until the online page has replaced it.

Deleted recordings: in an online season nothing a tablet or an admin removes is gone at once.
Discard on a tablet, Delete on Admin → Recordings, and any change that drops plays from a recording
(an edit, a re-uploaded file) copy the recording into the season's bin
(`leagues/<league>/seasons/<season>/bin`) in the same write. Admin → Recordings lists them under
Deleted recordings, with Restore (a recording now in its place goes into the bin, so restoring loses
nothing either), CSV and Delete for good. A stat-taker can bin only their own recording; only an
admin restores or empties the bin.

Backups: twice a day (just before midnight and noon in Alberta; GitHub often starts them late),
`.github/workflows/backup.yml` saves every online league's details and
each season, in the same format as the app's Export, plus each season's deleted recordings and the
league's history, as a download on that run's page in the repo's Actions tab ("Backup"), kept for
90 days. To restore a season, download it, unzip it and use Import on Seasons on this device (`#/device`); from
there an admin can move it online again. "Run workflow" on the Backup page takes one at any time.
It signs in like a browser and unlocks each league as Full stats with the repository secret
`BACKUP_PASSWORD` (so it can read everything and change nothing), then locks again. Without that
secret, or for a league it doesn't open, it saves only the public pages and the run shows a
warning. While the repo is public, anyone signed in to GitHub can download these files, salaries
included, so make the repository private once GitHub Pages is retired.
`BACKUP_PASSWORD=… npm run backup -- <folder>` does the same from a computer.

CI (`.github/workflows/ci.yml`) runs typecheck, unit tests, the validation baseline, both
builds and the browser test on every push and pull request. Its two jobs, `Typecheck` and
`Browser`, are the required checks for merging into `main`.

### Who owns what

Everything online lives in two accounts, and each should have a second person who can get in, so
the league doesn't depend on one login.

The Firebase project `eupa-stats` holds the leagues, seasons, recordings and the hosted site. It
belongs to EUPA's board Secretary Google account, with the current Secretary's personal Google
account as a second Owner (console.firebase.google.com → the project → Project settings → Users and
permissions; addresses aren't listed here because this repository is public). The Secretary account
asks for a second step at sign-in: keep its backup codes where the board can reach them, and when
the Secretary changes, add the new one as an Owner before removing the old. Without an owner nobody
can change the security rules by hand, reset a password from the console, restore data from the
console or delete a spare league.

The GitHub repository `patrickmacquarrie/eupa_stats` holds the code, the deploys and the daily
backups. It's a personal repository, so a collaborator (Settings → Collaborators) can push changes
and run the backup but can't change settings or secrets; for a second full admin, move it into a
free GitHub organization with two owners. Its secrets (Settings → Secrets and
variables → Actions) are `FIREBASE_SERVICE_ACCOUNT`, the deploy key described above, and
`BACKUP_PASSWORD`, the league's Full stats password, which the daily backup unlocks with. Change
that secret whenever the Full stats password changes.

Passwords: each league has a stats-entry, a Full stats and an admin password. Keep them somewhere
other than the app, such as a shared password manager. The app can't show them, because it only
stores a scrambled key for each. An admin changes any of them on the league's page.

A forgotten admin password, when no device is still unlocked as admin: on a computer with this
repository, run `npm run password-key -- <league link name> '<new password>'`. It prints the key
for that password. In the Firebase console (as an owner), Firestore → `leagues` → the league →
`secrets` → `keys`, replace `adminKey` with it (`statKey` for stats entry, `viewKey` for Full stats). Every
device unlocked with the old password is locked out and unlocks with the new one.

---

## League stats engine

The salary/stat rules from the PRG master sheets, rewritten as plain TypeScript functions so the
future web app can run them in the browser. Everything is recalculated from the raw event log
plus league settings, so fixing one play anywhere updates every downstream number.

```
engine/
  types.ts       data model (events, players, rules, box scores, sub assignments)
  compute.ts     events → per-game lines → salary growth → weekly salaries → cap
  pairing.ts     auto-match subs (sub ↔ absent player): same gender only, best sub night covers
                 the highest salary; anything left over is flagged for the admin override screen
  crosscheck.ts  lines up each tablet's goals with the other tablet's "scored on" taps, labels every
                 one-sided goal missed-tap / conflict / review, and proposes a final score
scripts/
  extract_fixture.py   pulls a master-sheet .xlsx into fixtures/*.json (validation only)
  validate.ts          diffs the engine against the sheet's own numbers
  experiments.ts       what-ifs: auto-matched subs, fixed plug, to-date absence average
  dispute.ts           two tablet CSVs for one game → where they disagree and a proposed score
  anonymise-fixtures.ts  replaces real names in fixtures/ with stable fakes (see below)
fixtures/              Fall 2026 (weeks 1–4), Thursday S1 2026 (weeks 1–8), Premier League 2025
                       (weeks 1–15, 39k events), disputes/ (tablet CSV pairs); names anonymised
```

Run: `npm i && npx tsx scripts/validate.ts fixtures/*.json` (add `--boxscore` to feed the sheet's
own stat lines instead of the event log), `npx tsx scripts/experiments.ts`.

## Validation results

`npm run validate` compares every fixture, in both event and box-score mode, with the recorded baseline (`scripts/validate-baseline.json`: the counts below plus every known mismatch line) and exits non-zero on any change. After an intended change, `npm run validate -- --update` rewrites the baseline; review its diff before committing.

| | Fall 2026 | Thursday S1 | Premier League 2025 |
|---|---|---|---|
| Weekly salaries, from the sheet's stat lines | 180 / 180 exact | 659 / 680 exact; the 21 misses trace to 4 sheet errors | 1,455 / 1,500 exact; misses trace to waiver pickups' sub games, late trades, missing absence rows |
| Weekly salaries, rebuilt from the raw event log | 180 / 180 exact | same 4 errors, plus drift from week 3 on: the archive for weeks 5–7 is missing about a third of the assists, and the retroactive absence average carries that back into weeks 3–4 | not run |
| Cap by week | exact | follows from the above | within 0.1% (includes the $2M team win bonus) |

The fixtures' player, GM and team names are fakes from `scripts/anonymise-fixtures.ts`. It
uses one mapping across every fixture and CSV, so a person keeps the same fake everywhere, and it
keeps every pair the Names screen links (typos, short first names, "Name Sub" records) linked
for the same reason. Run it on a newly extracted fixture before committing; its mapping file
(`fixtures/.anonymise-map.json`) is git-ignored and must never be committed. Anonymising
changed no count above, only the names in the mismatch lines.

Sheet errors the engine surfaced (Thursday S1; names are the fixtures' anonymised ones):
- Dashiell Oakenshaw, week 2: no absence rows entered for either game (underpaid $240,000).
- Alder Oakenshaw, week 5: their own-team game was recorded under "Alder Oakenshaw Sub" and their
  sub appearance for Team 3 under their real name, so they earned $0 for a game they played.
- Ignatius Lindqvist, week 4: Leopold Rookwood's sub credit ($500,000) never reached them (manual rows).
- Ravenna Lindqvist, week 4 vs Team 2: growth shows $0; their stat line is worth −$300,000.

Rule settings live in `LeagueRules`, stored with each season; the sheet's behaviour is reproduced
with `absence.thereafter = "seasonAvgRetroactive"` and `plugMode = "asAbsentPlayer"`, which
imported master-sheet seasons keep. New seasons default to `avgToDate` absences, no cap bumps,
and `leagueAverage` plugs: each plug's salary is the average, that week, of rostered real players
of its gender (all rostered real players if nobody of its gender is).

## Licence

MIT, see `LICENSE`. The bundled Oswald font is under the SIL Open Font License (`src/assets/fonts/OFL.txt`).
