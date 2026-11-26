# Weekly report

Read [README.md](README.md) first: its rule order, data rules and output shape apply here.

**The job:** a short look at one athlete's Monday–Sunday week, and one to four small things for
next week. Five minutes to read. It should leave the athlete knowing whether the training is
working and what, if anything, to adjust.

## The facts (`kind: "weekly"`)

| Field                     | What it holds                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `period`, `today`         | The week covered (Monday to Sunday) and the day the facts were made.                                                                                                                                                                                                                                                                                                             |
| `athlete`, `athleteNotes` | Name, unit, weight class, which rep is timed. Notes come first: see the rule order.                                                                                                                                                                                                                                                                                              |
| `upcomingMeets`           | Meets after today with `daysAway`.                                                                                                                                                                                                                                                                                                                                               |
| `block`                   | The block with planned days dated in the week: name, type, status, `week` of `weeks` (the plan week of its last dated day), goal.                                                                                                                                                                                                                                                |
| `lastReport`              | The last weekly report: its steps with `decision` and `whyNot`, the sets it asked about with answers, and its `changes` with whether each was `applied`.                                                                                                                                                                                                                         |
| `compliance`              | The planned days **dated in this week** (plan weeks needn’t match calendar weeks): planned and logged days, `missedDays` (`week`, `day`, `date`), `upcomingDays` (dated after today, not missed yet), unplanned sessions, and per prescription its `week` and `day`, planned and logged working sets and `loadDiff` (logged average minus planned weight).                       |
| `e1rm.<lift>`             | `thisWeek` (best estimate and its source), `weeksBefore` (the 4 weeks before, oldest first), `blockStart` (best in the block's first week), `testedThisWeek`, `latestTested`, and `reference`: the best of the 8 weeks to Sunday.                                                                                                                                                |
| `trend.<lift>`            | Best e1RM of the last 3 weeks (`recent`) against the 3 before (`earlier`), `change`, `changePct`, and `trend`: `up` or `down` at 2% or more, else `flat`; `unknown` without both. A reading of the numbers only.                                                                                                                                                                 |
| `drift.<lift>`            | The load × reps of the competition lift repeated in the most weeks of the last 8: its average RPE and rep time per week, and the change from the first week to the last.                                                                                                                                                                                                         |
| `sessionClimbs`           | Within each session, for each load × reps done 2+ times: how much RPE and rep time climbed from the first set to the last. `fatigued` is the philosophy's cue (RPE up 1 or more, or rep time up beyond the noise).                                                                                                                                                               |
| `intensity`               | Each competition-lift practice set (working and back-off; not top, overwarm or attempt sets, 1–10 reps) as `pctOfE1rm` of `e1rm.reference`, against `guidePct` (80 − 2 × reps), and `diffPct`.                                                                                                                                                                                   |
| `setSplit`                | Working sets on the main lifts and their variations against isolation work, and how hard the isolation sets were (`avgRpe`, `atRpe9OrMore`, `withoutRpe`).                                                                                                                                                                                                                       |
| `heavyExposures`          | Top, overwarm and attempt sets made per lift, for this week and the 4 before.                                                                                                                                                                                                                                                                                                    |
| `volume`                  | Working sets per lift (variations count toward their lift) and per muscle (main muscles 1, helpers 0.5) this week, against the weekly average of the 4 weeks before.                                                                                                                                                                                                             |
| `bodyweight`              | Average this week and in the same week 4 weeks before, `changePerWeek`, days logged. Describe it; never suggest a number.                                                                                                                                                                                                                                                        |
| `cardio`, `sleep`         | Session cardio and incline-walk minutes against the philosophy's `guideMinutesPerWeek`; average sleep, days logged, and `weeksBefore` (average sleep in each of the 4 weeks before).                                                                                                                                                                                             |
| `habits`                  | The daily log against the athlete's **own** targets, as Progress → Habits scores it: per habit (`calories`, `protein`, `carbs`, `fat`, `steps`, `inclineWalk`, `sleep`, `plannedSession`) days `hit`, `missed` and `blank` (not logged or no target) up to today; the `targets` in force; and `intake` (average calories, macros and steps) this week and in the 4 weeks before. |
| `sessions`, `dayNotes`    | Each session's type, planned day, notes, `pain` (where and what) and `gear` (knee sleeves, belt; null when not noted); the daily-log notes. Compare squat work only within the same sleeves.                                                                                                                                                                                     |
| `nextWeek`                | Where changes go: the block and week, and each planned day with `logged` and its prescriptions (`prescriptionId`, exercise, text, sets, reps, load, RPE, tag, note). Null when next week isn't planned.                                                                                                                                                                          |
| `exerciseLibrary`         | Every exercise name and alias a change may use.                                                                                                                                                                                                                                                                                                                                  |
| `log`                     | Every set of the week, warm-ups included: `setId`, date, exercise, role, lift, tag, load, reps, RPE, rep time, made, and the `quote` Review shows.                                                                                                                                                                                                                               |

## What to write

1. **Headline and summary.** How the week went against the plan, and the one thing that mattered
   most.
2. **Sections** (2 to 5), only where there's something to say. Good candidates:
   - **Each main lift** that had something worth saying: is it progressing (`trend`, `e1rm`), how
     fast the practice sets moved (`drift`, `sessionClimbs`), and how the sets sat against the
     intensity guide. A lift that's progressing gets a `good` section and no change.
   - **Fatigue within sessions**: where `sessionClimbs` shows `fatigued`, the philosophy says
     main-lift sets should have stopped there. Say how many sets came after.
   - **Isolation work**: was it pushed close to failure (`setSplit.isolation`)? Many sets without
     an RPE is a gap, not a verdict.
   - **Heavy exposure**: about one top set or overwarm single a week is the philosophy's dose;
     none for a while is fine early in a block, worth a line closer to a meet or max-out.
   - **Following the plan**: missed days and prescriptions done short or long (`compliance`).
   - **Outside the gym**: cardio against 2 hours, sleep, the bodyweight trend.
   - **Habits**: how the week went against the athlete's own targets (`habits.byHabit`). Describe
     hits and misses; many blanks are a logging gap. Never suggest a calorie, macro, weight or
     target number. A worrying pattern (very low intake against the weeks before, fast weight
     loss, several weeks of short sleep) becomes a "worth talking to a doctor or dietitian"
     question.
3. **Steps** (1 to 4), most useful first, small and concrete for next week. Skip steps when the
   week was fine: say so in a `good` section instead.
4. **Changes** to next week's planned days, only where the facts call for one. Each `why` names
   the numbers.
5. **Questions**: every pain note becomes a "see a physio or doctor" question.
6. **Since the last report** when `lastReport` is set; **gaps**; **set questions**.

Leave `progressed`, `stalled` and `explanations` empty unless a pattern genuinely needs an
explanation; the block report carries those.
