// Start here for the browser code. The part of the address after # picks the page:
//   #review/call-001    #runs/3    #compare/1/2

import { getCatalog } from './api.js';
import { showMessage } from './dom.js';
import { reviewPage, updateLabelForms } from './review.js';
import { runsPage } from './runs.js';
import { comparePage } from './compare.js';

const PAGES = { review: reviewPage, runs: runsPage, compare: comparePage };

const view = document.getElementById('view');
const reviewerInput = document.getElementById('reviewer');
let catalog = null;
let latestRender = 0;

function highlightLink(pageName) {
  for (const link of document.querySelectorAll('nav a')) {
    if (link.hash === `#${pageName}`) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

async function render() {
  // If the user opens another page before this one has loaded, only the newest
  // one is shown.
  latestRender += 1;
  const thisRender = latestRender;
  const isLatest = () => thisRender === latestRender;

  try {
    const [name, ...args] = location.hash.slice(1).split('/').map(decodeURIComponent);
    const pageName = Object.hasOwn(PAGES, name) ? name : 'review';
    highlightLink(pageName);

    if (!catalog) catalog = await getCatalog();
    const page = await PAGES[pageName](catalog, ...args);
    if (isLatest()) view.replaceChildren(page);
  } catch (err) {
    if (isLatest()) {
      view.replaceChildren();
      showMessage(err.message, true);
    }
  }
}

// Remember the reviewer's name between visits.
reviewerInput.value = localStorage.getItem('reviewer') || '';
reviewerInput.addEventListener('change', () => {
  localStorage.setItem('reviewer', reviewerInput.value.trim());
  updateLabelForms();
});

window.addEventListener('hashchange', () => {
  showMessage('');
  render();
});
render();
