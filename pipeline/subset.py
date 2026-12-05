"""Step 1. Subset M5 to 3 stores x top-250 SKUs (FOODS + HOUSEHOLD) x last ~2 years, and relabel as a D2C catalogue.
Sales, prices, events and SNAP flags stay REAL; names/categories are synthetic labels. Output: data/interim/panel.pkl"""
from __future__ import annotations
import pickle
import numpy as np, pandas as pd
from common import *

def build() -> dict:
    cal = pd.read_csv(raw_path("calendar.csv"))
    cal["i"] = cal["d"].str[2:].astype(int)
    cal = cal[(cal.i >= D_START) & (cal.i <= D_FUT_END)].reset_index(drop=True)

    day_cols = [f"d_{i}" for i in range(D_START, D_END + 1)]
    usecols = ["item_id", "dept_id", "cat_id", "store_id"] + day_cols
    sales = pd.read_csv(raw_path("sales_train_evaluation.csv"), usecols=usecols)
    sales = sales[sales.store_id.isin(STORES) & sales.dept_id.isin(DEPTS)].copy()
    print(f"[subset] {len(sales)} series in the 3 stores / 5 departments")

    prices = pd.read_csv(raw_path("sell_prices.csv"))
    prices = prices[prices.store_id.isin(STORES)]
    wk_last = cal.loc[cal.i == D_END, "wm_yr_wk"].iloc[0]
    has_price_now = prices[prices.wm_yr_wk == wk_last].groupby("item_id").store_id.nunique()
    ok_items = set(has_price_now[has_price_now == len(STORES)].index)

    vol = sales.assign(units=sales[day_cols].sum(axis=1)).groupby("item_id").agg(units=("units", "sum"), n=("store_id", "nunique"), dept=("dept_id", "first"), cat=("cat_id", "first"))
    vol = vol[(vol.n == len(STORES)) & vol.index.isin(ok_items)].sort_values("units", ascending=False)
    items = list(vol.index[:N_SKUS])
    print(f"[subset] top {len(items)} items by units; first: {items[:3]}; units share of eligible: {vol.units.iloc[:N_SKUS].sum()/vol.units.sum():.1%}")

    sales = sales[sales.item_id.isin(items)].copy()
    sales["item_order"] = sales.item_id.map({k: n for n, k in enumerate(items)})
    sales["store_order"] = sales.store_id.map({k: n for n, k in enumerate(STORES)})
    sales = sales.sort_values(["item_order", "store_order"]).reset_index(drop=True)
    Y = sales[day_cols].to_numpy(dtype=np.float32)               # [750, 730]

    # daily price matrix for D_START..D_FUT_END
    wk_of_day = cal.wm_yr_wk.to_numpy()
    P = np.full((len(sales), len(cal)), np.nan, dtype=np.float32)
    pr = prices[prices.item_id.isin(items)].set_index(["store_id", "item_id", "wm_yr_wk"]).sell_price
    for r, (store, item) in enumerate(zip(sales.store_id, sales.item_id)):
        s = pr.loc[store, item]
        P[r] = s.reindex(wk_of_day).to_numpy()
    P = pd.DataFrame(P.T).ffill().bfill().T.to_numpy(dtype=np.float32)
    assert not np.isnan(P).any()

    # synthetic catalogue names
    used, names = set(), {}
    for item in items:
        dept = vol.loc[item, "dept"]
        k = h("name", item)
        for bump in range(400):
            line = LINES[dept][(k + bump) % 6]
            var = VARIANTS[(k // 7 + bump // 6) % len(VARIANTS)]
            size = SIZES[(k // 71 + bump // 60) % len(SIZES)]
            name = f"{line} – {var} ({size})"
            if name not in used:
                break
        used.add(name); names[item] = name
    for item, nm in NAME_OVERRIDES.items():
        if item in names:
            names[item] = nm
    skus = pd.DataFrame({"item_id": items, "dept_id": [vol.loc[i, "dept"] for i in items], "cat_id": [vol.loc[i, "cat"] for i in items]})
    skus["name"] = skus.item_id.map(names)
    skus["category"] = skus.dept_id.map(DEPT_LABEL)
    skus["units_2y"] = [int(vol.loc[i, "units"]) for i in items]

    out = {"sales": sales[["item_id", "dept_id", "cat_id", "store_id"]], "Y": Y, "P": P, "cal": cal, "skus": skus, "items": items}
    with open(INTERIM / "panel.pkl", "wb") as f:
        pickle.dump(out, f)
    print(f"[subset] panel Y{Y.shape} P{P.shape}  zero-share={(Y==0).mean():.1%}  mean units/day/series={Y.mean():.2f}")
    return out

if __name__ == "__main__":
    with raw_readonly():
        build()
