// The Compare page: see what changed between two saved runs.

import { getRuns, compareRuns } from './api.js';
import { el, select, table, badge, action, callerText, words } from './dom.js';

const BADGE_TYPE = { regressed: 'bad', still_failing: 'bad', fixed: 'good' };

export async function comparePage(catalog, baseId, candidateId) {
  const runs = await getRuns();
  if (runs.length < 2) {
    return el('section', {},
      el('h2', {}, 'Compare runs'),
      el('p', {}, 'You need two saved runs to compare. ', el('a', { href: '#runs' }, 'Go to Runs')));
  }

  // The newest run is first in the list. By default, compare it with the one before.
  const base = baseId || runs[1].id;
  const candidate = candidateId || runs[0].id;
  const result = await compareRuns(base, candidate);

  return el('section', {},
    el('h2', {}, 'Compare runs'),
    runPicker(runs, base, candidate),
    el('p', { className: 'summary' }, summaryText(result.summary)),
    changesTable(result));
}

function runPicker(runs, base, candidate) {
  const options = runs.map((run) => [run.id, `Run ${run.id}, agent ${run.agentVersion}`]);
  const before = select(options, base);
  const after = select(options, candidate);
  const picker = el('div', { className: 'toolbar' },
    el('label', {}, 'Before', before),
    el('label', {}, 'After', after));
  picker.addEventListener('change', () => {
    location.hash = `#compare/${before.value}/${after.value}`;
  });
  return picker;
}

function summaryText(summary) {
  return `${summary.regressed} regressed, ${summary.fixed} fixed, `
    + `${summary.still_failing} still failing, ${summary.still_passing} still passing`;
}

function changesTable({ base, candidate, turns }) {
  const changed = turns.filter((turn) => turn.status !== 'still_passing');
  if (!changed.length) return el('p', {}, 'Every turn passes in both runs.');

  return table(
    ['Change', 'Caller said', 'Expected', `Agent ${base.agentVersion}`, `Agent ${candidate.agentVersion}`],
    changed.map((turn) => [
      el('div', {},
        badge(words(turn.status), BADGE_TYPE[turn.status]),
        turn.fixtureChanged ? el('div', { className: 'small muted' }, 'fixture changed') : null),
      callerText(turn),
      action(turn.expected),
      turn.base ? action(turn.base) : 'not run',
      turn.candidate ? action(turn.candidate) : 'not run',
    ]),
  );
}
