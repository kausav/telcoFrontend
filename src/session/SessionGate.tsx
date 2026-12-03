import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { authApi, type AuthMe } from '../api/authApi';
import { getApiErrorMessage, getApiErrorStatus, getSessionProblem } from '../api/client';
import { RouteFallback } from '../components/RouteFallback';
import { isLocalHost, platformHome } from '../lib/platform';
import { endSession, getEndReason, onSessionChange, resetSession, type SessionEndReason } from '../lib/session';

/** Who is signed in. `email` is only for display; `expiresAt` (seconds since the epoch) says when the session needs checking again. */
export interface SessionUser {
  id: string;
  email: string | null;
  expiresAt: number | null;
}

const userOf = (me: AuthMe | null | undefined): SessionUser | null =>
  me?.user && typeof me.user.id === 'string' ? { id: me.user.id, email: me.user.email ?? null, expiresAt: me.user.expiresAt ?? null } : null;

/** The server accepts a token a little past its expiry (clock skew between pods), so check again a little after it. */
const RECHECK_AFTER_EXPIRY_SECONDS = 35;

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
    body: 'No ModelOS session was found, so Source cannot start. Go back to ModelOS and open Source from there.',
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

/** When Source last sent the user to ModelOS, kept for this tab, so a session that never reaches Source cannot bounce the user back and forth. */
const REDIRECT_KEY = 'modelos.source.sent_to_platform_at';
const REDIRECT_PAUSE_MS = 30_000;

/** True when the user may be sent to ModelOS now (and notes that they were); false when that already happened moments ago. */
function mayRedirect(): boolean {
  try {
    const last = Number(window.sessionStorage.getItem(REDIRECT_KEY) ?? 0);
    if (Date.now() - last < REDIRECT_PAUSE_MS) return false;
    window.sessionStorage.setItem(REDIRECT_KEY, String(Date.now()));
  } catch {
    /* storage unavailable: nothing to remember, send them */
  }
  return true;
}

/**
 * The session is over (signed out in ModelOS, expired, or no session was found). Deployed, the user is sent straight to the ModelOS platform at
 * the origin, which signs them in and opens Source again. On a developer's machine there is no platform next door, so the explanation stays on
 * screen. If the user was sent to ModelOS only moments ago and is back without a session, the explanation stays too, with a hint for the administrator.
 */
function SessionEnded({ reason }: { reason: SessionEndReason }) {
  const { title, body } = COPY[reason];
  const [redirect] = useState(() => !isLocalHost() && mayRedirect());
  const bouncedBack = !redirect && !isLocalHost();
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
        {isLocalHost() && (
          <p className="text-[#0B0B0C]/70 mb-6">
            Running on this computer? Give the page a token with <code>npm run dev-token -- &lt;token&gt;</code>, or start the backend with <code>JWT_SECRET=off</code>.
          </p>
        )}
        {bouncedBack && (
          <p className="text-[#0B0B0C]/70 mb-6">
            You were just sent to ModelOS, but your session did not reach Source. If this keeps happening, tell your administrator.
          </p>
        )}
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

/**
 * Lets the app render only for a signed-in user. The session is the cookie "modelos_access_token" the ModelOS platform set; the browser sends it
 * with every request, so the page never sees the token and only asks the server who it belongs to.
 *
 *  - GET /auth/me answers with the user: the app opens. It answers with no user (authentication switched off, local development with
 *    JWT_SECRET=off): the app opens as well.
 *  - It answers 401 (no cookie, expired, not verifiable): the session has ended. Deployed, the user is sent back to ModelOS; locally the
 *    "Open Source from ModelOS" screen shows, worded by the reason the server gave.
 *  - If that call cannot be read at all (not routed to this service, an older backend, a network problem) the app still opens when deployed,
 *    because the backend checks every real call; on a developer's machine the real connection problem is shown.
 *  - Later, a 401 on any call (api/client.ts) ends the session. Shortly after the session's expiry time the server is asked again, because the
 *    platform may have renewed the cookie meanwhile.
 */
export function SessionGate({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>({ kind: 'checking' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    resetSession();
    setPhase({ kind: 'checking' });

    const run = async () => {
      try {
        const me = await authApi.me();
        if (!cancelled) setPhase({ kind: 'ready', user: userOf(me) });
      } catch (error) {
        if (cancelled) return;
        if (getApiErrorStatus(error) === 401) {
          endSession(getSessionProblem(error));
          setPhase({ kind: 'ended', reason: getEndReason() ?? 'invalid' });
        } else if (isLocalHost() && !getApiErrorStatus(error)) {
          setPhase({ kind: 'unreachable', message: getApiErrorMessage(error) });     // developer machine: show the real connection problem
        } else {
          setPhase({ kind: 'ready', user: null });                                   // the session call could not be read: the first real call decides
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
      }),
    [],
  );

  // On the sign-in screen, coming back to this tab (after going to ModelOS and signing in again) checks the session again.
  const ended = phase.kind === 'ended';
  useEffect(() => {
    if (!ended) return undefined;
    const back = () => {
      if (document.visibilityState === 'visible') setAttempt(n => n + 1);
    };
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [ended]);

  // Ask the server again just after the session's own expiry time, without waiting for a request to fail. A renewed cookie keeps the app
  // open (the new expiry is picked up); a refused one ends the session. A network failure changes nothing: the next call will tell.
  const expiresAt = phase.kind === 'ready' ? phase.user?.expiresAt ?? null : null;
  useEffect(() => {
    if (expiresAt === null) return undefined;
    const wait = Math.min(Math.max(expiresAt + RECHECK_AFTER_EXPIRY_SECONDS - Date.now() / 1000, 1) * 1000, 2 ** 31 - 1);
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const user = userOf(await authApi.me());
        if (!cancelled) setPhase(current => (current.kind === 'ready' ? { kind: 'ready', user } : current));
      } catch (error) {
        if (!cancelled && getApiErrorStatus(error) === 401) endSession(getSessionProblem(error));
      }
    }, wait);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [expiresAt]);

  if (phase.kind === 'checking') return <RouteFallback />;
  if (phase.kind === 'ended') return <SessionEnded reason={phase.reason} />;
  if (phase.kind === 'unreachable') return <Unreachable message={phase.message} onRetry={() => setAttempt(n => n + 1)} />;
  return <SessionContext.Provider value={phase.user}>{children}</SessionContext.Provider>;
}
