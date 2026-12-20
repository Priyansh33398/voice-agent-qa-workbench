export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  Object.assign(node, props);
  node.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false));
  return node;
}

export function field(name, input, hint) {
  return el('label', { className: 'field' }, name, input, hint && el('span', { className: 'small muted' }, hint));
}

export function select(options, selectedValue) {
  const node = el('select', {}, options.map(([value, text]) => el('option', { value }, text)));
  if (selectedValue !== undefined) node.value = selectedValue;
  // The wanted value may be gone, for example when an agent was deleted.
  if (node.selectedIndex < 0) node.selectedIndex = 0;
  return node;
}

export function suggestions(id, names) {
  return el('datalist', { id }, names.map((name) => el('option', { value: name })));
}

export function suggest(input, listId) {
  input.setAttribute('list', listId);
  return input;
}

export function table(headings, rows) {
  return el('div', { className: 'table-wrap' },
    el('table', {},
      el('thead', {}, el('tr', {}, headings.map((heading) => el('th', {}, heading)))),
      el('tbody', {}, rows.map((cells) => (
        el('tr', {}, cells.map((cell) => el('td', {}, cell)))
      )))));
}

export function badge(text, type = '') {
  return el('span', { className: `status ${type}` }, text);
}

export function button(text, task, className = '') {
  return el('button', { type: 'button', className, onclick: handle(task) }, text);
}

export function deleteButton(text, task) {
  const node = el('button', { type: 'button', className: 'plain danger' }, text);
  let timer = null;
  node.addEventListener('click', (event) => {
    if (timer) {
      clearTimeout(timer);
      handle(task)(event);
      return;
    }
    node.textContent = 'Click again to confirm';
    timer = setTimeout(() => {
      timer = null;
      node.textContent = text;
    }, 4000);
  });
  return node;
}

export function words(name) {
  return name.replaceAll('_', ' ');
}

export function action({ intent, tool, args }) {
  const values = Object.values(args).map((value) => (typeof value === 'string' ? value : JSON.stringify(value)));
  const toolText = tool ? `${tool}(${values.join(', ')})` : 'no tool';
  return el('code', {}, `${intent || 'no intent'} → ${toolText}`);
}

export function outcome(answer, error) {
  if (error) return el('span', { className: 'error-text' }, error);
  return answer ? action(answer) : 'not run';
}

export function callerText({ text, callTitle, turnId }) {
  return el('div', {}, text, el('div', { className: 'small muted' }, `${callTitle} · ${turnId}`));
}

export function showMessage(text, isError = false) {
  const message = document.getElementById('message');
  message.textContent = text;
  message.classList.toggle('error', isError);
  message.hidden = !text;
}

let nextMessage = '';
export function openPage(hash, message = '') {
  nextMessage = message;
  if (location.hash === hash) window.dispatchEvent(new Event('hashchange'));
  else location.hash = hash;
}

export function showNextMessage() {
  showMessage(nextMessage);
  nextMessage = '';
}

export function handle(task) {
  let isBusy = false;
  return async (event) => {
    event.preventDefault();
    if (isBusy) return;
    isBusy = true;
    showMessage('');
    try {
      await task();
    } catch (err) {
      showMessage(err.message, true);
    } finally {
      isBusy = false;
    }
  };
}
