"""Step 3. Event uplift learned from REAL M5 history, projected onto Indian festival dates (labelled as a projection).

uplift(dept, event_type) = median over event days of  total_units(event day) / baseline,
baseline = mean total_units on the same weekday within +-28 days that carry NO event. Days with zero sales (stores closed,
e.g. Christmas) are skipped. Median, not mean, so one odd instance cannot dominate.
Then the `holidays` library (offline) gives Indian festival dates; each is mapped to the closest M5 event TYPE:
  Diwali / Holi / Dussehra / Eid*  -> Religious     (closest retail analogue: Christmas / Easter / Ramadan)
  Republic Day / Independence Day  -> National      (July 4th / Memorial Day analogues)
  Raksha Bandhan-type gifting days -> Cultural      (Mother's / Father's Day analogues)
This is a PROJECTION using uplift learned from US retail events, not an Indian sales model."""
from __future__ import annotations
import pickle
import numpy as np, pandas as pd, holidays
from common import *

FESTIVALS = {  # name in the `holidays` library -> (slug, M5 type)
    "Republic Day": ("republic-day", "National"), "Independence Day": ("independence-day", "National"),
    "Holi": ("holi", "Religious"), "Diwali": ("diwali", "Religious"), "Dussehra": ("dussehra", "Religious"),
    "Eid al-Fitr": ("eid-al-fitr", "Religious"), "Eid al-Adha": ("eid-al-adha", "Religious"),
}

def uplift_table(panel: dict) -> pd.DataFrame:
    cal = pd.read_csv(raw_path("calendar.csv")); cal["i"] = cal.d.str[2:].astype(int)
    cal = cal[cal.i <= D_END].reset_index(drop=True)
    day_cols = [f"d_{i}" for i in range(1, D_END + 1)]
    sales = pd.read_csv(raw_path("sales_train_evaluation.csv"), usecols=["item_id", "dept_id", "store_id"] + day_cols)
    sales = sales[sales.item_id.isin(panel["items"]) & sales.store_id.isin(STORES)]
    tot = sales.groupby("dept_id")[day_cols].sum()
    any_ev = (cal.event_type_1.notna() | cal.event_type_2.notna()).to_numpy()
    wd = pd.to_datetime(cal.date).dt.day_of_week.to_numpy()
    rows = []
    for dept in [d for d in DEPTS if d in tot.index]:
        y = tot.loc[dept].to_numpy(dtype=float)
        inst: dict[str, list[float]] = {}
        for t in np.where(any_ev)[0]:
            if y[t] <= 0 or t < 28 or t > len(y) - 29:
                continue
            win = np.arange(t - 28, t + 29)
            base_idx = [j for j in win if j != t and wd[j] == wd[t] and not any_ev[j] and y[j] > 0]
            if len(base_idx) < 3:
                continue
            ratio = y[t] / y[base_idx].mean()
            for col in ("event_type_1", "event_type_2"):
                typ = cal.at[t, col]
                if isinstance(typ, str):
                    inst.setdefault(typ, []).append(ratio)
        for typ, rs in inst.items():
            rs = np.array(rs)
            rows.append({"dept_id": dept, "category": DEPT_LABEL[dept], "event_type": typ, "uplift_pct": round(float(np.median(rs) - 1) * 100, 1),
                         "p25_pct": round(float(np.percentile(rs, 25) - 1) * 100, 1), "p75_pct": round(float(np.percentile(rs, 75) - 1) * 100, 1), "n_events": len(rs)})
    return pd.DataFrame(rows).sort_values(["dept_id", "event_type"])

def festival_table() -> pd.DataFrame:
    rows = []
    for yr in (2026, 2027):
        for d, n in sorted(holidays.India(years=[yr], language="en_US").items()):
            for part in n.split("; "):
                if part in FESTIVALS:
                    slug, typ = FESTIVALS[part]
                    rows.append({"festival_id": f"{slug}-{yr}", "name": part, "date": d.isoformat(), "m5_type": typ})
    return pd.DataFrame(rows)

if __name__ == "__main__":
    panel = pickle.load(open(INTERIM / "panel.pkl", "rb"))
    up = uplift_table(panel); up.to_csv(PROCESSED / "event_uplift.csv", index=False)
    fe = festival_table(); fe.to_csv(PROCESSED / "festivals.csv", index=False)
    print(up.to_string(index=False)); print(fe.to_string(index=False))
