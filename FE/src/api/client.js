const TOKEN_KEY = 'momento_auth_token';

function resolveApiBase() {
  const configured = import.meta.env.VITE_API_URL;
  if (configured && configured.trim()) {
    return configured.trim().replace(/\/$/, '');
  }
  const host = typeof window !== 'undefined' ? window.location.hostname : '';
  if (host === 'localhost' || host === '127.0.0.1') {
    return 'http://localhost:5050/api';
  }
  return 'https://momento-backend-tueo.onrender.com/api';
}

export const API_BASE_URL = resolveApiBase();

export class ApiError extends Error {
  constructor(message, status, errors = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.errors = errors;
  }
}

export function getToken() {
  return sessionStorage.getItem(TOKEN_KEY);
}

export function setToken(token) {
  if (token) {
    sessionStorage.setItem(TOKEN_KEY, token);
  }
}

export function clearToken() {
  sessionStorage.removeItem(TOKEN_KEY);
}

let unauthorizedHandler = null;
export function setUnauthorizedHandler(fn) {
  unauthorizedHandler = fn;
}

async function request(method, path, body, { timeoutMs = 45000, isFormData = false } = {}) {
  const headers = {};
  const token = getToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  if (!isFormData && body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      body: isFormData ? body : body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal
    });
  } catch (err) {
    const message = err.name === 'AbortError'
      ? 'The server took too long to respond. If it just woke up, please try again in a few seconds.'
      : 'Could not reach the Momento server. Please check your connection.';
    throw new ApiError(message, 0);
  } finally {
    clearTimeout(timer);
  }

  const payload = await response.json().catch(() => null);

  if (!response.ok) {
    if (response.status === 401 && path !== '/auth/login' && path !== '/auth/signup' && path !== '/auth/demo') {
      if (typeof unauthorizedHandler === 'function') {
        unauthorizedHandler();
      }
    }
    const message = payload?.message || `Request failed (${response.status})`;
    throw new ApiError(message, response.status, payload?.errors || null);
  }

  return payload && Object.prototype.hasOwnProperty.call(payload, 'data') ? payload.data : payload;
}

export const api = {
  get: (path, opts) => request('GET', path, undefined, opts),
  post: (path, body, opts) => request('POST', path, body, opts),
  put: (path, body, opts) => request('PUT', path, body, opts),
  del: (path, opts) => request('DELETE', path, undefined, opts),
  upload: (path, formData, opts = {}) =>
    request('POST', path, formData, { timeoutMs: 120000, ...opts, isFormData: true })
};
