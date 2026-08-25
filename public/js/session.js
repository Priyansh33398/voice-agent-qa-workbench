import { getSession } from './api.js';

let session = { signInRequired: true, user: null };

export async function loadSession() {
  session = await getSession();
  return session;
}

export const getUser = () => session.user;
export const mustSignIn = () => session.signInRequired && !session.user;

export const isAdmin = () => (session.signInRequired ? Boolean(session.user?.isAdmin) : true);

export function getReviewer() {
  return session.user ? session.user.name : (localStorage.getItem('reviewer') || '');
}
