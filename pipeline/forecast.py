"""Step 2. 28-day-ahead demand forecast per SKU x dark store.

Design (all hyper-parameters fixed a priori, nothing tuned on the holdout):
  * ONE global LightGBM model (Tweedie loss: counts with many zeros), `horizon` is a feature, so no recursive error build-up.
  * Training rows = every Sunday forecast origin x 28 horizons x 750 series. Features only use information known at the origin
    (recent means, same-weekday history, trend) plus *known-in-advance* covariates of the target day (calendar events, SNAP,
    price, weather).
  * Backtest: origin 2016-04-24 (d_1913), score d_1914..d_1941 (28 days) vs two baselines.
  * Live pass: retrain through 2016-05-22 (d_1941), forecast d_1942..d_1969.
  * Intervals: two extra quantile models (10% / 90%) => an 80% interval. Coverage is reported honestly, not calibrated on the holdout.
  * Weather ablation: identical model without the weather columns.
  NOTE: weather features are REALISED weather used as a stand-in for a weather forecast, so the ablation overstates the gain a
  real forecast (which degrades after ~7 days) would give. This is stated on /accuracy and in the README.
"""
from __future__ import annotations
import ctypes, glob, math, os, pickle, sys, time
import numpy as np, pandas as pd

import sklearn  # noqa: E402  (macOS: reuse scikit-learn's bundled libomp so LightGBM loads without Homebrew)
for _p in glob.glob(os.path.join(os.path.dirname(sklearn.__file__), ".dylibs", "libomp*.dylib")):
    try: ctypes.CDLL(_p)
    except OSError: pass
import lightgbm as lgb  # noqa: E402

from common import *  # noqa: E402,F401,F403

EV_CODE = {"": 0, "Sporting": 1, "Cultural": 2, "National": 3, "Religious": 4}
WEATHER_COLS = ["tmax", "tmin", "precip", "tmax_anom"]
FEATS = ["h", "m7", "m14", "m28", "m56", "sd28", "nz28", "mx28", "trend", "sw1", "sw2", "sw3", "sw4", "swm4", "last",
         "price", "price_ratio", "wday", "dom", "month", "ev1", "ev2", "to_ev", "since_ev", "snap",
         "store", "dept", "item"] + WEATHER_COLS
CATS = ["wday", "ev1", "store", "dept", "item"]

PARAMS = dict(objective="tweedie", tweedie_variance_power=1.1, learning_rate=0.06, num_leaves=63, min_data_in_leaf=200,
              feature_fraction=0.8, bagging_fraction=0.8, bagging_freq=1, lambda_l2=1.0, verbose=-1, num_threads=8, seed=SEED)
N_TREES, N_TREES_Q = 350, 200


class State:
    """Static matrices aligned to the 758 calendar days (index 0 = D_START)."""
    def __init__(self, panel: dict, weather: pd.DataFrame):
        cal = panel["cal"]; self.n = len(cal)
        self.Y = panel["Y"]; self.P = panel["P"]; self.S = self.Y.shape[0]
        meta = panel["sales"]
        self.meta = meta
        dates = pd.to_datetime(cal["date"])
        self.dates = dates
        self.wday = dates.dt.dayofweek.to_numpy(); self.dom = dates.dt.day.to_numpy(); self.month = dates.dt.month.to_numpy()
        self.ev1 = cal.event_type_1.fillna("").map(EV_CODE).to_numpy().astype(int)
        self.ev2 = cal.event_type_2.notna().to_numpy().astype(int)
        any_ev = (self.ev1 > 0) | (self.ev2 > 0)
        idx = np.arange(self.n)
        nxt = np.full(self.n, 14); prv = np.full(self.n, 14)
        last = None
        for t in range(self.n - 1, -1, -1):
            if any_ev[t]: last = t
            if last is not None: nxt[t] = min(14, last - t)
        last = None
        for t in range(self.n):
            if any_ev[t]: last = t
            if last is not None: prv[t] = min(14, t - last)
        self.to_ev, self.since_ev = nxt, prv
        st_of = meta.store_id.map({k: v["state_id"] for k, v in STORES.items()}).to_numpy()
        self.state_of = st_of
        self.snap = np.stack([cal[f"snap_{s}"].to_numpy() for s in st_of]).astype(np.float32)           # [S, n]
        w = weather.assign(date=pd.to_datetime(weather["date"]))
        def mat(col):
            m = {s: w[w.state_id == s].set_index("date")[col].reindex(dates).ffill().bfill().to_numpy() for s in WEATHER_CITIES}
            return np.stack([m[s] for s in st_of]).astype(np.float32)
        self.tmax, self.tmin, self.precip = mat("tmax_c"), mat("tmin_c"), mat("precip_mm")
        self.store_code = meta.store_id.map({k: n for n, k in enumerate(STORES)}).to_numpy().astype(np.float32)
        self.dept_code = meta.dept_id.map({k: n for n, k in enumerate(DEPTS)}).to_numpy().astype(np.float32)
        items = list(dict.fromkeys(meta.item_id))
        self.item_code = meta.item_id.map({k: n for n, k in enumerate(items)}).to_numpy().astype(np.float32)


def features(st: State, o: int, horizons=range(1, HORIZON + 1), tmax_shift: float = 0.0) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Feature matrix for origin index o. Returns (X [S*H, F], baseline_naive [S,H], baseline_ma28 [S,H]).
    Row order: horizon-major (all series for h=1, then h=2, ...)."""
    Y, S = st.Y, st.S
    hist = Y[:, : o + 1]
    m7, m14, m28, m56 = (hist[:, -k:].mean(1) for k in (7, 14, 28, 56))
    sd28 = hist[:, -28:].std(1); nz28 = (hist[:, -28:] > 0).mean(1); mx28 = hist[:, -28:].max(1)
    trend = m28 / np.maximum(hist[:, -56:-28].mean(1), 0.05)
    last = hist[:, -1]
    p0 = st.P[:, o - 27 : o + 1].mean(1)
    tmx0 = st.tmax[:, o - 27 : o + 1].mean(1)
    blocks, naive, ma = [], [], []
    for h in horizons:
        t = o + h
        k0 = math.ceil(h / 7)
        sw = [Y[:, t - 7 * (k0 + j)] for j in range(4)]
        swm4 = np.mean(sw, axis=0)
        pt = st.P[:, t]
        tmx = st.tmax[:, t] + tmax_shift
        cols = [np.full(S, h), m7, m14, m28, m56, sd28, nz28, mx28, trend, sw[0], sw[1], sw[2], sw[3], swm4, last,
                pt, pt / np.maximum(p0, 0.01), np.full(S, st.wday[t]), np.full(S, st.dom[t]), np.full(S, st.month[t]),
                np.full(S, st.ev1[t]), np.full(S, st.ev2[t]), np.full(S, st.to_ev[t]), np.full(S, st.since_ev[t]), st.snap[:, t],
                st.store_code, st.dept_code, st.item_code,
                tmx, st.tmin[:, t] + tmax_shift, st.precip[:, t], tmx - tmx0]
        blocks.append(np.column_stack(cols).astype(np.float32))
        naive.append(sw[0]); ma.append(m28)
    return np.vstack(blocks), np.stack(naive, axis=1), np.stack(ma, axis=1)


def training_set(st: State, train_end: int) -> tuple[np.ndarray, np.ndarray]:
    """All Sunday origins whose horizons fall (at least partly) inside [0, train_end]."""
    Xs, ys = [], []
    o = train_end - 7
    while o >= 56:
        hs = [h for h in range(1, HORIZON + 1) if o + h <= train_end]
        X, _, _ = features(st, o, hs)
        y = np.concatenate([st.Y[:, o + h] for h in hs])
        Xs.append(X); ys.append(y)
        o -= 7
    return np.vstack(Xs), np.concatenate(ys)


def fit(X, y, cols: list[str], kind: str = "mean") -> lgb.Booster:
    idx = [FEATS.index(c) for c in cols]
    params = dict(PARAMS)
    n = N_TREES
    if kind in ("q10", "q90"):
        params.update(objective="quantile", alpha=0.1 if kind == "q10" else 0.9); params.pop("tweedie_variance_power"); n = N_TREES_Q
    ds = lgb.Dataset(X[:, idx], y, feature_name=cols, categorical_feature=[c for c in CATS if c in cols], free_raw_data=False)
    return lgb.train(params, ds, num_boost_round=n)


def predict(model: lgb.Booster, X: np.ndarray, cols: list[str], S: int) -> np.ndarray:
    idx = [FEATS.index(c) for c in cols]
    return np.clip(model.predict(X[:, idx]), 0, None).reshape(HORIZON, S).T       # [S, H]


def metrics(y: np.ndarray, f: np.ndarray, train: np.ndarray) -> dict:
    """WAPE / bias / RMSSE (M5-style: scaled by in-sample one-step naive MSE)."""
    wape = np.abs(f - y).sum() / max(y.sum(), 1e-9)
    bias = (f - y).sum() / max(y.sum(), 1e-9)
    scale = np.mean(np.diff(train, axis=1) ** 2, axis=1)
    rmsse_s = np.sqrt(np.mean((y - f) ** 2, axis=1) / np.maximum(scale, 1e-6))
    # 7-day aggregate WAPE (planners buy weekly, so this is the more decision-relevant error)
    yw, fw = y.reshape(y.shape[0], 4, 7).sum(2), f.reshape(f.shape[0], 4, 7).sum(2)
    wape7 = np.abs(fw - yw).sum() / max(yw.sum(), 1e-9)
    return {"wape": float(wape), "bias": float(bias), "rmsse": float(rmsse_s.mean()), "wape7": float(wape7), "rmsse_series": rmsse_s}


def main():
    t0 = time.time()
    panel = pickle.load(open(INTERIM / "panel.pkl", "rb"))
    weather = pd.read_csv(PROCESSED / "weather.csv")
    st = State(panel, weather)
    S, Y = st.S, st.Y
    o_bt, o_live = D_BACK - D_START, D_END - D_START
    assert st.dates.iloc[o_bt].strftime("%Y-%m-%d") == "2016-04-24" and st.dates.iloc[o_live].strftime("%Y-%m-%d") == "2016-05-22"
    full_cols = FEATS
    nowx_cols = [c for c in FEATS if c not in WEATHER_COLS]
    log = lambda m: print(f"[forecast {time.time()-t0:6.0f}s] {m}", flush=True)

    # ---------------- backtest ----------------
    X, y = training_set(st, o_bt)
    log(f"backtest training rows: {len(y):,} x {X.shape[1]} features")
    m_full = fit(X, y, full_cols); log("fit full")
    m_nowx = fit(X, y, nowx_cols); log("fit no-weather")
    m_q10 = fit(X, y, full_cols, "q10"); m_q90 = fit(X, y, full_cols, "q90"); log("fit quantiles")
    del X, y

    bt = {}
    actual = Y[:, o_bt + 1 : o_bt + 1 + HORIZON]
    Xb, naive, ma28 = features(st, o_bt)
    bt["full"] = predict(m_full, Xb, full_cols, S)
    bt["nowx"] = predict(m_nowx, Xb, nowx_cols, S)
    q10 = predict(m_q10, Xb, full_cols, S); q90 = predict(m_q90, Xb, full_cols, S)
    bt["q10"], bt["q90"] = np.minimum(q10, bt["full"]), np.maximum(q90, bt["full"])
    bt["naive"], bt["ma28"], bt["actual"] = naive, ma28, actual
    train_hist = Y[:, : o_bt + 1]
    res = {k: metrics(actual, bt[k], train_hist) for k in ("full", "nowx", "naive", "ma28")}
    cover = float(((actual >= bt["q10"]) & (actual <= bt["q90"])).mean())
    for k, v in res.items():
        log(f"holdout {k:6s} WAPE={v['wape']:.3f} wape7={v['wape7']:.3f} bias={v['bias']:+.3f} RMSSE={v['rmsse']:.3f}")
    log(f"80% interval coverage on holdout: {cover:.3f}")

    # rolling weekly origins for the inventory simulation (model NOT retrained; features use only data known at each origin)
    roll = {}
    for o in (o_bt, o_bt + 7, o_bt + 14, o_bt + 21):
        Xo, _, _ = features(st, o)
        roll[o] = predict(m_full, Xo, full_cols, S)
    log("rolling-origin forecasts done")

    # ---------------- live pass ----------------
    X, y = training_set(st, o_live)
    log(f"live training rows: {len(y):,}")
    l_full = fit(X, y, full_cols); l_q10 = fit(X, y, full_cols, "q10"); l_q90 = fit(X, y, full_cols, "q90"); log("live models fit")
    del X, y
    Xl, _, _ = features(st, o_live)
    live = {"mean": predict(l_full, Xl, full_cols, S)}
    live["q10"] = np.minimum(predict(l_q10, Xl, full_cols, S), live["mean"])
    live["q90"] = np.maximum(predict(l_q90, Xl, full_cols, S), live["mean"])

    # weather effect learned per category: counterfactual +2C on the live horizon, same model
    Xw, _, _ = features(st, o_live, tmax_shift=2.0)
    live_hot = predict(l_full, Xw, full_cols, S)
    eff = {}
    for dept in DEPTS:
        msk = (st.meta.dept_id == dept).to_numpy()
        eff[dept] = float((live_hot[msk].sum() / max(live["mean"][msk].sum(), 1e-9) - 1) / 2)
    log("weather effect per +1C: " + ", ".join(f"{k}={v:+.2%}" for k, v in eff.items()))
    imp = dict(zip(l_full.feature_name(), l_full.feature_importance("gain").round(0)))

    # per-series daily error sigma from the backtest residuals, shrunk toward a volume-based curve (28 points/series is noisy)
    rmse_i = np.sqrt(np.mean((actual - bt["full"]) ** 2, axis=1))
    mu = np.maximum(bt["full"].mean(1), 1e-3)
    b1, b0 = np.polyfit(np.log(mu), np.log(np.maximum(rmse_i, 1e-3)), 1)
    curve = np.exp(b0 + b1 * np.log(np.maximum(live["mean"].mean(1), 1e-3)))
    sigma = np.sqrt(0.5 * rmse_i**2 + 0.5 * curve**2)

    out = {"bt": bt, "res": res, "cover": cover, "roll": roll, "live": live, "weather_effect": eff, "sigma": sigma,
           "sigma_curve": (float(b0), float(b1)), "importance": imp, "o_bt": o_bt, "o_live": o_live}
    pickle.dump(out, open(INTERIM / "forecast.pkl", "wb"))
    log("saved data/interim/forecast.pkl")


if __name__ == "__main__":
    main()
