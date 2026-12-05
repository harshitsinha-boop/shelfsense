# 2-minute demo script: ShelfSense

Record at 1080p, browser zoom 110%, light mode. Speak to a founder or head of supply chain, not an engineer. "Today" in the app is Sunday 22 May 2016; say so once, early.

| Time | Screen | Say |
|---|---|---|
| 0:00 | **Home hero** | "A D2C brand with a few dark stores either runs out of fast sellers or ties cash up in slow ones. ShelfSense forecasts every SKU in every store and plans this week's order inside the cash you have. On a 28-day test it never saw, the forecast error is 20% lower than the naive guess, and the stock rule loses 15% fewer sales while holding a quarter less stock." |
| 0:20 | **Control tower**: the red cell in the heat map (a Dark Store 2 line at 0 days of cover) | "Red means it runs out before a new order could arrive. 177 of 750 lines are at risk this week, about ₹6 lakh of sales." |
| 0:35 | Click the cell → **SKU detail** | "Here is the forecast with its 80% range, the stock projection hitting zero, and the reasons in plain words: days of cover, the supplier's lead time and the forecast units." Click ⓘ on one term. |
| 0:55 | **Reorder desk** → drag the budget down to ₹5 L | "This is the real work. A linear program re-plans in my browser in about a tenth of a second: which orders protect the most revenue for ₹5 lakh, with pack sizes, minimums and truck capacity. It is within 0.6% of the exact solver and protects 24% more revenue than 'fund the biggest risk first'." |
| 1:15 | **Approve & email me**; show the toast and `/automations` Outbox | "One click sends the PO as a CSV with a supplier note to my inbox. Without keys it is logged as 'would have sent'. Same for the daily stock-out alert to Slack." |
| 1:30 | **Scenarios** → "Diwali promo +30%" | "What if a Protein Bar promo plus the usual festival lift pushes demand up? The planner re-runs everything, shows which lines newly run short and what the order becomes. The festival lift is a labelled projection from US retail events, not Indian sales." |
| 1:45 | **Memo** → **Accuracy** | "Every Monday this writes itself: top risks, actions, cash tied up. The AI only phrases numbers the planner computed, and anything that fails the check falls back to template wording. Accuracy shows the model against baselines, and I report that weather does not help." |
| 1:55 | **How it works** → "What this does not prove" | "Stock and suppliers are simulated and the data is Walmart's from 2016, so it shows the method, not a real warehouse. Built on free tiers." |

## Before recording
- `npm run dev` and wait for "Ready"; the home page loads in under 3 s and the data banner shows.
- `/evals` lists results (if it says "No eval results yet", the dev server has a stale database: restart it).
- Reorder desk: the first solve warms up in about a second; drag once before recording.
- AI mode: with no keys the app uses saved demo wording and labels it. After `npm run ai:record` with a Gemini key, re-record so the supplier note and memo show "AI-drafted".
- Send flows: for the email to arrive, set `RESEND_API_KEY` and `RESEND_TO` (and `DEMO_PASSCODE`, which the page then asks for).
- Light mode; dark mode not needed.

## If something goes wrong on camera
- A cell shows no detail: click another red cell; every product has a page with a tab per dark store.
- The budget slider feels slow on the first drag: the worker is loading; it takes about 100 ms after that.
- The email toast says "would have sent": that is mock mode working as designed; open `/automations` and show the Outbox entry.
