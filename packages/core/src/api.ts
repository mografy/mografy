// The HTTP contract between the player's Server and its clients (the CLI and the browser).
export const API_PREFIX = '/__mografy';
/** Names the project a request is meant for; the Server answers 409 when another project is open. */
export const PROJECT_HEADER = 'x-mografy-project';
export const apiPath = (path: string) => `${API_PREFIX}/${path}`;
export const projectHeaders = (dir: string | undefined): Record<string, string> => dir ? { [PROJECT_HEADER]: encodeURIComponent(dir) } : {};

/** Every request that changes something carries the Server's key here; without it the Server answers 403 KEY. */
export const KEY_HEADER = 'x-mografy-key';
/** Kept now: a scene runs in the player's origin and could put its own function in place of `fetch` to read the key. */
const request = globalThis.fetch;
/** The key of the Server this page came from (browser), and those of the Servers found through their record files (Node). */
let pageKey: string | undefined;
const serverKeys = new Map<string, string>();
export function rememberServerKey(url: string, key: string | undefined) { if (key) serverKeys.set(new URL(url).origin, key); }
/** Take the key out of the page that carries it, before any scene runs. Whether this page has one. */
export function takePageKey() {
  // Node tests import the player's modules without a page.
  const meta = typeof document === 'undefined' ? null : document.querySelector<HTMLMetaElement>('meta[name="mografy-key"]');
  if (meta) { pageKey = meta.content; meta.remove(); }
  return pageKey !== undefined;
}
export function keyHeaders(origin: string): Record<string, string> {
  const key = origin ? serverKeys.get(new URL(origin).origin) : pageKey;
  return key ? { [KEY_HEADER]: key } : {};
}

/** One JSON and error contract for every client. */
export async function readApiResponse<T>(response: Response): Promise<T> {
  const data = await response.json().catch(() => ({})) as T & { error?: { message?: string } };
  if (!response.ok) throw new Error(data.error?.message ?? `HTTP ${response.status}`);
  return data;
}

/** Send a request; the caller reads the response, which lets it treat a status such as 409 specially. */
export function sendApi(origin: string, path: string, method: string = 'GET', payload?: unknown, projectDir?: string): Promise<Response> {
  return sendBody(origin, path, method, payload === undefined ? undefined : JSON.stringify(payload), payload === undefined ? undefined : 'application/json', projectDir);
}
/** Like sendApi, with the body as it is (an uploaded file). */
export function sendBody(origin: string, path: string, method: string, body?: BodyInit, contentType?: string, projectDir?: string): Promise<Response> {
  return request(origin ? new URL(apiPath(path), origin) : apiPath(path), {
    method, headers: { ...projectHeaders(projectDir), ...(method === 'GET' ? {} : keyHeaders(origin)), ...(contentType ? { 'content-type': contentType } : {}) },
    ...(body === undefined ? {} : { body }),
  });
}
export async function callApi<T>(origin: string, path: string, method?: string, payload?: unknown, projectDir?: string): Promise<T> {
  return readApiResponse<T>(await sendApi(origin, path, method, payload, projectDir));
}
