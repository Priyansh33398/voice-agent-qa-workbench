import { getAgents, addAgent, updateAgent, deleteAgent, testAgent } from './api.js';
import { el, field, table, action, button, deleteButton, handle, openPage, showMessage } from './dom.js';
import { isAdmin } from './session.js';

const EXAMPLE_REQUEST = `{
  "callId": "call-001",
  "sessionId": "run-5-call-001",
  "text": "Hi, where is my order 48213?",
  "history": [
    { "speaker": "agent", "text": "How can I help?" }
  ],
  "dryRun": true
}`;

const EXAMPLE_ANSWER = `{
  "intent": "order_status",
  "tool": "lookup_order",
  "args": { "orderId": "48213" }
}`;

export async function agentsPage(agentId) {
  const agents = await getAgents();
  const editing = agents.find((agent) => String(agent.id) === agentId);
  return el('section', {},
    el('h2', {}, 'Agents'),
    agents.length
      ? table(['Name', 'Address', 'Key', 'Waits up to', ''], agents.map(agentRow))
      : el('p', {}, 'No agents connected yet.'),
    isAdmin() ? agentForm(editing) : el('p', { className: 'muted' }, 'Only an admin can add or change agents.'),
    instructions());
}

function agentRow(agent) {
  const test = button('Test', async () => {
    const { ok, answer, error } = await testAgent(agent.id);
    if (!ok) throw new Error(`${agent.name}: ${error}`);
    showMessage(`${agent.name} works. It answered: ${action(answer).textContent}`);
  }, 'plain');
  const remove = deleteButton('Delete', async () => {
    await deleteAgent(agent.id);
    openPage('#agents', `${agent.name} deleted. Its runs are still there.`);
  });
  return [
    agent.name,
    el('code', {}, agent.url),
    agent.hasSecret ? `Saved, in ${agent.headerName}` : 'None',
    `${agent.timeoutSeconds} s`,
    isAdmin() ? el('div', { className: 'links' }, test, el('a', { href: `#agents/${agent.id}` }, 'Edit'), remove) : '',
  ];
}

function agentForm(agent) {
  const name = el('input', { required: true, maxLength: 60, value: agent?.name || '', placeholder: 'Support bot' });
  const url = el('input', {
    required: true, type: 'url', value: agent?.url || '', placeholder: 'https://example.com/agent',
  });
  const timeout = el('input', { type: 'number', min: 1, max: 120, required: true, value: agent?.timeoutSeconds || 30 });
  const headerName = el('input', { value: agent?.headerName || 'Authorization', maxLength: 60 });
  const headerValue = el('input', {
    type: 'password', autocomplete: 'off', placeholder: agent?.hasSecret ? 'Leave empty to keep it' : 'Bearer ...',
  });
  const removeKey = el('input', { type: 'checkbox' });

  const save = handle(async () => {
    const details = {
      name: name.value,
      url: url.value,
      timeoutSeconds: Number(timeout.value),
      headerName: headerName.value,
      // Not sending a key keeps the saved one. An empty one removes it.
      ...(headerValue.value && { headerValue: headerValue.value }),
      ...(removeKey.checked && { headerValue: '' }),
    };
    const saved = agent ? await updateAgent(agent.id, details) : await addAgent(details);
    openPage('#agents', `${saved.name} saved. Use Test to check the connection.`);
  });

  return el('form', { onsubmit: save },
    el('h3', {}, agent ? `Edit ${agent.name}` : 'Connect an agent'),
    el('div', { className: 'toolbar' },
      field('Name', name),
      field('Address', url),
      field('Seconds to wait for an answer', timeout)),
    el('div', { className: 'toolbar' },
      field('Header for the key', headerName),
      field('Key, if your agent needs one', headerValue),
      agent?.hasSecret && el('label', { className: 'check' }, removeKey, ' Remove the saved key')),
    el('div', { className: 'toolbar' },
      el('button', { type: 'submit', className: 'primary' }, agent ? 'Save' : 'Connect'),
      agent && el('a', { href: '#agents' }, 'Cancel')));
}

function instructions() {
  return el('div', {},
    el('h3', {}, 'What your agent has to do'),
    el('p', {}, 'The app sends each caller line to the address with POST, like this:'),
    el('pre', {}, EXAMPLE_REQUEST),
    el('p', {}, 'Your agent answers with what it would do. Use null when there is no tool:'),
    el('pre', {}, EXAMPLE_ANSWER),
    el('p', {}, '"dryRun" asks your agent not to really do it, so no order is cancelled during a test. '
      + 'Your agent has to check this itself.'));
}
