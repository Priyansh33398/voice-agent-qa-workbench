import { getUsers, addUser, deleteUser, setUserPassword } from './api.js';
import { el, field, select, table, deleteButton, handle, openPage } from './dom.js';
import { getUser, isAdmin } from './session.js';
import { MIN_PASSWORD, passwordBox } from './sign-in.js';

const PASSWORD_HINT = `At least ${MIN_PASSWORD} characters`;

export async function teamPage() {
  if (!isAdmin()) return el('p', {}, 'Only an admin can manage the team.');
  const users = await getUsers();
  return el('section', {},
    el('h2', {}, 'Team'),
    users.length
      ? table(['Name', 'Role', 'Added', ''], users.map(userRow))
      : el('p', {}, 'There are no accounts, so anyone using this computer can use the app without signing in. '
        + 'Adding the first account turns sign-in on. That account is an admin.'),
    addForm(users.length === 0),
    users.length > 0 && passwordForm(users));
}

function userRow(user) {
  const remove = deleteButton('Delete', async () => {
    await deleteUser(user.id);
    openPage('#team', `${user.name} deleted. Their labels are still there.`);
  });
  return [
    user.name,
    user.isAdmin ? 'Admin' : 'Reviewer',
    new Date(user.createdAt).toLocaleDateString(),
    user.id === getUser()?.id ? 'You' : remove,
  ];
}

function addForm(isFirst) {
  const name = el('input', { required: true, maxLength: 60, autocomplete: 'off' });
  const password = passwordBox();
  const role = select([['reviewer', 'Reviewer'], ['admin', 'Admin']]);
  const submit = handle(async () => {
    const user = await addUser({ name: name.value, password: password.value, isAdmin: role.value === 'admin' });
    openPage('#team', isFirst
      ? `Sign-in is on. Sign in as ${user.name}.`
      : `${user.name} can sign in now. Give them the password, and ask them to change it.`);
  });
  return el('form', { onsubmit: submit },
    el('h3', {}, isFirst ? 'Add the first account' : 'Add an account'),
    el('div', { className: 'toolbar' },
      field('Name', name),
      field('Password', password, PASSWORD_HINT),
      !isFirst && field('Role', role, 'Admins also manage agents and accounts, and can delete'),
      el('button', { type: 'submit', className: 'primary' }, 'Add')));
}

function passwordForm(users) {
  const user = select(users.map(({ id, name }) => [id, name]));
  const password = passwordBox();
  const submit = handle(async () => {
    const { name } = users.find(({ id }) => id === Number(user.value));
    await setUserPassword(user.value, password.value);
    openPage('#team', `The password of ${name} is changed, and they are signed out everywhere.`);
  });
  return el('form', { onsubmit: submit },
    el('h3', {}, 'Set a new password for someone'),
    el('div', { className: 'toolbar' },
      field('Account', user),
      field('New password', password, PASSWORD_HINT),
      el('button', { type: 'submit' }, 'Set password')));
}
