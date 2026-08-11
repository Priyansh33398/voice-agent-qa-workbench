'use strict';

const MAX_ANSWER_BYTES = 200 * 1024;

class AgentError extends Error {}

function formatAgent(row) {
  return {
    id: row.id,
    name: row.name,
    url: row.url,
    headerName: row.header_name,
    hasSecret: Boolean(row.header_value),
    timeoutSeconds: row.timeout_seconds,
    createdAt: row.created_at,
  };
}

function listConnectedAgents(db) {
  return db.prepare('SELECT * FROM agents ORDER BY name').all().map(formatAgent);
}

// Includes the secret, so only the server may use it. Never send it to the browser.
function findAgentRow(db, id) {
  return db.prepare('SELECT * FROM agents WHERE id = ?').get(id) || null;
}

function isNameTaken(db, name, exceptId = 0) {
  return Boolean(db.prepare('SELECT 1 FROM agents WHERE name = ? AND id <> ?').get(name, exceptId));
}

function addAgent(db, agent) {
  const row = db.prepare(`
    INSERT INTO agents (name, url, header_name, header_value, timeout_seconds, created_at)
    VALUES (@name, @url, @headerName, @headerValue, @timeoutSeconds, @createdAt)
    RETURNING *
  `).get({ ...agent, headerValue: agent.headerValue || null, createdAt: new Date().toISOString() });
  return formatAgent(row);
}

function updateAgent(db, id, agent) {
  const old = findAgentRow(db, id);
  const headerValue = agent.headerValue === undefined ? old.header_value : agent.headerValue || null;
  const row = db.prepare(`
    UPDATE agents SET
      name = @name, url = @url, header_name = @headerName, header_value = @headerValue,
      timeout_seconds = @timeoutSeconds
    WHERE id = @id
    RETURNING *
  `).get({ ...agent, headerValue, id });
  return formatAgent(row);
}

function deleteAgent(db, id) {
  return db.prepare('DELETE FROM agents WHERE id = ?').run(id).changes > 0;
}

async function askAgent(row, { callId, sessionId, text, history }, signal) {
  const timeout = AbortSignal.timeout(row.timeout_seconds * 1000);
  try {
    const response = await fetch(row.url, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'Content-Type': 'application/json',
        ...(row.header_value && { [row.header_name]: row.header_value }),
      },
      body: JSON.stringify({ callId, sessionId, text, history, dryRun: true }),
      signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new AgentError(`The agent answered with HTTP status ${response.status}`);
    }
    return parseAnswer(await readBody(response));
  } catch (err) {
    if (err instanceof AgentError) throw err;
    if (signal?.aborted) throw err;
    if (timeout.aborted) throw new AgentError(`No answer within ${row.timeout_seconds} seconds`);
    throw new AgentError(`Could not reach the agent (${err.cause?.code || err.message})`);
  }
}

async function readBody(response) {
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body || []) {
    size += chunk.length;
    if (size > MAX_ANSWER_BYTES) throw new AgentError('The agent\'s answer was too long');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function parseAnswer(body) {
  let answer;
  try {
    answer = JSON.parse(body);
  } catch {
    throw new AgentError('The agent\'s answer was not JSON');
  }
  const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
  if (!isObject(answer)) throw new AgentError('The agent\'s answer must be a JSON object');

  for (const field of ['intent', 'tool']) {
    const value = answer[field] ?? null;
    if (value !== null && (typeof value !== 'string' || value.length > 200)) {
      throw new AgentError(`"${field}" in the agent's answer must be text or null`);
    }
  }
  const args = answer.args ?? {};
  if (!isObject(args)) throw new AgentError('"args" in the agent\'s answer must be an object');
  return { intent: answer.intent || null, tool: answer.tool || null, args };
}

module.exports = {
  AgentError, listConnectedAgents, findAgentRow, isNameTaken, addAgent, updateAgent, deleteAgent, askAgent,
};
