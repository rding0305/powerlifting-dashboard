import { describe, expect, it } from 'vitest';
import { blockFacts, weeklyFacts, type FactsInput } from './reportFacts.js';
import type { ReportRecord } from './reports.js';
import { athlete, block, blocks, exercises, sessions } from './reportFixture.test-data.js';

const input = (over: Partial<FactsInput> = {}): FactsInput => ({
  kind: 'weekly',
  today: '2026-11-26',
  now: new Date('2026-11-26T17:00:00Z'),
  athlete,
  exercises,
  blocks,
  meets: [{ id: 'm1', data: { athleteId: 'a1', date: '2027-03-06', name: 'Spring open' } }],
  notes: [{ athleteId: 'a1', text: 'Pulls sumo.', createdAt: '2026-10-01T00:00:00.000Z' }],
  sessions,
  days: [
    { athleteId: 'a1', date: '2026-11-17', sleepHours: 7.5, firstEntered: {} },
    { athleteId: 'a1', date: '2026-11-18', sleepHours: 6.5, firstEntered: {}, note: 'Long shift.' },
    {
      athleteId: 'a1',
      date: '2026-11-19',
      inclineWalk: { done: true, minutes: 40 },
      firstEntered: {},
    },
  ],
  week: '2026-11-18',
  lastReport: null,
  ...over,
});

describe('weeklyFacts', () => {
  const f = weeklyFacts(input());

  it('covers Monday to Sunday and opens with the athlete, notes and meets', () => {
    expect(f.period).toEqual({ from: '2026-11-16', to: '2026-11-22' });
    expect(f.athlete).toMatchObject({ id: 'a1', name: 'Raymond', unit: 'lb' });
    expect(f.athleteNotes).toEqual(['Pulls sumo.']);
    expect(f.upcomingMeets).toEqual([{ name: 'Spring open', date: '2027-03-06', daysAway: 100 }]);
    expect(f.block).toMatchObject({ id: 'b1', week: 3, weeks: 4 });
  });

  it('gives e1RM per lift: this week, the weeks before and the reference for % of e1RM', () => {
    // 365 × 1 @ RPE 8 is 92.2% on the chart: 395.9 lb, better than 315 × 2 @ 6 (83.7%).
    expect(f.e1rm.squat.thisWeek).toEqual({ value: 395.9, source: 'rpe' });
    expect(f.e1rm.squat.weeksBefore.at(-1)).toEqual({
      week: '2026-11-09',
      value: 364.4,
      source: 'rpe',
    });
    expect(f.e1rm.squat.reference).toMatchObject({ value: 395.9, date: '2026-11-16' });
    expect(f.e1rm.bench.thisWeek).toBeNull();
    expect(f.trend.squat.trend).toBe('unknown');
  });

  it('puts practice sets against the guide, and counts heavy exposures apart', () => {
    expect(f.intensity).toHaveLength(3);
    expect(f.intensity[0]).toMatchObject({
      setId: 's-w3.0.1',
      load: 315,
      reps: 2,
      pctOfE1rm: 79.6,
      guidePct: 76,
      diffPct: 3.6,
    });
    expect(f.heavyExposures.at(-1)).toEqual({
      week: '2026-11-16',
      squat: 1,
      bench: 0,
      deadlift: 0,
    });
  });

  it('splits main-lift and isolation work and reads the climb within a session', () => {
    expect(f.setSplit).toEqual({
      mainLift: { sets: 4, withRpe: 4, avgRpe: 6.9 },
      isolation: { sets: 3, withRpe: 2, avgRpe: 9.5, atRpe9OrMore: 2, withoutRpe: 1 },
    });
    expect(f.slowerSetSeconds).toEqual({ squat: 0.075, other: 0.05 });
    expect(f.sessionClimbs[0]).toMatchObject({
      exercise: 'Squat',
      load: 315,
      sets: 3,
      rpeClimb: 1,
      repTimeClimb: 0.1,
      fatigued: true,
    });
    // Two curls at 40 × 10, only one with an RPE: no climb to read.
    expect(f.sessionClimbs[1]).toMatchObject({ exercise: 'Curl', rpeClimb: null, fatigued: false });
  });

  it('says how the planned week was followed', () => {
    expect(f.compliance).toMatchObject({
      plannedDays: 2,
      loggedDays: 1,
      missedDays: [{ week: 3, day: 2, date: '2026-11-18' }],
      upcomingDays: 0,
    });
    expect(f.compliance?.prescriptions[0]).toMatchObject({
      prescriptionId: 'p31',
      plannedSets: 3,
      loggedSets: 4,
      loadDiff: 12.5,
    });
  });

  it('judges the planned days dated in the week, not the block week by start date', () => {
    // Plan weeks off the calendar: week 2 day 2 is dated in this week, week 3 day 2 is tomorrow.
    const shifted = {
      ...block,
      days: block.days.map((d) =>
        d.week === 2 && d.day === 2
          ? { ...d, date: '2026-11-17' }
          : d.week === 3 && d.day === 2
            ? { ...d, date: '2026-11-20' }
            : d,
      ),
    };
    const g = weeklyFacts(
      input({ today: '2026-11-19', blocks: [{ id: 'b1', data: shifted }, ...blocks.slice(1)] }),
    );
    expect(g.compliance).toMatchObject({
      plannedDays: 2,
      loggedDays: 1,
      missedDays: [{ week: 2, day: 2, date: '2026-11-17' }],
      upcomingDays: 1,
    });
    expect(g.compliance?.prescriptions.map((p) => p.prescriptionId)).toEqual(['p31']);
    expect(g.block).toMatchObject({ week: 3 });
  });

  it('gives skipped days with their reason instead of counting them missed or upcoming', () => {
    // Week 2 day 2 (past) skipped as sick; week 3 day 2 (tomorrow) skipped ahead for travel.
    const shifted = {
      ...block,
      days: block.days.map((d) =>
        d.week === 2 && d.day === 2
          ? { ...d, date: '2026-11-17', skipped: { reason: 'sick' as const, note: 'Flu' } }
          : d.week === 3 && d.day === 2
            ? { ...d, date: '2026-11-20', skipped: { reason: 'travel' as const } }
            : d,
      ),
    };
    const g = weeklyFacts(
      input({ today: '2026-11-19', blocks: [{ id: 'b1', data: shifted }, ...blocks.slice(1)] }),
    );
    expect(g.compliance).toMatchObject({
      plannedDays: 3,
      loggedDays: 1,
      missedDays: [],
      skippedDays: [
        { week: 2, day: 2, date: '2026-11-17', reason: 'sick', note: 'Flu' },
        { week: 3, day: 2, date: '2026-11-20', reason: 'travel', note: null },
      ],
      upcomingDays: 0,
    });
  });

  it('scores the daily log against the athlete’s own targets', () => {
    const g = weeklyFacts(
      input({
        targets: [
          {
            id: 't1',
            data: {
              athleteId: 'a1',
              effectiveFrom: '2026-11-01',
              calories: { min: 2500, max: 3000 },
              inclineWalk: true,
              sleepHours: { min: 7, max: 9 },
            },
          },
        ],
        days: [
          ...input().days,
          { athleteId: 'a1', date: '2026-11-20', calories: 2000, protein: 150, firstEntered: {} },
        ],
      }),
    );
    expect(g.habits.daysCounted).toBe(7);
    expect(g.habits.byHabit.sleep).toEqual({ hit: 1, missed: 1, blank: 5 });
    expect(g.habits.byHabit.inclineWalk).toEqual({ hit: 1, missed: 0, blank: 6 });
    expect(g.habits.byHabit.calories).toEqual({ hit: 0, missed: 1, blank: 6 });
    // No protein target: logged protein can't score.
    expect(g.habits.byHabit.protein).toEqual({ hit: 0, missed: 0, blank: 7 });
    expect(g.habits.byHabit.plannedSession).toEqual({ hit: 1, missed: 1, blank: 5 });
    expect(g.habits.targets).toEqual({
      effectiveFrom: '2026-11-01',
      calories: { min: 2500, max: 3000 },
      inclineWalk: true,
      sleepHours: { min: 7, max: 9 },
    });
    expect(g.habits.intake.thisWeek).toMatchObject({
      calories: 2000,
      protein: 150,
      daysWithCalories: 1,
    });
    expect(g.sleep.weeksBefore).toHaveLength(4);
    expect(f.habits.targets).toBeNull();
  });

  it('counts a planned day done a day late, dated in the next week', () => {
    const late = {
      id: 's-late',
      data: {
        athleteId: 'a1',
        date: '2026-11-23',
        type: 'normal' as const,
        planned: { blockId: 'b1', week: 3, day: 2 },
        entries: [],
        createdAt: '2026-11-23T17:00:00.000Z',
      },
    };
    const g = weeklyFacts(input({ sessions: [...sessions, late] }));
    expect(g.compliance).toMatchObject({ plannedDays: 2, loggedDays: 2, missedDays: [] });
  });

  it('carries how each rated lift felt, by exercise name', () => {
    const rated = sessions.map((s) => ({
      ...s,
      data: {
        ...s.data,
        entries: s.data.entries.map((e, j) => (j === 0 ? { ...e, groove: 'off' as const } : e)),
      },
    }));
    const nameOf = (id: string) => exercises.find((x) => x.id === id)?.data.name;
    const g = weeklyFacts(input({ sessions: rated }));
    expect(g.sessions.length).toBeGreaterThan(0);
    for (const s of g.sessions) {
      const logged = rated.find((r) => r.data.date === s.date)?.data.entries[0];
      expect(s.grooves).toEqual(
        logged ? [{ exercise: nameOf(logged.exerciseId), groove: 'off' }] : [],
      );
    }
    expect(weeklyFacts(input()).sessions.every((s) => s.grooves.length === 0)).toBe(true);
  });

  it('carries cardio, sleep, bodyweight, pain and notes', () => {
    expect(f.cardio).toMatchObject({
      sessionMinutes: 30,
      inclineWalkMinutes: 40,
      totalMinutes: 70,
    });
    expect(f.sleep).toMatchObject({ avgHours: 7, daysLogged: 2 });
    expect(f.bodyweight).toMatchObject({ avgThisWeek: 200, daysLogged: 1 });
    expect(f.sessions[0]?.pain).toEqual({ where: 'left knee', what: 'ache on the way down' });
    expect(f.sessions[0]?.gear).toBeNull();
    expect(f.dayNotes).toEqual([{ date: '2026-11-18', note: 'Long shift.' }]);
  });

  it('counts a day’s cardio once when the workout’s minutes also filled that day’s incline walk', () => {
    // The 11/16 workout logged 30 minutes of cardio, which fills the daily log's incline walk.
    const days = [
      ...input().days,
      {
        athleteId: 'a1',
        date: '2026-11-16',
        inclineWalk: { done: true, minutes: 30 },
        firstEntered: {},
      },
    ];
    expect(weeklyFacts(input({ days })).cardio).toMatchObject({
      sessionMinutes: 30,
      inclineWalkDays: 2,
      inclineWalkMinutes: 70,
      totalMinutes: 70,
    });
    // A longer walk that day counts as the day's cardio; the workout's minutes are part of it.
    const longer = days.map((d) =>
      d.date === '2026-11-16' ? { ...d, inclineWalk: { done: true, minutes: 45 } } : d,
    );
    expect(weeklyFacts(input({ days: longer })).cardio.totalMinutes).toBe(85);
  });

  it('lists next week’s planned days for changes, and every set with an id and a quote', () => {
    expect(f.nextWeek).toMatchObject({ blockId: 'b1', week: 4 });
    expect(f.nextWeek?.days.map((d) => d.items[0]?.prescriptionId)).toEqual(['p41', 'p42']);
    expect(f.nextWeek?.days[0]?.items[0]?.text).toBe('3 × 2 @ 320 lb · RPE 5–6');
    expect(f.log).toHaveLength(8);
    expect(f.log[4]).toMatchObject({
      setId: 's-w3.0.4',
      quote: '2026-11-16 Squat: 365 lb × 1 @ RPE 8 (top)',
    });
  });

  it('quotes a set entered in the other unit as entered, with the converted load beside it', () => {
    const kgCurl = sessions.map((s) =>
      s.id === 's-w3'
        ? {
            ...s,
            data: {
              ...s.data,
              entries: s.data.entries.map((e) =>
                e.exerciseId === 'curl'
                  ? {
                      ...e,
                      sets: e.sets.map((x) => ({ ...x, load: { value: 64, unit: 'kg' as const } })),
                    }
                  : e,
              ),
            },
          }
        : s,
    );
    const g = weeklyFacts(input({ sessions: kgCurl }));
    expect(g.log[5]).toMatchObject({
      load: 141.1,
      entered: '64 kg',
      quote: '2026-11-16 Curl: 64 kg × 12 @ RPE 9 (working)',
    });
    // A set in the athlete's unit has no separate entered form.
    expect(g.log[4]).toMatchObject({ load: 365, entered: null });
  });

  it('reads the last report’s steps, decisions and answers', () => {
    const last: ReportRecord = {
      athleteId: 'a1',
      period: { from: '2026-11-09', to: '2026-11-15' },
      content: {
        kind: 'weekly',
        title: 'Week of November 9',
        headline: 'h',
        summary: 's',
        sections: [],
        steps: [{ id: 'walk', text: 'Walk more.' }],
        progressed: [],
        stalled: [],
        explanations: [],
        questions: [],
        sinceLast: [],
        gaps: [],
        askAbout: [{ setId: 's-w2.0.0', question: 'Was this easy?' }],
        changes: [],
      },
      unverified: [],
      decisions: { walk: 'notnow' },
      reasons: { walk: 'Exams.' },
      asked: { 's-w2.0.0': 'quote' },
      answers: { 's-w2.0.0': 'Yes.' },
      changeViews: {},
      applied: {},
      createdAt: '2026-11-16T12:00:00.000Z',
    };
    const g = weeklyFacts(input({ lastReport: { id: 'r1', data: last } }));
    expect(g.lastReport?.steps).toEqual([
      { id: 'walk', text: 'Walk more.', decision: 'notnow', whyNot: 'Exams.' },
    ]);
    expect(g.lastReport?.askedAbout[0]).toMatchObject({ answer: 'Yes.', set: 'quote' });
    expect(g.blockReview).toBeNull();

    // The block review in force: its headline, steps with decisions, and answers.
    const review: ReportRecord = {
      ...last,
      content: {
        ...last.content,
        kind: 'block',
        title: 'Mid-block review',
        headline: 'Bench holds.',
      },
      blockId: 'b1',
    };
    const w = weeklyFacts(input({ blockReview: { id: 'r2', data: review } }));
    expect(w.blockReview).toMatchObject({
      title: 'Mid-block review',
      headline: 'Bench holds.',
      steps: [{ id: 'walk', decision: 'notnow', whyNot: 'Exams.' }],
      askedAbout: [{ answer: 'Yes.' }],
    });
  });
});

describe('blockFacts', () => {
  const f = blockFacts(input({ kind: 'block', blockId: 'b1' }));

  it('covers the block to today, with compliance by week and the drafted next block', () => {
    expect(f.period).toEqual({ from: '2026-11-02', to: '2026-11-25' });
    expect(f.compliance).toMatchObject({ plannedDays: 8, loggedDays: 2 });
    expect(f.compliance.byWeek.map((w) => w.week)).toEqual([1, 2, 3, 4]);
    expect(f.nextBlock).toMatchObject({ id: 'b2', name: 'Mesocycle 4' });
    expect(f.previousBlock).toBeNull();
  });

  it('doesn’t count a planned day dated after the period as missed', () => {
    const g = blockFacts(input({ kind: 'block', blockId: 'b1', today: '2026-11-24' }));
    expect(g.compliance).toMatchObject({ plannedDays: 7 });
    expect(g.compliance.byWeek.at(-1)).toMatchObject({ week: 4, plannedDays: 1, missedDays: [1] });
  });

  it('gives each lift’s best e1RM, intensity against the guide and heavy exposures', () => {
    expect(f.lifts.squat.thisBlock.best).toMatchObject({ value: 395.9 });
    expect(f.lifts.squat.change).toBeNull();
    expect(f.intensity.squat).toMatchObject({ sets: 5, avgGuidePct: 76 });
    expect(f.heavyExposures.thisBlock).toMatchObject({ squat: 1, weeks: 4 });
    expect(f.painNotes).toEqual([
      { date: '2026-11-16', where: 'left knee', what: 'ache on the way down' },
    ]);
    expect(f.log).toHaveLength(10);
  });
});
