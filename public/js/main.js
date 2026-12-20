import { signOut } from './api.js';
import { el, button, openPage, showMessage, showNextMessage } from './dom.js';
import { loadSession, mustSignIn, getUser, isAdmin, getReviewer } from './session.js';
import { signInPage, accountPage } from './sign-in.js';
import { reviewPage, updateLabelForms } from './review.js';
import { editPage } from './edit.js';
import { runsPage } from './runs.js';
import { comparePage } from './compare.js';
import { agentsPage } from './agents.js';
import { teamPage } from './team.js';

const PAGES = {
  review: reviewPage,
  edit: editPage,
  runs: runsPage,
  compare: comparePage,
  agents: agentsPage,
  team: teamPage,
  account: accountPage,
};

const view = document.getElementById('view');
let latestRender = 0;

function showHeader(pageName) {
  const nav = document.querySelector('nav');
  nav.hidden = mustSignIn();
  const current = pageName === 'edit' ? 'review' : pageName;
  for (const link of nav.querySelectorAll('a')) {
    if (link.hash === `#${current}`) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
    if (link.hash === '#team') link.hidden = !isAdmin();
  }
  const who = document.getElementById('who');
  if (mustSignIn()) who.replaceChildren();
  else if (getUser()) who.replaceChildren(...signedInAs(getUser()));
  else if (!who.querySelector('input')) who.replaceChildren(reviewerBox());
}

function signedInAs(user) {
  const signOutButton = button('Sign out', async () => {
    await signOut();
    openPage('#review');
  }, 'plain');
  return [el('a', { href: '#account' }, user.name), signOutButton];
}

function reviewerBox() {
  const input = el('input', {
    id: 'reviewer', maxLength: 60, autocomplete: 'off', placeholder: 'Your name', value: getReviewer(),
  });
  input.addEventListener('change', () => {
    localStorage.setItem('reviewer', input.value.trim());
    updateLabelForms();
  });
  return el('label', {}, 'Reviewer ', input);
}

async function render() {
  if (window.top !== window.self) {
    const link = document.createElement('a');
    link.href = location.href;
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = 'Open Voice Agent QA in a new tab to sign in';
    view.replaceChildren(link);
    return;
  }
  const thisRender = ++latestRender;
  const isLatest = () => thisRender === latestRender;

  try {
    await loadSession();
    const [name, ...args] = location.hash.slice(1).split('/').map(decodeURIComponent);
    const pageName = Object.hasOwn(PAGES, name) ? name : 'review';
    if (!isLatest()) return;
    showHeader(pageName);
    const page = mustSignIn() ? signInPage() : await PAGES[pageName](...args);
    if (isLatest()) view.replaceChildren(page);
  } catch (err) {
    if (isLatest()) {
      view.replaceChildren();
      showMessage(err.message, true);
    }
  }
}

window.addEventListener('hashchange', () => {
  showNextMessage();
  render();
});
window.addEventListener('signedout', render);
render();
