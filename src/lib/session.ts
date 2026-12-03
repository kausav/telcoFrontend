// The user's ModelOS session inside this module.
//
// The ModelOS platform signs a JWT for the signed-in user and opens Source with it in the address, e.g. /source#token=<jwt>
// (a "?token=" query is accepted as well). On start-up the app takes the token out of the address, keeps it for this browser tab only
// (sessionStorage: gone when the tab is closed, never shared with other tabs or sites) and sends it as "Authorization: Bearer <token>".
// The server is the one that verifies it. What is decoded here (the expiry, the e-mail) is read for display and timing only and is never
// trusted for access decisions.
//
// Nothing in this file talks to the server, so api/client.ts can import it.

const STORAGE_KEY = 'modelos.session.token';
const TOKEN_PARAM = 'access_token';
/** A JWT is three base64url parts separated by dots. Anything else in the address is ignored, not stored. */
const JWT_SHAPE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*$/;

export type SessionEndReason = 'missing' | 'expired' | 'invalid';

export interface SessionClaims {
  userId: string;
  email: string | null;
  /** Expiry, seconds since the epoch. */
  exp: number | null;
}

type Listener = () => void;
const listeners = new Set<Listener>();
let endReason: SessionEndReason | null = null;
// The in-memory copy is used ONLY when sessionStorage cannot be used at all (blocked, private modes, embedded frames). While storage works,
// it is the single source of truth: clearing it (the browser's "Clear storage", or another script) ends the session on the next request.
let memoryToken = '';

function readStored(): string {
  try {
    return window.sessionStorage.getItem(STORAGE_KEY) ?? '';
  } catch {
    return memoryToken;
  }
}

function writeStored(token: string): void {
  try {
    if (token) window.sessionStorage.setItem(STORAGE_KEY, token);
    else window.sessionStorage.removeItem(STORAGE_KEY);
    memoryToken = '';
  } catch {
    memoryToken = token;                       // storage unavailable: keep this page working from memory
  }
}

function emit(): void {
  listeners.forEach(listener => listener());
}

/** Decode the payload of a JWT without verifying it. Returns null when it is not a readable token. */
export function decodeClaims(token: string): SessionClaims | null {
  if (!JWT_SHAPE.test(token)) return null;
  try {
    const b64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = new TextDecoder().decode(Uint8Array.from(atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '=')), c => c.charCodeAt(0)));
    const claims = JSON.parse(json) as Record<string, unknown>;
    if (typeof claims.userId !== 'string' || !claims.userId) return null;
    return {
      userId: claims.userId,
      email: typeof claims.email === 'string' && claims.email ? claims.email : null,
      exp: typeof claims.exp === 'number' ? claims.exp : null,
    };
  } catch {
    return null;
  }
}

/** Seconds until the token expires (negative when it already has); null when it carries no expiry. */
export function secondsLeft(token: string, now: number = Date.now()): number | null {
  const claims = decodeClaims(token);
  return claims?.exp != null ? claims.exp - Math.floor(now / 1000) : null;
}

/**
 * Take the token out of an address. Looks in the #fragment first (it is never sent to any server or written to a request log), then in
 * the ?query. Returns the token (or '') and the address with the token removed, other parameters kept.
 */
export function extractToken(href: string): { token: string; cleanHref: string } {
  const url = new URL(href);
  let token = '';

  const hash = url.hash.replace(/^#/, '');
  if (hash) {
    const params = new URLSearchParams(hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : hash);
    if (params.has(TOKEN_PARAM)) {
      token = params.get(TOKEN_PARAM) ?? '';
      params.delete(TOKEN_PARAM);
      const rest = params.toString();
      url.hash = hash.includes('?') ? (rest ? `${hash.slice(0, hash.indexOf('?'))}?${rest}` : hash.slice(0, hash.indexOf('?'))) : rest;
    }
  }
  if (url.searchParams.has(TOKEN_PARAM)) {
    token = token || (url.searchParams.get(TOKEN_PARAM) ?? '');
    url.searchParams.delete(TOKEN_PARAM);
  }
  return { token: token.trim(), cleanHref: url.pathname + url.search + url.hash };
}

let watching = false;

/**
 * Call once, before the app renders. Moves a token found in the address into the session and removes it from the address bar and the
 * history entry. A newer token replaces the old one (the platform opens Source again with a fresh one after expiry). When the platform
 * sends the already-open tab to a new "#token=" address the page is not reloaded, so the address is watched for that as well.
 */
export function captureSessionFromUrl(): void {
  if (typeof window === 'undefined') return;
  if (!watching) {
    watching = true;
    window.addEventListener('hashchange', captureSessionFromUrl);
  }
  let found = '';
  let cleanHref = '';
  try {
    ({ token: found, cleanHref } = extractToken(window.location.href));
  } catch {
    return;
  }
  const current = window.location.pathname + window.location.search + window.location.hash;
  if (cleanHref !== current) window.history.replaceState(window.history.state, '', cleanHref);
  if (found && JWT_SHAPE.test(found)) {
    writeStored(found);
    endReason = null;
    emit();
  }
}

/** The token to send, or '' when there is none or it has run out (the server would refuse it anyway). */
export function getToken(): string {
  const token = readStored();
  if (!token) return '';
  const left = secondsLeft(token);
  return left !== null && left <= 0 ? '' : token;
}

/** The claims of the stored token (for showing who is signed in), or null. */
export function getClaims(): SessionClaims | null {
  const token = readStored();
  return token ? decodeClaims(token) : null;
}

export function hasStoredToken(): boolean {
  return readStored() !== '';
}

/** Why the session is over, or null while it is not. */
export function getEndReason(): SessionEndReason | null {
  return endReason;
}

/** Forget the token. `reason` tells the sign-in screen what to say. */
export function endSession(reason: SessionEndReason): void {
  writeStored('');
  endReason = reason;
  emit();
}

export function onSessionChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
