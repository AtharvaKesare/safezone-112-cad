const envBase = (import.meta.env.VITE_API_BASE || '').trim().replace(/\/+$/, '');

export const API_BASE = envBase || `http://${window.location.hostname}:8000/api`;

export function authHeaders(token, extra = {}) {
  const headers = { ...extra };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}
