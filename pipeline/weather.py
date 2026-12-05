"""Open-Meteo historical weather (free, no key, non-commercial, CC BY 4.0).
One archive request per proxy city (CA->Los Angeles, TX->Houston, WI->Milwaukee) for the whole date range,
cached to data/interim/weather_raw_<state>.json and written to data/processed/weather.csv."""
from __future__ import annotations
import json, urllib.parse, urllib.request
import pandas as pd
from common import INTERIM, PROCESSED, WEATHER_CITIES, D_START, D_FUT_END, raw_path

def date_range() -> tuple[str, str]:
    cal = pd.read_csv(raw_path("calendar.csv"), usecols=["date", "d"])
    cal["i"] = cal["d"].str[2:].astype(int)
    return cal.loc[cal.i == D_START, "date"].iloc[0], cal.loc[cal.i == D_FUT_END, "date"].iloc[0]

def fetch_state(state: str, start: str, end: str) -> dict:
    cache = INTERIM / f"weather_raw_{state}.json"
    if cache.exists():
        return json.loads(cache.read_text())
    c = WEATHER_CITIES[state]
    q = urllib.parse.urlencode({
        "latitude": c["lat"], "longitude": c["lon"], "start_date": start, "end_date": end,
        "daily": "temperature_2m_max,temperature_2m_min,precipitation_sum", "timezone": c["tz"],
    })
    req = urllib.request.Request("https://archive-api.open-meteo.com/v1/archive?" + q, headers={"User-Agent": "shelfsense-pipeline/1.0"})
    with urllib.request.urlopen(req, timeout=60) as r:
        data = json.loads(r.read())
    cache.write_text(json.dumps(data))
    return data

def build() -> pd.DataFrame:
    start, end = date_range()
    frames = []
    for state in WEATHER_CITIES:
        d = fetch_state(state, start, end)["daily"]
        frames.append(pd.DataFrame({
            "state_id": state, "date": d["time"], "tmax_c": d["temperature_2m_max"],
            "tmin_c": d["temperature_2m_min"], "precip_mm": d["precipitation_sum"],
        }))
    w = pd.concat(frames, ignore_index=True)
    w[["tmax_c", "tmin_c", "precip_mm"]] = w[["tmax_c", "tmin_c", "precip_mm"]].astype(float).round(1)
    w.to_csv(PROCESSED / "weather.csv", index=False)
    return w

if __name__ == "__main__":
    w = build()
    print(w.groupby("state_id").agg(rows=("date", "count"), first=("date", "min"), last=("date", "max"), tmax_mean=("tmax_c", "mean"), nulls=("tmax_c", lambda s: s.isna().sum())))
