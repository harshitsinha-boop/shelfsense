/**
 * Plain-English glossary. Every jargon term used in the UI should live here so
 * <Explain term="..."> always has a one-sentence answer. Add per-app terms below.
 */
export const GLOSSARY: Record<string, string> = {
  'risk score': 'A 0–100 number: the higher it is, the more likely this account is to leave soon.',
  churn: 'When a customer stops paying or using the product.',
  mrr: 'Monthly recurring revenue: what the customer pays us every month.',
  'safety stock': "Extra units kept so you don't run out if demand spikes.",
  llm: 'Large language model: the kind of AI that reads and writes text (e.g. Gemini).',
  fixture: 'A saved AI answer, replayed instead of calling the AI again, so the demo works offline.',
  cache: 'A saved copy of an earlier answer so repeat clicks are instant and free.',
  'free tier': 'The no-cost plan of a cloud service, with usage limits.',
  eval: 'A repeatable test that measures how well the agent does, in numbers.',
  grounding: 'Making the AI base its answer on real data or search results instead of guessing.',
  precision: 'Of everything the agent flagged, the share that was actually right.',
  recall: 'Of everything that really mattered, the share the agent caught.',
  auc: 'A 0–100% score for how well a model ranks risky cases above safe ones (50% = coin flip).',
  'top-decile lift': 'How many times more likely the riskiest 10% are to be real problems than a random 10%.',
};

export function explain(term: string): string | undefined {
  return GLOSSARY[term.trim().toLowerCase()];
}
