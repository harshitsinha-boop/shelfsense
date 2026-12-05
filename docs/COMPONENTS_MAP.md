# Components map

```mermaid
flowchart TD
  layout[app/layout.tsx] --> Shell[AppShell<br/>sidebar · header · footer · theme]
  Shell --> Tour[GuidedTour<br/>driver.js]
  layout --> Pages
  subgraph Pages
    Home[/ Control tower/] --> Banner[DataNoteBanner]
    Home --> Kpi[KpiCard → ExplainTooltip]
    Home --> Heat[CoverHeatmap]
    Home --> Table[DataTable → StatusPill → WhyPanel]
    Sku[/sku/:id/] --> SkuCh[SkuCharts]
    Sku --> Why[WhyPanel]
    Sku --> Draft[AiDraftCard]
    Reorder[/reorder/] --> Worker[po.worker.ts<br/>LP solve]
    Reorder --> Kpi
    Scen[/scenarios/] --> Worker
    Scen --> Draft
    Memo[/memo/] --> Toast[OutboxToast]
    Acc[/accuracy/] --> AccCh[AccuracyChart]
    Auto[/automations/] --> Toast
    Ev[/evals/] --> EvalsT[EvalsTable]
    Ev --> Empty[EmptyState]
    How[/how-it-works/] --> Mermaid[MermaidDiagram]
    How --> IntC[IntegrationsCard]
    How --> EvalsT
  end
  Reorder --> API1[/api/po/send/]
  Memo --> API2[/api/memo/send/]
  Sku --> API3[/api/rec/narrative/]
  Scen --> API4[/api/scenario/narrative/]
  Cron[/api/cron/:job/] --> Jobs[lib/jobs.ts → lib/app-jobs.ts]
  API3 --> AI[lib/ai.ts generateJSON]
  API4 --> AI
  AI --> Cache[(llm_cache)]
  AI --> Fx[fixtures/ai/*.json]
  AI --> Gem[Gemini]
  API1 --> Int[lib/integrations<br/>email · notify · outbox · fx]
  API2 --> Int
  Jobs --> Int
  Pages --> Plan[lib/planning<br/>policy · plan · optimiser · scenario]
  Pages --> DB[(lib/db.ts → PGlite | Neon)]
```

## Components

| Component | Purpose | Used by |
|---|---|---|
| `AppShell` | CoreUI sidebar + header, light/dark, footer badge | layout |
| `KpiCard` | One headline number with optional ⓘ | Control tower, Reorder, Scenarios, Accuracy |
| `ExplainTooltip` (`Explain`) | Plain-English tooltip from `lib/explain.ts` | Reorder, Scenarios, SKU, Accuracy |
| `CoverHeatmap` | Days-of-cover grid (SKU × dark store), click a cell for its page | Control tower |
| `DataTable` | Sort / filter / search / paginate | Control tower |
| `StatusPill` | Coloured badge for stock status and job state | Control tower, SKU, Automations |
| `WhyPanel` | Top reasons for a recommendation in plain words | Control tower, SKU |
| `SkuCharts` | Forecast, 80% band, stock projection and shared chart theme | SKU, Reorder, Scenarios, Accuracy |
| `AiDraftCard` | AI badge (only when meta exists), sources, Regenerate, Edit, Copy | SKU, Scenarios |
| `OutboxToast` | "Sent" / "would have sent" toast after any integration call | Reorder, Memo, Automations |
| `DataNoteBanner` | Dismissible data honesty note (from `app.config.ts`) | Control tower |
| `EmptyState` | No-dead-ends message with an action | Control tower, Evals, Automations |
| `GuidedTour` | Tour from `APP.tour` (`data-tour` selectors) | Control tower |
| `MermaidDiagram` | Renders Mermaid client-side, theme-aware | How it works |
| `IntegrationsCard` | Live or mock status of each integration | How it works |
| `EvalsTable` | Eval rows with pass / below target / info | Evals, How it works |
| `ChartCard`, `Skeleton` | Starter helpers kept for new screens; not used by a page yet | – |

## Where the logic lives

| Area | Files |
|---|---|
| Forecast, policy, optimiser reference, simulation (offline Python) | `pipeline/*.py` → `data/processed/*.csv` |
| Policy maths (safety stock, reorder point, stock-out day) | `lib/planning/policy.ts`, `projection.ts`, `stats.ts` |
| Purchase-order optimiser (browser LP + rounding) | `lib/planning/plan.ts`, `optimiser.ts`, `app/reorder/po.worker.ts` |
| Scenario maths and presets | `lib/planning/scenario.ts`, `lib/scenario-facts.ts`, `lib/scenario-run.ts` |
| AI tasks (supplier note, recommendation, scenario, memo) with grounding check | `lib/tasks.ts`, `lib/ai.ts`, `fixtures/ai/*.json` |
| PO email and CSV | `lib/po.ts`, `lib/po-csv.ts` |
| Weekly memo | `lib/memo.ts` |
| Daily stock-out alert | `lib/app-jobs.ts`, `lib/jobs.ts`, `app/api/cron/[job]` |
| Evals | `evals/cases.ts`, `evals/run.ts`, `evals/harness.ts` |
