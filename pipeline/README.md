# /pipeline – offline data prep & modelling

Heavy work (cleaning, feature engineering, model training, forecasts) happens here on your laptop and writes
**small, clean CSVs to `data/processed/`**. `npm run db:load` bulk-loads every `data/processed/<table>.csv`
into the Postgres table of the same name (columns must match the migration).

```bash
python3 -m venv .venv && .venv/bin/pip install -r pipeline/requirements.txt
.venv/bin/python pipeline/example_prep.py     # or: npm run data:prep (uses system python3)
```

Rules
- Raw downloads go in `data/raw/` (gitignored). Commit processed CSVs if total < 50 MB.
- If processed data is larger, host it (e.g. GitHub release) and list URLs in `data/processed/MANIFEST.json`.
- Store model outputs (scores, forecasts) as columns/tables – never compute them in a serverless function.
