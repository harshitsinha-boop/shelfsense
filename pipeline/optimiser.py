"""Step 5. Cash-constrained purchase plan: the PuLP (HiGHS) REFERENCE solution. The browser solves the same model with
javascript-lp-solver (lib/planning/optimiser.ts); tests/optimiser.test.ts checks it lands within 1% of the numbers saved here.

Model (money in USD; the app converts the INR slider with the same rate).  For each SKU x store that the policy says to reorder:
  H      = LT + R                      cover horizon (days)
  mu_H   = sum f[1..H]                 sd_H = sigma_d * sqrt(H)
  g(x)   = E[min(Demand_H, x)] = mu_H - sd_H * L((x - mu_H)/sd_H)      expected sales if we hold x units over the horizon
  tiers  x0 = IP,  x1 = clip(mu_H, IP, S),  x2 = S    (S = order-up-to level)
  slope1 = price * (g(x1)-g(x0))/(x1-x0)   revenue protected per unit that covers expected demand
  slope2 = price * (g(x2)-g(x1))/(x2-x1)   ... per unit that only adds safety stock (always <= slope1: concave)
Decision variables: k integer packs, y binary (MOQ switch), u1,u2 units credited to tier 1 / 2, sl floor slack (A class).
  max  sum slope1*u1 + slope2*u2 - 3*price*sl
  s.t. u1 + u2 <= pack*k           u1 <= U1, u2 <= U2        (units beyond S earn nothing)
       moq_packs*y <= k <= Kmax*y                              (MOQ: order nothing or at least the MOQ)
       sum cost*pack*k <= Budget                               (working capital)
       sum_{i in supplier} pack*k <= truck capacity            (supplier truck, units)
       u1 + sl >= 1.0 * U1  for A-class SKUs                   (service-level floor, soft: slack is penalised, so the model is always feasible)
"""
from __future__ import annotations
import math
import numpy as np, pandas as pd
import pulp
from scipy.special import ndtr
from policy import normal_loss, R_DAYS

FLOOR = 1.0
PENALTY_X = 3.0


def make_items(pol: pd.DataFrame, f: np.ndarray) -> pd.DataFrame:
    """pol: policy rows (index = series) incl. needs_order, order_qty, pack, moq, cost, price, ...; f: [S,28] forecast."""
    it = pol[pol.needs_order].copy()
    idx = it.index.to_numpy()
    cum = np.cumsum(f, axis=1)
    H = (it.lead_time_days.to_numpy() + R_DAYS).astype(int)
    mu = cum[idx, H - 1]; sd = np.maximum(it.sigma_d.to_numpy() * np.sqrt(H), 1e-6)
    ip = it.inv_position.to_numpy(float); S = it.order_up_to.to_numpy(float)
    x0 = np.minimum(ip, S); x1 = np.clip(mu, x0, S); x2 = S
    g = lambda x: mu - sd * normal_loss((x - mu) / sd)
    u1 = x1 - x0; u2 = x2 - x1
    price = it.price_usd.to_numpy(float)
    it["u1"] = u1; it["u2"] = u2
    it["slope1"] = np.where(u1 > 1e-9, price * (g(x1) - g(x0)) / np.maximum(u1, 1e-9), 0.0)
    it["slope2"] = np.where(u2 > 1e-9, price * (g(x2) - g(x1)) / np.maximum(u2, 1e-9), 0.0)
    it["kmax"] = (it.order_qty.to_numpy() // it.pack.to_numpy()).astype(int)
    it["moq_packs"] = (it.moq.to_numpy() // it.pack.to_numpy()).astype(int)
    it["series"] = idx
    return it.reset_index(drop=True)


def protected(it: pd.DataFrame, q: np.ndarray) -> np.ndarray:
    """Revenue protected by ordering q units of each item (tier model, no penalty)."""
    q = np.asarray(q, float)
    a = np.minimum(q, it.u1.to_numpy()); b = np.minimum(np.maximum(q - it.u1.to_numpy(), 0), it.u2.to_numpy())
    return it.slope1.to_numpy() * a + it.slope2.to_numpy() * b


def objective(it: pd.DataFrame, q: np.ndarray) -> float:
    """The model's objective for a given plan: revenue protected minus the A-class floor penalty (what PuLP maximises)."""
    q = np.asarray(q, float)
    a = np.minimum(q, it.u1.to_numpy())
    slack = np.where((it.abc.to_numpy() == "A") & (it.u1.to_numpy() > 1e-9), it.u1.to_numpy() - a, 0.0)
    return float(protected(it, q).sum() - (PENALTY_X * it.price_usd.to_numpy() * slack).sum())


def solve(it: pd.DataFrame, budget: float, caps: dict[str, float], time_limit: int = 120) -> dict:
    m = pulp.LpProblem("po", pulp.LpMaximize)
    n = len(it)
    k = [pulp.LpVariable(f"k{i}", 0, int(it.kmax[i]), cat="Integer") for i in range(n)]
    y = [pulp.LpVariable(f"y{i}", cat="Binary") for i in range(n)]
    u1 = [pulp.LpVariable(f"a{i}", 0, float(it.u1[i])) for i in range(n)]
    u2 = [pulp.LpVariable(f"b{i}", 0, float(it.u2[i])) for i in range(n)]
    sl = [pulp.LpVariable(f"s{i}", 0, float(it.u1[i])) if it.abc[i] == "A" else None for i in range(n)]
    obj = pulp.lpSum(float(it.slope1[i]) * u1[i] + float(it.slope2[i]) * u2[i] for i in range(n))
    obj -= pulp.lpSum(PENALTY_X * float(it.price_usd[i]) * sl[i] for i in range(n) if sl[i] is not None)
    m += obj
    for i in range(n):
        m += u1[i] + u2[i] <= float(it.pack[i]) * k[i]
        m += k[i] <= int(it.kmax[i]) * y[i]
        m += k[i] >= int(it.moq_packs[i]) * y[i]
        if sl[i] is not None:
            m += u1[i] + sl[i] >= FLOOR * float(it.u1[i])
    m += pulp.lpSum(float(it.cost_usd[i]) * float(it.pack[i]) * k[i] for i in range(n)) <= budget
    for sup, cap in caps.items():
        rows = [i for i in range(n) if it.supplier_id[i] == sup]
        if rows:
            m += pulp.lpSum(float(it.pack[i]) * k[i] for i in rows) <= cap
    status = m.solve(pulp.HiGHS(msg=False, timeLimit=time_limit, gapRel=1e-4))
    qty = np.array([round(k[i].value() or 0) * int(it.pack[i]) for i in range(n)])
    slack = np.array([(sl[i].value() or 0) if sl[i] is not None else 0 for i in range(n)])
    spend = float((qty * it.cost_usd.to_numpy()).sum())
    return {"status": pulp.LpStatus[status], "qty": qty, "revenue_protected": float(protected(it, qty).sum()), "spend": spend,
            "objective": objective(it, qty), "floor_breaches": int((slack > 0.5).sum()),
            "supplier_units": {s: float(qty[(it.supplier_id == s).to_numpy()].sum()) for s in caps}}


def greedy(it: pd.DataFrame, budget: float, caps: dict[str, float]) -> dict:
    """Baseline a planner would use: biggest 7-day revenue at risk first, order the full policy quantity while budget and trucks allow."""
    order = np.argsort(-it.revenue_at_risk_7d_usd.to_numpy())
    left = budget; used = {s: 0.0 for s in caps}; qty = np.zeros(len(it), int)
    for i in order:
        q = int(it.order_qty[i]); c = q * float(it.cost_usd[i])
        if c <= left and used[it.supplier_id[i]] + q <= caps[it.supplier_id[i]]:
            qty[i] = q; left -= c; used[it.supplier_id[i]] += q
    return {"qty": qty, "revenue_protected": float(protected(it, qty).sum()), "objective": objective(it, qty), "spend": float((qty * it.cost_usd.to_numpy()).sum())}
