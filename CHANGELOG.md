# Changelog

All notable changes to this project are recorded here, in
[Keep a Changelog](https://keepachangelog.com) format with date-based sections.

## 2026-11-25

### Added

- Approved spec (`docs/SPEC.md`) and coaching philosophy for the reports
  (`docs/reports/philosophy.md`).
- Project scaffold from the household finance app's tooling: Vite, React 19, strict TypeScript,
  Tailwind v4, ESLint, Prettier, Vitest, CI (check, audit, gitleaks, actionlint), Dependabot.
- Design tokens (chalk, iron, competition-plate colours) with a WCAG AA contrast test in both
  themes, Archivo variable font (width axis, tabular figures), and a placeholder page.
- `vercel.json` with a strict CSP (scripts and connections to the app itself only) and hardening
  headers, checked by a test.
