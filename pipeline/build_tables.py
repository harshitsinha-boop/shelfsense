"""Step 7. Assemble every table in data/processed/*.csv (loaded into Postgres by `npm run db:load`).
Reads data/interim/panel.pkl + forecast.pkl (steps 1-2). Money columns are USD; the app converts at display time."""
from __future__ import annotations
import json, pickle, re
import numpy as np, pandas as pd

import forecast as F               # loads libomp shim; gives State
from common import *
import supply as SUP, policy as POL, optimiser as OPT, simulate as SIM, events as EV

BOOL = lambda s: s.map({True: "true", False: "false"})


def pretty_event(n: str) -> str:
    return re.sub(r"(?<=[a-z])(?=[A-Z])", " ", n)


def main():
    panel = pickle.load(open(INTERIM / "panel.pkl", "rb"))
    fc = pickle.load(open(INTERIM / "forecast.pkl", "rb"))
    weather = pd.read_csv(PROCESSED / "weather.csv")
    st = F.State(panel, weather)
    Y, P, S = st.Y, st.P, st.S
    meta = panel["sales"].reset_index(drop=True)
    skus = panel["skus"]
    cal = panel["cal"]
    o_bt, o_live = fc["o_bt"], fc["o_live"]
    dates = cal["date"].tolist()
    as_of = dates[o_live]
    live = fc["live"]; bt = fc["bt"]
    present = [d for d in DEPTS if d in set(meta.dept_id)]
    sid = meta.item_id.to_numpy(); store_lbl = meta.store_id.map({k: v["store_id"] for k, v in STORES.items()}).to_numpy()

    # ---------- supply, classes, policy ----------
    sup = SUP.build_supply(panel, Y, P, o_live, live["mean"])
    cfg = sup["cfg"]
    cls = POL.abc_xyz(Y, P, o_live, cfg)
    z = cls.abc.map({k: POL.z_of(v) for k, v in cfg["service_level_by_class"].items()}).to_numpy(float)
    pol = POL.compute(live["mean"], fc["sigma"], sup["lead_time"], z, sup["on_hand"], sup["on_order"], sup["eta"], sup["price"], sup["unit_cost"], sup["pack"], sup["moq"])
    pol.insert(0, "store_id", store_lbl); pol.insert(0, "sku_id", sid)
    pol = pd.concat([pol, cls], axis=1)
    pol["dept_id"] = meta.dept_id.to_numpy()
    pol["lead_time_days"] = sup["lead_time"]; pol["pack"] = sup["pack"]; pol["moq"] = sup["moq"]
    pol["cost_usd"] = sup["unit_cost"]; pol["price_usd"] = sup["price"]; pol["supplier_id"] = sup["supplier_id"]
    caps = dict(zip(sup["suppliers"].supplier_id, sup["suppliers"].truck_capacity_units.astype(float)))

    # ---------- planner rules -> recommendations ----------
    up = pd.read_csv(PROCESSED / "event_uplift.csv")
    uplift = {(r.dept_id, r.event_type): r.uplift_pct for r in up.itertuples()}
    wk_eff = {d: v for d, v in fc["weather_effect"].items() if d in present}
    events = []
    for t in range(1, HORIZON + 1):
        r = cal.iloc[o_live + t]
        for col_n, col_t in (("event_name_1", "event_type_1"), ("event_name_2", "event_type_2")):
            if isinstance(r[col_n], str):
                events.append({"name": pretty_event(r[col_n]), "type": r[col_t], "date": r["date"], "day": t})
    ctx = {"f": live["mean"], "Y": Y, "P": P, "o": o_live, "events": events, "uplift": uplift, "weather_effect": wk_eff,
           "tmax_h": st.tmax[:, o_live + 1 : o_live + 15].mean(1), "tmax_0": st.tmax[:, o_live - 27 : o_live + 1].mean(1)}
    items = OPT.make_items(pol, live["mean"])
    prot_full = OPT.protected(items, items.order_qty.to_numpy())
    prot_by_series = dict(zip(items.series, prot_full))
    key = {(a, b): i for i, (a, b) in enumerate(zip(sid, store_lbl))}
    width = (live["q90"][:, :14].sum(1) - live["q10"][:, :14].sum(1)) / np.maximum(live["mean"][:, :14].sum(1), 0.5)
    over_cut = float(np.percentile(pol.overstock_usd[pol.overstock_usd > 0], 90)) if (pol.overstock_usd > 0).any() else 1e9
    day_date = lambda d: dates[o_live + int(d)]
    recs = []
    used_transfer = {}
    for i in range(S):
        row = pol.iloc[i]
        base = {"sku_id": row.sku_id, "store_id": row.store_id}
        drivers = None
        def mk(action, qty, impact, kind, **extra):
            nonlocal drivers
            if drivers is None:
                drivers = POL.pick_drivers(i, row, ctx)
            facts = {"cover_days": round(float(row.cover_days), 1), "lead_time_days": int(row.lead_time_days), "on_hand": int(row.on_hand), "on_order": int(row.on_order),
                     "forecast_7d_units": round(float(live["mean"][i, :7].sum()), 1), "forecast_28d_units": round(float(live["mean"][i].sum()), 1),
                     "stockout_risk_7d": round(float(row.stockout_risk_7d), 3), "revenue_at_risk_7d_usd": round(float(row.revenue_at_risk_7d_usd), 2),
                     "class": row.class_label, "safety_stock": round(float(row.safety_stock), 1), "reorder_point": round(float(row.rop), 1),
                     "order_up_to": round(float(row.order_up_to), 1), "price_usd": round(float(row.price_usd), 2), "unit_cost_usd": round(float(row.cost_usd), 2)}
            facts.update(extra.pop("facts", {}))
            recs.append({**base, "action_type": action, "qty": int(qty), "impact_usd": round(float(impact), 2), "impact_kind": kind,
                         "confidence": POL.confidence(row, float(width[i])), "drivers_json": json.dumps(drivers), "facts_json": json.dumps(facts), **extra})
        lt = int(row.lead_time_days)
        can_late = bool(row.stockout_day > 0 and row.stockout_day <= lt)
        transferred = False
        if row.needs_order:
            # transfer from the dark store with the most spare stock of the same SKU
            if can_late:
                best, spare = None, 0.0
                for other in STORES.values():
                    j = key.get((row.sku_id, other["store_id"]))
                    if j is None or j == i: continue
                    sp = min(pol.overstock_units[j] * 0.6, pol.on_hand[j] * 0.5)
                    if sp > spare: best, spare = j, sp
                short = max(0.0, float(live["mean"][i, :lt].sum()) - float(row.on_hand))
                tq = int(min(np.floor(spare), np.ceil(short)))
                if best is not None and tq >= 6:
                    mk("TRANSFER", tq, float(row.price_usd) * tq, "revenue protected", from_store_id=pol.store_id[best],
                       order_by_date=as_of, expected_stockout_date=day_date(row.stockout_day) if row.stockout_day else None, arrival_date=day_date(1),
                       facts={"transfer_from_cover_days": round(float(pol.cover_days[best]), 1), "transfer_days": 1})
                    transferred = True
            mk("ORDER", row.order_qty, prot_by_series.get(i, 0.0), "revenue protected",
               order_by_date=day_date(row.order_by_day) if row.order_by_day >= 0 else as_of, arrival_date=day_date(int(row.order_by_day) + lt) if row.order_by_day + lt <= HORIZON else None,
               expected_stockout_date=day_date(row.stockout_day) if row.stockout_day else None,
               facts={"late_days": int(row.late_days), "order_cost_usd": round(float(row.order_cost_usd), 2), "pack": int(row.pack), "moq": int(row.moq), "supplier": row.supplier_id})
        if can_late and not transferred:
            if row.stockout_risk_7d >= 0.5:
                mk("PAUSE_PROMO", max(1, round(float(row.short_units_7d))), row.revenue_at_risk_7d_usd, "revenue protected",
                   expected_stockout_date=day_date(row.stockout_day), order_by_date=None, arrival_date=day_date(lt))
        if row.overstock_usd >= over_cut and row.cover_days >= 45:
            mk("MARKDOWN", round(float(row.overstock_units)), row.overstock_usd, "capital freed", order_by_date=None)
    rec = pd.DataFrame(recs)
    rec = rec.sort_values("impact_usd", ascending=False).reset_index(drop=True)
    rec.insert(0, "rec_id", [f"R{n+1:03d}-{a[:3]}-{s}-{k}" for n, (a, s, k) in enumerate(zip(rec.action_type, rec.store_id, rec.sku_id))])
    rec["rank"] = np.arange(1, len(rec) + 1)
    print("[tables] recommendations:", rec.action_type.value_counts().to_dict())

    # ---------- optimiser reference ----------
    fx = float(cfg["fx_usd_inr"])
    total_need = float(items.order_qty.mul(items.cost_usd).sum())
    levels_inr = [round(total_need * fx * f / 50000) * 50000 for f in (0.15, 0.30, 0.50, 0.75, 1.0)]
    levels_inr = sorted(set(max(50000, v) for v in levels_inr))
    po_lines, po_sum, curve = [], [], []
    ref = {}
    for b_inr in levels_inr:
        b = b_inr / fx
        r = OPT.solve(items, b, caps); g = OPT.greedy(items, b, caps); ref[b_inr] = r
        po_sum.append({"budget_inr": b_inr, "budget_usd": round(b, 2), "status": r["status"], "revenue_protected_usd": round(r["revenue_protected"], 2), "objective_usd": round(r["objective"], 2), "greedy_objective_usd": round(g["objective"], 2), "spend_usd": round(r["spend"], 2),
                       "floor_breaches": r["floor_breaches"], "greedy_revenue_usd": round(g["revenue_protected"], 2), "n_lines": int((r["qty"] > 0).sum()), "total_need_usd": round(total_need, 2)})
        for i in np.where(r["qty"] > 0)[0]:
            po_lines.append({"budget_inr": b_inr, "sku_id": items.sku_id[i], "store_id": items.store_id[i], "supplier_id": items.supplier_id[i], "qty": int(r["qty"][i]), "cost_usd": round(float(r["qty"][i] * items.cost_usd[i]), 2)})
        print(f"[tables] PuLP budget ₹{b_inr:,.0f}: {r['status']} protected ${r['revenue_protected']:,.0f} greedy ${g['revenue_protected']:,.0f} breaches={r['floor_breaches']}")
    for f_ in np.linspace(0.05, 1.1, 22):
        b = total_need * f_
        r = OPT.solve(items, b, caps, time_limit=60); g = OPT.greedy(items, b, caps)
        curve.append({"budget_usd": round(b, 2), "budget_inr": round(b * fx), "revenue_protected_usd": round(r["revenue_protected"], 2), "spend_usd": round(r["spend"], 2), "greedy_revenue_usd": round(g["revenue_protected"], 2), "floor_breaches": r["floor_breaches"]})

    # ---------- simulation on the holdout ----------
    sim = SIM.run(Y, fc["roll"], o_bt, sup, z, cfg)

    # ---------- backtest metrics ----------
    actual = bt["actual"]; train_hist = Y[:, : o_bt + 1]
    rows = []
    def add(suite, scope, key, model, metric, value): rows.append({"suite": suite, "scope": scope, "scope_key": key, "model": model, "metric": metric, "value": round(float(value), 5)})
    MODELS = {"lightgbm": "full", "lightgbm_no_weather": "nowx", "seasonal_naive": "naive", "ma28": "ma28"}
    scopes = [("overall", "all", np.ones(S, bool))]
    scopes += [("category", DEPT_LABEL[d], (meta.dept_id == d).to_numpy()) for d in present]
    scopes += [("store", v["store_id"], (meta.store_id == k).to_numpy()) for k, v in STORES.items()]
    scopes += [("class", c, (cls.abc == c).to_numpy()) for c in ("A", "B", "C")]
    for scope, k, msk in scopes:
        for mname, key_ in MODELS.items():
            m = F.metrics(actual[msk], bt[key_][msk], train_hist[msk])
            for metric in ("wape", "wape7", "bias", "rmsse"): add("forecast", scope, k, mname, metric, m[metric])
        # coverage of the band exactly as stored (lo80/hi80 are rounded to 3 dp in forecasts.csv, which is what the app shows and the eval re-checks)
        add("forecast", scope, k, "lightgbm", "coverage80", ((actual[msk] >= bt["q10"][msk].round(3)) & (actual[msk] <= bt["q90"][msk].round(3))).mean())
    for pname, r in ((n, sim[n]) for n in ("shelfsense", "last_week")):
        add("inventory", "overall", "all", pname, "fill_rate", r["fill_rate"]); add("inventory", "overall", "all", pname, "stockout_rate", r["stockout_rate"])
        add("inventory", "overall", "all", pname, "avg_inventory_usd", r["avg_inventory_usd"]); add("inventory", "overall", "all", pname, "lost_revenue_usd", r["lost_revenue_usd"])
        for c in ("A", "B", "C"):
            msk = (cls.abc == c).to_numpy(); d = actual[msk].sum()
            add("inventory", "class", c, pname, "fill_rate", r["series"]["sold"][msk].sum() / d)
    for r in po_sum:
        add("optimiser", "budget_inr", str(r["budget_inr"]), "pulp", "revenue_protected_usd", r["revenue_protected_usd"])
        add("optimiser", "budget_inr", str(r["budget_inr"]), "greedy", "revenue_protected_usd", r["greedy_revenue_usd"])
    bm = pd.DataFrame(rows)

    # ---------- write tables ----------
    pd.DataFrame([{"store_id": v["store_id"], "m5_store_id": k, "name": v["name"], "state_id": v["state_id"], "weather_city": v["weather_city"]} for k, v in STORES.items()]).to_csv(PROCESSED / "stores.csv", index=False)
    sk = skus.rename(columns={"item_id": "sku_id"})[["sku_id", "name", "category", "dept_id", "cat_id", "units_2y"]]
    sk = sk[sk.dept_id.isin(present)]
    sk.to_csv(PROCESSED / "skus.csv", index=False)
    sup["suppliers"].to_csv(PROCESSED / "suppliers.csv", index=False)

    # daily_sales: 750 x 730
    n_days = Y.shape[1]
    ds = pd.DataFrame({"sku_id": np.repeat(sid, n_days), "store_id": np.repeat(store_lbl, n_days), "date": np.tile(dates[:n_days], S),
                       "units": Y.reshape(-1).astype(int), "price_usd": P[:, :n_days].reshape(-1).round(2)})
    ds.to_csv(PROCESSED / "daily_sales.csv", index=False)
    cd = cal[["date", "event_name_1", "event_type_1", "event_name_2", "event_type_2", "snap_CA", "snap_TX", "snap_WI"]].copy()
    cd.columns = ["date", "event_name_1", "event_type_1", "event_name_2", "event_type_2", "snap_ca", "snap_tx", "snap_wi"]
    cd.to_csv(PROCESSED / "calendar_days.csv", index=False)

    def fc_rows(kind, o, mean, lo, hi, actual_=None, naive=None, ma=None, nowx=None):
        n = HORIZON
        d = {"sku_id": np.repeat(sid, n), "store_id": np.repeat(store_lbl, n), "date": np.tile(dates[o + 1 : o + 1 + n], S), "kind": kind,
             "forecast": mean.reshape(-1).round(3), "lo80": lo.reshape(-1).round(3), "hi80": hi.reshape(-1).round(3)}
        d["actual"] = actual_.reshape(-1).astype(int) if actual_ is not None else np.nan
        d["forecast_naive"] = naive.reshape(-1).round(3) if naive is not None else np.nan
        d["forecast_ma28"] = ma.reshape(-1).round(3) if ma is not None else np.nan
        d["forecast_no_weather"] = nowx.reshape(-1).round(3) if nowx is not None else np.nan
        return pd.DataFrame(d)
    fct = pd.concat([fc_rows("backtest", o_bt, bt["full"], bt["q10"], bt["q90"], actual, bt["naive"], bt["ma28"], bt["nowx"]),
                     fc_rows("live", o_live, live["mean"], live["q10"], live["q90"])], ignore_index=True)
    fct.to_csv(PROCESSED / "forecasts.csv", index=False)

    inv = pd.DataFrame({"sku_id": sid, "store_id": store_lbl, "as_of_date": as_of, "on_hand": sup["on_hand"], "on_order": sup["on_order"], "on_order_eta_days": sup["eta"],
                        "lead_time_days": sup["lead_time"], "pack_size": sup["pack"], "moq": sup["moq"], "unit_cost_usd": sup["unit_cost"].round(4), "price_usd": sup["price"].round(2), "supplier_id": sup["supplier_id"]})
    inv.to_csv(PROCESSED / "inventory_position.csv", index=False)

    keep = ["sku_id", "store_id", "abc", "xyz", "class_label", "weekly_cv", "z", "sigma_d", "mean_daily_fc", "dlt", "safety_stock", "rop", "order_up_to", "inv_position", "cover_days",
            "stockout_risk_7d", "short_units_7d", "revenue_at_risk_7d_usd", "stockout_day", "needs_order", "order_qty_raw", "order_qty", "order_cost_usd", "order_by_day", "late_days", "overstock_units", "overstock_usd"]
    pp = pol[keep].copy(); pp["needs_order"] = BOOL(pp.needs_order)
    for c in pp.columns:
        if pp[c].dtype == float: pp[c] = pp[c].round(4)
    pp.to_csv(PROCESSED / "policy.csv", index=False)
    rec.to_csv(PROCESSED / "recommendations.csv", index=False)
    pd.DataFrame(po_lines).to_csv(PROCESSED / "po_reference.csv", index=False)
    pd.DataFrame(po_sum).to_csv(PROCESSED / "po_summary.csv", index=False)
    pd.DataFrame(curve).to_csv(PROCESSED / "po_curve.csv", index=False)
    bm.to_csv(PROCESSED / "backtest_metrics.csv", index=False)
    pd.DataFrame([{"dept_id": d, "category": DEPT_LABEL[d], "pct_per_degc": round(v * 100, 3)} for d, v in wk_eff.items()]).to_csv(PROCESSED / "weather_effect.csv", index=False)
    meta_rows = {"as_of_date": as_of, "backtest_origin": dates[o_bt], "holdout_start": dates[o_bt + 1], "holdout_end": dates[o_bt + HORIZON], "horizon_days": HORIZON, "fx_usd_inr": fx,
                 "total_need_usd": round(total_need, 2), "n_series": S, "n_skus": len(sk), "sigma_curve": json.dumps(fc["sigma_curve"]), "feature_importance": json.dumps(fc["importance"]),
                 "data_window": f"{dates[0]} to {dates[n_days-1]}", "future_calendar_end": dates[-1]}
    pd.DataFrame([{"key": k, "value": str(v)} for k, v in meta_rows.items()]).to_csv(PROCESSED / "meta.csv", index=False)

    print(f"[tables] as-of {as_of}; flagged ORDER lines: {int(pol.needs_order.sum())}; total weekly PO need ${total_need:,.0f} (₹{total_need*fx:,.0f}); budget levels ₹{levels_inr}")
    for n in ("shelfsense", "last_week"):
        s_ = sim[n]; print(f"[tables] sim {n}: fill={s_['fill_rate']:.3f} stockout-rate={s_['stockout_rate']:.3f} avg-inv=${s_['avg_inventory_usd']:,.0f} lost=${s_['lost_revenue_usd']:,.0f}")


if __name__ == "__main__":
    main()
