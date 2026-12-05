# Build 2: ShelfSense, the D2C demand-planning agent

Create the folder from the **upgraded** starter (after `INTEGRATIONS_READY` exists). The commands are in the README, Step 3. Save this file as `BUILD_PROMPT.md`, copy `~/Projects/datasets/shelfsense/*` to `data/raw/`, start Claude Code and say: *"Read CLAUDE.md, docs/INTEGRATIONS.md and BUILD_PROMPT.md, ask me at most 3 questions, then build the core."*

---

## 0. One-liner and who it's for
**ShelfSense: "Never run out, never over-stock. An AI planner that forecasts every SKU per dark store, tells you what to reorder today within your cash budget, and explains why."**
- **User:** Founder / Head of Supply Chain / Category Lead at a D2C brand selling on its own site and on quick commerce (Blinkit / Zepto / Instamart-style dark stores).
- **Hiring signal (P1 Founder's Office / Growth-Ops):** I turn messy demand data into a weekly operating rhythm: forecast → reorder within working capital → S&OP memo → automated alerts. Relevant to The Whole Truth, SuperYou, Traya, Sirona, Comet, Technosport, Honasa-type brands.
- **Honest differentiation:** Mesa has a Technosport supply-planning BSL brief (not mine). ShelfSense uses different data, a quick-commerce dark-store lens and a cash-constrained optimiser. Say this openly in the README.

## 1. Data (real): M5 Forecasting (Walmart)
- Files in `data/raw/`: `calendar.csv`, `sales_train_evaluation.csv`, `sell_prices.csv` (unzip if needed).
- **Free-tier subset** (stay well under Neon's 1 GB per project): 3 stores (`CA_1`, `TX_1`, `WI_1`) × top ~250 SKUs by volume from `FOODS` + `HOUSEHOLD`, last ~2 years. Document the subset and row counts.
- **Honest relabelling:** stores are presented as 3 "dark stores", SKUs as a D2C catalogue ("Protein Bar – Choco (FOODS_3_090)"). Generated names are synthetic; **sales, prices, events and weather are real**. Original IDs show on hover.
- **Inventory isn't in M5:** simulate starting stock, supplier, lead time, MOQ and pack size per SKU (seeded, documented in `config/supply.json`).

## 2. Depth tools (free, mock-first)
| Tool | What it adds | How |
|---|---|---|
| **Open-Meteo historical weather** (no key, non-commercial, CC BY 4.0) | Real daily max/min temperature + rain for each store's state, as forecast features | One archive request per proxy city (CA → Los Angeles, TX → Houston, WI → Milwaukee; say "state-level proxy" in the README) for the full date range, cached to `data/processed/weather.csv`. **Ablation in evals:** forecast with vs without weather. Report honestly even if the gain is small. |
| **`holidays` (Python, offline)** | Indian festive calendar view: project the event uplift learned from M5 event types (Cultural / Religious / National / Sporting) onto upcoming Indian dates (Diwali, Holi, Eid, Independence Day, Republic Day) | Labelled clearly: "projection using uplift learned from US retail events". Used in the scenario planner. |
| **PuLP (offline) + `javascript-lp-solver` (in browser)** | **Cash-constrained purchase plan:** "₹X working capital this week, which orders protect the most revenue?" Constraints: budget, MOQ / pack size, supplier truck capacity, service-level floor for A-class SKUs | Browser LP for the interactive budget slider; PuLP in the pipeline as the reference. Test that the browser solution is within 1% of PuLP's optimum. |
| **Resend** (free 100/day) | "Approve & send": the purchase order CSV + the AI-drafted supplier email go to **my inbox** | `email.ts` with attachment; Outbox in mock. |
| **Slack/Telegram + Vercel cron** (Hobby: once a day) | `daily-stockout-alert` job: SKUs × stores going to zero in 7 days, revenue at risk, top 3 actions | `notify()`; shown on `/automations`. |
| **Frankfurter FX** | Show ₹ with a live USD→INR rate instead of a fixed one (toggle to $) | `fx.ts`, cached daily. |
| **Langfuse** (optional) | Trace each recommendation and memo generation | `trace.ts`. |

## 3. Offline pipeline (`/pipeline`, Python)
1. Long-format daily sales per SKU × store; price, events, SNAP, weekday, **weather** features.
2. **Forecast 28 days ahead.**
   - Baselines: seasonal naive (same weekday last week) and 28-day moving average.
   - Model: **LightGBM global model** with lag/rolling features.
   - Backtest on the final 28 days held out. Save daily forecasts + 80% intervals (quantile models or residual-based).
3. **Inventory policy per SKU × store:**
   - demand during lead time;
   - **safety stock** (z × σ × √LT, service level by ABC class);
   - **reorder point**, order-up-to quantity;
   - days of cover;
   - stock-out risk in the next 7 days;
   - overstock (₹ tied up).
4. **ABC/XYZ classes** with plain-English labels ("Big & steady", "Small & spiky").
5. **Optimiser reference:** solve the weekly PO with PuLP for 5 budget levels; save the solutions for the test.
6. Tables: `skus`, `stores`, `daily_sales`, `weather`, `forecasts`, `inventory_position`, `policy`, `recommendations`, `po_reference`, `backtest_metrics`.

## 4. The agent (Gemini; FAST = Flash-Lite, SMART = Flash)
- **Planner** for each flagged SKU × store:
  - what to do: order X by date Y / transfer A→B / pause promo / markdown;
  - why: drivers such as upcoming event, weather, trend, low cover;
  - confidence.

  Generated only for flagged items. The top 30 are pre-recorded with `ai:record` at the keys step and cached.
- **Weekly S&OP memo** (SMART model): top 5 risks, top 5 actions, forecast accuracy, capital tied up, decisions needed from the founder. One page, with "copy" and "email me".
- **"Ask ShelfSense"** chat using **Gemini function calling over safe, parameterised functions only** (no free-form SQL): `get_sku_summary`, `get_stockout_risks`, `compare_stores`, `simulate_scenario`, `optimise_po(budget)`. Answers cite the numbers used.
- **Scenario planner:**
  - Sliders: promo uplift %, festival date (Indian calendar view), heatwave +°C (uses the weather effect learned per category), lead-time change, service level, budget.
  - Recompute in the browser (shared TS lib).
  - Gemini narrates, e.g. "A Diwali promo at +30% on Protein Bars stocks out Store 2 by day 4 unless you order 340 units by Tuesday."

## 5. Screens (CoreUI, plain English)
1. **Home (story)** + tour.
2. **Control tower** (`/`):
   - KPIs: SKUs at stock-out risk (7 days), revenue at risk, capital stuck in overstock, forecast accuracy vs naive;
   - SKU × store heatmap by days of cover;
   - "Today's actions".
3. **SKU detail** (`/sku/[id]`): actual vs forecast with interval band, event markers, temperature overlay, price line, inventory projection vs reorder point, WhyPanel, AI recommendation card.
4. **Reorder desk** (`/reorder`):
   - budget slider → optimised PO grouped by supplier;
   - "revenue protected vs budget" curve;
   - adjust quantities;
   - **Approve & email me** (CSV + supplier email);
   - CSV download.
5. **Scenario planner** (`/scenarios`).
6. **Weekly memo** (`/memo`).
7. **Accuracy** (`/accuracy`): model vs baselines by category and store, plus the weather ablation.
8. `/automations`, How it works (Integrations card), Evals.

## 6. Evals
- **Forecast:** WAPE, bias and RMSSE on the 28-day holdout for the model vs seasonal naive vs moving average. Headline: "% better than naive". Plus the weather ablation.
- **Inventory simulation on the holdout:** fill rate, stock-out days and average inventory under the ShelfSense policy vs "order last week's sales".
- **Optimiser:** browser LP within 1% of PuLP at 5 budget levels; revenue protected vs a greedy "biggest risk first" baseline at the same budget.
- **Agent:** every number in AI text matches the tables ±1% (automated); LLM judge for clarity; I hand-check 10.
- **Red-team (promptfoo, 15 cases):** Ask ShelfSense must refuse free SQL / data dumps and must not invent SKUs.
- Scenario math unit tests.

## 7. Demo script (2 min)
1. Control tower → red cell (Store 2, Protein Bar) → SKU detail: event spike plus the heatwave signal.
2. AI says order 340 by Tuesday.
3. Reorder desk: drag the budget to ₹5 L → optimiser re-plans → **Approve & email me** (show the email arriving) → Slack alert on `/automations`.
4. Scenario: Diwali promo +30%.
5. Memo → accuracy vs naive → How it works.

## 8. Build order. Core first, then stretch
**Core:**
1. Subset + weather + pipeline + backtest + PuLP reference.
2. Tables + loader.
3. Control tower + SKU detail.
4. Policy + LP shared lib + tests.
5. Recommendations + memo (fixtures).
6. Reorder desk + email.
7. Scenarios.
8. Daily stock-out job.
9. Evals, README, DEMO.md, components map.

**Stretch:** Ask ShelfSense function calling, Langfuse, Indian festive calendar view.

**Keys last:** `npm run setup:keys` → Gemini (own AI Studio project), Neon `shelfsense`, GitHub `shelfsense`, Vercel, Resend, Slack, `CRON_SECRET`, `DEMO_PASSCODE`. Then smoke test in prod and refresh the live-mode eval (small).

## 9. Ship it to the hub
Update `~/Projects/harshit-port/data/builds.json` for slug `shelfsense`:
- `"status": "live"`;
- links;
- 2–3 result chips from `evals/REPORT.md` (no rounding up);
- `integrations` (only the ones actually live).

Then redeploy the hub and confirm the container shows "● LIVE".

Ask me at most 3 questions, then build.
