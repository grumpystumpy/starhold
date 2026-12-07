CREATE TABLE IF NOT EXISTS push_subscriptions (
  endpoint TEXT PRIMARY KEY,
  player_id TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_success_at INTEGER,
  failure_count INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS push_subscriptions_player
  ON push_subscriptions (player_id);

-- Alert text lives here so a retried tick can see the dedupe key.
-- Not part of the universe document.
CREATE TABLE IF NOT EXISTS push_alert_outbox (
  dedupe_key TEXT PRIMARY KEY,
  player_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  ttl_sec INTEGER NOT NULL,
  urgency TEXT NOT NULL,
  topic TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS push_alert_outbox_player
  ON push_alert_outbox (player_id, created_at);

-- One tickle per device per alert. A capped run can finish the rest later.
CREATE TABLE IF NOT EXISTS push_alert_tickle (
  dedupe_key TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (dedupe_key, endpoint)
);
