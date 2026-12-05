"""Step 4a. Simulated supply side (documented in config/supply.json, seeded). Real: sales/prices. Simulated: everything below."""
from __future__ import annotations
import math
import numpy as np, pandas as pd
from common import *

def cfg() -> dict:
    return load_json(CONFIG / "supply.json")

def build_supply(panel: dict, Y: np.ndarray, P: np.ndarray, o_live: int, fc_mean: np.ndarray) -> dict:
    c = cfg()
    meta = panel["sales"].reset_index(drop=True)
    S = len(meta)
    rng = np.random.default_rng(c["seed"])
    m28 = Y[:, o_live - 27 : o_live + 1].mean(1)
    price_now = P[:, o_live].astype(float)

    # suppliers
    sup_by_dept: dict[str, list[dict]] = {}
    for s in c["suppliers"]:
        for d in s["depts"]:
            sup_by_dept.setdefault(d, []).append(s)
    sup_of, lt_of = [], []
    for i in range(S):
        item, dept = meta.item_id[i], meta.dept_id[i]
        cands = sup_by_dept[dept]
        k = h("supplier", item) % 1000 / 1000
        pick = cands[0] if len(cands) == 1 else cands[0] if k < cands[0].get("share", 1 / len(cands)) else cands[1]
        jit = c["lead_time_jitter_days"][h("lt", item) % len(c["lead_time_jitter_days"])]
        sup_of.append(pick["id"]); lt_of.append(max(2, pick["lead_time_days"] + jit))
    # per-item cost ratio (same cost across stores), selling price differs by store
    item_ratio = {it: c["unit_cost_ratio_range"][0] + (h("cost", it) % 1000) / 1000 * (c["unit_cost_ratio_range"][1] - c["unit_cost_ratio_range"][0]) for it in set(meta.item_id)}
    avg_price = pd.Series(price_now).groupby(meta.item_id).mean()
    cost = np.array([item_ratio[it] * avg_price[it] for it in meta.item_id])
    # pack / MOQ from volume
    pack = np.zeros(S, int); moq = np.zeros(S, int)
    for i in range(S):
        for r in c["pack_rules"]:
            if m28[i] >= r["min_daily_units"]:
                pack[i] = r["pack"]; moq[i] = r["pack"] * r["moq_packs"]; break

    # starting stock mixture
    mix = c["starting_stock_mix"]; p = np.array([m["p"] for m in mix]); p /= p.sum()
    comp = rng.choice(len(mix), size=S, p=p)
    lo = np.array([mix[k]["cover_days"][0] for k in comp]); hi = np.array([mix[k]["cover_days"][1] for k in comp])
    cover = rng.uniform(lo, hi)
    has_po = rng.random(S) < c["open_po_probability"]
    po_days = rng.uniform(3, 10, S)
    eta = np.array([int(rng.integers(1, max(2, lt_of[i]) + 1)) for i in range(S)])
    for ov in c["demo_overrides"]:
        j = meta.index[(meta.item_id == ov["sku_id"]) & (meta.store_id == ov["m5_store"])]
        if len(j):
            j = j[0]; cover[j] = ov["cover_days"]; has_po[j] = ov["open_po"]
            if ov.get("supplier_id"):
                sup_of[j] = ov["supplier_id"]
                lt_of[j] = [s for s in c["suppliers"] if s["id"] == ov["supplier_id"]][0]["lead_time_days"]
    base = np.maximum(m28, 0.05)
    on_hand = np.maximum(0, np.round(cover * base)).astype(int)
    on_order = np.where(has_po, np.ceil(po_days * base / pack) * pack, 0).astype(int)
    eta = np.where(has_po, eta, 0)

    # suppliers table: weekly truck capacity (units) = multiple x weekly forecast demand of its SKUs
    wk = pd.Series(fc_mean[:, :7].sum(1)).groupby(np.array(sup_of)).sum()
    sup_rows = [{"supplier_id": s["id"], "name": s["name"], "lead_time_days": s["lead_time_days"],
                 "truck_capacity_units": int(round(wk.get(s["id"], 0) * c["truck_capacity_weekly_demand_multiple"] / pack.mean() * pack.mean()))} for s in c["suppliers"] if s["id"] in set(sup_of)]
    return {"supplier_id": np.array(sup_of), "lead_time": np.array(lt_of, int), "unit_cost": cost, "price": price_now, "pack": pack, "moq": moq,
            "on_hand": on_hand, "on_order": on_order, "eta": eta.astype(int), "suppliers": pd.DataFrame(sup_rows), "cfg": c, "m28": m28}
