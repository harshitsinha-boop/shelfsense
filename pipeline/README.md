# /pipeline: offline data prep and modelling

Heavy work (subsetting M5, weather, events, LightGBM forecasts, policy, PuLP reference, simulation) runs on your laptop and
writes **small CSVs to `data/processed/`**. `npm run db:load` bulk-loads each `data/processed/<table>.csv` into the Postgres
table of the same name.

```bash
python3 -m venv .venv && .venv/bin/pip install -r pipeline/requirements.txt
.venv/bin/python pipeline/run.py            # cached steps are skipped; add --force to rebuild
```

Order: `subset.py` → `weather.py` → `events.py` → `forecast.py` (about 4 min) → `build_tables.py`.

## Raw data is read-only

`data/raw/` holds the untouched M5 download (gitignored, about 320 MB): `calendar.csv`, `sales_train_evaluation.csv`,
`sell_prices.csv`. The pipeline follows three rules:

- It opens raw files only through `common.raw_path(name)`, for reading. Every output goes to `data/interim/` or `data/processed/`.
- `run.py` and `subset.py` run inside `common.raw_readonly()`, which records every file's size and modified time in `data/raw/`
  first and aborts the run if anything there was added, removed or changed.
- The three CSVs are `chmod 444`, so an accidental write fails.

If a raw file goes missing, restore it from the M5 zip instead of re-creating it:

```bash
unzip -j -n ~/Downloads/m5-forecasting-accuracy.zip sales_train_evaluation.csv sell_prices.csv -d data/raw
```

Other rules
- If processed data gets larger than about 50 MB, host it (for example a GitHub release) and list the URLs in `data/processed/MANIFEST.json`.
- Store model outputs (scores, forecasts) as tables; never compute them in a serverless function.
