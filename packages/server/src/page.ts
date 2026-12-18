// The player's page and what keeps it apart from the films it shows. A scene runs in the player's own origin (the player
// draws its canvas directly), so a film from someone else could call this Server as the player does. Two things stand
// against that: changes need a key that only the player's own page receives, and the page may only talk to this Server.
import { timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { KEY_HEADER } from '@mografy/core';
import { ApiError } from './errors.js';

/** Scenes load through `new Function`, Vite adds inline scripts, and films use blob: and data: pictures, fonts and workers. */
const policy = (host: string) => [
  "default-src 'self'", "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:", "media-src 'self' data: blob:", "font-src 'self' data: blob:", "worker-src 'self' blob:",
  `connect-src 'self' ws://${host} data: blob:`, "frame-src 'self'", "frame-ancestors 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'none'",
].join('; ');

/**
 * Send the page. Its key goes only to a window opening it: browsers name the purpose of every request in a header no
 * script can set, so a scene that fetches this page or puts it in a frame gets it without the key. Never stored, or a
 * scene could read it back from the HTTP cache; and no window that opened it can reach into it.
 */
export function sendPage(request: IncomingMessage, response: ServerResponse, html: string, key: string) {
  const purpose = request.headers['sec-fetch-dest'];
  const page = purpose === undefined || purpose === 'document' ? html.replace('<head>', `<head>\n    <meta name="mografy-key" content="${key}" />`) : html;
  response.writeHead(200, {
    'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', vary: 'sec-fetch-dest', 'x-content-type-options': 'nosniff',
    'content-security-policy': policy(request.headers.host ?? ''), 'cross-origin-opener-policy': 'noopener-allow-popups',
  });
  response.end(request.method === 'HEAD' ? undefined : page);
}

/** Every request that changes something needs the key. */
export function requireKey(request: IncomingMessage, key: string) {
  if (request.method === 'GET' || request.method === 'HEAD') return;
  const given = Buffer.from(String(request.headers[KEY_HEADER] ?? '')), wanted = Buffer.from(key);
  if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) {
    throw new ApiError(403, 'KEY', 'This change did not come with the player\'s key. Reload the player; if a command or the MCP server got this, it runs another Mografy version than the player: restart both.');
  }
}
