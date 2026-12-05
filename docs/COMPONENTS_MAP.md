# Components map

```mermaid
flowchart TD
  layout[app/layout.tsx] --> Shell[AppShell<br/>sidebar · header · footer · theme]
  Shell --> Tour[GuidedTour<br/>driver.js]
  layout --> Pages
  subgraph Pages
    Home[/ Home/] --> Hero[Hero card + eval numbers]
    Home --> Note[DataNoteBanner]
    Home --> Kpi[KpiCard x4 → Explain]
    Home --> Table[DataTable → StatusPill → WhyPanel]
    Home --> Chart[ChartCard]
    Home --> Draft[AiDraftCard]
    How[/how-it-works/] --> Mermaid[MermaidDiagram]
    How --> EvalsT[EvalsTable]
    Ev[/evals/] --> EvalsT
    Ev --> Empty[EmptyState]
  end
  Draft --> API1[/api/example/draft/]
  API1 --> AI[lib/ai.ts generateJSON]
  AI --> Cache[(llm_cache)]
  AI --> Fx[fixtures/ai/*.json]
  AI --> Gem[Gemini]
  Table --> DB[(lib/db.ts → PGlite | Neon)]
```

| Component | Purpose | Used by |
|---|---|---|
| `AppShell` | CoreUI sidebar + header, light/dark, footer badge | layout |
| `KpiCard` | One headline number with optional ⓘ | Home |
| `Explain` (`ExplainTooltip`) | Plain-English tooltip from `lib/explain.ts` | everywhere |
| `WhyPanel` | Top-3 drivers side panel | Home table |
| `AiDraftCard` | ✨ badge, sources, Regenerate, Edit, Copy | Home |
| `DataNoteBanner` | Dismissible data honesty note (from `app.config.ts`) | Home |
| `EmptyState` | No-dead-ends with action | Home, Evals |
| `GuidedTour` | 4–6 step tour from `APP.tour` | Shell |
| `MermaidDiagram` | Renders Mermaid client-side, theme-aware | How it works |
| `DataTable` | Sort / filter / search / paginate | Home |
| `ChartCard` | Chart.js via CoreUI in a card | Home |
| `StatusPill` | Coloured badge + `riskTone()` | Table, Evals |
| `EvalsTable`, `Skeleton` | Eval rows; loading placeholder | Evals, How it works |
