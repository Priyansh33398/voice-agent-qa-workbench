import { signIn, changePassword } from './api.js';
import { el, field, handle, openPage } from './dom.js';
import { getUser } from './session.js';

export const MIN_PASSWORD = 12;

export function passwordBox(isNew = true) {
  return el('input', {
    type: 'password',
    required: true,
    maxLength: 200,
    autocomplete: isNew ? 'new-password' : 'current-password',
    ...(isNew && { minLength: MIN_PASSWORD }),
  });
}

export function signInPage() {
  const name = el('input', { required: true, maxLength: 60, autocomplete: 'username' });
  const password = passwordBox(false);
  const submit = handle(async () => {
    try {
      await signIn(name.value, password.value);
    } catch (err) {
      password.value = '';
      throw err;
    }
    openPage(location.hash || '#review');
  });
  return el('form', { className: 'card', onsubmit: submit },
    el('h2', {}, 'Sign in'),
    field('Name', name),
    field('Password', password),
    el('button', { type: 'submit', className: 'primary' }, 'Sign in'));
}

export function accountPage() {
  const user = getUser();
  if (!user) return el('p', {}, 'This app is used without accounts. ', el('a', { href: '#team' }, 'Go to Team'));

  const current = passwordBox(false);
  const next = passwordBox();
  const submit = handle(async () => {
    await changePassword(current.value, next.value);
    openPage('#account', 'Password changed. Your other devices are signed out.');
  });
  return el('form', { className: 'card', onsubmit: submit },
    el('h2', {}, 'Change your password'),
    el('p', { className: 'muted' }, `${user.name}, ${user.isAdmin ? 'admin' : 'reviewer'}`),
    field('Current password', current),
    field('New password', next, `At least ${MIN_PASSWORD} characters`),
    el('button', { type: 'submit', className: 'primary' }, 'Change password'));
}
