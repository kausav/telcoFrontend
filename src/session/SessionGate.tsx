import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { authApi } from '../api/authApi';
import { getApiErrorMessage, getApiErrorStatus } from '../api/client';
import { RouteFallback } from '../components/RouteFallback';
import { isLocalHost, platformHome } from '../lib/platform';
import {
  endSession, getClaims, getEndReason, getToken, hasStoredToken, onSessionChange, secondsLeft, type SessionEndReason,
} from '../lib/session';

/** Who is signed in. `email` is only for display. */
export interface SessionUser {
  id: string;
  email: string | null;
}

const SessionContext = createContext<SessionUser | null>(null);

/** The signed-in user (read from the session token for display). */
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
    body: 'No ModelOS session token was passed to Source, so it cannot start. Go back to ModelOS and open Source from there.',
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

/**
 * The session is over (signed out in ModelOS, expired, or no token was passed). Deployed, the user is sent straight to the ModelOS platform at
 * the origin, which signs them in and opens Source again. On a developer's machine there is no platform next door, so the explanation stays on screen.
 */
function SessionEnded({ reason }: { reason: SessionEndReason }) {
  const { title, body } = COPY[reason];
  const redirect = !isLocalHost();
  useEffect(() => {
    if (redirect) window.location.replace(platformHome());
  }, [redirect]);
  if (redirect) return <RouteFallback />;
  return (
    <div className="min-h-screen w-screen flex items-center justify-center bg-[#F1F0EC] text-[#0B0B0C] px-6" role="alert">
      <div className="max-w-md w-full">
        <i className="inline-block w-[8px] h-[8px] bg-[#E31837] mb-4" aria-hidden="true" />
        <h1 className="text-2xl font-semibold mb-2">{title}</h1>
        <p className="text-[#0B0B0C]/70 mb-6">{body}</p>
        <a
          href={platformHome()}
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

/** The user the page can name from its own token (display only; the server decides who may do what). */
function userFromToken(): SessionUser | null {
  const claims = getClaims();
  return claims ? { id: claims.userId, email: claims.email } : null;
}

/**
 * Lets the app render only when the ModelOS platform passed a session token. This does not depend on how the backend is configured: no token
 * means no Source, even if the backend would accept calls without one.
 *
 *  - No token (never passed, cleared, or already expired): the session has ended. Deployed, the user is sent back to ModelOS; locally the
 *    "No ModelOS session token was passed" screen shows. No API call is made.
 *  - A token is held: the server confirms it (GET /auth/me) before anything else is shown or requested. If that call cannot be read at all
 *    (not routed to this service, an older backend, a network problem) the app still opens, because the backend checks every real call.
 *  - Later, a 401 on any call (api/client.ts) or the token's own expiry time ends the session and the screen above takes over.
 */
export function SessionGate({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>({ kind: 'checking' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setPhase({ kind: 'checking' });

    const run = async () => {
      if (!getToken()) {
        // Nothing to send: end here without calling the backend.
        setPhase({ kind: 'ended', reason: getEndReason() ?? (hasStoredToken() ? 'expired' : 'missing') });
        return;
      }
      try {
        const me = await authApi.me();
        const u = me?.user;
        if (!cancelled) setPhase({ kind: 'ready', user: u && typeof u.id === 'string' ? { id: u.id, email: u.email ?? getClaims()?.email ?? null } : userFromToken() });
      } catch (error) {
        if (cancelled) return;
        if (getApiErrorStatus(error) === 401) {
          const stored = getToken();
          endSession(stored === '' || (secondsLeft(stored) ?? 1) <= 0 ? 'expired' : 'invalid');
          setPhase({ kind: 'ended', reason: getEndReason() ?? 'invalid' });
        } else if (isLocalHost() && !getApiErrorStatus(error)) {
          setPhase({ kind: 'unreachable', message: getApiErrorMessage(error) });     // developer machine: show the real connection problem
        } else {
          setPhase({ kind: 'ready', user: userFromToken() });                       // the session call could not be read: the first real call decides
        }
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  // The session ended while the app was open (a 401 elsewhere), or a fresh token arrived.
  useEffect(
    () =>
      onSessionChange(() => {
        const reason = getEndReason();
        if (reason) setPhase({ kind: 'ended', reason });
        else setAttempt(n => n + 1);                 // a fresh token arrived (the platform opened Source again): check it
      }),
    [],
  );

  const signedIn = phase.kind === 'ready';
  // The token is removed while the app is open (storage cleared in the browser's tools, or by another script): end the session at once.
  // Clearing storage raises no event on the same page, so look for it every second and whenever the tab comes back into view.
  useEffect(() => {
    if (!signedIn) return undefined;
    const verify = () => {
      if (!getToken()) endSession(hasStoredToken() ? 'expired' : 'missing');
    };
    const timer = window.setInterval(verify, 1000);
    window.addEventListener('focus', verify);
    document.addEventListener('visibilitychange', verify);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', verify);
      document.removeEventListener('visibilitychange', verify);
    };
  }, [signedIn]);

  // End the session when the token's own expiry passes, without waiting for a request to fail.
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
