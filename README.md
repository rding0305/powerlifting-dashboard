# Powerlifting dashboard

Last updated: 2026-11-25 11:25 PM EST

[![check](https://github.com/rding0305/powerlifting-dashboard/actions/workflows/check.yml/badge.svg)](https://github.com/rding0305/powerlifting-dashboard/actions/workflows/check.yml)

A private, phone-first app for coaching three lifters: training blocks, logged sets (load, reps,
RPE, hand-timed concentric rep time), and two reports per athlete. The weekly report and the
block-to-block report are written in a coding chat from a facts bundle the app computes, then
uploaded, number-checked and reviewed on the Review tab, the same way as the household finance app.

**Status:** plan step 1 (scaffold). The approved spec is [docs/SPEC.md](docs/SPEC.md); the coaching
approach the reports follow is [docs/reports/philosophy.md](docs/reports/philosophy.md); changes
are in [CHANGELOG.md](CHANGELOG.md).

## Architecture

- **Frontend:** Vite, React 19, TypeScript (strict), Tailwind v4. Phone first, one column.
- **Backend:** Vercel serverless functions in `api/*.ts` (Node 22), shared server code in
  `api/_lib/` (from plan step 3).
- **Shared logic:** pure, tested modules in `src/lib/`, used by the browser and the API. Zod
  validates every boundary.
- **Storage:** MongoDB Atlas (free tier); every record encrypted with AES-256-GCM (from step 3).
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
`npm run setup-env` (arrives in plan step 3), which prompts in your own terminal. Names only are
listed in `.env.example`.

## CI

`.github/workflows/check.yml` runs on every push: the full check (with a throwaway MongoDB once the
store exists), `npm audit` at any severity, registry signatures, gitleaks over the full history,
and actionlint. Every push to `main` deploys to production on Vercel, so anything not ready goes
on a branch.

`main` is not protected: branch protection and rulesets need GitHub Pro on a private repo.

## Troubleshooting

- **`npm install` fails with an `edgesOut` error:** npm 10.9 bug. Use
  `npx -y npm@11.21.2 install`.
- **`npm run x -- --flag` in PowerShell drops the flag:** use `npm.cmd run x -- --flag`.

## Known limitations

- Placeholder page only until plan step 3 (sign-in).
