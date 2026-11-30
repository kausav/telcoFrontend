import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { authApi } from '../api/authApi';
import { getApiErrorMessage, getApiErrorStatus } from '../api/client';
import { RouteFallback } from '../components/RouteFallback';
import { PLATFORM_URL } from '../lib/platform';
import {
  endSession, getClaims, getEndReason, getToken, hasStoredToken, onSessionChange, secondsLeft, type SessionEndReason,
} from '../lib/session';

/** Who is signed in. `email` is only for display. */
export interface SessionUser {
  id: string;
  email: string | null;
}

const SessionContext = createContext<SessionUser | null>(null);

/** The signed-in user, or null (authentication switched off on the server, e.g. local development). */
export function useSessionUser(): SessionUser | null {
  return useContext(SessionContext);
}

type Phase =
  | { kind: 'checking' }
  | { kind: 'ready'; user: SessionUser | null }
  | { kind: 'ended'; reason: SessionEndReason }
  | { kind: 'unreachable'; message: string };

const COPY: Record<SessionEndReason, { title: string; body: string }> = {
  missing: {
    title: 'Open Source from ModelOS',
    body: 'Source uses your ModelOS sign-in. Go back to ModelOS and open Source from there.',
  },
  expired: {
    title: 'Your session has ended',
    body: 'For your security a ModelOS session lasts a limited time. Return to ModelOS and open Source again to carry on.',
  },
  invalid: {
    title: 'We could not verify your session',
    body: 'Return to ModelOS and open Source again. If this keeps happening, tell your administrator.',
  },
};

function SessionEnded({ reason }: { reason: SessionEndReason }) {
  const { title, body } = COPY[reason];
  return (
    <div className="min-h-screen w-screen flex items-center justify-center bg-[#F1F0EC] text-[#0B0B0C] px-6" role="alert">
      <div className="max-w-md w-full">
        <i className="inline-block w-[8px] h-[8px] bg-[#E31837] mb-4" aria-hidden="true" />
        <h1 className="text-2xl font-semibold mb-2">{title}</h1>
        <p className="text-[#0B0B0C]/70 mb-6">{body}</p>
        <a
          href={PLATFORM_URL}
          className="inline-flex items-center px-5 py-2.5 bg-[#0B0B0C] text-white text-sm font-medium rounded-xs hover:opacity-90 transition-opacity focus-techm"
        >
          Return to ModelOS
        </a>
      </div>
    </div>
  );
}

function Unreachable({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="min-h-screen w-screen flex items-center justify-center bg-[#F1F0EC] text-[#0B0B0C] px-6" role="alert">
      <div className="max-w-md w-full">
        <i className="inline-block w-[8px] h-[8px] bg-[#E31837] mb-4" aria-hidden="true" />
        <h1 className="text-2xl font-semibold mb-2">Source is not reachable</h1>
        <p className="text-[#0B0B0C]/70 mb-6">{message}</p>
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center px-5 py-2.5 bg-[#0B0B0C] text-white text-sm font-medium rounded-xs hover:opacity-90 transition-opacity focus-techm"
        >
          Try again
        </button>
      </div>
    </div>
  );
}

/**
 * Lets the app render only for a signed-in user. The token itself was taken from the address by captureSessionFromUrl() (main.tsx).
 *
 *  - A token is held: the server confirms it (GET /auth/me) before anything else is shown or requested.
 *  - No token: GET /auth/config tells whether this server needs one. Not needed (local development, JWT_SECRET=off): the app opens.
 *    Needed: "Open Source from ModelOS".
 *  - Later, a 401 on any call (api/client.ts) or the token's own expiry time ends the session and this screen takes over.
 */
export function SessionGate({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>({ kind: 'checking' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setPhase({ kind: 'checking' });

    const run = async () => {
      try {
        if (getToken()) {
          const me = await authApi.me();
          if (!cancelled) setPhase({ kind: 'ready', user: me.user ? { id: me.user.id, email: me.user.email ?? getClaims()?.email ?? null } : null });
          return;
        }
        if (hasStoredToken()) {                      // a token is stored but has already run out
          if (!cancelled) setPhase({ kind: 'ended', reason: 'expired' });
          return;
        }
        const config = await authApi.config();
        if (!cancelled) setPhase(config.authRequired ? { kind: 'ended', reason: getEndReason() ?? 'missing' } : { kind: 'ready', user: null });
      } catch (error) {
        if (cancelled) return;
        if (getApiErrorStatus(error) === 401) {
          const stored = getToken();
          endSession(stored === '' || (secondsLeft(stored) ?? 1) <= 0 ? 'expired' : 'invalid');
          setPhase({ kind: 'ended', reason: getEndReason() ?? 'invalid' });
        } else {
          setPhase({ kind: 'unreachable', message: getApiErrorMessage(error) });
        }
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  // The session ended while the app was open (a 401 elsewhere): swap to the sign-in screen.
  useEffect(
    () =>
      onSessionChange(() => {
        const reason = getEndReason();
        if (reason) setPhase({ kind: 'ended', reason });
        else setAttempt(n => n + 1);                 // a fresh token arrived (the platform opened Source again): check it
      }),
    [],
  );

  // End the session when the token's own expiry passes, without waiting for a request to fail.
  const signedIn = phase.kind === 'ready' && phase.user !== null;
  useEffect(() => {
    if (!signedIn) return undefined;
    const left = secondsLeft(getToken() || '');
    if (left === null) return undefined;
    const timer = window.setTimeout(() => endSession('expired'), Math.min(Math.max(left, 0) * 1000, 2 ** 31 - 1));
    return () => window.clearTimeout(timer);
  }, [signedIn]);

  if (phase.kind === 'checking') return <RouteFallback />;
  if (phase.kind === 'ended') return <SessionEnded reason={phase.reason} />;
  if (phase.kind === 'unreachable') return <Unreachable message={phase.message} onRetry={() => setAttempt(n => n + 1)} />;
  return <SessionContext.Provider value={phase.user}>{children}</SessionContext.Provider>;
}
