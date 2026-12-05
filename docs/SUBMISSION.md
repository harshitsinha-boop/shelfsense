# Submission checklist: ShelfSense

- [x] Product name + tagline set in `app.config.ts`
- [x] Real dataset prepared in `/pipeline`; licence + real/simulated note in `APP.dataNote`
- [x] Every AI task has a fixture (`supplier_email`, `rec_narrative`, `scenario_narrative`, `memo`)
- [x] `npm run lint && npm run typecheck && npm test && npm run eval` all green
- [x] `evals/REPORT.md` committed; headline numbers on home read from it
- [x] README filled (results, limits, licences, differentiation note); GIF and live link still to add
- [ ] `npm run ai:record` run once with a live Gemini key (replaces the hand-written placeholder fixtures)
- [ ] `npm run setup:keys` completed; `npm run smoke -- <prod-url> --live` passes
- [ ] `repoUrl` in `app.config.ts` points at the real GitHub repo
- [ ] 2-minute demo recorded (see `DEMO.md`); link added to README
- [ ] Repo public, MIT licence, CoreUI credit intact
- [ ] Hub updated (`builds.json`, slug `shelfsense`) and redeployed; container shows "● LIVE"

## Copy for the application
**One line:** ShelfSense – Never run out, never over-stock.  
**Live:** <url> · **Code:** <repo> · **Demo video:** <link>  
**Result:** forecast error 20.3% below the naive guess on a 28-day holdout; 14.8% fewer lost sales and 23.5% less stock held in a seeded inventory simulation; browser purchase-order optimiser within 0.631% of the exact PuLP solution. Stock and suppliers are simulated and the data is Walmart's (2011–2016). Built on free tiers (Vercel, Neon, Gemini, GitHub).
