import { getCatalog, getAgents, getRuns, getRun, startRun, cancelRun, deleteRun } from './api.js';
import {
  el, field, select, table, badge, action, outcome, callerText, button, deleteButton, handle, openPage, showMessage,
} from './dom.js';
import { isAdmin } from './session.js';

const POLL_INTERVAL_MS = 1000;
const STATUS_TYPE = { failed: 'bad', cancelled: '', running: 'busy' };

let chosenAgent;
let versionLabel = '';

export function runName(run) {
  return `Run ${run.id}, ${run.agentName}${run.agentVersion ? ` (${run.agentVersion})` : ''}`;
}

export async function runsPage(runId) {
  const [catalog, agents, runs, openRun] = await Promise.all([
    getCatalog(), getAgents(), getRuns(), runId ? getRun(runId) : null,
  ]);
  const list = el('div', {}, runList(runs));
  const details = el('div', {}, openRun && runDetails(openRun));
  pollRuns(list, details, runs, openRun);
  return el('section', {},
    el('h2', {}, 'Runs'),
    el('p', { className: 'muted' }, 'Each caller turn is checked against the expected intent, tool and arguments.'),
    startForm(catalog.agents, agents),
    list,
    details);
}

function pollRuns(list, details, runs, openRun) {
  const inProgress = runs.some((run) => run.status === 'running') || openRun?.status === 'running';
  if (!inProgress) return;
  setTimeout(async () => {
    if (!list.isConnected) return; // The user opened another page.
    try {
      const [newRuns, newRun] = await Promise.all([getRuns(), openRun && getRun(openRun.id)]);
      if (!list.isConnected) return;
      list.replaceChildren(runList(newRuns));
      if (openRun?.status === 'running') details.replaceChildren(runDetails(newRun));
      pollRuns(list, details, newRuns, newRun);
    } catch (err) {
      showMessage(`${err.message}. Reload the page to see the progress.`, true);
    }
  }, POLL_INTERVAL_MS);
}

function startForm(builtInAgents, agents) {
  if (!builtInAgents.length && !agents.length) {
    return el('p', {}, 'Connect your agent first. ', el('a', { href: '#agents' }, 'Go to Agents'));
  }
  const choices = [
    ...agents.map(({ id, name }) => ({ key: `agent-${id}`, text: name, details: { agentId: id } })),
    ...builtInAgents.map(({ version, notes }) => ({
      key: `rules-${version}`, text: `Rule-based agent ${version}`, details: { agentVersion: version }, notes,
    })),
  ];
  const agent = select(choices.map(({ key, text }) => [key, text]), chosenAgent);
  const label = el('input', { maxLength: 40, value: versionLabel, placeholder: 'prompt 7' });
  const labelField = field('Version (optional)', label);
  const notes = el('p', { className: 'muted' });
  const getChoice = () => choices.find(({ key }) => key === agent.value);

  function showChoice() {
    chosenAgent = agent.value;
    const ruleNotes = getChoice().notes;
    labelField.hidden = Boolean(ruleNotes);
    notes.textContent = ruleNotes || 'The version helps you tell runs apart later.';
  }
  agent.addEventListener('change', showChoice);
  label.addEventListener('input', () => { versionLabel = label.value; });
  showChoice();

  const start = handle(async () => {
    const run = await startRun({ ...getChoice().details, versionLabel: label.value });
    openPage(`#runs/${run.id}`);
  });

  return el('form', { onsubmit: start },
    el('div', { className: 'toolbar' },
      field('Agent', agent),
      labelField,
      el('button', { type: 'submit', className: 'primary' }, 'Run all calls')),
    notes);
}

function runList(runs) {
  if (!runs.length) return el('p', {}, 'No runs yet. Pick an agent and run it.');
  return table(
    ['Run', 'Agent', 'Version', 'Started', 'Passed', 'Failed', 'No answer'],
    runs.map((run) => [
      el('a', { href: `#runs/${run.id}` }, `Run ${run.id}`),
      run.agentName,
      run.agentVersion,
      [new Date(run.createdAt).toLocaleString(), run.startedBy && el('div', { className: 'small muted' }, run.startedBy)],
      ...(run.status === 'done'
        ? [`${run.passed} of ${run.total}`, run.failed, run.errored]
        : [badge(run.status, STATUS_TYPE[run.status]), '', '']),
    ]),
  );
}

function runDetails(run) {
  const remove = deleteButton('Delete run', async () => {
    await deleteRun(run.id);
    openPage('#runs', `Run ${run.id} deleted.`);
  });
  return el('div', {},
    el('h3', {}, runName(run)),
    run.status === 'running' && runProgress(run),
    run.status === 'cancelled' && el('p', {}, `Cancelled after ${run.completed} of ${run.total} lines.`),
    run.status === 'failed' && el('p', { className: 'error-text' }, run.error),
    run.status === 'done' && el('p', { className: 'summary' },
      run.passed + ' of ' + run.total + ' turns passed. ',
      el('a', { href: '#compare/auto/' + run.id }, 'Compare with another run')),
    run.status === 'done' && resultTable(run),
    run.status !== 'running' && isAdmin() && el('p', {}, remove));
}

function runProgress(run) {
  const cancel = button('Cancel', async () => {
    await cancelRun(run.id);
    openPage(`#runs/${run.id}`);
  });
  return el('p', { className: 'links' },
    el('progress', { max: run.total, value: run.completed }),
    `${run.completed} of ${run.total} lines`,
    cancel);
}

function resultTable(run) {
  const failedFirst = [...run.results].sort((a, b) => a.passed - b.passed);
  return table(
    ['Result', 'Caller said', 'Expected', 'Agent did', 'Time'],
    failedFirst.map((result) => [
      resultBadge(result),
      callerText(result),
      action(result.expected),
      outcome(result.actual, result.error),
      result.durationMs === null ? '' : `${(result.durationMs / 1000).toFixed(1)} s`,
    ]),
  );
}

function resultBadge(result) {
  if (result.error) return badge('no answer', 'bad');
  return result.passed ? badge('pass', 'good') : badge('fail', 'bad');
}
