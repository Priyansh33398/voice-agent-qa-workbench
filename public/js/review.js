// The Review page: read a call and save a label on each caller turn.

import { getCalls, getCall, saveLabel, deleteLabel } from './api.js';
import { el, select, action, words, handle, showMessage } from './dom.js';

const reviewerInput = document.getElementById('reviewer');

export async function reviewPage(catalog, callId) {
  const calls = await getCalls();
  const call = await getCall(callId || calls[0].id);

  return el('div', { className: 'review' },
    el('ul', { className: 'call-list' }, calls.map((item) => callLink(item, item.id === call.id))),
    el('section', {},
      el('h2', {}, call.title),
      el('p', { className: 'small muted' }, `${call.id} · ${call.tags.join(', ')}`),
      call.turns.map((turn) => (
        turn.speaker === 'agent' ? agentTurn(turn) : callerTurn(catalog, call.id, turn)
      ))));
}

function callLink(call, isOpen) {
  const progress = `${call.labelledTurns} of ${call.callerTurns} turns labelled`;
  const link = el('a', { href: `#review/${call.id}` },
    call.title,
    el('div', { className: 'small muted' }, progress));
  if (isOpen) link.setAttribute('aria-current', 'true');
  return el('li', {}, link);
}

function agentTurn(turn) {
  return el('div', { className: 'turn agent' },
    el('p', { className: 'speaker' }, 'Agent'),
    el('p', {}, turn.text));
}

function callerTurn(catalog, callId, turn) {
  // After a label is saved or removed, only this turn and the list on the left
  // are redrawn, so a note being typed on another turn is not lost.
  async function refresh() {
    const [calls, call] = await Promise.all([getCalls(), getCall(callId)]);
    const newTurn = call.turns.find(({ id }) => id === turn.id);
    const list = document.querySelector('.call-list');
    list.replaceChildren(...calls.map((item) => callLink(item, item.id === callId)));
    block.replaceWith(callerTurn(catalog, callId, newTurn));
  }

  const block = el('div', { className: 'turn' },
    el('p', { className: 'speaker' }, 'Caller'),
    el('p', {}, turn.text),
    el('p', { className: 'expected' },
      el('span', { className: 'small muted' }, 'Expected '),
      action(turn.expected)),
    el('ul', { className: 'labels' }, turn.labels.map((label) => savedLabel(label, refresh))),
    labelForm(catalog, turn, refresh));
  return block;
}

function savedLabel(label, refresh) {
  const details = [
    `${label.reviewer}: ${label.verdict}`,
    label.correctedIntent && `intent should be ${label.correctedIntent}`,
    label.correctedTool && `tool should be ${label.correctedTool}`,
    label.note,
  ];
  const remove = handle(async () => {
    await deleteLabel(label.id);
    await refresh();
    showMessage('Label removed.');
  });
  return el('li', {},
    details.filter(Boolean).join(' · '), ' ',
    el('button', { type: 'button', className: 'plain small', onclick: remove }, 'Remove'));
}

function labelForm(catalog, turn, refresh) {
  const toOptions = (names) => names.map((name) => [name, words(name)]);
  const noChange = ['', 'No change'];

  const verdict = select(toOptions(catalog.verdicts));
  const intent = select([noChange, ...toOptions(catalog.intents)]);
  const tool = select([noChange, ...toOptions([...catalog.tools, 'none'])]);
  const note = el('input', { maxLength: 1000 });
  const button = el('button', { type: 'submit' });
  const intentField = el('label', {}, 'Correct intent', intent);
  const toolField = el('label', {}, 'Correct tool', tool);
  let edited = false;

  // Corrections only make sense when the reviewer disagrees.
  function showCorrections() {
    const agrees = verdict.value !== 'disagree';
    intentField.hidden = agrees;
    toolField.hidden = agrees;
  }

  // Fills the form with this reviewer's saved label, unless they started editing.
  function fill() {
    if (edited) return;
    const saved = turn.labels.find((label) => label.reviewer === reviewerInput.value.trim());
    verdict.value = saved?.verdict ?? 'agree';
    intent.value = saved?.correctedIntent ?? '';
    tool.value = saved?.correctedTool ?? '';
    note.value = saved?.note ?? '';
    button.textContent = saved ? 'Update label' : 'Save label';
    showCorrections();
  }

  const save = handle(async () => {
    const reviewer = reviewerInput.value.trim();
    if (!reviewer) {
      reviewerInput.focus();
      throw new Error('Enter your name in the Reviewer box first.');
    }
    const disagrees = verdict.value === 'disagree';
    await saveLabel(turn.id, {
      reviewer,
      verdict: verdict.value,
      correctedIntent: (disagrees && intent.value) || null,
      correctedTool: (disagrees && tool.value) || null,
      note: note.value,
    });
    await refresh();
    showMessage('Label saved.');
  });

  const form = el('form', { className: 'label-form', onsubmit: save },
    el('label', {}, 'Your verdict', verdict),
    intentField,
    toolField,
    el('label', { className: 'note' }, 'Note', note),
    button);
  form.addEventListener('input', () => {
    edited = true;
    showCorrections();
  });
  form.addEventListener('reviewerchange', fill);
  fill();
  return form;
}

// Called when the name in the Reviewer box changes.
export function updateLabelForms() {
  for (const form of document.querySelectorAll('.label-form')) {
    form.dispatchEvent(new Event('reviewerchange'));
  }
}
