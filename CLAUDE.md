# Working on this repo

- Spec: `docs/SPEC.md` (approved). Change it only with the coach's sign-off.
- Use these skills on every phase: senior-engineering-partner (spec → plan → tests → verify,
  security floor), frontend-design (before any screen), `/code-review` (on every diff before
  committing), bio-research only for measurement facts. Report rules follow
  `docs/reports/philosophy.md`, not study takeaways.
- `npm run check && git commit -F <message file>` (never `;`), then push. Every push to `main`
  deploys to production. CI doesn't run on pushes (to save Actions minutes), so the local check is
  the gate; it runs on pull requests, monthly, and on demand with
  `"/c/Program Files/GitHub CLI/gh.exe" workflow run check.yml`.
- No secrets in code, logs or chat. Secrets go in Vercel env vars via `npm run setup-env`.
- Propose any cloud resource with its monthly cost first. No Claude API use in the app without
  approved cost.
- Athlete data is personal: never commit real training data; the coach's sheets and report files
  stay in `private/` (git-ignored, never deployed).
- Reports give training guidance, not medical advice: pain notes become a "see a professional"
  question.
- Windows: write patch scripts with the Write tool (long bash heredocs break), `PYTHONUTF8=1`,
  `MSYS_NO_PATHCONV=1` for paths to native tools, add deps with `npx -y npm@11.21.2 install`.
- Use they/them for the coach and athletes unless told otherwise.
