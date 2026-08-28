import { getRuns, compareRuns } from './api.js';
import { el, field, select, table, badge, action, outcome, callerText, words } from './dom.js';
import { runName } from './runs.js';

const BADGE_TYPE = { regressed: 'bad', still_failing: 'bad', fixed: 'good' };

export async function comparePage(baseId, candidateId) {
  const runs = (await getRuns()).filter((run) => run.status === 'done');
  if (runs.length < 2) {
    return el('section', {},
      el('h2', {}, 'Compare runs'),
      el('p', {}, 'You need two finished runs to compare. ', el('a', { href: '#runs' }, 'Go to Runs')));
  }

  const candidate = candidateId || runs[0].id;
  const current = runs.find((run) => String(run.id) === String(candidate));
  const others = runs.filter((run) => run !== current);
  const previous = others.find((run) => run.agentName === current?.agentName) || others[0];
  const base = baseId && baseId !== 'auto' ? baseId : previous.id;
  const result = await compareRuns(base, candidate);

  return el('section', {},
    el('h2', {}, 'Compare runs'),
    runPicker(runs, base, candidate),
    el('p', { className: 'summary' }, summaryText(result.summary)),
    changesTable(result));
}

function runPicker(runs, base, candidate) {
  const options = runs.map((run) => [run.id, runName(run)]);
  const before = select(options, base);
  const after = select(options, candidate);
  const picker = el('div', { className: 'toolbar' },
    field('Before', before),
    field('After', after));
  picker.addEventListener('change', () => {
    location.hash = `#compare/${before.value}/${after.value}`;
  });
  return picker;
}

function summaryText(summary) {
  return [
    `${summary.regressed} regressed`,
    `${summary.fixed} fixed`,
    `${summary.still_failing} still failing`,
    `${summary.still_passing} still passing`,
    summary.no_answer && `${summary.no_answer} without an answer`,
    summary.added && `${summary.added} added`,
    summary.removed && `${summary.removed} removed`,
  ].filter(Boolean).join(', ');
}

function changesTable({ base, candidate, turns }) {
  const changed = turns.filter((turn) => turn.status !== 'still_passing');
  if (!changed.length) return el('p', {}, 'Every line passes in both runs.');

  return table(
    ['Change', 'Caller said', 'Expected', runName(base), runName(candidate)],
    changed.map((turn) => [
      el('div', {},
        badge(words(turn.status), BADGE_TYPE[turn.status]),
        turn.fixtureChanged ? el('div', { className: 'small muted' }, 'call was edited') : null),
      callerText(turn),
      action(turn.expected),
      outcome(turn.base, turn.baseError),
      outcome(turn.candidate, turn.candidateError),
    ]),
  );
}
