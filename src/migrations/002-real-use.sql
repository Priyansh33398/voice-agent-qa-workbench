
-- Turn ids are never reused, so an old run never gets matched to a new line.
ALTER TABLE calls ADD COLUMN next_turn INTEGER NOT NULL DEFAULT 1;
UPDATE calls SET next_turn = 1 + (SELECT COUNT(*) FROM turns WHERE turns.call_id = calls.id);

-- An agent that the app reaches over the web.
CREATE TABLE agents (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  name            TEXT NOT NULL UNIQUE COLLATE NOCASE,
  url             TEXT NOT NULL,
  header_name     TEXT,           -- for example Authorization
  header_value    TEXT,           -- a secret: the API never sends this back
  timeout_seconds INTEGER NOT NULL,
  created_at      TEXT NOT NULL
);

ALTER TABLE runs ADD COLUMN agent_id INTEGER REFERENCES agents(id) ON DELETE SET NULL;
ALTER TABLE runs ADD COLUMN agent_name TEXT NOT NULL DEFAULT 'Rule-based agent';
ALTER TABLE runs ADD COLUMN started_by TEXT;
ALTER TABLE runs ADD COLUMN status TEXT NOT NULL DEFAULT 'done'
  CHECK (status IN ('running', 'done', 'failed', 'cancelled'));
ALTER TABLE runs ADD COLUMN completed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE runs ADD COLUMN errored INTEGER NOT NULL DEFAULT 0;
ALTER TABLE runs ADD COLUMN error TEXT;
UPDATE runs SET completed = total;

-- SQLite cannot relax a column, so this table is copied into a new one. An intent
-- can now be empty, and a turn can have an error instead of an answer.
CREATE TABLE new_results (
  run_id          INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  turn_id         TEXT NOT NULL,
  call_title      TEXT NOT NULL,
  text            TEXT NOT NULL,
  expected_intent TEXT,
  expected_tool   TEXT,
  expected_args   TEXT NOT NULL,
  actual_intent   TEXT,
  actual_tool     TEXT,
  actual_args     TEXT,
  intent_ok       INTEGER NOT NULL,
  tool_ok         INTEGER NOT NULL,
  error           TEXT,
  duration_ms     INTEGER,
  PRIMARY KEY (run_id, turn_id)
);
INSERT INTO new_results (
  run_id, turn_id, call_title, text, expected_intent, expected_tool, expected_args,
  actual_intent, actual_tool, actual_args, intent_ok, tool_ok
)
SELECT
  run_id, turn_id, call_title, text, expected_intent, expected_tool, expected_args,
  actual_intent, actual_tool, actual_args, intent_ok, tool_ok
FROM results ORDER BY rowid;
DROP TABLE results;
ALTER TABLE new_results RENAME TO results;

CREATE TABLE users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  is_admin      INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL
);

-- Only a hash of the cookie is stored, so a copied database cannot be used to sign in.
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);
