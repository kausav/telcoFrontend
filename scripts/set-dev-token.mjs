#!/usr/bin/env node
// LOCAL DEVELOPMENT ONLY. Gives the page a ModelOS session token to send as "Authorization: Bearer ..." when you run it on localhost,
// where the platform cannot set the modelos_access_token cookie.
//
//   npm run dev-token -- <token>            writes VITE_DEV_TOKEN=<token> to .env.local (the dev server restarts by itself)
//   npm run dev-token -- --clear            removes it
//
// <token> can be the bare JWT, "Bearer <jwt>", or anything that contains "modelos_access_token=<jwt>" (a Cookie header, a copied curl).
// The token is never printed. .env.local is not committed (.gitignore covers .env*) and the value is not compiled into a build.
// The backend must be able to verify the token: run it with the platform's JWT_SECRET, or with JWT_SECRET=off (then no token is needed at all).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const KEY = 'VITE_DEV_TOKEN';
const FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '.env.local');
const JWT = /[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/;

const fail = message => { console.error(`dev-token: ${message}`); process.exit(1); };

/** The token inside whatever was pasted, or ''. */
export function findToken(input) {
  const text = String(input ?? '').trim();
  const cookie = /modelos_access_token=([^;\s'"]+)/.exec(text);
  const candidate = cookie ? cookie[1] : text.replace(/^bearer\s+/i, '').replace(/^["']|["']$/g, '');
  const found = JWT.exec(candidate);
  return found && found[0] === candidate.trim() ? found[0] : (cookie || /^bearer\s+/i.test(text) ? (JWT.exec(candidate)?.[0] ?? '') : '');
}

/** The claims of a token, unverified (for showing who it is for and when it ends). */
export function claimsOf(token) {
  try { return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')); } catch { return null; }
}

/** The .env.local text with KEY set to value (or removed when value is ''), every other line left as it was. */
export function withKey(text, value) {
  const lines = text === '' ? [] : text.replace(/\r?\n$/, '').split(/\r?\n/);
  const kept = lines.filter(line => !new RegExp(`^\\s*${KEY}\\s*=`).test(line));
  if (value) kept.push(`${KEY}=${value}`);
  return kept.length ? kept.join('\n') + '\n' : '';
}

function main(args) {
  const current = existsSync(FILE) ? readFileSync(FILE, 'utf8') : '';
  if (args.includes('--clear')) {
    writeFileSync(FILE, withKey(current, ''));
    console.log('dev-token: removed. The page now relies on the ModelOS cookie (or JWT_SECRET=off on the backend).');
    return;
  }
  if (args.length === 0 || args.includes('--help') || args.includes('-h')) fail('usage: npm run dev-token -- <token>   (or --clear)');
  const token = findToken(args.join(' '));
  if (!token) fail('that does not contain a session token (a JWT: three parts separated by dots).');
  const claims = claimsOf(token);
  if (!claims) fail('the token could not be read.');
  const left = typeof claims.exp === 'number' ? claims.exp - Math.floor(Date.now() / 1000) : null;
  if (left !== null && left <= 0) fail(`that token expired ${new Date(claims.exp * 1000).toLocaleString()}. Copy a fresh one from ModelOS.`);
  writeFileSync(FILE, withKey(current, token));
  const who = [claims.email, claims.userId].find(v => typeof v === 'string' && v) ?? 'unknown user';
  const until = left === null ? 'no expiry' : `valid for about ${left >= 3600 ? `${Math.round(left / 360) / 10} hours` : `${Math.max(1, Math.round(left / 60))} minutes`}`;
  console.log(`dev-token: saved for ${who} (${until}) in .env.local. The dev server picks it up by restarting; reload the page.`);
  console.log('           On localhost the page now sends it as "Authorization: Bearer ...". Rerun this when it expires.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
