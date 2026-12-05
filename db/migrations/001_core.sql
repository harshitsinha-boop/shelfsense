-- Core tables shared by every app built from this template.
CREATE TABLE IF NOT EXISTS llm_cache (
  key         TEXT PRIMARY KEY,           -- sha256(model + prompt + schema)
  model       TEXT NOT NULL,
  response    TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS eval_results (
  id          SERIAL PRIMARY KEY,
  suite       TEXT NOT NULL,
  metric      TEXT NOT NULL,
  label       TEXT NOT NULL,              -- plain-English name shown in the UI
  value       DOUBLE PRECISION NOT NULL,
  unit        TEXT NOT NULL DEFAULT '',   -- '%', 'x', 'ms', ''
  target      DOUBLE PRECISION,
  passed      BOOLEAN NOT NULL DEFAULT TRUE,
  headline    BOOLEAN NOT NULL DEFAULT FALSE,  -- shown on the home hero
  detail      TEXT NOT NULL DEFAULT '',
  run_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS app_events (
  id          SERIAL PRIMARY KEY,
  kind        TEXT NOT NULL,              -- 'ai_call', 'ai_cache_hit', 'demo_load', ...
  payload     TEXT NOT NULL DEFAULT '{}',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
