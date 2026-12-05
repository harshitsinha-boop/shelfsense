"""Shared constants + helpers for the ShelfSense pipeline. Everything here is deterministic (seeded)."""
from __future__ import annotations
import contextlib, hashlib, json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
INTERIM = ROOT / "data" / "interim"
PROCESSED = ROOT / "data" / "processed"
CONFIG = ROOT / "config"
for p in (INTERIM, PROCESSED, CONFIG):
    p.mkdir(parents=True, exist_ok=True)

SEED = 20261205

# ---- raw data is READ-ONLY ----
# data/raw holds the untouched M5 download. The pipeline only ever opens files from it for reading (raw_path), writes go to
# data/interim and data/processed, and every run checks that nothing under data/raw was added, removed or modified.
RAW_FILES = ("calendar.csv", "sales_train_evaluation.csv", "sell_prices.csv")
RESTORE_HINT = ("Restore it from the M5 zip: unzip -j -n ~/Downloads/m5-forecasting-accuracy.zip "
                "sales_train_evaluation.csv sell_prices.csv -d data/raw")


def raw_path(name: str) -> Path:
    """Path of a raw input file, for reading only. Never write to the returned path."""
    p = RAW / name
    if not p.is_file():
        raise FileNotFoundError(f"data/raw/{name} is missing. {RESTORE_HINT}")
    return p


def _raw_state() -> dict[str, tuple[int, int]]:
    return {f.name: (f.stat().st_size, f.stat().st_mtime_ns) for f in sorted(RAW.iterdir()) if f.is_file() and f.name != ".gitkeep"}


@contextlib.contextmanager
def raw_readonly():
    """Fail loudly if anything in data/raw changes while the wrapped code runs."""
    before = _raw_state()
    yield
    after = _raw_state()
    if after != before:
        changed = sorted({*before, *after} - {k for k in before if before.get(k) == after.get(k)})
        raise RuntimeError(f"data/raw must never change, but these files did: {', '.join(changed)}")

# ---- time windows (M5 day indices) ----
D_START = 1212          # 2014-05-24, ~2 years before the end of the data
D_END = 1941            # 2016-05-22 (Sunday): last day with sales  => "today" in the live pass
D_BACK = 1913           # 2016-04-24 (Sunday): backtest origin; d_1914..d_1941 is the 28-day holdout
HORIZON = 28            # forecast days ahead
D_FUT_END = D_END + HORIZON   # 1969 = 2016-06-19, calendar + prices exist up to here

STORES = {  # M5 store -> relabelled dark store
    "CA_1": {"store_id": "DS1", "name": "Dark Store 1", "state_id": "CA", "weather_city": "Los Angeles"},
    "TX_1": {"store_id": "DS2", "name": "Dark Store 2", "state_id": "TX", "weather_city": "Houston"},
    "WI_1": {"store_id": "DS3", "name": "Dark Store 3", "state_id": "WI", "weather_city": "Milwaukee"},
}
DEPTS = ["FOODS_1", "FOODS_2", "FOODS_3", "HOUSEHOLD_1", "HOUSEHOLD_2"]
N_SKUS = 250

WEATHER_CITIES = {  # state-level proxy: one city per state
    "CA": {"city": "Los Angeles", "lat": 34.05, "lon": -118.24, "tz": "America/Los_Angeles"},
    "TX": {"city": "Houston", "lat": 29.76, "lon": -95.37, "tz": "America/Chicago"},
    "WI": {"city": "Milwaukee", "lat": 43.04, "lon": -87.91, "tz": "America/Chicago"},
}

# Plain-English D2C labels for the (anonymised) M5 departments.
DEPT_LABEL = {
    "FOODS_1": "Snacks & bars", "FOODS_2": "Pantry & breakfast", "FOODS_3": "Ready-to-eat & drinks",
    "HOUSEHOLD_1": "Home care", "HOUSEHOLD_2": "Kitchen & home essentials",
}
LINES = {
    "FOODS_1": ["Makhana", "Trail Mix", "Nut Cluster", "Millet Chips", "Date Bar", "Roasted Chana"],
    "FOODS_2": ["Rolled Oats", "Muesli", "Wild Honey", "Cold-Pressed Oil", "Quinoa", "Chia Seeds"],
    "FOODS_3": ["Protein Bar", "Granola", "Peanut Butter", "Cold Brew", "Green Tea", "Electrolyte Mix"],
    "HOUSEHOLD_1": ["Dishwash Liquid", "Floor Cleaner", "Laundry Liquid", "Toilet Cleaner", "Hand Wash", "Fabric Softener"],
    "HOUSEHOLD_2": ["Steel Bottle", "Storage Jar", "Scrub Pad", "Garbage Bags", "Tissue Rolls", "Room Freshener"],
}
VARIANTS = ["Choco", "Peanut", "Almond", "Berry", "Mango", "Vanilla", "Classic", "Spicy", "Lemon", "Coffee"]
SIZES = ["Small", "Regular", "Family", "Value pack"]
NAME_OVERRIDES = {"FOODS_3_090": "Protein Bar – Choco"}  # the hero SKU used in the demo script


def h(*parts: object) -> int:
    """Stable integer hash (NOT python's salted hash())."""
    return int(hashlib.md5("|".join(map(str, parts)).encode()).hexdigest()[:12], 16)


def load_json(path: Path):
    return json.loads(path.read_text())
