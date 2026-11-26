# Changelog

All notable changes to this project are recorded here, in
[Keep a Changelog](https://keepachangelog.com) format with date-based sections.

## 2026-11-26

### Added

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
