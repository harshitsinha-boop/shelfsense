"""Shared constants + helpers for the ShelfSense pipeline. Everything here is deterministic (seeded)."""
from __future__ import annotations
import hashlib, json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
INTERIM = ROOT / "data" / "interim"
PROCESSED = ROOT / "data" / "processed"
CONFIG = ROOT / "config"
for p in (INTERIM, PROCESSED, CONFIG):
    p.mkdir(parents=True, exist_ok=True)

SEED = 20261205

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
