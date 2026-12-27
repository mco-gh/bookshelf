const { expect } = require('@playwright/test');
const path = require('path');

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };
const PHOTO = path.join(__dirname, '..', 'demo', 'games.jpg');

const button = (page, name) => page.getByRole('button', { name, exact: true });

/** Open the app. Open Library, which it asks about each book, knows nothing unless told. */
async function openApp(page, { at = '/', found = [] } = {}) {
  await page.route(/^https:\/\/openlibrary\.org\/search\.json/, (route) => route.fulfill({ headers: CORS, json: { docs: found } }));
  await page.route(/^https:\/\/covers\.openlibrary\.org\//, (route) => route.abort());
  await page.goto(at);
}

// Three books, as Claude would describe them in a photo of one shelf. The corners
// are in pixels of the picture it was sent.
const spine = (title, author, x, extra = {}) => ({
  spine_text: title.toUpperCase(), title, author, legibility: 'clear', cut_off: false, genre: 'Novel', blurb: `A book called ${title}.`, x, ...extra,
});
const SHELF = [spine('Blue Door', 'Ana Lima', 0.1), spine('', '', 0.4, { spine_text: 'SL W TR IN', legibility: 'partial' }), spine('Paper Moon', 'Ben Ode', 0.7)];

/**
 * Stands in for Claude, which is asked three things in turn: where the shelves are,
 * which books are on them, and whether the outlines are right. Returns the keys used.
 */
async function fakeClaude(page, { key = 'sk-ant-right', books = SHELF, corrections = [] } = {}) {
  const keys = [];
  await page.route('https://api.anthropic.com/**', (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    const used = request.headers()['x-api-key'] ?? request.headers().authorization?.replace('Bearer ', '');
    keys.push(used);
    if (used !== key) return route.fulfill({ status: 401, headers: CORS, json: { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } } });
    const body = request.postDataJSON(), schema = JSON.stringify(body.output_config.format);
    const prompt = body.messages[0].content.at(-1).text;
    const [width, height] = prompt.match(/(\d+)\s*(?:×|x|by)\s*(\d+)/).slice(1).map(Number);
    const place = ({ x, ...book }) => ({ ...book, ...cornersAt(x, width, height) });
    const answer = schema.includes('book_count') ? { groups: [{ kind: 'row', x0: 0, y0: 0, x1: width, y1: height, book_count: 3 }] }
      : schema.includes('corrections') ? { corrections: corrections.map(({ spine: s, ...c }) => ({ ...c, spine: place(s) })), missing: [] }
        : { spines: books.map(place) };
    return route.fulfill({ headers: CORS, json: {
      id: 'msg_test', type: 'message', role: 'assistant', model: body.model, stop_reason: 'end_turn', stop_sequence: null,
      content: [{ type: 'text', text: JSON.stringify(answer) }], usage: { input_tokens: 1, output_tokens: 1 },
    } });
  });
  return keys;
}
const cornersAt = (x, width, height) => {
  const [left, right, top, bottom] = [x * width, (x + 0.2) * width, 0.1 * height, 0.9 * height].map(Math.round);
  return { tl: { x: left, y: top }, tr: { x: right, y: top }, br: { x: right, y: bottom }, bl: { x: left, y: bottom } };
};

/** Scan the example photo, as somebody with a key would. Ends on the shelf's own page. */
async function scan(page) {
  await page.getByLabel('Anthropic API key').fill('sk-ant-right');
  await button(page, 'Save key').click();
  await page.getByLabel('Bookshelf photo').setInputFiles(PHOTO);
  await button(page, 'Scan bookshelf').click();
  await expect(page.getByRole('heading', { name: 'games', exact: true })).toBeVisible({ timeout: 20000 });
}

/** The list of books under the photo. */
const list = (page) => page.getByRole('list', { name: 'All books' }).getByRole('listitem');

/**
 * Stands in for Google: its sign-in window and the visitor's Drive, kept in memory.
 * `google.trouble` makes sharing go wrong in one of the ways it can.
 */
async function fakeGoogle(page) {
  const google = { files: new Map(), trouble: '' };
  await page.route('https://accounts.google.com/gsi/client', (route) => route.fulfill({ contentType: 'text/javascript', body: `
    window.google = { accounts: { oauth2: {
      hasGrantedAllScopes: (response) => !response.refused,
      initTokenClient: ({ callback, error_callback }) => ({ requestAccessToken: async () => {
        const trouble = await window.googleTrouble();
        if (trouble === 'popup') error_callback({ type: 'popup_failed_to_open' });
        else callback({ access_token: 'practice', expires_in: 0, refused: trouble === 'refused' });
      } }),
    } } };` }));
  await page.exposeFunction('googleTrouble', () => google.trouble);
  await answerDrive(page, google);
  return google;
}

/**
 * The Drive half alone, for somebody who only opens a shared link. Like the real one, it
 * hands visitors a Doc's text and a photo's preview; `trouble` 'blocked' refuses downloads.
 */
async function answerDrive(page, google) {
  const isPublic = (file) => Boolean(file && (file.public || isPublic(google.files.get(file.parents?.[0]))));
  await page.route('https://lh3.googleusercontent.com/preview/*', (route) => {
    const file = google.files.get(new URL(route.request().url()).pathname.split('/').pop().split('=')[0]);
    return isPublic(file) ? route.fulfill({ headers: CORS, contentType: 'image/jpeg', body: file.data }) : route.fulfill({ status: 404, headers: CORS });
  });
  await page.route('https://www.googleapis.com/**', (route) => {
    const request = route.request(), url = new URL(request.url()), method = request.method();
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (google.trouble === 'offline') return route.abort();
    const refuse = (status, reason) => route.fulfill({ status, headers: CORS, json: { error: { errors: [{ reason }] } } });
    const answer = (json) => route.fulfill({ headers: CORS, json });
    const [id, sub] = url.pathname.replace(/^(\/upload)?\/drive\/v3\/files\/?/, '').split('/');
    const signedIn = request.headers().authorization === 'Bearer practice', file = google.files.get(id || url.searchParams.get('session'));
    const save = (about) => {
      const target = id || `file${(google.made = (google.made ?? 0) + 1)}aaaaaaaaaaaaaaaaaaaa`;
      google.files.set(target, { ...file, ...about });
      return target;
    };
    const describe = ([key, { name, mimeType, description }]) => ({
      id: key, name, mimeType, description, ownedByMe: signedIn, ...(mimeType === 'image/jpeg' && { thumbnailLink: `https://lh3.googleusercontent.com/preview/${key}=s220` }),
    });
    if (url.searchParams.has('session')) {
      file.data = request.postDataBuffer();
      return answer({ id: url.searchParams.get('session') });
    }
    if (url.pathname.startsWith('/upload')) {
      if (!signedIn) return refuse(401, 'authError');
      if (google.trouble === 'full') return refuse(403, 'storageQuotaExceeded');
      if (method === 'PATCH' && !file) return refuse(404, 'notFound');
      const target = save({ ...(!id && { mimeType: request.headers()['x-upload-content-type'] }), ...request.postDataJSON() });
      return route.fulfill({ headers: { ...CORS, location: `https://www.googleapis.com/upload/drive/v3/files?session=${target}` }, json: {} });
    }
    if (sub === 'permissions') {
      if (google.trouble === 'public') return refuse(403, 'publishOutNotPermitted');
      file.public = true;
      return answer({});
    }
    if (method !== 'GET' && !signedIn) return refuse(401, 'authError');
    if (method === 'POST') return answer({ id: save(request.postDataJSON()) });
    if (method !== 'GET' && !file) return refuse(404, 'notFound');
    if (method === 'PATCH') return answer({ id: save(request.postDataJSON()) });
    if (method === 'DELETE') {
      google.files.delete(id);
      for (const [key, { parents }] of google.files) if (parents?.includes(id)) google.files.delete(key);
      return route.fulfill({ status: 204, headers: CORS });
    }
    if (!id) {
      const folder = url.searchParams.get('q').match(/^'([^']+)' in parents/)[1];
      if (!signedIn && !isPublic(google.files.get(folder))) return refuse(404, 'notFound');
      return answer({ files: [...google.files].filter(([, { parents }]) => parents?.includes(folder)).map(describe) });
    }
    if (!file || !(signedIn || isPublic(file))) return refuse(404, 'notFound');
    if (sub === 'export') return route.fulfill({ headers: CORS, contentType: 'text/plain', body: `\uFEFF${file.data}` });
    if (url.searchParams.get('alt') !== 'media') return answer(describe([id, file]));
    return google.trouble === 'blocked' ? route.abort() : route.fulfill({ headers: CORS, contentType: file.mimeType, body: file.data });
  });
}

module.exports = { PHOTO, SHELF, spine, button, openApp, fakeClaude, scan, list, fakeGoogle, answerDrive };
