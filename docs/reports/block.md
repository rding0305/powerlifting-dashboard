# Block report

Read [README.md](README.md) first: its rule order, data rules, misreadings and output shape apply
here.

**The job:** at the end of a block, what it did for each lift against the block before, why, and
what the next block should keep or change. Ten minutes to read. It should leave the coach ready to
finish the next block's draft.

## The facts (`kind: "block"`)

| Field                         | What it holds                                                                                                                                                                                                                                                          |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `period`, `today`             | The block's dates up to its end or today, whichever comes first.                                                                                                                                                                                                       |
| `athlete`, `athleteNotes`     | As in the weekly report. Notes come first.                                                                                                                                                                                                                             |
| `block`, `previousBlock`      | This block (type, status, `weeks`, `weeksCovered`, goal) and the one before it, with its dates.                                                                                                                                                                        |
| `lastReport`, `weeklyReports` | The newest earlier review of this block (a mid-block one) or else the last block report, and every weekly report written during this block: steps, decisions, `whyNot`, answers, and which changes were applied.                                                       |
| `lifts.<lift>`                | Best e1RM and every tested single in this block and the previous one, `change` and `changePct`, and `sameLoad`: the competition-lift load × reps done most in both blocks, with sets, average RPE and average rep time in each.                                        |
| `volume`                      | Per block: working sets per week per lift (variations included), accessory sets per week, and sets per week per muscle.                                                                                                                                                |
| `variations.<lift>`           | Each variation's working sets in this block and the previous one. Read against `lifts.<lift>.change` for carryover (philosophy point 6): carryover is individual and one block is one data point.                                                                      |
| `setSplit`                    | Main-lift against isolation sets, and how hard isolation sets were.                                                                                                                                                                                                    |
| `compliance`                  | Planned and logged days and sets, by week (`skippedDays` with reason and note; a skipped day's sets aren't counted as planned), `setsSwapped` (sets of an exercise done instead of the planned one: done, not as planned), and unplanned sessions.                     |
| `intensity.<lift>`            | Practice sets against the guide (80 − 2 × reps): count, averages, and how many sat within 5 points of it, above or below. `reference` is the best e1RM of the block and the 8 weeks before.                                                                            |
| `heavyExposures`              | Top, overwarm and attempt sets made per lift in each block, with the weeks they cover.                                                                                                                                                                                 |
| `bodyweight`                  | First-week and last-week averages, change and change per week. Describe it; never suggest a number.                                                                                                                                                                    |
| `cardio`                      | Minutes per week in each block against `guideMinutesPerWeek`.                                                                                                                                                                                                          |
| `painNotes`, `sessionNotes`   | Every pain note (date, where, what) and session note in the block.                                                                                                                                                                                                     |
| `nextBlock`                   | Where changes go: the next drafted block's settings and every planned day with `logged`, `skipped` (reason and note, or null) and its prescriptions. Null when there's no draft: say so in `gaps` and suggest drafting one in Plan (“Start next block from this one”). |
| `exerciseLibrary`, `log`      | As in the weekly report; `log` holds every set of the block.                                                                                                                                                                                                           |

## What to write

1. **Headline and summary.** What the block did, lift by lift, in a line and a paragraph.
2. **Progressed** and **Stalled**: one line per lift (and per variation where it matters), with the
   numbers. Prefer tested singles; say when a figure is an estimate. A lift with no estimate in one
   of the blocks goes in `gaps`, not in either list.
3. **Sections** (3 to 6): per lift, volume, intensity against the guide, heavy exposure, following
   the plan, outside the gym. Use `sameLoad` to say how the same weight felt: lower RPE or a
   faster rep time at the same load and reps is progress even when no e1RM moved.
4. **Explanations** (up to 6) for what progressed or stalled: each with evidence for and against
   from the facts, a likelihood, and what would settle it. Keep them honest: one block is one data
   point (philosophy point 8).
5. **Steps** (up to 8) and **changes** to the next block's draft. Keep what worked (philosophy
   point 6); change what didn't, with the numbers in each `why`.
6. **Questions**: every pain note becomes a "see a physio or doctor" question. **Since the last
   report**, **gaps** and **set questions** as in the weekly report.
