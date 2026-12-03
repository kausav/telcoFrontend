import { isLocalHost } from './platform';

/**
 * LOCAL DEVELOPMENT ONLY: a session token to send as "Authorization: Bearer ..." when the ModelOS cookie is not there (the page is on localhost,
 * where the platform cannot set it). Set it with `npm run dev-token -- <token>` (scripts/set-dev-token.mjs), which writes VITE_DEV_TOKEN to .env.local.
 *
 * It does nothing in a build (`import.meta.env.DEV` is false there, so the value is not even compiled in) and nothing on any host but localhost.
 */
const FROM_ENV: string | undefined = import.meta.env.DEV ? (import.meta.env.VITE_DEV_TOKEN as string | undefined) : undefined;

const JWT_SHAPE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*$/;

/** The local development token, or '' when none is set (or this is not a local development page). */
export function devToken(): string {
  const token = (FROM_ENV ?? '').trim();
  return token !== '' && isLocalHost() && JWT_SHAPE.test(token) ? token : '';
}
