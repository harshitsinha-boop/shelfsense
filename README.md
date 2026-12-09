# ShelfSense
[![CI](https://github.com/harshitsinha-boop/shelfsense/actions/workflows/ci.yml/badge.svg)](https://github.com/harshitsinha-boop/shelfsense/actions/workflows/ci.yml)
> **Never run out, never over-stock.** An AI planner that forecasts every SKU in every dark store, tells you what to reorder this week inside your cash budget, and explains why.

![ShelfSense demo: control tower, SKU detail, reorder desk budget slider, scenarios, weekly memo, accuracy](docs/demo.gif)

**Live demo:** https://shelfsense-harshit-a8cf.vercel.app · **Demo script:** [docs/DEMO.md](docs/DEMO.md)

## The problem
A D2C brand with a few dark stores either runs out of its fast sellers or ties cash up in slow ones, because the weekly reorder call is made by gut on a spreadsheet.

## What it does
- **Forecasts** the next 28 days for 750 SKU × store series (250 products × 3 dark stores) with an 80% range, and works out the day each one runs out.
- **Prioritises** the week: a control-tower heat map of days of cover, ranked actions (order, transfer, pause a promo, mark down) with the rupees at stake, and a SKU page that shows the forecast, the stock projection and the reasons.
- **Plans the purchase order inside a cash budget.** Drag the budget on the Reorder desk and a linear program re-plans in your browser in about 100 ms. Approve it and the PO goes to your inbox as a CSV with a supplier note.
- **Answers "what if?"** Diwali promo, heatwave, late trucks, a safer service level or a cash squeeze, all run through the same planner.
- **Writes the weekly S&OP memo** from the planner's own numbers, and sends a **daily stock-out alert** to Slack or Telegram.
- **Shows its work:** a model-vs-baseline accuracy page and an evals page, with the misses and the weak spots left in.

AI only phrases facts the planner already computed. Every number in AI text is checked against the tables, and text that fails the check is replaced by plain template wording.

## Results
From `npm run eval`; see [`evals/REPORT.md`](evals/REPORT.md) and the in-app `/evals` page. All figures are measured on a 28-day holdout (25 Apr to 22 May 2016) the model never saw.

| Metric | ShelfSense | Baseline | Target |
|---|---|---|---|
| Forecast error (WAPE) vs "same day last week" | **0.47** (20.3% better) | 0.59 | ≥ 10% better ✅ |
| Series where it beats the naive guess | 640 of 750 (85.3%) | – | ≥ 60% ✅ |
| 80% range holds on held-out days | 81.7% | – | 75–85% ✅ |
| Lost sales, 28-day stock simulation | **14.8% fewer** | "order last week's sales" | ≥ 5% ✅ |
| Fill rate / average stock held | 95.2% / **23.5% less** | 94.5% | ≥ 94.5% / ≥ 5% less ✅ |
| Browser LP vs exact PuLP/HiGHS optimum | within **0.631%** (worst of 5 budgets) | – | ≤ 1% ✅ |
| Revenue protected vs "biggest risk first" | **+24.1%** (average over 5 budgets) | greedy | ≥ 5% ✅ |
| AI-text numbers that match the tables | 100% | – | 100% ✅ |

### Where it is weak (also on `/accuracy` and `/how-it-works`)
- **Weather does not help.** The same model without weather inputs scores 0.471 against 0.470 with them. That is noise, so the heatwave scenario uses a small per-degree effect and says so.
- **The gain shrinks on weekly totals.** A weekly reorder uses 7-day totals, where ShelfSense is about 9% better than the naive guess (WAPE 0.274 against 0.301), against 20% day by day. Noise averages out for every method.
- **It under-forecasts slightly** (bias −5.3%), which is why safety stock is sized from the error spread rather than the mean.
- **Slow sellers (class C) are still hard to predict.**

## What this does not prove
- **Stock, suppliers, lead times, minimum orders, pack sizes and truck capacity are simulated** (seeded, in [`config/supply.json`](config/supply.json)). The inventory results show the policy is sound, not what a real warehouse would see.
- **The data is Walmart's, 2011 to 2016.** Product names are relabelled and "today" is fixed at 22 May 2016. Nothing here was measured on a real D2C brand.
- **The festival lift is a projection.** Diwali, Holi, Eid and the rest use the uplift learned from US retail events of the same type (Religious, National, Cultural, Sporting), not Indian sales.
- **Weather is a state-level proxy** (CA → Los Angeles, TX → Houston, WI → Milwaukee) and realised weather stands in for a forecast.
- **Evaluation is a single backtest window.** One 28-day holdout is a demonstration of the method, not a production benchmark.
- **Saved AI answers are real Gemini output** (recorded 7 Dec 2026 with `gemini-3.5-flash-lite` and `gemini-3.8-flash`), covering the supplier notes, the top 30 recommendations, the five scenario presets and the memo. They are shown when AI is in mock mode or the daily budget is used up, and only while their ₹ figures are within 1% of today's exchange rate; otherwise the template wording appears. Live mode drafts fresh answers, and each one passes the same number check.

## Dataset
[M5 Forecasting (Walmart)](https://www.kaggle.com/competitions/m5-forecasting-accuracy): 3 stores (CA_1, TX_1, WI_1) shown as **Dark Stores 1–3**, the **250 biggest SKUs** from FOODS and HOUSEHOLD, about 2 years, 750 series. Sales, prices, the event calendar and SNAP days are real. Product names and categories are generated for readability, and the original M5 IDs show on hover. Daily weather comes from [Open-Meteo](https://open-meteo.com) (CC BY 4.0). Money is stored in USD and shown in ₹ at a live Frankfurter rate (fallback 84.5).

## How it works
```mermaid
flowchart LR
  M5[(M5 + Open-Meteo)] --> P[Python pipeline<br/>LightGBM · policy · PuLP · simulation]
  P -->|clean CSVs| DB[(Postgres: PGlite local / Neon prod)]
  DB --> UI[Next.js 15 + CoreUI]
  UI --> W[Browser worker<br/>LP re-plan]
  UI --> API[API routes]
  API --> DB
  API --> AI{{lib/ai.ts: queue + cache}}
  AI -->|AI_MODE=mock| FX[fixtures/ai/*.json]
  AI -->|AI_MODE=live| G[Gemini]
  API --> INT[Email · Slack · WhatsApp<br/>owner only, Outbox]
  CRON[Daily cron] --> API
  E[Evals] --> DB
```
- **Policy** (`lib/planning/policy.ts`): safety stock = z·σ·√lead time with service levels A 98% / B 95% / C 90%, reorder point, order-up-to level, stock-out day.
- **Optimiser** (`lib/planning/plan.ts`, `optimiser.ts`): a concave two-tier revenue-protection objective under a budget, pack sizes, minimum orders and supplier truck capacity. The browser solves a linear relaxation and rounds to packs; `pipeline/optimiser.py` is the exact PuLP + HiGHS reference it is tested against.
- **Scenarios** (`lib/planning/scenario.ts`): promo, festival lift, weather, lead time and service-level changes applied to the same planner, with invariants checked across all 750 series.
- More: the in-app **How it works** page, [`docs/COMPONENTS_MAP.md`](docs/COMPONENTS_MAP.md) and [`pipeline/README.md`](pipeline/README.md).

## Honest differentiation
Mesa has a Technosport supply-planning brief (BSL), and it is not mine. ShelfSense uses different data (M5 plus weather), a quick-commerce dark-store lens and a cash-constrained purchase-order optimiser, and it was built independently.

## Integrations
Mock-first: each is live only when all its env vars are set; otherwise actions land in the Outbox on `/automations` as "would have sent…". Details and how to get keys: [`docs/INTEGRATIONS.md`](docs/INTEGRATIONS.md). Table generated by `npm run docs:integrations`.

<!-- INTEGRATIONS:START -->
| Tool | What it does in this app | Env vars | Free tier | Docs |
|---|---|---|---|---|
| Slack alerts | Posts the daily stock-out alert: how many SKU × store lines run out within 7 days, the revenue at risk, and the top 3 actions. | `SLACK_WEBHOOK_URL` | Incoming webhooks are free | [docs](https://api.slack.com/messaging/webhooks) |
| Telegram alerts | The same stock-out alert, to a personal Telegram chat (alternative to Slack). | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | Bots are free | [docs](https://core.telegram.org/bots/api#sendmessage) |
| Email (Resend) | Reorder desk “Approve & email me”: sends the purchase order as a CSV with an AI-drafted supplier note. Also carries the daily stock-out list. | `RESEND_API_KEY`, `RESEND_TO`, `RESEND_FROM (optional)` | 100/day, 3,000/month. Until a domain is verified, the test sender only delivers to your own Resend account email | [docs](https://resend.com/docs/api-reference/emails/send-email) |
| WhatsApp (Cloud API) | Sends the owner a short WhatsApp line with today’s stock-out count and revenue at risk. | `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TO` | Meta’s free test number can message up to 5 verified recipients | [docs](https://developers.facebook.com/docs/whatsapp/cloud-api/guides/send-messages) |
| Langfuse tracing | Records each AI call (recommendation phrasing, supplier email, memo) with task, model, time, tokens and cache hit. | `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, `LANGFUSE_BASE_URL` | Hobby plan: free, 50k units/month | [docs](https://langfuse.com/docs/observability/sdk/instrumentation) |
| FX rates (Frankfurter) | Converts the USD prices in the sales data to ₹ at the latest central-bank rate, with a fixed fallback. | none | Free, no key | [docs](https://frankfurter.dev) |
| Calendar invites (.ics) | Builds a calendar reminder for each “order by” date. | none | No API | [docs](https://datatracker.ietf.org/doc/html/rfc5545) |
| WhatsApp share links | Adds a “share on WhatsApp” link to the memo, opened on the viewer’s own phone. | none | No API (wa.me link) | [docs](https://faq.whatsapp.com/5913398998672934) |
<!-- INTEGRATIONS:END -->

## Free-tier stack
Vercel Hobby · Neon Free · Gemini API free tier · GitHub public repos · browser-native APIs. No credit card.

**With a paid tier I would…** connect real stock levels and open POs from an ERP or WMS, use supplier-confirmed lead times and fill rates, send POs to suppliers directly behind an approval workflow on a verified domain, and add a true weather forecast and promo calendar.

## Run locally (no keys, no accounts)
```bash
git clone https://github.com/harshitsinha-boop/shelfsense && cd shelfsense
npm install
npm run dev          # migrates + loads demo data + runs evals, then starts http://localhost:3000
npm test             # 110 unit tests
npm run lint && npm run typecheck
```
Uses embedded Postgres (PGlite, `.data/`) and saved AI answers.

> **One process per `.data/` folder.** PGlite is single-process. If you run `npm run eval`, `db:load` or `ai:record` while `npm run dev` is running, the dev server keeps a stale view of the database (pages show "No eval results yet" or a `duplicate key` error). Stop the dev server first, or restart it afterwards.

### Rebuild the data (optional, about 5 minutes)
```bash
python3 -m venv .venv && .venv/bin/pip install -r pipeline/requirements.txt
npm run data:prep    # subset → weather → events → LightGBM → policy → PuLP → simulation → data/processed/*.csv
```
The M5 files in `data/raw/` are **read-only inputs**: the pipeline opens them through one helper, aborts if anything in that folder changes, and the CSVs are `chmod 444`. To restore a missing file, unzip it from the M5 download (command in [`pipeline/README.md`](pipeline/README.md)).

## Deploy (keys come last)
```bash
npm run setup:keys   # Gemini key → models → Neon → GitHub → Vercel → smoke test
```
Manual equivalents: `npm run ai:models`, `npm run db:migrate && npm run db:load`, `npm run ai:record`, `npm run smoke -- <url> --live`.

| Script | What it does |
|---|---|
| `data:prep` | Run the Python pipeline → `data/processed/*.csv` |
| `db:migrate` / `db:load` | Apply `db/migrations/*.sql` / bulk-load `data/processed/*.csv` |
| `ai:models` | List Gemini models, pick Flash + Pro (`--write` saves to `.env.local`) |
| `ai:record` | Regenerate `fixtures/ai/*.json` from live Gemini (supplier notes, top 30 recommendations, scenario presets, memo) |
| `eval` | Run evals → `evals/REPORT.md` + `eval_results` table (local database) |
| `eval:push` | Copy the local eval results into Neon (the eval reads ~550k rows, too big for Neon's HTTP driver, so it runs locally) |
| `send:test` | Send one live test message to yourself (`slack`, `telegram`, `email`, `whatsapp`, `langfuse`) |
| `smoke` | Check home, data, reorder, scenarios and `/evals` on any URL |

## Credits and licences
- **Data:** M5 Forecasting (Walmart) via Kaggle, competition data for research and non-commercial use. Weather: [Open-Meteo](https://open-meteo.com), CC BY 4.0.
- **UI:** [CoreUI](https://coreui.io) (`@coreui/coreui`, `@coreui/react`, `@coreui/icons-react`, `@coreui/react-chartjs`), MIT, © creativeLabs Łukasz Holeczek; layout modelled on the [CoreUI Free Bootstrap Admin Template](https://github.com/coreui/coreui-free-bootstrap-admin-template). Charts: Chart.js (MIT). Tour: driver.js (MIT). Diagrams: Mermaid (MIT).
- **Modelling and planning:** LightGBM (MIT), PuLP (MIT) with HiGHS (MIT), `javascript-lp-solver` (MIT), `holidays` (MIT).
- **Platform:** PGlite and Neon Postgres, Google Gemini, Frankfurter (ECB rates).

MIT licensed (code) – see [LICENSE](LICENSE). The M5 and Open-Meteo data keep their own terms above.
