"""Step 4b. Inventory policy per SKU x dark store + ABC/XYZ classes + planner rules (the recommendations).

Policy formulas (mirrored line-by-line in lib/planning/policy.ts; tests/parity.test.ts checks both agree):
  f[1..28]  daily forecast (units), sigma_d  daily forecast-error sd, LT lead time (days), R = 7 review period
  z         service-level z by ABC class (A 98% -> 2.054, B 95% -> 1.645, C 90% -> 1.282)
  DLT       demand during lead time       = sum f[1..LT]
  SS        safety stock                  = z * sigma_d * sqrt(LT)
  ROP       reorder point                 = DLT + SS
  S         order-up-to level             = sum f[1..LT+R] + z * sigma_d * sqrt(LT+R)
  IP        inventory position            = on_hand + on_order
  cover     days of cover                 = on_hand / mean(f[1..14])
  risk7     P(7-day demand > on_hand + arrivals within 7 days), demand ~ Normal(sum f[1..7], sigma_d*sqrt(7))
  rev_risk  expected unmet units over 7 days (normal loss function) x price
  need      IP <= ROP + sum f[1..R]  and  (S - IP) >= half a pack
  qty       max(MOQ, ceil((S - IP)/pack) * pack)
  overstock max(0, IP - sum f[1..28] - SS) units, valued at unit cost
Money is carried in USD (M5's real currency); the app multiplies by the INR rate at display time."""
from __future__ import annotations
import math
import numpy as np, pandas as pd
from scipy.special import ndtr
from common import *

R_DAYS = 7
SQRT_2PI = math.sqrt(2 * math.pi)


def phi(z): return np.exp(-0.5 * np.square(z)) / SQRT_2PI
def normal_loss(z): return phi(z) - z * (1 - ndtr(z))          # E[(Z - z)+] for Z ~ N(0,1)
def z_of(p: float) -> float:
    from scipy.stats import norm
    return float(norm.ppf(p))


def abc_xyz(Y: np.ndarray, P: np.ndarray, o_live: int, cfg: dict) -> pd.DataFrame:
    """ABC by revenue share over the 2-year window; XYZ by CV of weekly units over the last 26 weeks."""
    rev = (Y * P[:, : Y.shape[1]]).sum(1)
    order = np.argsort(-rev); share = np.cumsum(rev[order]) / rev.sum()
    abc = np.empty(len(rev), dtype="<U1")
    c1, c2 = cfg["abc_cut"]
    abc[order] = np.where(share <= c1, "A", np.where(share <= c2, "B", "C"))
    wk = Y[:, o_live + 1 - 26 * 7 : o_live + 1].reshape(len(rev), 26, 7).sum(2)
    cv = wk.std(1) / np.maximum(wk.mean(1), 1e-6)
    x1, x2 = cfg["xyz_cut"]
    xyz = np.where(cv < x1, "X", np.where(cv < x2, "Y", "Z"))
    size = {"A": "Big", "B": "Mid", "C": "Small"}; var = {"X": "steady", "Y": "variable", "Z": "spiky"}
    label = [f"{size[a]} & {var[x]}" for a, x in zip(abc, xyz)]
    return pd.DataFrame({"abc": abc, "xyz": xyz, "class_label": label, "weekly_cv": cv.round(3), "revenue_2y_usd": rev.round(0)})


def compute(f: np.ndarray, sigma: np.ndarray, lt: np.ndarray, z: np.ndarray, on_hand, on_order, eta, price, cost, pack, moq) -> pd.DataFrame:
    S = len(f); idx = np.arange(S)
    cum = np.cumsum(f, axis=1)                                  # cum[:, t-1] = sum f[1..t]
    dlt = cum[idx, lt - 1]
    ss = z * sigma * np.sqrt(lt)
    rop = dlt + ss
    H = lt + R_DAYS
    s_up = cum[idx, H - 1] + z * sigma * np.sqrt(H)
    ip = on_hand + on_order
    mu_r = cum[:, R_DAYS - 1]
    mean14 = f[:, :14].mean(1)
    cover = on_hand / np.maximum(mean14, 0.01)
    mu7, sd7 = cum[:, 6], np.maximum(sigma * math.sqrt(7), 1e-6)
    arr7 = np.where((on_order > 0) & (eta <= 7), on_order, 0)
    zz = (on_hand + arr7 - mu7) / sd7
    risk7 = 1 - ndtr(zz)
    short7 = sd7 * normal_loss(zz)
    day = np.arange(1, HORIZON + 1)[None, :]
    proj = on_hand[:, None] + np.where((on_order[:, None] > 0) & (eta[:, None] <= day), on_order[:, None], 0) - cum
    gone = proj <= 0
    stockout_day = np.where(gone.any(1), gone.argmax(1) + 1, 0)  # 0 = none within 28 days
    q_raw = np.maximum(0, s_up - ip)
    need = (ip <= rop + mu_r) & (q_raw >= 0.5 * pack)
    qty = np.where(need, np.maximum(moq, np.ceil(q_raw / pack) * pack), 0).astype(int)
    # latest sensible order day: when IP crosses ROP, or (if a stock-out is coming) one day before an order could still arrive
    cross = (ip[:, None] - np.concatenate([np.zeros((S, 1)), cum], axis=1)) <= rop[:, None]   # t = 0..28
    t_rop = np.where(cross.any(1), cross.argmax(1), HORIZON)
    latest = np.where(stockout_day > 0, np.maximum(0, stockout_day - lt - 1), HORIZON)
    order_by_day = np.where(need, np.minimum(t_rop, latest), -1).astype(int)
    late_days = np.where(need & (stockout_day > 0), np.maximum(0, lt - stockout_day + 1), 0)
    over_units = np.maximum(0, ip - cum[:, 27] - ss)
    return pd.DataFrame({
        "mean_daily_fc": f.mean(1), "sigma_d": sigma, "z": z, "dlt": dlt, "safety_stock": ss, "rop": rop, "order_up_to": s_up,
        "on_hand": on_hand, "on_order": on_order, "on_order_eta_days": eta, "inv_position": ip, "cover_days": cover,
        "stockout_risk_7d": risk7, "short_units_7d": short7, "revenue_at_risk_7d_usd": short7 * price, "stockout_day": stockout_day,
        "needs_order": need, "order_qty_raw": q_raw, "order_qty": qty, "order_cost_usd": qty * cost, "order_by_day": order_by_day,
        "late_days": late_days, "overstock_units": over_units, "overstock_usd": over_units * cost,
    })


def pick_drivers(i: int, row: pd.Series, ctx: dict) -> list[dict]:
    """Top 3 plain-English drivers for series i, ranked by an impact score in 'percent of 7-day demand'-like units."""
    c: list[dict] = []
    lt, cover = int(row.lead_time_days), float(row.cover_days)
    if cover < lt + 4:
        c.append({"key": "cover", "impact": 100 * max(0.1, (lt + 4 - cover) / (lt + 4)) + 30,
                  "text": f"Only {cover:.1f} days of stock on hand against a {lt}-day supplier lead time"})
    f = ctx["f"][i]
    nxt, prev = f[:14].sum(), ctx["Y"][i, ctx["o"] - 13 : ctx["o"] + 1].sum()
    if prev > 0 and abs(nxt / prev - 1) >= 0.08:
        d = nxt / prev - 1
        c.append({"key": "trend", "impact": abs(d) * 100, "text": f"Demand for the next 14 days is forecast {d:+.0%} vs the last 14 days"})
    dept = row.dept_id
    for ev in ctx["events"]:           # events inside lead time + review window
        if ev["day"] <= lt + R_DAYS:
            up = ctx["uplift"].get((dept, ev["type"]))
            if up is not None and abs(up) >= 1:
                c.append({"key": "event", "impact": abs(up) + 5, "text": f"{ev['name']} falls on {ev['date']} (day {ev['day']}); {ev['type'].lower()} days moved this category about {up:+.0f}% in past years (median, noisy)"})
                break
    eff = ctx["weather_effect"].get(dept, 0.0)
    anom = float(ctx["tmax_h"][i] - ctx["tmax_0"][i])
    if abs(eff * anom) >= 0.004 and abs(anom) >= 1.5:
        c.append({"key": "weather", "impact": abs(eff * anom) * 100 + 3, "text": f"Max temperature averages {ctx['tmax_h'][i]:.0f}°C over the next 14 days ({anom:+.0f}°C vs the last 4 weeks); the model gives {eff*anom:+.1%} demand"})
    pr = ctx["P"][i, ctx["o"] + 1 : ctx["o"] + 15]
    p0 = ctx["P"][i, ctx["o"]]
    if p0 > 0 and abs(pr.min() / p0 - 1) >= 0.1:
        j = int(np.argmin(pr)) + 1
        c.append({"key": "price", "impact": abs(pr.min() / p0 - 1) * 40, "text": f"Shelf price drops {1 - pr.min()/p0:.0%} on day {j}, which usually lifts units"})
    if row.xyz == "Z":
        c.append({"key": "spiky", "impact": 8, "text": "Demand is spiky (many quiet days, then bursts), so a bigger safety buffer is needed"})
    if row.overstock_units > 0 and row.cover_days > 45:
        c.append({"key": "overstock", "impact": 60, "text": f"{row.cover_days:.0f} days of cover, {row.overstock_units:.0f} units more than 4 weeks of forecast demand plus safety stock"})
    if row.stockout_day and row.stockout_day <= HORIZON:
        c.append({"key": "stockout", "impact": 90, "text": f"Forecast says this runs out on day {int(row.stockout_day)} with no new order"})
    c.sort(key=lambda d: -d["impact"])
    out = c[:3]
    while len(out) < 3:
        out.append({"key": "base", "impact": 1, "text": f"Steady {row.class_label.lower()} item: {row.mean_daily_fc:.1f} units a day forecast"})
    return out


def confidence(row: pd.Series, width: float) -> str:
    if row.xyz == "Z" or width > 1.4: return "low"
    if row.xyz == "X" and width <= 0.7: return "high"
    return "medium"
