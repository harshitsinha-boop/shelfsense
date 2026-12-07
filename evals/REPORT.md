# Eval report

_Generated 2026-12-07T15:22:19.518Z · AI mode: **mock**_

| Suite | Metric | Value | Target | Pass |
|---|---|---|---|---|
| forecast | Forecast error vs naive | 20.3% | ≥ 10% | ✅ |
| forecast | WAPE, ShelfSense forecast | 0.47 | ≤ 0.59 | ✅ |
| forecast | Series where it beats naive | 85.3% | ≥ 60% | ✅ |
| forecast | Forecast bias | -5.3% | – | – |
| forecast | RMSSE (M5 metric) | 0.763 | ≤ 1 | ✅ |
| forecast | 80% range actually holds | 81.7% | ≥ 75% | ✅ |
| forecast | Weather ablation: error saved by weather | 0 | – | – |
| forecast | Stored vs recomputed WAPE gap | 0 | ≤ 0.002 | ✅ |
| inventory | Lost sales avoided vs “order last week’s sales” | 14.8% | ≥ 5% | ✅ |
| inventory | Fill rate, ShelfSense policy | 95.2% | ≥ 94.5% | ✅ |
| inventory | Days a shelf was empty | 4.2% | ≤ 5% | ✅ |
| inventory | Less stock held than the simple rule | 23.5% | ≥ 5% | ✅ |
| optimiser | Browser plan vs exact PuLP optimum (worst of 5 budgets) | 0.631% | ≤ 1% | ✅ |
| optimiser | Revenue protected vs “biggest risk first” | 24.1% | ≥ 5% | ✅ |
| optimiser | Slowest solve in the browser path | 103 ms | – | – |
| agent | AI-written numbers that match the tables | 100% | ≥ 100% | ✅ |
| agent | Saved demo answers checked | 41 | – | – |
| scenarios | Scenario maths: invariant violations | 0 | ≤ 0 | ✅ |

## Notes
- **Forecast error vs naive** – Better than “same day last week”: WAPE 0.47 against 0.59 on the 28 days (25 Apr to 22 May 2016) the model never saw, recomputed from the stored forecasts. Target is 10% better; the 28-day average scores 0.517.
- **WAPE, ShelfSense forecast** – Total units missed divided by total units sold across 750 series × 28 days. The target is the naive guess: beat it.
- **Series where it beats naive** – 640 of 750 SKU × store series had a smaller 28-day error than the naive guess.
- **Forecast bias** – Negative means it under-forecasts on average, a small risk of running out. Safety stock is sized from the error spread, not from this.
- **RMSSE (M5 metric)** – Per-series error scaled by how much the series moves day to day; below 1 beats a “same as yesterday” guess. From the pipeline (needs the training history).
- **80% range actually holds** – Share of held-out days that landed inside the 80% forecast band. The band is what turns forecast error into safety stock; 75 to 85 is calibrated.
- **Weather ablation: error saved by weather** – The same model without weather inputs scores 0.471 against 0.47 with them. A gain this small is noise: weather does not measurably help on these lines. Reported, not hidden.
- **Stored vs recomputed WAPE gap** – The backtest_metrics table the Accuracy page reads must equal what this eval recomputes from the raw forecast rows.
- **Lost sales avoided vs “order last week’s sales”** – Seeded 28-day stock simulation on real sales, weekly reorders, same supplier terms for both policies. Stock and lead times are simulated, so this shows the policy is sound, not what a real warehouse would see.
- **Fill rate, ShelfSense policy** – Share of demand served from stock. The simple rule scores 94.5%.
- **Days a shelf was empty** – Share of SKU × store × days at zero stock. The simple rule: 5%.
- **Less stock held than the simple rule** – Average stock on the shelf at cost, so the same service costs less cash.
- **Browser plan vs exact PuLP optimum (worst of 5 budgets)** – The in-browser LP (relaxation plus rounding) is scored on the same objective as the exact PuLP/HiGHS solution at 5 budget levels; the worst gap is shown. Target: within 1%.
- **Revenue protected vs “biggest risk first”** – Average over the 5 budgets: what the optimiser protects compared with funding the highest-risk lines first at the same budget (min 0.2%, max 43.7%). The gap closes as the budget reaches the full order.
- **Slowest solve in the browser path** – Measured here in Node on the full 411-line order; the Reorder desk runs the same code in a web worker so the slider never freezes. Depends on the machine, so no target.
- **AI-written numbers that match the tables** – 82 of 82 texts have every number inside ±1% of the planner’s facts (41 saved demo answers, 41 template wordings). The model only phrases facts; at request time any text that fails this check is replaced by template wording.
- **Saved demo answers checked** – Answers saved in fixtures/ai, recorded from Gemini with npm run ai:record and checked here against the planner’s numbers. ₹ figures use the exchange rate of the day, so a saved answer is shown only while the rate stays within 1% of the one it was recorded at; otherwise the template wording is used.
- **Scenario maths: invariant violations** – 3001 checks across all 750 series: neutral equals baseline, longer lead time never lowers the reorder point, higher service never lowers safety stock, more demand never moves a stock-out later, lead time alone does not change who runs out within 7 days.
