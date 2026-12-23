CREATE TABLE IF NOT EXISTS save_alliance_mail (
  id TEXT PRIMARY KEY,
  to_alliance_id TEXT NOT NULL,
  from_alliance_id TEXT NOT NULL,
  from_player_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  doc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS save_alliance_mail_to
  ON save_alliance_mail (to_alliance_id, created_at);

CREATE INDEX IF NOT EXISTS save_alliance_mail_from
  ON save_alliance_mail (from_alliance_id, created_at);
