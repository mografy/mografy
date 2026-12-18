// The browser's end of the Server contract; both clients share it through @mografy/core.
import { apiPath, projectHeaders, readApiResponse, sendApi, sendBody, takePageKey } from '@mografy/core/browser';

export { apiPath, projectHeaders, readApiResponse };
// At import, so the key has left the page before the first scene runs.
const hasKey = takePageKey();

/** A page older than its Server (restarted, updated) holds the old key: reload it. */
async function answer<T>(response: Response) {
  if (response.status === 403 && hasKey) {
    const refused = await response.clone().json().catch(() => ({})) as { error?: { code?: string } };
    if (refused.error?.code === 'KEY') location.reload();
  }
  return readApiResponse<T>(response);
}
/** A request from this page to the Server that served it. */
export const callApi = async <T>(path: string, method = 'GET', payload?: unknown, projectDir?: string) => answer<T>(await sendApi('', path, method, payload, projectDir));
/** Upload a file or picture as it is. */
export const uploadApi = async <T>(path: string, body: Blob, contentType = 'application/octet-stream', projectDir?: string) => answer<T>(await sendBody('', path, 'POST', body, contentType, projectDir));
