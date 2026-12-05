-- ShelfSense domain tables. Loaded from data/processed/<table>.csv by `npm run db:load`.
-- Money columns are USD (M5's real currency); the app multiplies by the INR rate at display time.
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS stores (
  store_id TEXT PRIMARY KEY,            -- DS1..DS3 (relabelled M5 stores)
  m5_store_id TEXT NOT NULL,            -- original id, shown on hover
  name TEXT NOT NULL, state_id TEXT NOT NULL, weather_city TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS skus (
  sku_id TEXT PRIMARY KEY,              -- original M5 item_id (names are synthetic)
  name TEXT NOT NULL, category TEXT NOT NULL, dept_id TEXT NOT NULL, cat_id TEXT NOT NULL, units_2y INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS suppliers (
  supplier_id TEXT PRIMARY KEY, name TEXT NOT NULL, lead_time_days INTEGER NOT NULL,
  truck_capacity_units INTEGER NOT NULL);   -- weekly truck capacity, SIMULATED

CREATE TABLE IF NOT EXISTS daily_sales (
  sku_id TEXT NOT NULL, store_id TEXT NOT NULL, date DATE NOT NULL,
  units INTEGER NOT NULL, price_usd DOUBLE PRECISION NOT NULL,
  PRIMARY KEY (sku_id, store_id, date));          -- REAL M5 sales + prices

CREATE TABLE IF NOT EXISTS calendar_days (
  date DATE PRIMARY KEY, event_name_1 TEXT, event_type_1 TEXT, event_name_2 TEXT, event_type_2 TEXT,
  snap_ca INTEGER, snap_tx INTEGER, snap_wi INTEGER);

CREATE TABLE IF NOT EXISTS weather (
  state_id TEXT NOT NULL, date DATE NOT NULL, tmax_c DOUBLE PRECISION, tmin_c DOUBLE PRECISION, precip_mm DOUBLE PRECISION,
  PRIMARY KEY (state_id, date));                  -- Open-Meteo, state-level proxy city

CREATE TABLE IF NOT EXISTS forecasts (
  sku_id TEXT NOT NULL, store_id TEXT NOT NULL, date DATE NOT NULL, kind TEXT NOT NULL,   -- 'backtest' | 'live'
  forecast DOUBLE PRECISION NOT NULL, lo80 DOUBLE PRECISION NOT NULL, hi80 DOUBLE PRECISION NOT NULL,
  actual DOUBLE PRECISION, forecast_naive DOUBLE PRECISION, forecast_ma28 DOUBLE PRECISION, forecast_no_weather DOUBLE PRECISION,
  PRIMARY KEY (sku_id, store_id, date, kind));

CREATE TABLE IF NOT EXISTS inventory_position (    -- SIMULATED stock + supply terms (config/supply.json, seeded)
  sku_id TEXT NOT NULL, store_id TEXT NOT NULL, as_of_date DATE NOT NULL,
  on_hand INTEGER NOT NULL, on_order INTEGER NOT NULL, on_order_eta_days INTEGER NOT NULL,
  lead_time_days INTEGER NOT NULL, pack_size INTEGER NOT NULL, moq INTEGER NOT NULL,
  unit_cost_usd DOUBLE PRECISION NOT NULL, price_usd DOUBLE PRECISION NOT NULL, supplier_id TEXT NOT NULL,
  PRIMARY KEY (sku_id, store_id));

CREATE TABLE IF NOT EXISTS policy (
  sku_id TEXT NOT NULL, store_id TEXT NOT NULL, abc TEXT NOT NULL, xyz TEXT NOT NULL, class_label TEXT NOT NULL,
  weekly_cv DOUBLE PRECISION, z DOUBLE PRECISION, sigma_d DOUBLE PRECISION, mean_daily_fc DOUBLE PRECISION,
  dlt DOUBLE PRECISION, safety_stock DOUBLE PRECISION, rop DOUBLE PRECISION, order_up_to DOUBLE PRECISION,
  inv_position DOUBLE PRECISION, cover_days DOUBLE PRECISION, stockout_risk_7d DOUBLE PRECISION, short_units_7d DOUBLE PRECISION,
  revenue_at_risk_7d_usd DOUBLE PRECISION, stockout_day INTEGER, needs_order BOOLEAN, order_qty_raw DOUBLE PRECISION,
  order_qty INTEGER, order_cost_usd DOUBLE PRECISION, order_by_day INTEGER, late_days INTEGER,
  overstock_units DOUBLE PRECISION, overstock_usd DOUBLE PRECISION,
  PRIMARY KEY (sku_id, store_id));

CREATE TABLE IF NOT EXISTS recommendations (
  rec_id TEXT PRIMARY KEY, sku_id TEXT NOT NULL, store_id TEXT NOT NULL, action_type TEXT NOT NULL,  -- ORDER | TRANSFER | PAUSE_PROMO | MARKDOWN
  qty INTEGER NOT NULL, impact_usd DOUBLE PRECISION NOT NULL, impact_kind TEXT NOT NULL, confidence TEXT NOT NULL,
  drivers_json TEXT NOT NULL, facts_json TEXT NOT NULL, from_store_id TEXT,
  order_by_date DATE, expected_stockout_date DATE, arrival_date DATE, rank INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS rec_rank ON recommendations(rank);

CREATE TABLE IF NOT EXISTS po_reference (          -- PuLP/HiGHS optimum at 5 budget levels (the test oracle for the browser LP)
  budget_inr BIGINT NOT NULL, sku_id TEXT NOT NULL, store_id TEXT NOT NULL, supplier_id TEXT NOT NULL, qty INTEGER NOT NULL, cost_usd DOUBLE PRECISION NOT NULL);
CREATE TABLE IF NOT EXISTS po_summary (
  budget_inr BIGINT PRIMARY KEY, budget_usd DOUBLE PRECISION, status TEXT, revenue_protected_usd DOUBLE PRECISION, objective_usd DOUBLE PRECISION, greedy_objective_usd DOUBLE PRECISION, spend_usd DOUBLE PRECISION,
  floor_breaches INTEGER, greedy_revenue_usd DOUBLE PRECISION, n_lines INTEGER, total_need_usd DOUBLE PRECISION);
CREATE TABLE IF NOT EXISTS po_curve (
  budget_usd DOUBLE PRECISION, budget_inr BIGINT, revenue_protected_usd DOUBLE PRECISION, spend_usd DOUBLE PRECISION,
  greedy_revenue_usd DOUBLE PRECISION, floor_breaches INTEGER);

CREATE TABLE IF NOT EXISTS backtest_metrics (
  suite TEXT NOT NULL, scope TEXT NOT NULL, scope_key TEXT NOT NULL, model TEXT NOT NULL, metric TEXT NOT NULL, value DOUBLE PRECISION NOT NULL);

CREATE TABLE IF NOT EXISTS weather_effect (dept_id TEXT PRIMARY KEY, category TEXT NOT NULL, pct_per_degc DOUBLE PRECISION NOT NULL);
CREATE TABLE IF NOT EXISTS event_uplift (
  dept_id TEXT NOT NULL, category TEXT NOT NULL, event_type TEXT NOT NULL, uplift_pct DOUBLE PRECISION, p25_pct DOUBLE PRECISION, p75_pct DOUBLE PRECISION,
  n_events INTEGER, PRIMARY KEY (dept_id, event_type));
CREATE TABLE IF NOT EXISTS festivals (festival_id TEXT PRIMARY KEY, name TEXT NOT NULL, date DATE NOT NULL, m5_type TEXT NOT NULL);
