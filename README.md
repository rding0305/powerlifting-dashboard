# Powerlifting dashboard

Last updated: 2026-12-01 12:46 PM EST

[![check](https://github.com/rding0305/powerlifting-dashboard/actions/workflows/check.yml/badge.svg)](https://github.com/rding0305/powerlifting-dashboard/actions/workflows/check.yml)

A private, phone-first app for coaching three lifters: training blocks, logged sets (load, reps,
RPE, hand-timed concentric rep time), and two reports per athlete. The weekly report and the
block-to-block report are written in a coding chat from a facts bundle the app computes, then
uploaded, number-checked and reviewed on the Review tab, the same way as the household finance app.

**Status:** every part of the spec is built and live: Today (any day, with a week strip, and
skipping a planned day with a reason), morning workout reminders (More, per person, 8 AM Pacific)
and the
set log (with gear: knee sleeves and belt), Plan (Days, Lifts and Edit views), Progress (Lifts per
lift with tests, estimates, speed and slowdown; Training; Weight; Habits), Board, Review with weekly and block reports, More (people, targets,
exercises, import, backup, appearance), installable as an app (PWA). The approved spec is [docs/SPEC.md](docs/SPEC.md); the coaching
approach the reports follow is [docs/reports/philosophy.md](docs/reports/philosophy.md); changes
are in [CHANGELOG.md](CHANGELOG.md).

## Architecture

- **Frontend:** Vite, React 19, TypeScript (strict), Tailwind v4. Phone first, one column.
- **Backend:** Vercel serverless functions in `api/*.ts` (Node 22), shared server code in
  `api/_lib/`: `api/auth.ts` (login, logout, sign out everywhere, session check),
  `api/data.ts` (reads), `api/edit.ts` (writes, report upload and review) and `api/download.ts`
  (encrypted backup, JSON export, report facts). Every route except login needs the session;
  `vercel.json` maps `/api/<route>/<action>` to `?action=`.
- **Shared logic:** pure, tested modules in `src/lib/`, used by the browser and the API. Zod
  validates every boundary.
- **Storage:** MongoDB Atlas (free tier). Each record is encrypted with AES-256-GCM before it is
  stored, bound to its id and kind. Only `_id`, `kind`, key version, `month` (sessions) and
  `updatedAt` are plain. Record shapes: `src/lib/schemas.ts`; kind → schema: `api/_lib/kinds.ts`.
- **Access:** one shared password. Everyone signed in sees and edits every athlete; that is the
  coach's decision for a group of three friends.

## Setup

Prerequisites: Node 22 (`.nvmrc`), npm.

```sh
npm ci --ignore-scripts
npm run dev      # http://localhost:5173
npm run check    # typecheck, lint, format, tests, build: must pass before every commit
```

Secrets never go in the repo or in chat. They live in Vercel environment variables, written by
`npm run setup-env` (`-- --group=dev` for development + preview, `-- --group=production`), which
prompts in your own terminal and sends each value to `vercel env add` on stdin. It creates the
encryption keys once and never overwrites them; save them in your password manager when it
offers to show them. It also makes the workout-reminder keys (`VAPID_PUBLIC_KEY`,
`VAPID_PRIVATE_KEY`, `CRON_SECRET`) without showing them; without those the app works and
reminders are simply off. Names only are listed in `.env.example`.

Atlas: projects `lifting-dev` and `lifting-prod` (M0), a database user `lifting-app` with
readWrite on the `lifting` database only, network access `0.0.0.0/0` (Vercel Hobby has no fixed
IPs; the password and TLS protect the cluster).

## Reports

Review holds a weekly and a block report per athlete. The app computes the facts; Claude writes
the words in the coding chat (no API cost) following [docs/reports/](docs/reports/README.md).
Ask in the chat, for example "write Raymond's weekly report": Claude gets the facts and uploads
the report through the signed-in built-in browser, and the upload checks every number against
the facts. Then mark steps Done or Not now, answer set questions and apply suggested changes on
Review. The manual route (download the facts, move them into `private/`, upload the file) is in
the reports README.

## Backup and restore

More → Your data shows when the last backup was downloaded (Today reminds you after 7 days)
and any server errors of the last 7 days. More → Backup downloads every record still encrypted (`powerlifting-backup-<day>.jsonl`, with a
SHA-256 manifest). `npm.cmd run restore:check -- <file>` verifies a backup with your keys without
writing; `npm.cmd run restore -- <file>` loads it into an empty database only. The JSON export is
readable data for you, not a backup.

## Importing spreadsheets

```sh
npm.cmd run import:sheets -- --athlete=Raymond --unit=lb "C:\path\Plan.xlsx" "C:\path\Log.xlsx"
```

Runs locally, sends nothing anywhere and needs no keys. It writes two git-ignored files to
`private/`: `import-<athlete>-<day>.json` (upload it on the home screen, later More → Import)
and `import-review-<athlete>-<day>.html` (open it in a browser: every row as read, guessed or
left out, and a "Please check first" list). Uploading the same or a corrected file replaces what
it added; nothing is duplicated.

## CI

`.github/workflows/check.yml` runs on pull requests (Dependabot's), on the 1st of each month, and
on demand (`gh workflow run check.yml`), not on pushes: the account's private repos share 2,000
free Actions minutes a month. It is one job: the full check (with a throwaway MongoDB once the
store exists), `npm audit` at any severity, registry signatures, gitleaks over the full history,
and actionlint. Before each commit, `npm run check` runs locally instead, and Vercel's own build
stops a broken build going live. Every push to `main` deploys to production on Vercel, so anything
not ready goes on a branch.

`main` is not protected: branch protection and rulesets need GitHub Pro on a private repo.

## Troubleshooting

- **`npm install` fails with an `edgesOut` error:** npm 10.9 bug. Use
  `npx -y npm@11.21.2 install`.
- **`npm run x -- --flag` in PowerShell drops the flag:** use `npm.cmd run x -- --flag`.

## Known limitations

- Reports need a coding chat to write them; there is no Claude API in the app.
- Plan weeks needn't follow calendar weeks; the weekly report judges the planned days dated in
  the week.
- The time zone for "today" and weeks is `America/New_York` (`src/lib/config.ts`).
