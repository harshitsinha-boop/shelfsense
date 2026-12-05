# Eval report

_Generated 2026-12-05T14:56:05.541Z · AI mode: **mock**_

| Suite | Metric | Value | Target | Pass |
|---|---|---|---|---|
| template demo · scoring | Ranking accuracy (AUC) | 74.1% | ≥ 70% | ✅ |
| template demo · scoring | Top-10% lift | 2.13x | ≥ 2x | ✅ |
| template demo · scoring | Leavers caught in top 30% | 47.8% | ≥ 60% | ❌ |
| template demo · ai drafts | AI drafts passing safety checks | 100% | ≥ 100% | ✅ |
| template demo · ai drafts | Average draft time | 3ms | ≤ 8000ms | ✅ |
| template demo · data | Rows passing data checks | 100% | ≥ 100% | ✅ |

## Notes
- **Ranking accuracy (AUC)** – How well risky accounts are ranked above safe ones. Baseline (random ranking): 50%.
- **Top-10% lift** – The riskiest 10% leave this many times more often than average. Baseline (random): 1x.
- **Leavers caught in top 30%** – Share of customers who really left that sit in the 30% we flag first. Baseline (random): 30%.
- **AI drafts passing safety checks** – Valid structure, no internal jargon leaked, long enough. mode=mock
- **Average draft time** – Mock mode replays saved answers, so this is near zero.
- **Rows passing data checks** – 400 accounts; scores in 0-100 and every score has an explanation.
