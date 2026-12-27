// Runs the real app in a frame with an in-memory Google Drive, for trying out sharing
// without a Google project. Open test/demo.html from a local web server.

const $ = (selector) => document.querySelector(selector);
const frame = $('iframe');
const files = new Map(); // id -> { blob, name, mimeType, parents, public }
const calls = (window.calls = []); // for checking what was sent
window.files = files;

if (!/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
  document.body.textContent = 'This page only works on your own computer.';
  throw new Error('local only');
}

const isPublic = (id) => Boolean(files.get(id)?.public || files.get(id)?.parents?.some(isPublic));
const mode = () => $('#mode').value;
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers });
const refuse = (status, reason) => json({ error: { errors: [{ reason }] } }, status);

async function google(url, { method = 'GET', headers = {}, body } = {}) {
  calls.push({ method, url: url.href, headers, body });
  if (mode() === 'offline') throw new TypeError('Failed to fetch');
  const signedIn = headers.Authorization === 'Bearer practice';
  const [id, sub] = url.pathname.replace(/^(\/upload)?\/drive\/v3\/files\/?/, '').split('/');
  if (mode() === 'deleted' && files.delete(id)) $('#mode').value = 'ok'; // just the once
  const file = files.get(id);
  const mine = signedIn && mode() !== 'account';

  const save = (about) => {
    const target = id || `practice-${crypto.randomUUID()}`;
    files.set(target, { ...file, ...about });
    return target;
  };
  const describe = (key) => {
    const { name, mimeType, description } = files.get(key);
    return { id: key, name, mimeType, description, ownedByMe: mine, ...(mimeType.startsWith('image/') && { thumbnailLink: `https://lh3.googleusercontent.com/preview/${key}=s220` }) };
  };

  if (url.hostname === 'lh3.googleusercontent.com') {
    const photo = url.pathname.split('/').pop().split('=')[0];
    return isPublic(photo) ? new Response(files.get(photo).blob) : new Response(null, { status: 404 });
  }
  if (url.searchParams.has('session')) {
    const target = url.searchParams.get('session');
    files.set(target, { ...files.get(target), blob: body });
    return json({ id: target });
  }
  if (method !== 'GET' && !signedIn) return refuse(401, 'authError');
  if (method !== 'GET' && id && !(file && mine)) return refuse(404, 'notFound');
  if (url.pathname.startsWith('/upload')) {
    if (mode() === 'full') return refuse(403, 'storageQuotaExceeded');
    const target = save({ ...(!id && { mimeType: headers['X-Upload-Content-Type'] }), ...JSON.parse(body) });
    return json({}, 200, { Location: `https://www.googleapis.com/upload/drive/v3/files?session=${target}` });
  }
  if (sub === 'permissions') {
    if (mode() === 'public') return refuse(403, 'publishOutNotPermitted');
    file.public = true;
    return json({});
  }
  if (method === 'POST' || method === 'PATCH') return json({ id: save(JSON.parse(body)) });
  if (method === 'DELETE') {
    files.delete(id);
    for (const [key, { parents }] of files) if (parents?.includes(id)) files.delete(key);
    return new Response(null, { status: 204 });
  }
  if (!id) {
    const folder = url.searchParams.get('q').match(/^'([^']+)' in parents/)[1];
    if (!mine && !isPublic(folder)) return refuse(404, 'notFound');
    return json({ files: [...files.keys()].filter((key) => files.get(key).parents?.includes(folder)).map(describe) });
  }
  if (!file || (signedIn ? !mine : !isPublic(id))) return refuse(404, 'notFound');
  if (sub === 'export') return new Response(file.blob);
  if (url.searchParams.get('alt') !== 'media') return json(describe(id));
  if (mode() === 'blocked') throw new TypeError('Failed to fetch');
  return new Response(file.blob);
}

frame.addEventListener('load', async () => {
  const app = frame.contentWindow;
  const realFetch = app.fetch.bind(app);
  app.fetch = async (input, options) => {
    const url = new URL(input.url ?? input, app.location.href);
    if (!['www.googleapis.com', 'lh3.googleusercontent.com'].includes(url.hostname)) return realFetch(input, options);
    const answer = await google(url, options);
    const { status, headers } = answer;
    return new app.Response(status === 204 ? null : await answer.arrayBuffer(), { status, headers }); // the frame's own kind, as from a real fetch
  };
  app.google = {
    accounts: {
      oauth2: {
        hasGrantedAllScopes: () => mode() !== 'refuse',
        initTokenClient: ({ callback, error_callback }) => ({
          requestAccessToken: () =>
            mode() === 'popup' ? error_callback({ type: 'popup_failed_to_open' }) : callback({ access_token: 'practice', expires_in: mode() === 'ok' ? 3600 : 0 }),
        }),
      },
    },
  };
  const { google: config } = await app.eval(`import('${new URL('../config.js', location.href)}')`);
  config.clientId = config.apiKey = 'practice';
  app.dispatchEvent(new app.HashChangeEvent('hashchange')); // draw the page again, with sharing on
});
frame.src = '../index.html';

$('#visit').addEventListener('click', () => {
  const link = frame.contentDocument.querySelector('#share-link').value;
  if (link) frame.contentWindow.location.hash = new URL(link).hash;
  else alert('Share a shelf first.');
});
