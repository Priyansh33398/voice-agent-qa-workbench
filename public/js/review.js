// The Review page: read a call and save a label on each caller turn. Calls are also
// imported, exported and deleted here.

import { getCatalog, getCalls, getCall, deleteCall, importCalls, saveLabel, deleteLabel } from './api.js';
import {
  el, field, select, suggestions, suggest, action, words, button, deleteButton, handle, showMessage, openPage,
} from './dom.js';
import { getReviewer, isAdmin } from './session.js';

export async function reviewPage(callId) {
  const [catalog, calls] = await Promise.all([getCatalog(), getCalls()]);
  const call = calls.length || callId ? await getCall(callId || calls[0].id) : null;

  return el('div', { className: 'review' },
    el('div', {},
      callButtons(calls),
      el('ul', { className: 'call-list' }, calls.map((item) => callLink(item, item.id === call.id)))),
    call ? callSection(catalog, call) : el('p', {}, 'There are no calls yet. Add one, or import a file.'));
}

function callSection(catalog, call) {
  const remove = deleteButton('Delete call', async () => {
    await deleteCall(call.id);
    openPage('#review', 'Call deleted. Old runs still have their own copy.');
  });
  return el('section', {},
    el('h2', {}, call.title),
    el('p', { className: 'small muted' }, [call.id, ...call.tags].join(' · ')),
    el('p', { className: 'links' },
      el('a', { href: `#edit/${encodeURIComponent(call.id)}` }, 'Edit call'),
      isAdmin() && remove),
    suggestions('intent-names', catalog.intents),
    suggestions('tool-names', [...catalog.tools, 'none']),
    call.turns.map((turn) => (
      turn.speaker === 'agent' ? agentTurn(turn) : callerTurn(catalog, call.id, turn)
    )));
}

function callButtons(calls) {
  const file = el('input', { type: 'file', accept: '.json,application/json', hidden: true });
  file.addEventListener('change', handle(async () => {
    const [selected] = file.files;
    if (!selected) return;
    const text = await selected.text();
    file.value = ''; // So that the same file can be chosen again.
    openPage('#review', importSummary(await importCalls(readJson(text))));
  }));

  return el('p', { className: 'links' },
    el('a', { href: '#edit' }, 'Add a call'),
    button('Import', () => file.click(), 'plain'),
    file,
    calls.length > 0 && el('a', { href: '/api/export/calls', download: 'calls.json' }, 'Export'));
}

function readJson(text) {
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`This file is not valid JSON: ${err.message}`);
  }
}

function importSummary({ added, updated, removedLabels, newNames }) {
  return [
    `Added ${added} call(s) and updated ${updated}.`,
    removedLabels && `${removedLabels} old label(s) were removed, because their line changed.`,
    newNames.length && `New names, so check them for typos: ${newNames.join(', ')}.`,
  ].filter(Boolean).join(' ');
}

function callLink(call, isOpen) {
  const progress = `${call.labelledTurns} of ${call.callerTurns} turns labelled`;
  const link = el('a', { href: `#review/${encodeURIComponent(call.id)}` },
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
  const canRemove = isAdmin() || label.reviewer === getReviewer();
  const remove = async () => {
    await deleteLabel(label.id);
    await refresh();
    showMessage('Label removed.');
  };
  return el('li', {},
    details.filter(Boolean).join(' · '), ' ',
    canRemove && button('Remove', remove, 'plain small'));
}

function labelForm(catalog, turn, refresh) {
  const verdict = select(catalog.verdicts.map((name) => [name, words(name)]));
  const intent = suggest(el('input', { placeholder: 'No change' }), 'intent-names');
  const tool = suggest(el('input', { placeholder: 'No change' }), 'tool-names');
  const note = el('input', { maxLength: 1000 });
  const submit = el('button', { type: 'submit' });
  const intentField = field('Correct intent', intent);
  const toolField = field('Correct tool, or none', tool);
  const noteField = field('Note', note);
  noteField.classList.add('note');
  let edited = false;

  function showCorrections() {
    const agrees = verdict.value !== 'disagree';
    intentField.hidden = agrees;
    toolField.hidden = agrees;
  }

  function fill() {
    if (edited) return;
    const saved = turn.labels.find((label) => label.reviewer === getReviewer());
    verdict.value = saved?.verdict ?? 'agree';
    intent.value = saved?.correctedIntent ?? '';
    tool.value = saved?.correctedTool ?? '';
    note.value = saved?.note ?? '';
    submit.textContent = saved ? 'Update label' : 'Save label';
    showCorrections();
  }

  const save = handle(async () => {
    const reviewer = getReviewer();
    if (!reviewer) {
      document.getElementById('reviewer').focus();
      throw new Error('Enter your name in the Reviewer box first.');
    }
    const disagrees = verdict.value === 'disagree';
    await saveLabel(turn.id, {
      reviewer,
      verdict: verdict.value,
      correctedIntent: (disagrees && intent.value.trim()) || null,
      correctedTool: (disagrees && tool.value.trim()) || null,
      note: note.value,
    });
    await refresh();
    showMessage('Label saved.');
  });

  const form = el('form', { className: 'label-form', onsubmit: save },
    field('Your verdict', verdict),
    intentField,
    toolField,
    noteField,
    submit);
  form.addEventListener('input', () => {
    edited = true;
    showCorrections();
  });
  form.addEventListener('reviewerchange', fill);
  fill();
  return form;
}

export function updateLabelForms() {
  for (const form of document.querySelectorAll('.label-form')) {
    form.dispatchEvent(new Event('reviewerchange'));
  }
}
