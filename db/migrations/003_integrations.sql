-- Shared automation layer: every message the app sends (or would send) is logged here.
CREATE TABLE IF NOT EXISTS outbox (
  id            SERIAL PRIMARY KEY,
  channel       TEXT NOT NULL,            -- slack | telegram | email | whatsapp
  target_label  TEXT NOT NULL,            -- e.g. '#ops-alerts', 'my inbox' (never a raw address or number)
  subject       TEXT NOT NULL DEFAULT '',
  body          TEXT NOT NULL DEFAULT '',
  payload       TEXT NOT NULL DEFAULT '{}',  -- JSON, no secrets, no attachment bytes
  status        TEXT NOT NULL,            -- mocked | sent | failed
  error         TEXT,
  source        TEXT NOT NULL DEFAULT '', -- which feature / job produced it
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS job_runs (
  id           SERIAL PRIMARY KEY,
  job          TEXT NOT NULL,
  trigger      TEXT NOT NULL,             -- cron | manual
  started_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at  TIMESTAMPTZ,
  status       TEXT NOT NULL DEFAULT 'running',  -- running | ok | failed
  summary      TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS fx_rates (
  day    TEXT NOT NULL,
  base   TEXT NOT NULL,
  quote  TEXT NOT NULL,
  rate   DOUBLE PRECISION NOT NULL,
  source TEXT NOT NULL,
  PRIMARY KEY (day, base, quote)
);
