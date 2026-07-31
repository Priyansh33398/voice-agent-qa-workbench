'use strict';

const view = document.getElementById('view');
const message = document.getElementById('message');
const reviewerInput = document.getElementById('reviewer');

let catalog = null;

// Builds an element. Text always goes in as text, never as HTML.
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key in node) node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.flat().filter((child) => child !== null));
  return node;
}

async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
}

function showMessage(text, isError = false) {
  message.textContent = text;
  message.classList.toggle('error', isError);
  message.hidden = !text;
}

// Wraps a click or submit handler so a failed request is shown on the page.
function handle(action) {
  return async (event) => {
    event.preventDefault();
    showMessage('');
    try {
      await action(event);
    } catch (err) {
      showMessage(err.message, true);
    }
  };
}

function words(name) {
  return name.replaceAll('_', ' ');
}

function formatAction({ intent, tool, args }) {
  const values = Object.values(args).join(', ');
  return `${intent} → ${tool ? `${tool}(${values})` : 'no tool'}`;
}

function formatDate(iso) {
  return new Date(iso).toLocaleString();
}

function options(values, emptyText) {
  const list = values.map((v) => el('option', { value: v }, words(v)));
  return emptyText ? [el('option', { value: '' }, emptyText), ...list] : list;
}

// Review

function labelText(label) {
  const parts = [`${label.reviewer}: ${label.verdict}`];
  if (label.correctedIntent) parts.push(`intent should be ${label.correctedIntent}`);
  if (label.correctedTool) parts.push(`tool should be ${label.correctedTool}`);
  if (label.note) parts.push(label.note);
  return parts.join(' · ');
}

function labelForm(turn, reload) {
  const verdict = el('select', {}, options(catalog.verdicts));
  const intent = el('select', {}, options(catalog.intents, 'No change'));
  const tool = el('select', {}, options([...catalog.tools, 'none'], 'No change'));
  const note = el('input', { maxLength: 1000 });
  const button = el('button', { type: 'submit' });
  const corrections = [
    el('label', {}, 'Correct intent', intent),
    el('label', {}, 'Correct tool', tool),
  ];
  let edited = false;

  const toggleCorrections = () => {
    for (const field of corrections) field.hidden = verdict.value !== 'disagree';
  };

  // Shows the current reviewer's saved label, unless they have started typing.
  const fill = () => {
    if (edited) return;
    const mine = turn.labels.find((l) => l.reviewer === reviewerInput.value.trim());
    verdict.value = mine ? mine.verdict : 'agree';
    intent.value = (mine && mine.correctedIntent) || '';
    tool.value = (mine && mine.correctedTool) || '';
    note.value = mine ? mine.note : '';
    button.textContent = mine ? 'Update label' : 'Save label';
    toggleCorrections();
  };

  const save = handle(async () => {
    const reviewer = reviewerInput.value.trim();
    if (!reviewer) {
      reviewerInput.focus();
      throw new Error('Enter your name in the Reviewer box first.');
    }
    const disagrees = verdict.value === 'disagree';
    await api('PUT', `/api/turns/${encodeURIComponent(turn.id)}/labels`, {
      reviewer,
      verdict: verdict.value,
      correctedIntent: (disagrees && intent.value) || null,
      correctedTool: (disagrees && tool.value) || null,
      note: note.value,
    });
    await reload();
    showMessage('Label saved.');
  });

  const form = el('form', {
    className: 'label-form',
    onsubmit: save,
    onreviewerchange: fill,
    oninput: () => {
      edited = true;
      toggleCorrections();
    },
  },
  el('label', {}, 'Your verdict', verdict),
  corrections,
  el('label', { className: 'note' }, 'Note', note),
  button);
  fill();
  return form;
}

function renderTurn(turn, reload) {
  if (turn.speaker === 'agent') {
    return el('div', { className: 'turn agent' },
      el('p', { className: 'speaker' }, 'Agent'), el('p', {}, turn.text));
  }
  const labels = turn.labels.map((label) => el('li', {},
    labelText(label), ' ',
    el('button', {
      type: 'button',
      className: 'plain small',
      onclick: handle(async () => {
        await api('DELETE', `/api/labels/${label.id}`);
        await reload();
        showMessage('Label removed.');
      }),
    }, 'Remove')));

  return el('div', { className: 'turn' },
    el('p', { className: 'speaker' }, 'Caller'),
    el('p', {}, turn.text),
    el('p', { className: 'expected' }, el('span', { className: 'small muted' }, 'Expected '),
      el('code', {}, formatAction(turn.expected))),
    labels.length ? el('ul', { className: 'labels' }, labels) : null,
    labelForm(turn, reload));
}

async function reviewPage(callId) {
  const calls = await api('GET', '/api/calls');
  const call = await api('GET', `/api/calls/${encodeURIComponent(callId || calls[0].id)}`);
  const labelCount = (labelled, total) => `${labelled} of ${total} turns labelled`;
  let currentCount = null;

  // After a label changes, redraw only that turn so notes being typed on other
  // turns are kept.
  const turnBlock = (turn) => {
    const block = renderTurn(turn, async () => {
      const fresh = await api('GET', `/api/calls/${encodeURIComponent(call.id)}`);
      block.replaceWith(turnBlock(fresh.turns.find((t) => t.id === turn.id)));
      const callerTurns = fresh.turns.filter((t) => t.speaker === 'caller');
      currentCount.textContent = labelCount(
        callerTurns.filter((t) => t.labels.length).length, callerTurns.length,
      );
    });
    return block;
  };

  return el('div', { className: 'review' },
    el('ul', { className: 'call-list' }, calls.map((item) => {
      const count = el('div', { className: 'small muted' }, labelCount(item.labelledTurns, item.callerTurns));
      const link = el('a', { href: `#review/${item.id}` }, item.title, count);
      if (item.id === call.id) {
        link.setAttribute('aria-current', 'true');
        currentCount = count;
      }
      return el('li', {}, link);
    })),
    el('section', {},
      el('h2', {}, call.title),
      el('p', { className: 'small muted' }, `${call.id} · ${call.tags.join(', ')}`),
      call.turns.map(turnBlock)));
}

// Runs

async function runsPage(runId) {
  const runs = await api('GET', '/api/runs');
  const version = el('select', {}, catalog.agents.map((a) => el('option', { value: a.version }, a.version)));
  const notes = el('p', { className: 'muted' });
  const showNotes = () => {
    notes.textContent = catalog.agents.find((a) => a.version === version.value).notes;
  };
  version.addEventListener('change', showNotes);
  showNotes();

  const start = handle(async () => {
    const run = await api('POST', '/api/runs', { agentVersion: version.value });
    location.hash = `#runs/${run.id}`;
  });

  const page = el('section', {},
    el('h2', {}, 'Runs'),
    el('form', { className: 'toolbar', onsubmit: start },
      el('label', {}, 'Agent version', version),
      el('button', { type: 'submit', className: 'primary' }, 'Run all calls')),
    notes);

  if (!runs.length) {
    page.append(el('p', {}, 'No runs yet. Pick an agent version and run it.'));
    return page;
  }

  page.append(el('div', { className: 'table-wrap' }, el('table', {},
    el('thead', {}, el('tr', {},
      el('th', {}, 'Run'), el('th', {}, 'Agent'), el('th', {}, 'Started'),
      el('th', { className: 'number' }, 'Passed'), el('th', { className: 'number' }, 'Failed'))),
    el('tbody', {}, runs.map((run) => el('tr', {},
      el('td', {}, el('a', { href: `#runs/${run.id}` }, `Run ${run.id}`)),
      el('td', {}, run.agentVersion),
      el('td', {}, formatDate(run.createdAt)),
      el('td', { className: 'number' }, `${run.passed} of ${run.total}`),
      el('td', { className: 'number' }, String(run.failed))))))));

  if (runId) {
    const run = await api('GET', `/api/runs/${encodeURIComponent(runId)}`);
    const results = [...run.results].sort((a, b) => a.passed - b.passed);
    page.append(
      el('h3', {}, `Run ${run.id}, agent ${run.agentVersion}`),
      el('div', { className: 'table-wrap' }, el('table', {},
        el('thead', {}, el('tr', {},
          el('th', {}, 'Result'), el('th', {}, 'Caller said'), el('th', {}, 'Expected'), el('th', {}, 'Agent did'))),
        el('tbody', {}, results.map((r) => el('tr', {},
          el('td', {}, el('span', { className: `status ${r.passed ? 'good' : 'bad'}` }, r.passed ? 'pass' : 'fail')),
          el('td', {}, r.text, el('div', { className: 'small muted' }, r.turnId)),
          el('td', {}, el('code', {}, formatAction(r.expected))),
          el('td', {}, el('code', {}, formatAction(r.actual)))))))));
  }
  return page;
}

// Compare

const STATUS_CLASS = { regressed: 'bad', still_failing: 'bad', fixed: 'good' };

async function comparePage(baseId, candidateId) {
  const runs = await api('GET', '/api/runs');
  if (runs.length < 2) {
    return el('section', {}, el('h2', {}, 'Compare runs'),
      el('p', {}, 'You need two saved runs to compare. ', el('a', { href: '#runs' }, 'Go to Runs')));
  }

  // Runs come newest first, so the default is the latest run against the one before it.
  const base = baseId || String(runs[1].id);
  const candidate = candidateId || String(runs[0].id);
  const runOptions = (selected) => runs.map((run) => el('option', {
    value: run.id, selected: String(run.id) === selected,
  }, `Run ${run.id}, agent ${run.agentVersion}`));
  const baseSelect = el('select', {}, runOptions(base));
  const candidateSelect = el('select', {}, runOptions(candidate));
  const update = () => { location.hash = `#compare/${baseSelect.value}/${candidateSelect.value}`; };
  baseSelect.addEventListener('change', update);
  candidateSelect.addEventListener('change', update);

  const result = await api('GET', `/api/compare?${new URLSearchParams({ base, candidate })}`);
  const { summary } = result;
  const changed = result.turns.filter((t) => t.status !== 'still_passing');

  const page = el('section', {},
    el('h2', {}, 'Compare runs'),
    el('div', { className: 'toolbar' },
      el('label', {}, 'Before', baseSelect), el('label', {}, 'After', candidateSelect)),
    el('p', { className: 'summary' },
      `${summary.regressed} regressed, ${summary.fixed} fixed, ${summary.still_failing} still failing, `
      + `${summary.still_passing} still passing`));

  if (!changed.length) {
    page.append(el('p', {}, 'Every turn passes in both runs.'));
    return page;
  }
  page.append(el('div', { className: 'table-wrap' }, el('table', {},
    el('thead', {}, el('tr', {},
      el('th', {}, 'Change'), el('th', {}, 'Caller said'), el('th', {}, 'Expected'),
      el('th', {}, `Agent ${result.base.agentVersion}`), el('th', {}, `Agent ${result.candidate.agentVersion}`))),
    el('tbody', {}, changed.map((t) => el('tr', {},
      el('td', {}, el('span', { className: `status ${STATUS_CLASS[t.status] || ''}` }, words(t.status)),
        t.fixtureChanged ? el('div', { className: 'small muted' }, 'fixture changed') : null),
      el('td', {}, t.text, el('div', { className: 'small muted' }, t.turnId)),
      el('td', {}, el('code', {}, formatAction(t.expected))),
      el('td', {}, t.base ? el('code', {}, formatAction(t.base)) : 'not run'),
      el('td', {}, t.candidate ? el('code', {}, formatAction(t.candidate)) : 'not run')))))));
  return page;
}

// Routing: #review/call-001, #runs/3, #compare/1/2

const PAGES = { review: reviewPage, runs: runsPage, compare: comparePage };
let renderCount = 0;

async function render() {
  const [name, ...args] = location.hash.slice(1).split('/').map(decodeURIComponent);
  const pageName = name in PAGES ? name : 'review';
  for (const link of document.querySelectorAll('nav a')) {
    if (link.hash === `#${pageName}`) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }

  // If the user moves on before a slow page loads, drop the older result.
  renderCount += 1;
  const current = renderCount;
  try {
    if (!catalog) catalog = await api('GET', '/api/catalog');
    const page = await PAGES[pageName](...args);
    if (current === renderCount) view.replaceChildren(page);
  } catch (err) {
    if (current === renderCount) {
      view.replaceChildren();
      showMessage(err.message, true);
    }
  }
}

reviewerInput.value = localStorage.getItem('reviewer') || '';
reviewerInput.addEventListener('change', () => {
  localStorage.setItem('reviewer', reviewerInput.value.trim());
  for (const form of view.querySelectorAll('.label-form')) form.dispatchEvent(new Event('reviewerchange'));
});
window.addEventListener('hashchange', () => {
  showMessage('');
  render();
});
render();
