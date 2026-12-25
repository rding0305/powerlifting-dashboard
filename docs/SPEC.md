# Powerlifting dashboard: spec

Approved in five parts on 2026-11-25 and part 6 on 2026-11-26, in a Claude Code session. This file is the record; change it
only with the coach's sign-off, and say what changed in `CHANGELOG.md`.

The app follows the household finance app (`rding0305/household-finance`): data collection, a
weekly report and a longer-range report written in a coding chat from a downloaded facts bundle,
then uploaded, number-checked and reviewed on a Review tab.

## Part 1: foundation

- Folder `C:\Users\rding\Desktop\Powerlifting App`, private repo `rding0305/powerlifting-dashboard`,
  Vercel project `raytay-lifting` (team ray-tay), site raytay-lifting.vercel.app if free.
- Every push to `main` deploys to production. Work not ready to go live stays on a branch (preview).
- Stack: Vite, React 19, strict TypeScript, Tailwind v4, zod at every boundary, serverless routes
  in `api/`, MongoDB Atlas. `npm run check` (typecheck, lint, format, tests, build) gates every
  commit. CI runs the check, the gitleaks secret scan and Mongo contract tests.
- Cloud resources, all $0/month: GitHub private repo (free), Vercel Hobby, Atlas `lifting-dev` and
  `lifting-prod` (M0, AWS us-east-1). The coach creates the Atlas projects and passwords;
  `npm run setup-env` prompts locally and writes secrets to Vercel. No secrets in chat or code.
- Sign-in: one shared password (bcrypt), 30-day session cookie, rate limit and lockout on login.
  Every route except login needs the session. Everyone with the password sees and edits all
  athletes (the coach's decision; it replaces "an athlete sees only their own data").
- Every record is encrypted (AES-GCM); only id, kind, key version, date and updatedAt are plain.
- CSP and security headers as in the finance app. Encrypted backup, JSON export and
  `npm run restore`, with a restore drill, before friends start logging.
- No Claude API inside the app. Reports are written in a coding chat.
- 19 Dec 2026 is a max-out (Max test session), not a meet. Meets are dated events; no attempt
  planner.

## Part 2: what the app stores

- **Athletes:** name, entry unit (lb or kg), optional weight class, note, which rep the athlete
  times (default: last).
- **Exercise library** (seeded from the coach's sheets, editable): name and aliases; role
  (competition lift: squat, bench, deadlift; variation of one, counting toward it; accessory);
  primary muscles (1 set) and secondary muscles (0.5 set); load type (barbell, dumbbell per hand,
  machine, bodyweight plus added load) and default unit.
- **Blocks:** per athlete; name, type (hypertrophy, strength, peaking, deload, pivot, max test),
  start date, weeks, days per week, goal, optional meet. **Planned days** (week, day, date) hold
  ordered **prescriptions**: exercise, sets × reps (number, range, AMRAP, or reps for each set,
  e.g. 9 then 8), load (lb/kg, % of
  e1RM, blank, a weight for each set, e.g. a work-up 410, 430, 450 (coach, 2026-12-05), or for a
  machine **steps from last time**: 1 step down, the same weight, or 1 or 2 steps up, counted
  from the heaviest working set of the athlete's last session on that exercise, for a stack
  whose steps the coach doesn't know. Log says what it counts from; the same weight is filled
  in, a step up or down is left blank for the weight the stack shows. Copy week and fill keep
  the step as it is (coach, 2026-12-10)), or for back-offs **% of the single**: 40–100% of the
  last single of that exercise made earlier in the session (not a warm-up or a back-off) or, on a
  day planned without its own single, the last one made in the 7 days before (Wednesday's bench
  off Monday's single), rounded to 2.5 or 5, halfway going down (coach, 2026-12-24)),
  target RPE or range, note. The block editor shows one week at a time or all weeks side by side
  (a grid per day, a column per week, each cell editable in place; coach, 2026-12-05). A planned
  day can be marked **skipped** with a
  reason (sick, pain or injury, travel, schedule, other) and an optional note; a session logged
  for it later still counts as done (coach, 2026-11-27).
- **Logged sessions:** date, planned day or unplanned, type (normal, max test, meet), bodyweight,
  notes, pain flag with where and what, optional cardio minutes, optional gear (knee sleeves:
  stiff, regular or none; belt), prefilled from the last session (coach, 2026-11-26); for each
  competition lift or variation, an optional one-tap feel rating: off, okay or grooved (coach,
  2026-12-13). **Sets:** load and unit, reps,
  RPE (6–10 in halves, optional), concentric rep time in seconds (optional, frame-stepped by hand),
  tag (warm-up, last warm-up, working, top, back-off, attempt), made or missed, optional video URL.
  A set's reps are the reps completed: ticking Missed takes the failed rep off (60 × 6 missed on
  the 6th is 60 × 5 missed; a missed single is 0 reps), and a missed set's completed reps count
  toward set counts, tonnage and e1RM as if at RPE 10, never as a tested max (coach, 2026-12-09).
  Logging a planned day starts prefilled from the prescription.
- **Meets:** date, name, federation, bodyweight; results are that day's session.
- **Athlete notes:** standing facts every report reads first.
- **Parking lot (coach, 2026-12-06):** training ideas saved for a later block, on Plan: text,
  when parked, parked / tried / dropped. Six weeks parked marks one ready to consider. Reports
  never read these.
- **Derived (pure code, tested):** e1RM (RPE table when RPE is logged, else Epley for ≤ 10 reps,
  marked as an estimate; no estimate from a set below RPE 6, per the coach, 2026-11-26); tested max (made single at RPE ≥ 9.5, or made attempt); working sets and
  tonnage per lift; fractional hard sets per muscle; compliance; RPE drift and rep-time drift at
  the same load. Values stored as entered with their unit; maths in kg. A planned or logged load
  shows in the unit it was entered in, and Log switches any set between lb and kg as it is
  entered, since some machines read only one (coach, 2026-11-29); derived numbers (estimates,
  maxes, charts) display in the athlete's unit.

## Part 3: screens and look

- Look: the meet platform. Chalk `#F1F2EF`, iron `#23262A`, plate red `#C62035`, plate blue
  `#1E4FA0`, plate green `#2B7A4B`, plate yellow `#E3B21A` (sparingly); dark mode on rubber-floor
  `#1C1E20`. Judges' lights for made (white) and missed (red). Archivo (width axis): body at
  normal width, loads and reps condensed bold with tabular figures (confirm the font has them).
  The one bold element: a big load readout with a plate strip (plates per side). Everything else
  quiet. WCAG 2.2 AA in both themes; System / Light / Dark per device; tap targets ≥ 44 px.
- Tabs: Today · Plan · Progress · Review · More, with an athlete switcher at the top (changed by
  part 6: name tabs, Board tab, More in the header).
- **Today:** the planned day; each exercise shows last week's numbers beside it. Once logged,
  each exercise shows what was done first with the plan under it, and exercises added in Log
  are listed too, with the session's note at the bottom (coach, 2026-12-02). Done sets read like the plan, one line per load:
  "3 × 4 @ 145 · RPE 7, 7.5, 8" (coach, 2026-12-01). An exercise swapped in Log shows
  in its planned one's place ("Instead of …"),
  with "Fix this day's plan" (the plan was written wrong) and "Use from now on" (also that day
  number in later weeks not logged yet); a past day's plan never changes on its own
  (coach, 2026-11-28). A day not
  logged can be skipped with a reason, and the skip undone; skipped days show as skipped, not
  missed, on Today and in Plan. A day not logged can also be moved to another date: only that
  day moves, never onto a date that already has a planned day, and a skip comes off it.
  "Change this day's plan" opens the day's exercises to edit, add, remove and reorder, the same
  as in Plan, for that day only (later weeks keep their plan); one Save writes it. A session
  begun before the change follows it where nothing is done yet: an exercise with no set done
  takes its line's new sets, and one taken off the plan drops off (coach, 2026-12-11).
- **Log:** prefilled sets, load steppers, reps, RPE chips, rep time, set done; screen stays awake.
  Rep-time guides under the set being logged (coach, 2026-12-10), from the athlete's own sets of
  that exercise only: for a single, the usual rep time at that load (a line through speed against
  load over the last 12 weeks' singles short of a max, same kind of sleeves for a squat), moved
  by how today's earlier timed singles ran against it (an anchor single on its own plan line
  counts for the single on the next line); and, once a rep time is typed, the RPE the
  athlete has usually given that rep time over the last 26 weeks. The RPE shows only with 15 or
  more rated sets whose rep times have tracked the ratings (guessing each from the rest misses
  by 0.6 or less on average). They inform; they never change a load or an RPE, and no max is
  predicted from speed.
  A last warm-up, single and back-offs of one exercise in a row, with the back-offs planned as a
  % of the single, share one card and move as one (coach, 2026-12-24). Once the last warm-up
  single is done and rated RPE 6 or more, the single shows a weight to try for its planned RPE
  and about how long it should take. The RPE chart sets that weight; the athlete's own rep times
  move it by 5 lb at most, because on the coach's past singles RPE alone came closer than speed
  alone. It is applied only by tapping it. The back-offs fill in from the single made that day
  and follow it if it is corrected; a finished set or a weight typed in never changes, and after
  a missed single, or with none left above, the weight is left for the athlete to choose. On a day
  planned without a single, the weight comes from the week's last one and Log names its date; if
  that one was missed, the weight is left to choose.
  The session saves as it's logged: when a set is marked done, after a pause in any other change,
  and on leaving. The phone keeps its own copy until Finish, so a save with no signal is tried
  again, and the app saves any session left on a phone when it opens. Each exercise shows the
  plan's note (coach, 2026-12-01). The last set of an exercise can be removed; removing a whole
  exercise asks first when it has logged sets; both can be undone until leaving the screen
  (coach, 2026-12-02). A removed planned exercise stays off the session when it's reopened
  (coach, 2026-12-07). A planned exercise with no set done can be
  swapped for another; the swap keeps its place and planned sets and is saved as done instead of
  that plan line, not as the plan (coach, 2026-11-28). Exercises move up and down; the session
  keeps that order when saved and reopened (coach, 2026-12-04).
- **Plan:** blocks as week × day grids; the block editor saves by itself, a moment after each
  change and on leaving, with no Save button; changes not saved yet are kept on the device, shown
  on the block and in the list of blocks, and save when the block is next opened for editing; Undo takes back one change at a time until
  leaving the editor; when a block was changed on two devices, the editor asks which version to
  keep (coach, 2026-12-24); copy week with progression (the load and rep step go to
  competition lifts and variations only, or to everything; coach, 2026-12-08); fill one exercise
  line across weeks: sets × reps by phase, a start load and a weekly step, each week stepped, held
  or left as is, previewed before it applies; logged weeks and weeks without that day stay as they
  are, and a week missing the line gets it (coach, 2026-12-08); add or remove a week (later
  weeks move up a week; not before a logged week); repeat a week (a copy right after it, same
  loads and reps, later weeks move back a week; not before a logged week) (coach, 2026-12-04);
  exercises in a day move up and down, and a day trades its exercises with the day before or
  after it (dates stay; not with a logged day) (coach, 2026-12-04);
  add a last warm-up, single and back-offs in one go, the % starting from the coach's shares for
  sets of 2–6 after an RPE 7 or 8 single (coach, 2026-12-24);
  start a new block blank, asking for its weeks and days a week, or as a copy of any of the
  athlete's blocks, saying so if the block to copy has no exercises (coach, 2026-12-24); meets. While
  editing, each exercise shows what was last logged of it before that day (an earlier week of
  the block, the same day number first, or before the block) (coach, 2026-11-28). The Lifts
  view also lists each day's accessories with the weeks across, every logged set or else the
  plan, like the training sheet (coach, 2026-11-28).
- **Progress:** e1RM per lift with tested maxes, weekly sets per lift and muscle, RPE and
  rep-time drift, bodyweight, block-vs-block. Accessories: one accessory at a time, each
  session's estimated max (Epley on its best set of 10 reps or fewer; none for bodyweight work)
  and the set behind it (coach, 2026-12-03).
- **Review:** per athlete; download facts, upload report; steps Done / Not now (with a reason);
  questions; suggested changes with Apply; athlete notes.
- **More:** athletes, exercise library, import, backup and export, appearance, sign out. An
  exercise logged under two names can be merged into the other: its sets and plan lines move,
  its names become aliases, and it is removed (coach, 2026-12-04).

## Part 4: weekly report (per athlete, Monday–Sunday)

- Flow as in the finance app: download facts → `private/` → Claude writes the report following
  `docs/reports/weekly.md` → upload → schema and number check; suggested changes naming unknown
  exercises or days are rejected.
- Facts: profile, athlete notes, block and week, last report's steps and decisions with reasons;
  the newest block review's steps, decisions and answers (followed up, not repeated);
  compliance; e1RM per lift (week, last 4 weeks, block start, tested maxes, with source); RPE and
  rep-time drift; within-session RPE and rep-time climb at the same weight and reps; each working
  set's % of e1RM against the guide (80% − 2% per rep); main-lift vs isolation set split and how
  hard isolation sets were; heavy exposures per week; whether each lift is progressing; volume per
  lift and muscle against the 4-week average; bodyweight rate; cardio; session and pain notes; a
  `log` of every set with ids.
- Report: headline, summary, sections (good / watch / act), 1–4 steps, sinceLast, gaps,
  `askAbout` single sets, optional changes to next week's prescriptions.
- Rule order: athlete notes, then `docs/reports/philosophy.md` (the coach's approach, paraphrased
  from Matt Vena's videos), then data rules. Every number from the facts; the athlete's unit.
  Training guidance, not medical advice: pain becomes a "see a physio or doctor" question.
  Measurement facts kept: RPE 10 = 0 reps in reserve; speed compared within one lifter and one
  lift; no max predicted from speed; rep-time differences under 0.05 s are noise. Study-based
  programming rules (deload timing, taper percentages, volume caps) are not used.
- Fatigue within a session (coach, 2026-12-02): RPE up 1 or more, or two sets in a row slower than
  the first by 0.075 s on squats and their variations, 0.05 s elsewhere. One slow set alone is
  never fatigue.
- Misreadings to avoid (coach, 2026-12-02; full list in `docs/reports/README.md`): one slow single
  as weaker; one slow set as fatigue; muscle counts as hard work done; zero direct sets as a gap;
  a doubted RPE as real; a logged last warm-up as a deviation; one day's food, sleep, soreness or
  gear as the cause.

## Part 5: block report, one-click apply, import

- **Block report** (per athlete at block end): block vs previous block per lift (e1RM, tested
  maxes, rep time and RPE at the same reference loads), volume, variations against comp-lift
  change, compliance, intensity against the guide, heavy exposures, bodyweight, cardio, pain
  notes, past steps and decisions. Report: progressed, stalled, explanations (supported /
  plausible / speculative / unlikely), steps, questions, gaps, suggested changes for the next
  block.
- **Several reviews per block:** uploading a block report always adds a new review. Older reviews
  of the same block stay on Review, archived and read-only (their applied changes stay in the
  plan), and the next review's facts read the newest one's decisions and answers. A weekly report
  uploaded again for the same week still replaces it.
- **Changes:** block settings; per exercise sets, reps, load, %, target RPE, progression; swap
  exercise; add or remove an exercise on a day; add a top or overwarm single. Upload rejects
  unknown names. Review shows before → after with Apply; Apply edits only the next block's draft
  (or next week's planned days), never logged sessions; every apply can be undone; the next
  report reads what was applied.
- **Import:** `npm run import:sheets` parses the coach's workbooks locally (cycles from May 2026,
  Mesocycles 1–4, Max Out, and the Past Data free text from Aug 2025 with years corrected),
  writes `private/import-review.html` listing parsed, guessed and unplaced rows, and an import
  file the coach uploads in More → Import (validated with zod, saved encrypted). Encryption keys
  never leave Vercel. Real sheets never enter the repo.

## Part 6: people, daily log, weight comparison, habits, leaderboard (approved 2026-11-26)

- **People:** name tabs Raymond · Koby · Ethan at the top of every per-person screen (athlete
  records, editable). Replaces the initials switcher. Tapping another name while logging saves
  the session and shows that athlete's Today; the session reopens from its own Today (coach,
  2026-12-04).
- **Daily log** (`day` kind, one per person per date, every field optional, backfill allowed):
  bodyweight (lb or kg), calories, protein / carbs / fat (g), steps, incline walk (done, optional
  minutes), sleep hours, note. Each field records when it was first entered. A Daily log card on
  Today with a date picker; each box saves when you stop typing, leave it, or leave the app (coach, 2026-12-02).
  A workout's bodyweight and cardio minutes also go in that day's daily log, cardio as the
  incline walk; a daily-log entry changed since is left alone (coach, 2026-12-09).
- Coming back to the app (tab, app switch, phone unlocked) reloads its data, so a tab left open
  shows what another device saved (coach, 2026-12-02).
- **Targets** (`target` kind, per person, with an effective-from date so changes never rescore
  the past): calorie range, a range per macro, steps target, incline walk on or off, sleep range.
  An unset target can't score.
- **Weekly incline walk** (coach, 2026-12-05): a per-person target of incline walk minutes a week
  (Monday to Sunday). The Daily log card shows the shown day's week so far: minutes against the
  target with a bar, how many walks, and how many were ticked without minutes. Tracking only: it
  earns no points.
- **Progress** subtabs Lifts · Accessories · Training · Weight · Habits. Weight: all three people on one chart, toggle
  people, range 4 weeks / 12 weeks / 6 months / 1 year / all, daily points or 7-day average, lb or
  kg, absolute or % change since the start of the range. Habits: a month calendar per person and
  a week table of all three; ✓ hit, ✗ missed, blank not logged (a skipped planned session is
  blank).
- **Board** (leaderboard) with subtabs Logging and Healthy habits, periods Week · Month · Year ·
  All time; weeks Monday–Sunday, `America/New_York`.
  - Logging points per day: +1 bodyweight, +1 calories and all three macros, +1 steps, +1 incline
    walk entry, +1 sleep, +2 session logged, +1 when every working set in a session has RPE or a
    rep time; at most 8 a day.
  - Healthy-habits points per day: +1 per target met (calories, protein, carbs, fat, steps,
    incline walk done, sleep) and +2 for a planned session done on its day (±1 day). A skipped
    planned day isn't scored either way.
  - A field or session earns points only if first entered within 3 days after the day it is for.
    No points for future days. A day not logged scores 0. Never points for weight change.
  - Ranked list with a breakdown; ties share a rank.
- **Navigation:** bottom tabs Today · Plan · Progress · Board · Review; More (athletes, targets,
  exercises, import, backup, appearance) behind a header icon.
- **Reports:** weekly facts add daily-log adherence against the person's own targets and the
  weight trend. Reports never set or suggest calorie, macro or weight numbers; a worrying pattern
  (very low intake, fast weight loss, weeks of poor sleep) becomes a "worth talking to a doctor or
  dietitian" question. Skipped days come with their reason and aren't treated as missed; a day
  skipped for pain or injury becomes a "see a physio or doctor" question, and one skipped as sick a
  "see a doctor if it lingers" question.
- Everyone signed in sees everyone's weight and nutrition (the coach's choice).

## Part 7: workout reminders (approved 2026-11-27)

- A push notification around 8 AM Pacific (a Vercel Hobby cron at 16:00 UTC, which Vercel runs
  somewhere in that hour; 9 AM while daylight time is on) on days a person has a planned session
  that isn't skipped or already logged. It names the day and its first exercise, and opens Today.
  Nothing is sent on rest days. $0: the Hobby cron and the browser's own push service, no other
  service.
- Each person has an on/off switch in More (on for Koby at launch, off for everyone else). A phone
  gets them only after someone taps "Get reminders on this phone" and allows notifications; on an
  iPhone (iOS 16.4+) the app must first be added to the Home Screen from Safari.
- The push keys (VAPID) and the cron secret are generated by `npm run setup-env` and stored only
  in Vercel. A phone's push address is stored encrypted like every record, kept out of the JSON
  export, and deleted when the push service says it's gone or the phone turns reminders off.
