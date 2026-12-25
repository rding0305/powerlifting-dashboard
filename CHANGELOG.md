# Changelog

All notable changes to this project are recorded here, in
[Keep a Changelog](https://keepachangelog.com) format with date-based sections.

## 2026-12-25

### Changed

- Reports read block length by time to peak: the philosophy (point 4) now finds each lift's peak
  week in a first block, ends later blocks there, and deloads volume for a week between blocks,
  with no pivot weeks. A best in the first weeks doesn't count as a peak.
- The philosophy (point 3) sets back-off loads from the latest single, as "% of the single" does,
  instead of the average of the last 2–3.

## 2026-12-24

### Added

- Single + back-offs: Add exercise → "Single + back-offs" plans a last warm-up, a single at an RPE
  and back-offs at a % of the single, rounded to 2.5 or 5. Log shows the three as one card, suggests
  the single from the last warm-up's RPE and rep time (tap to use it), and fills the back-offs in
  from the single lifted that day. Any line can use "Load as → % of the single".

### Changed

- "% of the single" works on a day planned without its own single: it counts from that exercise's
  last single in the 7 days before (Wednesday's bench at 82% of Monday's single), and Log says which
  one. It used to leave the weight blank.
- The block editor saves by itself, like Log: a moment after each change and on leaving, with no
  Save button. Changes made with no signal are kept on the device until they save. Undo takes back
  one change at a time.
- "Copy a block" says so when the block picked has no exercises.
- New block starts blank. It used to copy the latest block unless a box was unticked, and even then
  kept that block's type, weeks and days a week. "Copy a block" now copies any of the athlete's
  blocks and says what comes along.

### Fixed

- Leaving the block editor without pressing Save lost every change, with no warning.
- A block changed on two devices no longer loses either version: the editor asks which to keep.

## 2026-12-23

### Changed

- Reports read load progression the coach's new way: the philosophy (point 3) now repeats the same
  week and sets back-off loads from the average of the last 2–3 weekly singles, instead of double
  progression.

## 2026-12-06

### Added

- Parking lot on Plan: write down a training idea for a later block instead of changing the
  plan mid-block. Each idea shows how long it has been parked (ready to consider after six
  weeks); mark it Tried or Drop, and decided ones are listed below. Reports don't read them.

## 2026-12-05

### Added

- Block start date is editable in the block settings. In Weeks side by side, each week's day has
  its own date box and a missing day can be added; a new day is dated a week after the same day
  the week before.
- Weeks side by side in the block editor: Edit → Layout → "Weeks side by side" shows each day as
  a grid with a column per week; tap a cell to edit it there, with the change in top weight from
  the week before. The choice is remembered on the device.
- Weight per set in the block editor: "Load as → Per set" gives each set its own weight (e.g. a
  work-up 410, 430, 450). Today, the plan views and the log prefill show each set's weight.
- Weekly incline walk target: set minutes a week in More → Targets; Today's Daily log shows this
  week's minutes against it with a bar, and how many walks. Tracking only, no points.

## 2026-12-04

### Added

- Reorder: in Log, move an exercise up or down during a session (the order is kept when the
  session is saved and reopened); in Plan, move exercises down as well as up, and move a day up
  or down to trade its exercises with the day next to it (dates stay; logged days don't move).
- Plan → block editor: Repeat week puts a copy of the week right after it, same loads and reps,
  and moves the later weeks back a week. Refused when a later week has logged sessions.
- More → Exercises: merge an exercise into another when one movement was logged under two names.
  Every logged set and plan line moves to the kept exercise, so Last time, Progress and reports
  read one history; the old name stays as another name for it.

### Fixed

- Log: tapping another athlete's name while logging saves the session and shows that athlete's
  Today, instead of staying on the session. The session reopens from its own Today with Edit
  this session.

## 2026-12-03

### Added

- Progress → Accessories: pick an accessory to see each session's estimated max (weight × (1 +
  reps ÷ 30) on the best set of 10 reps or fewer) as a line, the change across the range, and the
  sessions with their best set. Bodyweight work lists the best set without an estimate.

### Fixed

- Daily log: a box also saves a moment after you stop typing, and when you switch apps or close
  the app. On an iPhone, tapping elsewhere on the page doesn't leave a box, so a number typed and
  never left was lost.

## 2026-12-02

### Changed

- Daily log: each box saves when you leave it (or press Enter), and the incline walk box when
  ticked, so it can be filled in through the day. The Save daily log button is gone.
- Today: a finished session's notes sit at the bottom, under the exercises.

### Added

- Report rules: seven misreadings to avoid, such as calling a lift weaker from one slow single.
  They are in `docs/reports/README.md` and SPEC Part 4.

### Fixed

- A tab left open now shows what was saved on another device when you come back to it. Before, it
  kept the data from when it opened, so a session or daily log saved on the phone looked unsaved.
- Review: adding an athlete note no longer shows "This screen couldn't load" (the note did save).
- Reports no longer call one slow set fatigue. Speed counts only when two sets in a row are slower
  than the first: by 0.075 s on squats and their variations, 0.05 s elsewhere. Progress warns
  that one slower set can be noise.
- Log: "Remove last set" takes off only one set. "Remove", which took the whole exercise with its
  logged sets at once, is now "Remove exercise" and asks first when sets are logged. Both can be
  undone until you leave the screen.

## 2026-12-01

### Changed

- Log saves as you go: each set saves when it's marked done, any other change a moment later, and
  leaving the screen saves too. Save session is now Finish session. With no signal the sets stay
  on the phone and save when it's back. Delete session asks first.
- The app saves sessions left unsaved on a phone when it opens, including ones logged on an
  older version without pressing Save.
- Log shows the plan's note on each exercise, as Today does.
- Today shows a logged session's note under "Logged."
- Logged sets read like the plan, sets × reps @ load, with RPE: "3 × 4 @ 145 · RPE 7, 7.5, 8"
  (was "145 × 4 × 3", which read like 4 sets of 3). Today puts each load on its own line; Last
  time, Last logged and the plan grid use the same wording.
- CI no longer runs on pushes, to save Actions minutes: `npm run check` before each commit is the
  gate. It runs on pull requests, on the 1st of each month (secret scan and audit over what was
  pushed), and on demand with `gh workflow run check.yml`.

### Fixed

- Progress charts (lines, weekly sets bars and the singles scatter): the values for a tapped
  date or point sit above the chart, not over it, so they no longer hide lines or tested-single
  rings, and tapping off the chart clears them. Line and bar charts show the latest date until a
  tap. Tested singles show in the readout, rings draw above every line, and date labels are
  spaced by time so two no longer run together ("SepDec 1").

## 2026-11-30

### Changed

- CI uses fewer Actions minutes: one job instead of three (gitleaks and actionlint are steps in the
  check job), and Dependabot's branches are checked once, by their pull request (each was checked
  twice).

## 2026-11-29

### Added

- Log switches each set between lb and kg as you enter it (some machines read only kg, some only
  lb). The number stays as typed, and the sets after it that aren't done yet follow the switch. An
  exercise added in Log starts in the unit it was last logged in.

### Changed

- Loads show in the unit they were entered in, on Log, Today and the block page: a kg machine
  reads "64 kg × 12", not "141 × 12". Estimates, maxes and charts stay in the athlete's unit, and
  reports quote such a set as entered.

- Reports read a cut better: the coach's philosophy (point 7) now says to size a cut to the
  lifter's intake, not to cut before a max or meet, and to read a strength dip during a cut as
  fatigue rather than a reason to change the plan.

- Reports read load progression: the philosophy (point 3) now says working weights go up slowly
  (about 5 lb a month on one lift is about 100 lb a year on its max), prefers double
  progression, and treats working weights climbing faster than tested maxes as work that has drifted too heavy.

## 2026-11-28

### Added

- Move a planned day to another date from Today ("Move to another day"): only that day moves,
  it can't land on a date that already has a planned day, and a skip comes off it. Today then
  shows the day on its new date.

- Remove a week in the block editor ("Remove week N", for the week showing). Later weeks move up
  one and their dates a week earlier. It's off for a week at or before a week with logged
  sessions, and a block keeps at least one week.

- Reps per set in the plan: "Reps as" → "Per set" gives a reps box for each set (a new set starts
  at the last set's reps), shown as "9, 8 @ 60 lb". Log fills each set with its own reps, Copy
  week's "+ Reps" adds to every set, and reports can suggest them (`perSet`).

- Swap an exercise in Log: a planned exercise with no set done has "Swap" ("Do instead"). The
  swap takes its place and planned sets, and is saved as done instead of that line. Swapping an
  exercise already added by hand keeps its sets, so a swap can be recorded after the fact.
  Today shows it as "Instead of …" with "Fix this day's plan" and "Use from now on" (that day
  number in later weeks too, not logged ones). Report facts note swaps (`swappedFor`,
  `swappedSets`, `setsSwapped`) rather than calling the line missed.

- The block editor shows what was last logged of each exercise ("Last logged, week 2 day 1: 30 ×
  12 × 2"), under each exercise and while editing one, so the next week can be planned from it.
  The same day number comes first, so an exercise on two days a week reads its own day.

- Plan → Lifts lists each day's accessories with the weeks across, like the training sheet:
  every logged set on its own line (so changing loads show), else the plan in grey, "not
  logged" when the day was logged without it, what was done instead after a swap, and
  exercises added in Log (marked "added").

### Changed

- Today, on a logged day: each exercise shows what was done in the big text, with "Planned: …"
  under it (an exercise not logged still shows its plan and "Not logged").

### Fixed

- A missed set now says so wherever sets are listed (Today, "Last time", "Last logged" and the
  accessories table): "245 × 1 missed". Before, it read like a lift that was made.

- Today, on a logged day: exercises added in Log that aren't in the plan now show, marked "Added
  in this session, not in the plan". Before, they were saved but missing from Today.

- Sign-in: autocorrect, auto-capitalisation and spellcheck are off on the username and on the
  password, including when the password is shown.

## 2026-11-27

### Added

- Workout reminders: a notification around 8 AM Pacific on days with a planned session (not on
  skipped or already-logged days), naming the day and its first exercise; tapping it opens Today.
  Each person's switch is in More, with "Get reminders on this phone" (on an iPhone, after adding
  the app to the Home Screen). A daily Vercel cron sends them; `npm run setup-env` makes the keys.

- Skip a planned day on Today with a reason (sick, pain or injury, travel, schedule, other) and an
  optional note, and undo it. Skipped days show as skipped, not missed, on Today and in Plan; the
  Board doesn't score them; weekly and block reports get them with their reason, and a day
  skipped for pain or as sick becomes a "see a professional" question.

### Changed

- Weekly reports read the newest block review: its facts carry the review's steps, decisions and
  answers, and the weekly report follows up the steps that came due that week instead of
  repeating them.

- Review keeps every block review: uploading a new one adds it instead of replacing the last.
  Older reviews of the same block show as archived under "Which report" and are read-only, and
  the new review's facts read the older one's decisions and answers.

- Progress → Lifts, speed: "Faster at the same weight?" puts the last 8 weeks of singles against
  earlier ones (in one kind of knee sleeves for squat) and says in one line how much faster or
  slower you are at a weight both periods actually lifted (the middle rep time there in each).
  Near-max grinds (RPE 9.5 or more, attempts) are shown but kept out of the comparison and the
  trend lines: a hitched max no longer makes a faster day read as slower.
- "Speed at" now follows any weight × reps timed on two or more different days (270 × 2, 260 × 3),
  not only singles; several sets on one day count once.

### Fixed

- Log: a save refused for a done set with no weight or reps now names the exercise and set
  ("Tricep Extension, set 2 has no weight. Tap Edit on it…"), instead of "A done set has no
  weight." with no way to find it. A done set with no weight reads "no weight", not "BW", unless
  the exercise is a bodyweight one (it looked like a pull-up set).
- Log: editing a planned session brings back the planned exercises not logged yet (in plan order,
  with their plan above), so saving partway and finishing later no longer loses the rest of the
  day. An exercise added by hand that is on the plan is linked to it, so Today shows it done
  instead of "Not logged" beside a second copy.
- Saving a session on a weak signal: if reloading after the save failed, Today still showed the
  day unlogged with "Start session", which opened a fresh draft without the saved rep times. A
  save now shows on every screen at once; the reload only refreshes it.
- Today and Log: "Done:" and "Last time:" list every timed set's rep time ("245 × 2 × 6 · 1.19,
  1.159, 1.119, 1.254s"), not only the last one, which made the others look lost.
- Log: the load field has a visible box, so it reads as something to type in, not just a readout.
- Charts on a phone: a tap shows the point's values and keeps them up until the next tap (it
  needed a long press before). Bars and the scatter chart now have the same readout as the line
  charts, and arrow keys read them too.
- Charts on a phone: the first tap after opening a chart could slide to another point, because
  tapping focused the chart and the phone scrolled it into view under the finger. A finger tap
  no longer focuses a chart (Tab still does).
- Line charts: the first tap read the last date instead of the tapped one (focus overwrote it).
  A readout is also dropped when the chart's data changes, so it never points at another lift's
  point.
- A plan or log link for another athlete's block now switches the name tabs to that athlete, and a
  planned day is always logged for the block's own athlete (it could land on whoever's tab was
  showing).
- Habits and the Board no longer mark a planned session missed while it can still be done (its
  day and the day after).
- Today's "Next:" skips days marked skipped; Training's block cards count skipped days apart.
- "Speed at" opens on the most recently timed repeat; near-max grinds show as hollow marks on the
  singles chart; rep-time ticks keep their third decimal (1.775, not 1.77).

## 2026-11-26

### Added

- Progress → Lifts, one lift at a time: tested maxes as rings with weekly estimates behind them
  (squat split by stiff knee sleeves), estimates against the next test, load against rep time for
  singles, rep time at one load over time, slowdown across back-offs, and weekly sets.
- Progress → Training: sets per muscle by week (a heat map), what got logged each week (RPE, rep
  times), and one card per block (best per lift and change, sets a week, days logged).
- Progress → Weight: the selected person's 7-day average and weekly rate, and each tested single
  against bodyweight that day.

- Today: arrows (and a Mon–Sun strip showing logged, missed and planned days) move between days.
  The planned session, what was logged on it, and the daily log all follow the chosen day.
- Plan: a block opens on Days (weeks across, days down, each day's main work and whether it was
  logged) with Lifts (each main lift and variation across the weeks) beside it; editing moves to
  Edit.

- Log: a Gear section (knee sleeves: stiff, regular or none; belt), starting from what was worn
  last time. Weekly report facts carry it, so squat work is compared within the same sleeves.

- Plan: each day has "Log day N", or "Edit day N's sets" once it's logged, which opens it in
  Log, where each set takes its rep time. Hidden while the plan has unsaved changes.

- More shows when the last backup was downloaded and any server problems in the last 7 days
  (where and what kind only, no training data; kept 30 days). Today shows a quiet line when the
  backup is 7 or more days old, or there were server problems.

- Weekly report facts: the daily log against each person's own targets (days hit, missed and
  blank per habit, the targets in force, average intake and steps against the 4 weeks before)
  and average sleep in each of the 4 weeks before.

- Review: per athlete, a weekly or block report. Download the facts for a week or a block, have
  Claude write the report in the coding chat (rules in `docs/reports/`), and upload it. The upload
  is checked: numbers not found in the facts are flagged on the report, and set questions or
  suggested changes that don't match the facts and the plan are refused.
- Review: steps take Done or Not now with an optional reason; questions about single sets take an
  answer; suggested changes show before → after and apply to next week's planned days (or the
  next block's draft) with one tap, never to a day with a logged session, and can be undone while
  the day is still as Apply left it. The next report reads the decisions, answers and changes.
  Uploading an update for the same week keeps them.
- Review: athlete notes, the standing facts every report reads first.
- Report facts: e1RM per lift (this week, the 4 before, block start, tested singles), the trend
  over 3 weeks, RPE and rep-time drift, the climb within each session, practice sets against the
  intensity guide, main-lift against isolation sets, heavy exposures, volume per lift and muscle
  against the 4-week average, compliance, bodyweight, cardio, sleep, notes and pain, next week's
  planned days, and every set with an id. The block facts compare each lift, the same load,
  volume, variations, intensity and heavy exposures with the block before.

- Progress → Lifts: estimated max per week for squat, bench and deadlift (competition lifts,
  tested singles ringed), working sets per week, sets per muscle this week against the four
  before, how the most repeated load felt over 8 weeks (RPE and rep time), and block against
  block. Every chart has a table view and keyboard reading.
- Progress → Weight: everyone's bodyweight on one chart; choose people, range, each day or a
  7-day average, lb or kg, weight or % change. Each person keeps one colour.
- Progress → Habits: a month calendar for one person and a week table for everyone, per habit
  (✓ hit, ✗ missed, blank) or all habits (hit / judged).
- Board: Logging and Healthy-habits standings for the week, month, year or all time, ties sharing
  a rank, each row opening to show where the points came from.

### Fixed

- Saving a block (or any record) that was changed elsewhere since it was loaded, on another phone
  or by Apply on Review, is refused instead of silently overwriting the other change; the block
  editor then restarts from the latest version.
- Decryption accepts only a full 16-byte authentication tag.

### Changed

- Progress, Board, Review and More load on first visit, so the app opens faster.
- Estimated maxes ignore sets logged below RPE 6 (the coach doesn't trust RPE that far from
  failure). The RPE stays on the set.

- The weekly report judges the planned days dated in its week, not the block week counted from
  the start date; days still ahead aren't called missed (block reports too).
- Reports: ask Claude in the coding chat and it fetches the facts and uploads the report itself.
- Empty status messages no longer leave a gap in the page (Review, Plan, More, Today).
- The app loads five years of sessions and daily logs (was two), so "All" means all.
- Plan: each athlete's blocks, newest first, and a new block either blank or started from the
  latest (same days and exercises, dates moved on, as a draft). The block editor changes name,
  type, status and goal, switches weeks, edits each day's date and exercises (sets, reps as a
  number, range or AMRAP, load as weight, % or work up, RPE range, kind, note), reorders, adds
  days and weeks, and copies a week forward with a load and rep step. One Save writes the block.
  Deleting asks first. A day with a logged session can't be removed, and a week with one can't
  be replaced by a copy.
- More → Targets: calories, macros, steps, incline walk and sleep per athlete, from today on.
  Changing them on the same day updates that day's record; past days keep their targets.
- More → Exercises: find by name or alias, add and edit (aliases, kind, lift, load type, unit,
  main and helper muscles). A name another exercise already uses is refused.
- Today: the selected athlete's planned day (or the next one), each exercise with last time's
  sets and rep time, Start or Edit session, an unplanned session, and the daily log
  (bodyweight, calories and macros, steps, incline walk, sleep) for today or earlier days.
- Log a session: sets prefilled from the plan in the plan's own units, a big load readout with
  the plates per side, ±steps, reps, RPE 0–10, rep time, missed, add sets and exercises,
  bodyweight, cardio, notes and a pain note. The draft stays on the phone until Save succeeds
  (drafts older than two weeks are removed) and the screen stays awake while logging.
- Data API: `GET /api/data/base`, `/sessions` and `/days` (by month), and edit actions `save`,
  `delete` and `day`. Every write is validated; the server sets session `createdAt` and each
  daily-log field's first-entered time (kept on edits and clears). Saves refuse unknown athletes
  and exercises.
- App shell: athlete name tabs, bottom tabs Today · Plan · Progress · Board · Review, More in the
  header (athletes, appearance, backup and export, import, sign out). Tabs not built yet say
  what's coming.
- Installable PWA: manifest, barbell icons, and a service worker that caches the app (never
  `/api`), so it opens with no signal. CSP gains `worker-src` and `manifest-src 'self'`.
- `npm run dev:mock`: the real route handlers on an in-memory store with made-up lifters, for
  local screen work.
- Spreadsheet import (`npm run import:sheets`): a dependency-free .xlsx reader (zip + XML, size
  capped, CRC-checked), cell readers for ramps, per-hand dumbbells, rep-time lists,
  Excel-mangled "8/6" and "8-12", AMRAP results and notes, block sheets (weeks by column, days by
  date, meet-day attempts, max-out LWU and attempts), the free-text Past Data sheet (years from
  its header, month typos, moved days), a starting exercise library with aliases, and a review
  file listing every row as read, guessed or left out. Past days with nothing in the RPE or
  Velocity column are flagged; where two blocks share a date, the one with recorded effort wins.
- `POST /api/edit/import`: applies an import file (athlete and exercises matched by name, every
  record validated, safe to upload twice) and an upload control on the home screen.

### Changed

- RPE may be 0 (about 10 reps in reserve), which the coach's program uses.
- Spec part 6 (approved): name tabs, optional daily log with backfill, weight comparison chart,
  habits calendar, and a Logging / Healthy-habits leaderboard.
- Record kinds `day` (daily log, with when each field was first entered) and `target` (per-person
  targets with an effective-from date). Sessions record when they were first saved.
- Training maths (`src/lib`): units, day arithmetic and the 3-day points window, e1RM (RPE
  chart, tested singles, Epley only for AMRAP or RPE 10 sets), volume per lift and per muscle
  (secondary muscles count half), the 80% − 2%/rep intensity guide, within-session RPE and
  rep-time climb, week-to-week drift at the same load, plan compliance, Logging and
  Healthy-habits points, habit statuses, rankings, and the bodyweight series.

## 2026-11-25

### Added

- Server foundation from the finance app, adapted: AES-256-GCM record store (memory and MongoDB
  backends), shared-password sign-in with a 30-day session, per-address and global login rate
  limits, sign out everywhere, encrypted backup and JSON export downloads, `npm run restore` and
  `npm run setup-env` (no Plaid, `lifting` database, `APP_USERNAME` / `APP_PASSWORD_HASH`).
- Record shapes for athletes, exercises, blocks with planned days and prescriptions, logged
  sessions with sets (load and unit, reps, RPE, concentric rep time, tag, made), meets and athlete
  notes (`src/lib/schemas.ts`). Backups and the export cover every kind generically.
- Sign-in screen in the new look.
- Approved spec (`docs/SPEC.md`) and coaching philosophy for the reports
  (`docs/reports/philosophy.md`).
- Project scaffold from the household finance app's tooling: Vite, React 19, strict TypeScript,
  Tailwind v4, ESLint, Prettier, Vitest, CI (check, audit, gitleaks, actionlint), Dependabot.
- Design tokens (chalk, iron, competition-plate colours) with a WCAG AA contrast test in both
  themes, Archivo variable font (width axis, tabular figures), and a placeholder page.
- `vercel.json` with a strict CSP (scripts and connections to the app itself only) and hardening
  headers, checked by a test.
