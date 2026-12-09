# CLAUDE.md – rules for ShelfSense (built from the portfolio starter)

ShelfSense: a D2C demand-planning agent on real M5 Walmart data (3 stores shown as dark stores, 250 SKUs). Its build brief is `BUILD_PROMPT.md`; these are the rules it follows.

Goal: portfolio apps for senior Revenue / Partnerships / Founder's Office / Growth roles. Recruiters and non-technical hiring managers open the live link and must understand the app in 60 seconds without the author present.

## Stack (fixed, do not swap)
- Next.js 15 App Router, TypeScript strict. One app = UI + API routes. ESM (`"type": "module"`).
- UI: CoreUI (MIT) via `@coreui/coreui`, `@coreui/react`, `@coreui/icons-react`, `@coreui/react-chartjs`. No Tailwind. Keep the CoreUI credit + MIT notice in README.
- DB: Postgres SQL everywhere. `lib/db.ts` exposes one `query()` for `DB_MODE=pglite` (local) and `DB_MODE=neon` (prod). Plain SQL migrations in `db/migrations/*.sql`; `npm run db:migrate`.
- AI: Gemini via `@google/genai`, only through `lib/ai.ts` (`generateJSON`, `generateText`). Never call the SDK elsewhere.
- Data prep and modelling: Python in `/pipeline` -> clean CSVs in `data/processed` -> `npm run db:load`. Heavy compute never runs in a Vercel function; store scores/forecasts as tables.
- Charts: Chart.js via CoreUI. Maps: Leaflet + OpenStreetMap tiles with attribution.
- Tests: `vitest` in `tests/`; evals in `evals/` (`npm run eval` writes `evals/REPORT.md` and the `eval_results` table shown at `/evals`).

## Conventions
- `DB_MODE=pglite|neon`. pglite auto-migrates on first use; neon needs `npm run db:migrate && npm run db:load`.
- `AI_MODE=mock|live`. Mock replays `fixtures/ai/<task>.json` (shape `{task, responses:{default, <key>}}`). **Every AI feature must have a task name and a fixture** so the full app works offline. `npm run ai:record` regenerates fixtures from live mode.
- Never hardcode Gemini model ids. Run `npm run ai:models`; it suggests Flash-Lite as `GEMINI_FAST_MODEL` and Flash as `GEMINI_SMART_MODEL`; optional `GEMINI_FALLBACK_MODEL` is retried once on a 429. `AI_DAILY_BUDGET` (default 150 live calls/day) caps usage: beyond it the app serves cache or fixtures.
- Free-tier safety: AI calls go through the queue with 429 backoff and the `llm_cache` table. Keep API routes under `maxDuration` 30s.
- Secrets live only in `.env.local` or Vercel env. Never commit them, print them, or return them from an API.

## Integrations (Slack, Telegram, email, WhatsApp, FX, Langfuse): mock-first, never block, only message the owner
- **Mock-first.** An integration is `live` only when *all* its env vars are set; otherwise `mock`: the action is written to the `outbox` table and shown as "would have sent…". Live sends are still logged, with status `sent` or `failed` + error.
- **Never break the main flow.** Integrations never throw into a user action. On failure: log, mark `failed`, show a toast (`useSendToast`).
- **Only message the owner.** WhatsApp only to `WHATSAPP_TO`, email only to `RESEND_TO`, Slack/Telegram only to the owner's own workspace/chat. No addresses, numbers or webhook URLs in code or committed files; the Outbox stores labels like "my inbox".
- **Secrets stay server-side:** read from env, never logged (use `scrub()`), never sent to the browser.
- New integrations go in `lib/integrations/`, get a row in `registry.ts` and a description in `APP.integrations`. Scheduled jobs live in `lib/app-jobs.ts`; Vercel Hobby cron is daily at most. The cron route requires `CRON_SECRET`; "Run now" requires `DEMO_PASSCODE` once any channel is live.

## Free-tier rules
Everything runs on: GitHub (public repos), Vercel Hobby, Neon Free (one project per app), Gemini API free tier, OpenStreetMap tiles, browser-native APIs. No paid services, no credit card. The story: "built on free tiers in a weekend; imagine real budgets and real data."

## Keys come LAST
1. Build and verify everything locally with pglite + mock AI (zero keys, zero cloud accounts).
2. Only at the end run `npm run setup:keys`: Gemini key -> `ai:models` -> smoke call -> optional `ai:record` -> Neon -> `db:migrate`/`db:load` -> GitHub repo -> Vercel env + deploy -> `npm run smoke -- <url> --live`.
3. Never ask for keys earlier, and never make a feature depend on one in dev.

## UX rules (apply to every app)
1. Home = the story: hero with Problem (1 line) -> What the agent does (1 line) -> Result in numbers (from evals). Buttons "▶ Take the 60-second tour" and "Try it yourself".
2. Guided tour of 4-6 steps in plain English (`APP.tour`).
3. Plain language. Jargon needs `<Explain term="...">` backed by `lib/explain.ts`.
4. Every number is explainable: click a score -> `WhyPanel` with the top 3 drivers in plain words.
5. AI is visible and honest: `AiDraftCard` ("✨ AI draft", Regenerate, Edit, "Based on: ..." sources).
6. Dismissible data honesty banner: source, licence, real vs simulated/re-labelled.
7. Fast and forgiving: skeleton loaders, empty states with "Load demo data", no dead ends, mobile-readable, keyboard accessible, light/dark.
8. "How it works" page: Mermaid architecture, data flow, agent steps, models, evals, "With paid tier I would..." box.
9. Footer badge "Built on free tiers: Vercel · Neon · Gemini · GitHub" + repo link.
10. Each app has a memorable product name and one-line tagline.

## Using `app.config.ts`
It is the single place that turns the starter into an app: `name`, `tagline`, `repoUrl`, `problem`, `agent`, `dataNote`, `nav`, `tour` (CSS selectors use `data-tour="..."` attributes), `models`, `agentSteps`, `paidTier`, `currency` (INR/AED/USD for `lib/format.ts`). Home, How-it-works, the footer and the tour read from it, so edit it first and do not hardcode these strings in components.

## Evals: never fudge a metric
- **Never lower an eval target to make a metric pass.** Targets are set from what the use case needs, before looking at results.
- Report the real number, compare it to a baseline (random, majority class, or the simple rule a human would use), and explain honestly in the UI, README and `evals/REPORT.md`, including when it misses the target.
- A failing metric stays visible as "below target". If a target truly was wrong, change it in a separate commit with a written justification, never in the same change that fixes the number.
- State caveats (simulated data, in-sample evaluation, small sample) next to the numbers.
- Simulated inputs (stock, suppliers, lead times, MOQ, pack sizes, truck capacity) are said to be simulated wherever results that depend on them appear.

## Before declaring done
`npm run lint && npm run typecheck && npm test && npm run eval && npm run build` must pass (a below-target eval is reported, not hidden). Then follow `docs/SUBMISSION.md`.

## ShelfSense rules
- **Raw data is read-only.** `data/raw/` (M5 CSVs, gitignored) is never modified or deleted. The pipeline opens raw files only through `pipeline/common.raw_path()` inside `raw_readonly()`, which aborts if anything there changes. Restore a missing file from the M5 zip; never re-create it.
- **One process per `.data/pglite`.** Stop `npm run dev` before running `eval`, `db:load` or `ai:record`, or restart it afterwards; otherwise the dev server shows a stale database.
- **AI only phrases facts.** Every AI task passes structured facts; the answer is checked with `grounded()` (exact for supplier emails, ±1% elsewhere) and replaced by template wording if it fails. Saved answers in `fixtures/ai/` are real Gemini output from `npm run ai:record`; unit tests use their own fixed answers in `tests/fixtures-ai/` (via `AI_FIXTURES_DIR`) so re-recording never breaks them.
- **Money** is stored in USD and shown in ₹ at the live Frankfurter rate (`getRate`, with a fixed fallback).
- **Demo "today"** is 2016-05-22, the last day of real data; the holdout is the 28 days before it.
- **Shared planner maths.** The browser worker (`app/reorder/po.worker.ts`) is reused by `/scenarios`; any change under `lib/planning/` must keep `npm test` and the PuLP-gap eval (≤ 1%) passing.

## Look and feel (neubrutalism)
- Paper canvas, 2px ink borders and hard offset shadows (`--nb-sh-sm/md/lg`) on every surface; all tokens live at the top of `app/globals.css`. CoreUI is still the component layer; we override its variables and classes rather than forking it.
- Colour means something, and it is the same on every page: pink = brand and primary action, coral = about to run out, canary = watch, mint = healthy, lilac = overstock / AI. Text on a bright fill is always black (`--nb-on-fill`), in light and dark.
- Fonts: Archivo Black for headings and big numbers, Space Grotesk for body, Space Mono for numbers and meta. They come from `next/font/google` in `app/layout.tsx`.
- Icons are inline SVG in `components/Icons.tsx` (no icon font). Charts read their colours from `useChartTheme()` in `components/SkuCharts.tsx`.
- Light is the default; dark is opt-in through the toggle and never follows the OS setting.
