import axios, { AxiosError } from 'axios';
import type { ApiErrorBody } from './types';
import { setting } from '../lib/appConfig';
import { devToken } from '../lib/devToken';
import { endSession, toEndReason, type SessionEndReason } from '../lib/session';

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
 * The user's ModelOS session is the cookie "modelos_access_token", which the browser sends on its own to this app's address (the page never
 * reads it). `withCredentials` makes it travel as well when the API is on another listed address (local development against a separate backend).
 */
export const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: DEFAULT_TIMEOUT_MS,
  headers: { Accept: 'application/json' },
  withCredentials: true,
});

/** Local development only (lib/devToken.ts): on localhost, where there is no cookie, send the token set with `npm run dev-token` as a bearer header. */
api.interceptors.request.use(config => {
  const token = devToken();
  if (token) config.headers.set('Authorization', `Bearer ${token}`);
  return config;
});

/** Why the server refused the session, from the X-Session-Problem header of a 401 ("missing", "expired", otherwise "invalid"). */
export function getSessionProblem(error: unknown): SessionEndReason {
  return toEndReason(axios.isAxiosError(error) ? error.response?.headers?.['x-session-problem'] : undefined);
}

/**
 * A 401 means the server no longer accepts the session: the cookie is gone, it ran out, or it is not one this server trusts. End the session
 * (Source then returns the user to ModelOS) instead of leaving a screen full of failing requests. The session call (/auth/me) is exempt: the
 * gate handles it itself.
 */
api.interceptors.response.use(
  response => response,
  (error: unknown) => {
    if (axios.isAxiosError(error) && error.response?.status === 401 && !String(error.config?.url ?? '').startsWith('/auth/')) {
      endSession(getSessionProblem(error));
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
