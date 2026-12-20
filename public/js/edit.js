import { getCatalog, getCall, addCall, updateCall } from './api.js';
import { el, field, select, suggestions, suggest, button, handle, openPage } from './dom.js';

const NEW_CALL = { title: '', tags: [], turns: [{ speaker: 'agent', text: '' }, { speaker: 'caller', text: '' }] };

export async function editPage(callId) {
  const [catalog, call] = await Promise.all([getCatalog(), callId ? getCall(callId) : NEW_CALL]);

  const title = el('input', { value: call.title, required: true, maxLength: 200 });
  const tags = el('input', { value: call.tags.join(', '), placeholder: 'orders, refunds' });
  const lines = el('div', {}, call.turns.map(lineForm));
  const addLine = () => {
    const last = lines.lastElementChild?.querySelector('select').value;
    const line = lineForm({ speaker: last === 'caller' ? 'agent' : 'caller', text: '' });
    lines.append(line);
    line.querySelector('textarea').focus();
  };

  const save = handle(async () => {
    const details = {
      title: title.value,
      tags: tags.value.split(',').map((tag) => tag.trim()).filter(Boolean),
      turns: [...lines.children].map((line, index) => line.readLine(index + 1)),
    };
    const saved = callId ? await updateCall(callId, details) : await addCall(details);
    const removed = saved.removedLabels
      ? ` ${saved.removedLabels} old label(s) were removed, because their line changed.` : '';
    openPage(`#review/${encodeURIComponent(saved.id)}`, `Call saved.${removed}`);
  });

  return el('form', { onsubmit: save },
    el('h2', {}, callId ? 'Edit call' : 'Add a call'),
    el('p', { className: 'muted' }, 'Write down the conversation. For each caller line, say what a good agent should do.'),
    suggestions('intent-names', catalog.intents),
    suggestions('tool-names', catalog.tools),
    el('div', { className: 'toolbar' }, field('Title', title), field('Tags, with commas', tags)),
    lines,
    el('div', { className: 'toolbar' },
      button('Add a line', addLine),
      el('button', { type: 'submit', className: 'primary' }, 'Save call'),
      el('a', { href: callId ? `#review/${encodeURIComponent(callId)}` : '#review' }, 'Cancel')));
}

function lineForm(turn) {
  const expected = turn.expected || { intent: null, tool: null, args: {} };
  const hasArgs = Object.keys(expected.args).length > 0;
  const speaker = select([['agent', 'Agent'], ['caller', 'Caller']], turn.speaker);
  const text = el('textarea', { value: turn.text, rows: 2, required: true, maxLength: 5000 });
  const intent = suggest(el('input', { value: expected.intent || '', placeholder: 'Not checked' }), 'intent-names');
  const tool = suggest(el('input', { value: expected.tool || '', placeholder: 'No tool' }), 'tool-names');
  const args = el('input', {
    value: hasArgs ? JSON.stringify(expected.args) : '', placeholder: '{"orderId": "48213"}', spellcheck: false,
  });

  const answer = el('div', { className: 'toolbar' },
    field('Expected intent', intent),
    field('Expected tool', tool),
    field('Tool arguments, as JSON', args, 'Use "*" to accept any value'));
  const showAnswer = () => { answer.hidden = speaker.value !== 'caller'; };
  speaker.addEventListener('change', showAnswer);
  showAnswer();

  const line = el('fieldset', { className: 'line' },
    el('div', { className: 'line-top' },
      field('Who speaks', speaker),
      field('What they say', text),
      el('div', { className: 'line-buttons' },
        button('Move up', () => line.previousElementSibling?.before(line), 'plain small'),
        button('Move down', () => line.nextElementSibling?.after(line), 'plain small'),
        button('Remove', () => line.remove(), 'plain small danger'))),
    answer);

  line.readLine = (number) => ({
    ...(turn.id && { id: turn.id }),
    speaker: speaker.value,
    text: text.value,
    ...(speaker.value === 'caller' && {
      expected: { intent: intent.value.trim(), tool: tool.value.trim(), args: readArgs(args.value, number) },
    }),
  });
  return line;
}

function readArgs(value, number) {
  if (!value.trim()) return {};
  try {
    return JSON.parse(value);
  } catch {
    throw new Error(`Line ${number}: write the arguments like {"orderId": "48213"}`);
  }
}
