const STRUCTURE_KEY = 'sounga_structure_active';
const SESSION_USER_KEY = 'sounga_session_user';
const SESSION_TOKEN_KEY = 'sounga_session_token';

export function readStoredStructure() {
  try {
    const raw = localStorage.getItem(STRUCTURE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function writeStoredStructure(structure) {
  if (!structure) {
    localStorage.removeItem(STRUCTURE_KEY);
    return;
  }
  localStorage.setItem(STRUCTURE_KEY, JSON.stringify(structure));
}

export function clearStoredStructure() {
  localStorage.removeItem(STRUCTURE_KEY);
}

export function readSessionUser() {
  try {
    const raw = sessionStorage.getItem(SESSION_USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function readSessionToken() {
  return sessionStorage.getItem(SESSION_TOKEN_KEY) || null;
}

export function writeSessionAuth({ utilisateur, token }) {
  if (utilisateur) {
    sessionStorage.setItem(SESSION_USER_KEY, JSON.stringify(utilisateur));
  }
  if (token) {
    sessionStorage.setItem(SESSION_TOKEN_KEY, token);
  }
}

export function clearSessionAuth() {
  sessionStorage.removeItem(SESSION_USER_KEY);
  sessionStorage.removeItem(SESSION_TOKEN_KEY);
}