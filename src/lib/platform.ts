import { setting } from './appConfig';

/**
 * The ModelOS platform this application is a module of ("Source" is this module's name inside it). The ModelOS logo in the header
 * links here. Set VITE_PLATFORM_URL in .env to change it.
 */
export const PLATFORM_URL: string =
  setting('VITE_PLATFORM_URL', import.meta.env.VITE_PLATFORM_URL as string | undefined) || 'http://modelos-dashboard.s3-website.ap-south-1.amazonaws.com/#/';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/** True on a developer's machine, where there is no ModelOS platform next door. */
export function isLocalHost(): boolean {
  return typeof window === 'undefined' || LOCAL_HOSTS.has(window.location.hostname);
}

/**
 * Where a user goes when their session ends (signed out in ModelOS, expired, or never signed in). Deployed, Source lives at <origin>/source and
 * the ModelOS platform at <origin>, so this is the origin the page was loaded from. On a developer's machine (localhost) it is PLATFORM_URL.
 */
export function platformHome(): string {
  return isLocalHost() ? PLATFORM_URL : `${window.location.origin}/`;
}
