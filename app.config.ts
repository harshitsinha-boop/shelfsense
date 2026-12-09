/**
 * The ONE file that describes this app.
 * Everything on Home / How-it-works / footer reads from here.
 */
export const APP = {
  name: 'ShelfSense',
  tagline: 'Never run out, never over-stock.',
  repoUrl: 'https://github.com/harshitsinha-boop/shelfsense',
  /** Facts shown in the top bar and sidebar (the data is fixed). */
  facts: { today: 'Sun 22 May 2016', stores: 3, skus: 250, lines: 750 },
  problem: 'A D2C brand with a few dark stores either runs out of the fast sellers or ties its cash up in slow ones, because the reorder call is made by gut on a spreadsheet.',
  agent: 'ShelfSense forecasts demand for every SKU in every dark store, works out when each one hits zero, and plans this week’s purchase order inside the cash you have.',
  dataNote: {
    source: 'Walmart M5 sales, prices and calendar (public Kaggle data: 3 stores relabelled Dark Stores 1–3, the 250 biggest SKUs, 2 years) plus Open-Meteo daily weather.',
    license: 'M5 is Kaggle competition data (research use), Open-Meteo is CC BY 4.0, code is MIT.',
    real: 'daily unit sales, shelf prices, the event calendar, SNAP-benefit days and weather. The forecaster is a real LightGBM model, backtested on a 28-day holdout it never saw.',
    simulated: 'current stock, supplier lead times, minimum orders, pack sizes and truck capacity (seeded, see config/supply.json). Product names and categories are relabelled. Money is shown in ₹ at the day’s USD→INR rate. “Today” is fixed at 22 May 2016, the last day of real data. AI text uses saved demo answers unless AI_MODE=live.',
  },
  nav: [
    { href: '/', label: 'Control tower', icon: 'tower' },
    { href: '/reorder', label: 'Reorder desk', icon: 'basket' },
    { href: '/scenarios', label: 'Scenarios', icon: 'scenario' },
    { href: '/memo', label: 'Weekly memo', icon: 'memo' },
    { href: '/accuracy', label: 'Accuracy', icon: 'accuracy' },
    { href: '/how-it-works', label: 'How it works', icon: 'bulb' },
    { href: '/automations', label: 'Automations', icon: 'bolt' },
    { href: '/evals', label: 'Evals', icon: 'evals' },
  ],
  tour: [
    { selector: '[data-tour="hero"]', title: 'The story in 3 lines', text: 'The problem, what the agent does, and how well it works, measured on held-out days, not claimed.' },
    { selector: '[data-tour="kpis"]', title: 'Four numbers that run the week', text: 'SKUs about to stock out, the revenue that puts at risk, cash stuck in overstock, and how much better the forecast is than a naive guess. Hover any ⓘ for a plain-English definition.' },
    { selector: '[data-tour="heatmap"]', title: 'Every SKU in every store', text: 'Each cell is days of cover. Red means it runs out before a new order could arrive. Click a cell to open that SKU.' },
    { selector: '[data-tour="actions"]', title: 'Today’s actions, ranked by rupees', text: 'Order, transfer between stores, pause a promo or mark down, each with the plain-English reasons behind it.' },
    { selector: '[data-tour="nav-reorder"]', title: 'Plan the purchase order', text: 'Drag the budget and the optimiser re-plans in your browser: it spends your cash where it protects the most revenue.' },
    { selector: '[data-tour="nav-how"]', title: 'Want the engineering?', text: 'Architecture, the models, the honest limits, and the eval results.' },
  ],
  models: [
    { role: 'Fast model (supplier emails, scenario narration)', env: 'GEMINI_FAST_MODEL', why: 'Cheap and quick. It only phrases facts the planner already computed.' },
    { role: 'Smart model (weekly S&OP memo)', env: 'GEMINI_SMART_MODEL', why: 'Stronger writing for the one-page memo. Numbers are passed in, never made up.' },
    { role: 'Offline forecaster', env: 'LightGBM (pipeline/)', why: 'One global model for all 750 series plus quantile models for the 80% bands. It runs on my laptop, not in a serverless function.' },
    { role: 'Offline PO reference solver', env: 'PuLP + HiGHS (pipeline/)', why: 'The exact optimum the in-browser solver is tested against.' },
  ],
  agentSteps: [
    'Forecast the next 28 days for each SKU × store, with an 80% range (offline, LightGBM).',
    'Turn the forecast into a reorder point, an order-up-to level and a stock-out day, using the supplier lead time and a service level set by ABC class.',
    'Apply planner rules to pick the action: order, transfer between stores, pause a promo, or mark down, and rank them by rupees at stake.',
    'Choose which orders to place under a budget, a supplier truck limit and pack sizes (linear programming, solved live in your browser).',
    'Have Gemini phrase the narrative from those facts only; a human approves and the PO goes to the owner’s inbox.',
  ],
  paidTier: [
    'Connect real stock levels and open POs from an ERP or WMS instead of seeded ones.',
    'Use supplier-confirmed lead times and fill rates rather than assumed ones.',
    'Send the PO to suppliers directly, with an approval workflow and a verified domain.',
    'Add a true weather forecast and promo calendar instead of realised weather and past events.',
  ],
  /** What this demo does NOT prove (shown on /how-it-works and in the README). */
  limits: [
    'Stock levels, supplier lead times, minimum orders, pack sizes and truck capacity are simulated, so the inventory results show the policy is sound, not what a real warehouse would see.',
    'The data is Walmart’s, from 2011 to 2016: product names are relabelled and “today” is fixed at 22 May 2016. Nothing here was measured on a real D2C brand.',
    'Weather does not measurably improve the forecast on these lines (error 0.470 with it, 0.471 without). The heatwave slider uses the small per-degree effect learned per category, and realised weather stands in for a weather forecast.',
    'The festival lift for Diwali, Holi and the rest is a projection from US retail events of the same type (Religious, National, Cultural, Sporting), not from Indian sales.',
    'The forecast is a single global model for 750 series. It is 20% better than a naive guess overall, but it is not equally good everywhere: slow sellers (class C) are still hard to predict.',
    'AI text is saved demo wording until AI_MODE=live is switched on with a key; every figure in it is checked against the planner’s tables, and anything that fails the check is replaced by template wording.',
  ],
  /** What each integration does IN THIS APP (shown on /how-it-works and in the README). */
  integrations: {
    slack: 'Posts the daily stock-out alert: how many SKU × store lines run out within 7 days, the revenue at risk, and the top 3 actions.',
    telegram: 'The same stock-out alert, to a personal Telegram chat (alternative to Slack).',
    email: 'Reorder desk “Approve & email me”: sends the purchase order as a CSV with an AI-drafted supplier note. Also carries the daily stock-out list.',
    whatsapp: 'Sends the owner a short WhatsApp line with today’s stock-out count and revenue at risk.',
    langfuse: 'Records each AI call (recommendation phrasing, supplier email, memo) with task, model, time, tokens and cache hit.',
    fx: 'Converts the USD prices in the sales data to ₹ at the latest central-bank rate, with a fixed fallback.',
    ics: 'Builds a calendar reminder for each “order by” date.',
    walink: 'Adds a “share on WhatsApp” link to the memo, opened on the viewer’s own phone.',
  },
  currency: 'INR' as 'INR' | 'AED' | 'USD',
};
export type AppConfig = typeof APP;
