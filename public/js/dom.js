// Small helpers for building the page. All three pages use them.

// Creates an element: el('a', { href: '#runs' }, 'Runs').
// Text is always added as plain text, so a transcript cannot inject HTML.
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  Object.assign(node, props);
  node.append(...children.flat().filter((child) => child !== null));
  return node;
}

// Creates a dropdown from [value, text] pairs.
export function select(options, selectedValue) {
  const node = el('select', {}, options.map(([value, text]) => el('option', { value }, text)));
  if (selectedValue !== undefined) node.value = selectedValue;
  return node;
}

// Creates a table. Each row is a list of cells, and each cell is text or an element.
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

// "cancel_order" becomes "cancel order".
export function words(name) {
  return name.replaceAll('_', ' ');
}

// Shows an intent and tool as: order_status → lookup_order(48213)
export function action({ intent, tool, args }) {
  const toolText = tool ? `${tool}(${Object.values(args).join(', ')})` : 'no tool';
  return el('code', {}, `${intent} → ${toolText}`);
}

// Shows what the caller said, with the turn id underneath.
export function callerText({ text, turnId }) {
  return el('div', {}, text, el('div', { className: 'small muted' }, turnId));
}

export function showMessage(text, isError = false) {
  const message = document.getElementById('message');
  message.textContent = text;
  message.classList.toggle('error', isError);
  message.hidden = !text;
}

// Wraps a click or submit handler so that any error is shown on the page.
export function handle(task) {
  return async (event) => {
    event.preventDefault();
    showMessage('');
    try {
      await task();
    } catch (err) {
      showMessage(err.message, true);
    }
  };
}
