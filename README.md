# Portfolio Starter
> A zero-key template for AI-agent demo apps that anyone can understand in 60 seconds.

![30-second demo GIF](docs/demo.gif) <!-- placeholder: record and drop docs/demo.gif -->

**Live demo:** _add after deploy_ · **Demo video:** _add_

## The problem
Customer-success teams find out an account is leaving only after it has already gone. (The starter ships with this example; each app replaces it in `app.config.ts`.)

## What it does
- **Scores** every account for churn risk with a model trained offline in Python.
- **Explains** every score: click **Why?** for the top 3 drivers in plain words.
- **Drafts** the check-in email with Gemini – labelled ✨ AI draft, shows the facts it used, editable and regenerable.

## Results (template demo)
From `npm run eval` on the example churn demo; see [`evals/REPORT.md`](evals/REPORT.md) and the in-app `/evals` page.

| Metric | Result | Baseline (random) | Target |
|---|---|---|---|
| Ranking accuracy (AUC) | 74.1% | 50% | ≥ 70% |
| Top-10% lift | 2.13x | 1x | ≥ 2x |
| Leavers caught in top 30% | 47.8% | 30% | ≥ 60% ❌ |
| AI drafts passing safety checks | 100% | – | 100% |

The recall metric misses its target. That is the real number: it beats random (47.8% vs 30%) but is below the bar. Measured on simulated data, in-sample, so it demonstrates the method and is not a production benchmark.

## How it works
```mermaid
flowchart LR
  U([Browser]) --> UI[Next.js 15 + CoreUI] --> API[API routes]
  API --> DB[(Postgres: PGlite local / Neon prod)]
  API --> AI{{lib/ai.ts: queue + cache}}
  AI -->|AI_MODE=mock| FX[fixtures/ai/*.json]
  AI -->|AI_MODE=live| G[Gemini]
  P[Python pipeline] -->|CSV| DB
  E[Evals] --> DB
```
More: the in-app **How it works** page and [`docs/COMPONENTS_MAP.md`](docs/COMPONENTS_MAP.md).

## Dataset & honesty note
Synthetic accounts from `pipeline/example_prep.py` (seeded numpy). Risk scores are from a real scikit-learn model; names, payments and logins are simulated; AI text is a recorded fixture unless `AI_MODE=live`. Real apps must state source, licence and what is real vs simulated in `APP.dataNote`.

## Free-tier stack
Vercel Hobby · Neon Free · Gemini API free tier · GitHub public repos · OpenStreetMap tiles · browser-native APIs. No credit card.

**With a paid tier I would…** connect a live CRM, add real telephony/email with approvals, stream real-time usage data, and use larger models with long context.

## Run locally (no keys, no accounts)
```bash
git clone <this-repo> && cd portfolio-starter
npm install
npm run dev          # migrates + loads demo data + runs evals, then starts http://localhost:3000
npm test             # unit tests
npm run lint && npm run typecheck
```
Uses embedded Postgres (PGlite, `.data/`) and recorded AI responses. Optional: `npm run data:prep` regenerates the CSV (Python 3, `pip install -r pipeline/requirements.txt`).

## Deploy (keys come last)
```bash
npm run setup:keys   # Gemini key → models → Neon → GitHub → Vercel → smoke test
```
Manual equivalents: `npm run ai:models`, `npm run db:migrate && npm run db:load`, `npm run ai:record`, `npm run smoke -- <url> --live`.

| Script | What it does |
|---|---|
| `db:migrate` / `db:load` | Apply `db/migrations/*.sql` / bulk-load `data/processed/*.csv` |
| `ai:models` | List Gemini models, pick Flash + Pro (`--write` saves to `.env.local`) |
| `ai:record` | Regenerate `fixtures/ai/*.json` from live Gemini |
| `eval` | Run evals → `evals/REPORT.md` + `eval_results` table |
| `smoke` | Check home, data, AI action and `/evals` on any URL |

## Start a new app from this template
1. Copy the folder (or click **Use this template** on GitHub) and rename it.
2. Edit `app.config.ts`: name, tagline, problem, tour, data note, models, paid-tier box.
3. Replace the example pipeline and fixtures: `pipeline/`, `data/processed/`, `db/migrations/002_example.sql`, `lib/tasks.ts`, `fixtures/ai/`, `evals/run.ts`.
4. Delete the churn demo (accounts table, `app/HomeClient.tsx` content, example API routes) and build your own screens.
5. Follow `CLAUDE.md` and `docs/SUBMISSION.md`.

## Credits
UI built with [CoreUI](https://coreui.io) (`@coreui/coreui`, `@coreui/react`, `@coreui/icons-react`, `@coreui/react-chartjs`) — MIT, © creativeLabs Łukasz Holeczek; layout modelled on the [CoreUI Free Bootstrap Admin Template](https://github.com/coreui/coreui-free-bootstrap-admin-template). Charts: Chart.js (MIT). Tour: driver.js (MIT). Diagrams: Mermaid (MIT). Database: PGlite, Neon. AI: Google Gemini. Maps (when used): Leaflet + © OpenStreetMap contributors.

MIT licensed – see [LICENSE](LICENSE).
