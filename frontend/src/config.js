const envBase = (import.meta.env.VITE_API_BASE || '').trim().replace(/\/+$/, '');

export const API_BASE = envBase || `http://${window.location.hostname}:8000/api`;

export const WS_BASE = API_BASE
  .replace(/\/api$/i, '')
  .replace(/^https:/i, 'wss:')
  .replace(/^http:/i, 'ws:');

export function authHeaders(token, extra = {}) {
  const headers = { ...extra };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}
