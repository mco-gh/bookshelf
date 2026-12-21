// Shared shelves live in the sharer's own Google Drive, never on mco.dev.
//
// Sharing saves one file (photo and books together) to their Drive and lets anyone with
// the link read it. Opening a link reads that file straight from Google, without a sign-in.
// The drive.file permission only covers files this app made, so it can't see anything else.

import { google as config } from './config.js';

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const FILES = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';

/** `code` ends the name of the message to show: 'share.error.<code>'. */
export class DriveError extends Error {
  constructor(code, detail = '') {
    super(`${code} ${detail}`.trim());
    this.name = 'DriveError';
    this.code = code;
  }
}

export const canShare = () => Boolean(config.clientId && config.apiKey);

// --- Signing in -----------------------------------------------------------------

let loading;
/** Load Google's sign-in script. Call it before signIn(), which has to run straight from a click. */
export function prepare() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.onload = resolve;
    script.onerror = () => {
      loading = null; // so the next click tries again
      script.remove();
      reject(new DriveError('network'));
    };
    document.head.append(script);
  });
  return loading;
}

let token = null; // kept only until the page closes

/** Ask for permission in Google's pop-up, unless there's still a valid one from earlier. */
function signIn() {
  if (token && token.expires > Date.now()) return Promise.resolve(token.value);
  return new Promise((resolve, reject) => {
    const { oauth2 } = window.google.accounts;
    oauth2
      .initTokenClient({
        client_id: config.clientId,
        scope: SCOPE,
        callback(response) {
          if (response.error || !oauth2.hasGrantedAllScopes(response, SCOPE)) {
            reject(new DriveError('permission', response.error));
            return;
          }
          token = { value: response.access_token, expires: Date.now() + (response.expires_in - 60) * 1000 };
          resolve(token.value);
        },
        error_callback(error) {
          reject(new DriveError(error.type === 'popup_failed_to_open' ? 'popup' : 'permission', error.type));
        },
      })
      .requestAccessToken();
  });
}

// --- Talking to Drive --------------------------------------------------------------

async function request(url, options) {
  let response;
  try {
    response = await fetch(url, options);
  } catch {
    throw new DriveError('network');
  }
  if (response.ok) return response;
  const detail = await response.json().catch(() => null);
  const reason = detail?.error?.errors?.[0]?.reason ?? '';
  if (response.status === 401) token = null;
  const code = response.status === 404 ? 'missing' : reason === 'storageQuotaExceeded' ? 'full' : 'failed';
  throw Object.assign(new DriveError(code, `${response.status} ${reason}`), { status: response.status });
}

/** A few older kinds of link need Google's extra "resource key" as well as the id. */
const resourceKeyHeader = ({ id, key }) => (key ? { 'X-Goog-Drive-Resource-Keys': `${id}/${key}` } : {});

/** Upload the file, as a new one or in place of `id`. */
async function upload(auth, { name, blob, id }) {
  const start = await request(`${UPLOAD}${id ? `/${id}` : ''}?uploadType=resumable&fields=id,resourceKey`, {
    method: id ? 'PATCH' : 'POST',
    headers: { Authorization: `Bearer ${auth}`, 'Content-Type': 'application/json', 'X-Upload-Content-Type': blob.type },
    body: JSON.stringify({ name, mimeType: blob.type }),
  });
  const done = await request(start.headers.get('Location'), { method: 'PUT', headers: { 'Content-Type': blob.type }, body: blob });
  return done.json();
}

const remove = (auth, id) => request(`${FILES}/${id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${auth}` } });

/**
 * Drive says "not found" both when a file is gone and when it belongs to another Google
 * account. If the public link still works, it's the second.
 */
async function isGone(error, link) {
  if (error.status !== 404 && error.status !== 403) throw error;
  try {
    await request(`${FILES}/${link.id}?fields=id&key=${config.apiKey}`, { headers: resourceKeyHeader(link) });
  } catch (check) {
    if (check.status === 404) return true;
    throw check;
  }
  token = null; // so the next try lets them choose the other account
  throw new DriveError('account');
}

/**
 * Save the shelf to Drive and make it readable by anyone with the link.
 * Call straight from a click, after prepare().
 * @param {{name: string, makeFile: () => Promise<Blob>, link?: {id: string, key?: string}}} options
 *   `link` is the existing one to update, so that it keeps working
 * @returns {Promise<{id: string, key?: string}>}
 */
export async function share({ name, makeFile, link }) {
  const auth = await signIn();
  const blob = await makeFile();
  if (link) {
    try {
      await upload(auth, { name, blob, id: link.id });
      return link;
    } catch (error) {
      await isGone(error, link); // deleted in Drive: carry on and make a new one
    }
  }
  const file = await upload(auth, { name, blob });
  try {
    await request(`${FILES}/${file.id}/permissions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${auth}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'anyone', role: 'reader' }),
    });
  } catch (error) {
    await remove(auth, file.id).catch(() => {}); // don't leave a file nobody can open
    // Work and school accounts can forbid public links.
    throw error.status === 403 ? new DriveError('public', error.message) : error;
  }
  return { id: file.id, ...(file.resourceKey && { key: file.resourceKey }) };
}

/** Delete the shared file. Call straight from a click, after prepare(). */
export async function stopSharing(link) {
  const auth = await signIn();
  try {
    await remove(auth, link.id);
  } catch (error) {
    await isGone(error, link);
  }
}

/** Fetch a shared shelf's file. Needs no sign-in. */
export async function readShared(link) {
  const response = await request(`${FILES}/${link.id}?alt=media&key=${config.apiKey}`, { headers: resourceKeyHeader(link) });
  try {
    return await response.json();
  } catch {
    throw new DriveError('missing', 'not a shelf');
  }
}

// --- Links ---------------------------------------------------------------------------

export const linkUrl = ({ id, key }) => `${location.origin}${location.pathname}#/shared/${id}${key ? `/${key}` : ''}`;

export function parseLink(hash) {
  const match = hash.match(/^#\/shared\/([\w-]{10,100})(?:\/([\w-]{1,100}))?$/);
  return match && { id: match[1], key: match[2] };
}
