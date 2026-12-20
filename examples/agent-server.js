'use strict';

const http = require('node:http');
const { getAgent, startCall } = require('../src/agents');

const PORT = Number(process.env.PORT || 4200);
const VERSION = process.env.AGENT_VERSION || '1.1.0';
const KEY = process.env.AGENT_KEY || '';

// Replace this with your own agent. `history` holds everything said earlier in the
// call, and `text` is what the caller just said. Return what your agent would do,
// but do not really do it: no orders should be cancelled during a test.
function decide({ text, history }) {
  const answer = startCall(getAgent(VERSION));
  for (const line of history) {
    if (line.speaker === 'caller') answer(line.text);
  }
  return answer(text); // { intent, tool, args }
}

const server = http.createServer(async (req, res) => {
  const reply = (status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  try {
    if (req.method !== 'POST') return reply(405, { error: 'Use POST' });
    if (KEY && req.headers.authorization !== `Bearer ${KEY}`) return reply(401, { error: 'Wrong key' });
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    return reply(200, decide(JSON.parse(Buffer.concat(chunks).toString('utf8'))));
  } catch (err) {
    return reply(400, { error: err.message });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Example agent ${VERSION}: http://localhost:${server.address().port}`);
});
