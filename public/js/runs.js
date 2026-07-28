// The Runs page: play every call through an agent version and see how it did.

import { getRuns, getRun, startRun } from './api.js';
import { el, select, table, badge, action, callerText, handle } from './dom.js';

// The page is redrawn after every run, so the chosen version is kept here.
let chosenVersion;

export async function runsPage(catalog, runId) {
  const runs = await getRuns();
  const openRun = runId ? await getRun(runId) : null;

  return el('section', {},
    el('h2', {}, 'Runs'),
    startForm(catalog.agents),
    runs.length ? runList(runs) : el('p', {}, 'No runs yet. Pick an agent version and run it.'),
    openRun ? runDetails(openRun) : null);
}

function startForm(agents) {
  const version = select(agents.map((agent) => [agent.version, agent.version]), chosenVersion);
  const notes = el('p', { className: 'muted' });
  const showNotes = () => {
    notes.textContent = agents.find((agent) => agent.version === version.value).notes;
  };
  version.addEventListener('change', () => {
    chosenVersion = version.value;
    showNotes();
  });
  showNotes();

  const start = handle(async () => {
    const run = await startRun(version.value);
    location.hash = `#runs/${run.id}`;
  });

  return el('form', { onsubmit: start },
    el('div', { className: 'toolbar' },
      el('label', {}, 'Agent version', version),
      el('button', { type: 'submit', className: 'primary' }, 'Run all calls')),
    notes);
}

function runList(runs) {
  return table(
    ['Run', 'Agent', 'Started', 'Passed', 'Failed'],
    runs.map((run) => [
      el('a', { href: `#runs/${run.id}` }, `Run ${run.id}`),
      run.agentVersion,
      new Date(run.createdAt).toLocaleString(),
      `${run.passed} of ${run.total}`,
      run.failed,
    ]),
  );
}

function runDetails(run) {
  const failedFirst = [...run.results].sort((a, b) => a.passed - b.passed);
  return el('div', {},
    el('h3', {}, `Run ${run.id}, agent ${run.agentVersion}`),
    table(
      ['Result', 'Caller said', 'Expected', 'Agent did'],
      failedFirst.map((result) => [
        result.passed ? badge('pass', 'good') : badge('fail', 'bad'),
        callerText(result),
        action(result.expected),
        action(result.actual),
      ]),
    ));
}
