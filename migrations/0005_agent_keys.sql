-- Agent API keys for the MCP connector. Hashes only; plaintext is never stored.
CREATE TABLE IF NOT EXISTS agent_keys (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  player_id TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  key_prefix TEXT NOT NULL,
  label TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER,
  revoked_at INTEGER,
  rate_window_start INTEGER,
  rate_count INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS agent_keys_account ON agent_keys (account_id);
CREATE INDEX IF NOT EXISTS agent_keys_hash ON agent_keys (key_hash);

-- Every MCP tool call and batched game action, keyed to the player.
CREATE TABLE IF NOT EXISTS agent_action_log (
  id TEXT PRIMARY KEY,
  key_id TEXT NOT NULL,
  player_id TEXT NOT NULL,
  tool TEXT NOT NULL,
  action TEXT NOT NULL,
  ok INTEGER NOT NULL,
  error TEXT,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS agent_action_log_player
  ON agent_action_log (player_id, created_at);
