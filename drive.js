// Shared shelves live in the sharer's own Google Drive, never on mco.dev.
//
// Sharing saves a folder to their Drive, with the books in a Google Doc and the photo beside
// it, and lets anyone with the link read it. Opening a link reads them straight from Google,
// without a sign-in. Google refuses ordinary downloads to such visitors for hours at a time,
// but not a Doc's text or Drive's own preview of a photo, which is why they're saved that way.
//
// Links made before 2026-12-28 lead to one JSON file instead, which does need a download.
// Updating such a link makes the folder, and notes it in the file's description, so that the
// old address works again.
//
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

const FOLDER = 'application/vnd.google-apps.folder';
const DOC = 'application/vnd.google-apps.document';

/** Upload a file, as a new one or in place of `id`. A text file sent as a DOC becomes a Google Doc. */
async function upload(auth, about, blob, id) {
  const start = await request(`${UPLOAD}${id ? `/${id}` : ''}?uploadType=resumable&fields=id`, {
    method: id ? 'PATCH' : 'POST',
    headers: { Authorization: `Bearer ${auth}`, 'Content-Type': 'application/json', 'X-Upload-Content-Type': blob.type },
    body: JSON.stringify(about),
  });
  const done = await request(start.headers.get('Location'), { method: 'PUT', headers: { 'Content-Type': blob.type }, body: blob });
  return done.json();
}

/** Send Drive a change that has no file contents: a new folder, a new name, a permission. */
async function send(auth, method, path, body) {
  const response = await request(`${FILES}${path}`, {
    method,
    headers: { Authorization: `Bearer ${auth}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return response.json();
}

const remove = (auth, id) => request(`${FILES}/${id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${auth}` } });

/**
 * Drive says "not found" both when a file is gone and when it belongs to another Google
 * account. If the public link still works, it's the second.
 */
async function isGone(error, link) {
  if (error.code === 'full' || (error.status !== 404 && error.status !== 403)) throw error;
  try {
    await request(`${FILES}/${link.id}?fields=id&key=${config.apiKey}`, { headers: resourceKeyHeader(link) });
  } catch (check) {
    if (check.status === 404) return true;
    throw check;
  }
  token = null; // so the next try lets them choose the other account
  throw new DriveError('account');
}

/** The folder that holds an old link's shelf now, if the link has been updated since. */
const folderNote = (id) => `Bookshelf folder: ${id}`;
const notedFolder = (description) => description?.match(/^Bookshelf folder: ([\w-]{10,100})$/)?.[1];

/** What a link leads to in the signed-in person's Drive, or null if they've deleted it. */
async function find(auth, link) {
  let file;
  try {
    const response = await request(`${FILES}/${link.id}?fields=id,mimeType,description,ownedByMe`, { headers: { Authorization: `Bearer ${auth}` } });
    file = await response.json();
  } catch (error) {
    await isGone(error, link);
    return null;
  }
  if (file.ownedByMe === false) {
    token = null; // so the next try lets them choose the other account
    throw new DriveError('account');
  }
  return file;
}

/** The Doc and the photo in a folder. Pass an API key or a sign-in token. */
async function contents(folder, { key, auth }) {
  const query = new URLSearchParams({ q: `'${folder}' in parents and trashed = false`, fields: 'files(id,mimeType,thumbnailLink)', ...(key && { key }) });
  const response = await request(`${FILES}?${query}`, auth && { headers: { Authorization: `Bearer ${auth}` } });
  const { files = [] } = await response.json();
  return { doc: files.find((file) => file.mimeType === DOC), photo: files.find((file) => file.mimeType.startsWith('image/')) };
}

const saveDoc = (auth, folder, books, id) =>
  upload(auth, id ? {} : { name: 'Books', mimeType: DOC, parents: [folder] }, new Blob([books], { type: 'text/plain' }), id);
const savePhoto = (auth, folder, photo) => upload(auth, { name: 'Photo', parents: [folder] }, photo);

/** Make the folder that a link opens. Leaves nothing behind if it fails. */
async function makeFolder(auth, { name, books, photo }) {
  const { id } = await send(auth, 'POST', '?fields=id', { name, mimeType: FOLDER });
  try {
    await saveDoc(auth, id, books);
    await savePhoto(auth, id, photo);
    try {
      await send(auth, 'POST', `/${id}/permissions`, { type: 'anyone', role: 'reader' });
    } catch (error) {
      // Work and school accounts can forbid public links.
      throw error.status === 403 ? new DriveError('public', error.message) : error;
    }
  } catch (error) {
    await remove(auth, id).catch(() => {});
    throw error;
  }
  return id;
}

async function updateFolder(auth, id, { name, books, photo }) {
  await send(auth, 'PATCH', `/${id}?fields=id`, { name, trashed: false });
  const old = await contents(id, { auth });
  if (!old.photo) await savePhoto(auth, id, photo); // a shelf's photo never changes
  await saveDoc(auth, id, books, old.doc?.id);
}

/** Bring a link from before there were folders up to date, at the same address. */
async function updateOldLink(auth, file, shelf) {
  const noted = notedFolder(file.description);
  const existing = noted && (await find(auth, { id: noted }));
  if (existing) await updateFolder(auth, noted, shelf);
  const folder = existing ? noted : await makeFolder(auth, shelf);
  try {
    // The file is still public, so it mustn't keep what they've since removed.
    await upload(auth, { name: `${shelf.name}.json`, description: folderNote(folder), trashed: false }, await shelf.makeFile(), file.id);
  } catch (error) {
    if (!existing) await remove(auth, folder).catch(() => {});
    throw error;
  }
}

/**
 * Save the shelf to Drive and make it readable by anyone with the link.
 * Call straight from a click, after prepare().
 * @param {{name: string, books: string, photo: Blob, makeFile: () => Promise<Blob>, link?: {id: string, key?: string}}} shelf
 *   `link` is the existing one to update, so that it keeps working; `makeFile` is for old links
 * @returns {Promise<{id: string, key?: string}>}
 */
export async function share({ link, ...shelf }) {
  const auth = await signIn();
  const file = link && (await find(auth, link));
  if (!file) return { id: await makeFolder(auth, shelf) }; // a new link, or theirs was deleted in Drive
  if (file.mimeType === FOLDER) await updateFolder(auth, link.id, shelf);
  else await updateOldLink(auth, file, shelf);
  return link;
}

/** Delete what was shared. Call straight from a click, after prepare(). */
export async function stopSharing(link) {
  const auth = await signIn();
  const file = await find(auth, link);
  if (!file) return;
  const noted = notedFolder(file.description);
  if (noted && (await find(auth, { id: noted }))) await remove(auth, noted);
  await remove(auth, link.id); // with a folder goes everything in it
}

/** A visitor's request, once Google has answered another: if this fails, it isn't the connection. */
async function visit(url, options) {
  try {
    return await request(url, options);
  } catch (error) {
    // Google's refusal lacks the headers a browser needs, so it looks like a lost connection.
    throw error.code === 'network' || [403, 429].includes(error.status) ? new DriveError('refused', error.message) : error;
  }
}

async function readPhoto({ id, thumbnailLink }) {
  const key = `key=${config.apiKey}`;
  // Drive's preview at full size (scans are 2400 pixels at most). The first may not exist yet for a new photo.
  const urls = [thumbnailLink?.replace(/=s\d+$/, '=s2400'), `https://lh3.googleusercontent.com/d/${id}=s2400`, `${FILES}/${id}?alt=media&${key}`];
  let problem;
  for (const url of urls.filter(Boolean)) {
    try {
      return await (await visit(url)).blob();
    } catch (error) {
      problem = error;
    }
  }
  throw problem;
}

/** Fetch a shared shelf: its data, with the photo in `image`. Needs no sign-in. */
export async function readShared(link) {
  const key = `key=${config.apiKey}`;
  const options = { headers: resourceKeyHeader(link) };
  const file = await (await request(`${FILES}/${link.id}?fields=mimeType,description&${key}`, options)).json();
  const folder = file.mimeType === FOLDER ? link.id : notedFolder(file.description);
  try {
    if (!folder) return await (await visit(`${FILES}/${link.id}?alt=media&${key}`, options)).json();
    const { doc, photo } = await contents(folder, { key: config.apiKey });
    if (!doc || !photo) throw new DriveError('missing', 'incomplete');
    const [text, image] = await Promise.all([
      visit(`${FILES}/${doc.id}/export?mimeType=text/plain&${key}`).then((response) => response.text()), // drops the byte order mark
      readPhoto(photo),
    ]);
    return { ...JSON.parse(text), image };
  } catch (error) {
    if (error instanceof SyntaxError) throw new DriveError('missing', 'not a shelf');
    if (error.code === 'refused' && !folder) throw new DriveError('outdated', error.message);
    throw error;
  }
}

// --- Links ---------------------------------------------------------------------------

export const linkUrl = ({ id, key }) => `${location.origin}${location.pathname}#/shared/${id}${key ? `/${key}` : ''}`;

export function parseLink(hash) {
  const match = hash.match(/^#\/shared\/([\w-]{10,100})(?:\/([\w-]{1,100}))?$/);
  return match && { id: match[1], key: match[2] };
}
