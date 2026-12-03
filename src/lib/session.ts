// The user's ModelOS session inside this module.
//
// The ModelOS platform signs a JWT for the signed-in user and sets it in the cookie "modelos_access_token". The browser sends that cookie
// with every request to this app's own address, so nothing in the page reads, stores or forwards the token (and nothing is put in the
// address bar). The server is the one that verifies it. All this module keeps is why the session ended, so the sign-in screen can say so.
//
// Nothing in this file talks to the server, so api/client.ts can import it.

export type SessionEndReason = 'missing' | 'expired' | 'invalid';

type Listener = () => void;
const listeners = new Set<Listener>();
let endReason: SessionEndReason | null = null;

/** The server's word for what is wrong with the session (the X-Session-Problem header of a 401). Anything else counts as "invalid". */
export function toEndReason(value: unknown): SessionEndReason {
  const word = String(value ?? '').trim().toLowerCase();
  return word === 'missing' || word === 'expired' ? word : 'invalid';
}

/** Why the session is over, or null while it is not. */
export function getEndReason(): SessionEndReason | null {
  return endReason;
}

/** The session is over. `reason` tells the sign-in screen what to say. */
export function endSession(reason: SessionEndReason): void {
  endReason = reason;
  listeners.forEach(listener => listener());
}

/** Forget an earlier end (the session is being checked again). */
export function resetSession(): void {
  endReason = null;
}

export function onSessionChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
