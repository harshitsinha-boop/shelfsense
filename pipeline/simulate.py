"""Step 6. Inventory simulation on the 28-day holdout (2016-04-25 .. 2016-05-22) using REAL demand.

Both policies start from the same SIMULATED stock, use the same lead times / MOQs / pack sizes, review every Sunday (4 reviews),
and see only information available at each review. Lost sales are not backordered.
  * ShelfSense : weekly (s,S)-style rule from lib policy.py, using the rolling-origin forecasts from the backtest model.
  * Baseline   : "order last week's sales" (rounded up to pack / MOQ), the rule of thumb many small teams really use.
Sigma for this simulation is leak-free: sd of the MA28-forecast errors over the 56 days BEFORE each review (a conservative proxy;
the live app uses the backtest-residual sigma). Metrics: fill rate, stock-out rate (series-days with unmet demand), average inventory value."""
from __future__ import annotations
import math
import numpy as np, pandas as pd
from common import *


def run(Y: np.ndarray, roll: dict[int, np.ndarray], o_bt: int, sup: dict, z: np.ndarray, cfg: dict) -> dict:
    S = Y.shape[0]
    lt, pack, moq, cost = sup["lead_time"], sup["pack"], sup["moq"], sup["unit_cost"]
    rng = np.random.default_rng(cfg["seed"] + 1)
    m28 = Y[:, o_bt - 27 : o_bt + 1].mean(1)
    mix = cfg["starting_stock_mix"]; p = np.array([m["p"] for m in mix]); p /= p.sum()
    comp = rng.choice(len(mix), size=S, p=p)
    cover = rng.uniform([mix[k]["cover_days"][0] for k in comp], [mix[k]["cover_days"][1] for k in comp])
    start = np.maximum(0, np.round(cover * np.maximum(m28, 0.05))).astype(int)
    demand = Y[:, o_bt + 1 : o_bt + 1 + HORIZON]
    out = {}
    for name in ("shelfsense", "last_week"):
        on_hand = start.astype(float).copy()
        pipe = np.zeros((S, HORIZON + 40))          # pipe[:, t] = units arriving at start of day t (t = 1..28)
        sold = np.zeros(S); lost_days = np.zeros(S); inv_sum = np.zeros(S)
        for t in range(0, HORIZON):                  # t = 0-based day; day number = t+1
            if t % 7 == 0:                           # review at the end of the previous day
                o = o_bt + t
                ip = on_hand + pipe[:, t + 1 :].sum(1)
                if name == "shelfsense":
                    f = roll[o]
                    hist = Y[:, o - 55 : o + 1]
                    ma_err = hist[:, 28:] - np.stack([Y[:, o - 55 + 28 + j - 28 : o - 55 + 28 + j].mean(1) for j in range(28)], axis=1)
                    sigma = np.sqrt(np.maximum((ma_err**2).mean(1), 0.05))
                    cum = np.cumsum(f, axis=1); idx = np.arange(S)
                    H = lt + 7
                    s_up = cum[idx, H - 1] + z * sigma * np.sqrt(H)
                    rop = cum[idx, lt - 1] + z * sigma * np.sqrt(lt)
                    q_raw = np.maximum(0, s_up - ip)
                    need = (ip <= rop + cum[:, 6]) & (q_raw >= 0.5 * pack)
                    qty = np.where(need, np.maximum(moq, np.ceil(q_raw / pack) * pack), 0)
                else:
                    last7 = Y[:, o - 6 : o + 1].sum(1)
                    qty = np.where(last7 > 0, np.maximum(moq, np.ceil(last7 / pack) * pack), 0)
                for i in np.where(qty > 0)[0]:
                    arr = t + int(lt[i])
                    if arr + 1 < pipe.shape[1]:
                        pipe[i, arr + 1] += qty[i]
            day = t + 1
            on_hand = on_hand + pipe[:, day]
            d = demand[:, t]
            s = np.minimum(on_hand, d)
            sold += s; lost_days += (d > on_hand + 1e-9); on_hand = on_hand - s
            inv_sum += on_hand
        out[name] = {"sold": sold, "lost_days": lost_days, "avg_inv_units": inv_sum / HORIZON}
    tot = demand.sum(1)
    res = {}
    for name, r in out.items():
        res[name] = {
            "fill_rate": float(r["sold"].sum() / tot.sum()),
            "stockout_rate": float(r["lost_days"].sum() / (S * HORIZON)),
            "avg_inventory_usd": float((r["avg_inv_units"] * cost).sum()),
            "lost_revenue_usd": float(((tot - r["sold"]) * sup["price"]).sum()),
        }
        res[name]["series"] = r
    res["start_stock"] = start
    return res
