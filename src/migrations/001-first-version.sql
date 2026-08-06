-- One phone call.
CREATE TABLE IF NOT EXISTS calls (
  id    TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  tags  TEXT NOT NULL             -- JSON list
);

-- One thing said in a call. Only caller turns have expected values.
CREATE TABLE IF NOT EXISTS turns (
  id              TEXT PRIMARY KEY,
  call_id         TEXT NOT NULL REFERENCES calls(id),
  position        INTEGER NOT NULL,
  speaker         TEXT NOT NULL CHECK (speaker IN ('agent', 'caller')),
  text            TEXT NOT NULL,
  expected_intent TEXT,
  expected_tool   TEXT,
  expected_args   TEXT,           -- JSON object
  UNIQUE (call_id, position)
);

-- One reviewer's opinion of one caller turn.
CREATE TABLE IF NOT EXISTS labels (
  id               INTEGER PRIMARY KEY,
  turn_id          TEXT NOT NULL REFERENCES turns(id),
  reviewer         TEXT NOT NULL,
  verdict          TEXT NOT NULL CHECK (verdict IN ('agree', 'disagree', 'unsure')),
  corrected_intent TEXT,
  corrected_tool   TEXT,
  note             TEXT NOT NULL DEFAULT '',
  updated_at       TEXT NOT NULL,
  UNIQUE (turn_id, reviewer)
);

-- One agent version played over every call.
CREATE TABLE IF NOT EXISTS runs (
  id            INTEGER PRIMARY KEY,
  agent_version TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  total         INTEGER NOT NULL,
  passed        INTEGER NOT NULL
);

-- What the agent did on one caller turn in one run. The text and expected values
-- are copied here so that editing a call later does not change old results.
CREATE TABLE IF NOT EXISTS results (
  run_id          INTEGER NOT NULL REFERENCES runs(id),
  turn_id         TEXT NOT NULL,
  call_title      TEXT NOT NULL,
  text            TEXT NOT NULL,
  expected_intent TEXT NOT NULL,
  expected_tool   TEXT,
  expected_args   TEXT NOT NULL,
  actual_intent   TEXT NOT NULL,
  actual_tool     TEXT,
  actual_args     TEXT NOT NULL,
  intent_ok       INTEGER NOT NULL,
  tool_ok         INTEGER NOT NULL,
  PRIMARY KEY (run_id, turn_id)
);
