"""Run the whole offline pipeline:  .venv/bin/python pipeline/run.py [--force]
Each step caches its output in data/interim (gitignored) and is skipped when present unless --force.
Order: subset -> weather -> events -> forecast (LightGBM, ~4 min) -> build_tables (policy, PuLP, simulation, CSVs)."""
from __future__ import annotations
import sys, runpy, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from common import INTERIM, PROCESSED, raw_readonly

force = "--force" in sys.argv
steps = [("subset", INTERIM / "panel.pkl", "subset.py"), ("weather", PROCESSED / "weather.csv", "weather.py"),
         ("events", PROCESSED / "event_uplift.csv", "events.py"), ("forecast", INTERIM / "forecast.pkl", "forecast.py")]
here = Path(__file__).parent
with raw_readonly():   # data/raw is the untouched M5 download: the pipeline reads it and nothing else, and aborts if it changes
    for name, out, script in steps:
        if out.exists() and not force:
            print(f"[run] {name}: cached ({out.name})"); continue
        t = time.time(); print(f"[run] {name} ...", flush=True)
        sys.argv = [script]
        mod = runpy.run_path(str(here / script), run_name="__main__")
        if name == "forecast" and "main" in mod and not (INTERIM / "forecast.pkl").exists():
            mod["main"]()
        print(f"[run] {name} done in {time.time()-t:.0f}s")
    import build_tables
    build_tables.main()
