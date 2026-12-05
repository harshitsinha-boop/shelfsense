/**
 * Plain-English glossary. Every jargon term used in the UI should live here so
 * <Explain term="..."> always has a one-sentence answer. Add per-app terms below.
 */
export const GLOSSARY: Record<string, string> = {
  llm: 'Large language model: the kind of AI that reads and writes text (e.g. Gemini).',
  fixture: 'A saved AI answer, replayed instead of calling the AI again, so the demo works offline.',
  cache: 'A saved copy of an earlier answer so repeat clicks are instant and free.',
  'free tier': 'The no-cost plan of a cloud service, with usage limits.',
  eval: 'A repeatable test that measures how well the agent does, in numbers.',
  grounding: 'Making the AI base its answer on real data or search results instead of guessing.',
  'safety stock': "Extra units kept so you don't run out if demand runs above forecast while you wait for a delivery.",
  'days of cover': 'How many days the stock on the shelf lasts at the forecast sales rate.',
  'lead time': 'Days between placing an order with the supplier and the goods arriving.',
  'reorder point': 'The stock level (including what is already on order) at which it is time to order again: demand during lead time plus safety stock.',
  'order-up-to': 'The stock level an order should top you back up to: enough for the lead time plus the next week, plus safety stock.',
  'stock-out': 'The shelf is empty while customers still want to buy.',
  'revenue at risk': 'Sales we expect to lose in the next 7 days if nothing is ordered: the units we would be short of, times the shelf price.',
  overstock: 'Stock beyond what the next 4 weeks of forecast demand and the safety stock need. Valued at what we paid for it.',
  'service level': 'The chance of not running out during a lead time. Big sellers (class A) get 98%, mid (B) 95%, small (C) 90%.',
  abc: 'Ranking of SKUs by revenue: A = the top sellers that make 80% of sales, B = the next 15%, C = the long tail.',
  xyz: 'How steady demand is week to week: X steady, Y variable, Z spiky.',
  moq: 'Minimum order quantity: the smallest order a supplier will accept.',
  pack: 'The case size a supplier ships in. Orders are in whole packs.',
  wape: 'Weighted absolute percentage error: total forecast miss divided by total sales. Lower is better; 0.47 means the forecast was off by 47% of units on a typical day for one SKU in one store.',
  'forecast vs naive': 'How much smaller the forecast error is than the simple guess "next Sunday will look like last Sunday".',
  coverage: 'How often actual sales landed inside the 80% range. A well-calibrated range covers about 80%.',
  bias: 'Whether the forecast leans high or low. Negative means it under-forecast on average (a risk of running out); positive means it over-forecast.',
  rmsse: 'Error scaled by how much each series normally moves day to day (the M5 competition metric). Below 1 beats a naive "same as yesterday" guess.',
  'weather ablation': 'Train the same model once with weather inputs and once without, and compare the error on the same held-out days. It shows what weather really adds.',
  'fill rate': 'Share of customer demand that was actually served from stock.',
  'working capital': 'Cash tied up in stock and unpaid purchase orders.',
  'dark store': 'A small warehouse that only serves online orders. No walk-in customers.',
};

export function explain(term: string): string | undefined {
  return GLOSSARY[term.trim().toLowerCase()];
}
