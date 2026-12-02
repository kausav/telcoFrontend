import axios, { AxiosError } from 'axios';
import type { ApiErrorBody } from './types';
import { setting } from '../lib/appConfig';
import { endSession, getToken, hasStoredToken, secondsLeft } from '../lib/session';

/**
 * Backend base URL, from VITE_API_HOST. The value "same-origin" (or "/") means the page and the API come from the same server, as in
 * the single-container deployment where the backend also serves this UI: requests then use relative addresses.
 */
const RAW_HOST = setting('VITE_API_HOST', import.meta.env.VITE_API_HOST as string | undefined);
/** The path the app is served under ('' for the root, '/source' when built with VITE_BASE_PATH=/source/). Same-origin requests start with it. */
const BASE: string = (import.meta.env.BASE_URL as string | undefined) || '/';
const APP_PATH: string = (BASE.startsWith('/') ? BASE : '/').replace(/\/+$/, '');
export const API_BASE_URL: string = RAW_HOST === 'same-origin' || RAW_HOST === '/' ? APP_PATH : (RAW_HOST || 'http://localhost:8000').replace(/\/+$/, '');

/** The server's address as a person should read it (the page's own address when requests are relative). */
export const API_BASE_LABEL: string = API_BASE_URL.startsWith('http') ? API_BASE_URL : (typeof window !== 'undefined' ? window.location.origin : '') + API_BASE_URL;

/** Reads are quick; the LLM-backed calls (propose, confirm, generate) pass their own, longer, timeout. */
export const DEFAULT_TIMEOUT_MS = 30_000;
export const LONG_TIMEOUT_MS = 5 * 60_000;

/**
 * The one axios instance every API module uses, so cross-cutting behaviour lives in one place.
 *
 * Interceptors go here when they are needed, for example:
 *
 *   api.interceptors.request.use(config => {
 *     config.headers.Authorization = `Bearer ${getToken()}`;
 *     return config;
 *   });
 *   api.interceptors.response.use(
 *     response => response,
 *     error => { ...refresh the token, redirect on 401, report to monitoring...; return Promise.reject(error); },
 *   );
 */
export const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: DEFAULT_TIMEOUT_MS,
  headers: { Accept: 'application/json' },
});

/**
 * The ModelOS session token is the only credential. It is read from sessionStorage on every request (never cached), so clearing storage
 * takes effect on the very next call:
 *
 *  - No token: the request is NOT sent. The session ends (Source redirects to ModelOS when deployed) and the call is rejected. This holds
 *    whatever the backend is configured to accept.
 *  - A token: it is sent as "Authorization: Bearer ...".
 *  - A 401 from the server ends the session too (expired or not accepted).
 *
 * Only the public config call (/auth/config) may go without a token.
 */
const TOKENLESS_PATHS = ['/auth/config'];

function isTokenlessPath(url: unknown): boolean {
  const path = String(url ?? '');
  return TOKENLESS_PATHS.some(p => path === p || path.startsWith(`${p}?`));
}

api.interceptors.request.use(config => {
  const token = getToken();
  if (token) {
    config.headers.set('Authorization', `Bearer ${token}`);
    return config;
  }
  if (isTokenlessPath(config.url)) return config;
  endSession(hasStoredToken() ? 'expired' : 'missing');
  return Promise.reject(new axios.CanceledError('No session token: the request was not sent.'));
});

api.interceptors.response.use(
  response => response,
  (error: unknown) => {
    if (axios.isAxiosError(error) && error.response?.status === 401 && !String(error.config?.url ?? '').startsWith('/auth/')) {
      const stored = getToken();
      if (!hasStoredToken()) endSession('missing');
      else endSession(stored === '' || (secondsLeft(stored) ?? 1) <= 0 ? 'expired' : 'invalid');
    }
    return Promise.reject(error);
  },
);

/** The structured error the backend returns ({ success: false, error: { code, message, details, request_id } }), if any. */
export function getApiErrorBody(error: unknown): ApiErrorBody['error'] | null {
  if (!axios.isAxiosError(error)) return null;
  const body = (error as AxiosError<Partial<ApiErrorBody>>).response?.data;
  return body && typeof body === 'object' && body.error && typeof body.error === 'object' ? body.error : null;
}

export function getApiErrorStatus(error: unknown): number | null {
  return axios.isAxiosError(error) ? error.response?.status ?? null : null;
}

/** A message that is fit to show a user, whatever went wrong. */
export function getApiErrorMessage(error: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (axios.isAxiosError(error)) {
    if (error.code === 'ECONNABORTED') return 'The request timed out. Please try again.';
    if (!error.response) return `Cannot reach the server at ${API_BASE_LABEL}. Check that the backend is running.`;
    const detail = getApiErrorBody(error);
    if (detail) {
      // Validation errors list the offending fields; show them instead of the generic "Request validation failed".
      if (Array.isArray(detail.details) && detail.details.length > 0) {
        const fields = (detail.details as { field?: string | null; message?: string }[])
          .map(item => (item.field ? `${item.field}: ${item.message ?? 'invalid'}` : item.message ?? ''))
          .filter(Boolean);
        if (fields.length) return `${detail.message}: ${fields.slice(0, 3).join('; ')}`;
      }
      return detail.message || fallback;
    }
    return error.message || fallback;
  }
  return error instanceof Error && error.message ? error.message : fallback;
}
