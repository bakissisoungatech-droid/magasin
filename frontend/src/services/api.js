import { readSessionToken, readStoredStructure } from '../storage/authStorage';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

export async function apiRequest(endpoint, options = {}) {
  const token = readSessionToken();
  const structure = readStoredStructure();

  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  if (structure?.id && !headers['x-structure-id']) {
    headers['x-structure-id'] = structure.id;
  }

  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    ...options,
    headers,
  });

  const payload = await response.json().catch(() => ({}));

  if (!response.ok) {
    const err = new Error(payload.message || `Erreur HTTP ${response.status}`);
    err.status = response.status;
    err.erreurs = payload.erreurs || null;
    throw err;
  }

  return payload;
}