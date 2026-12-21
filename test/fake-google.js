// Runs the real app in a frame with an in-memory Google Drive, for trying out sharing
// without a Google project. Open test/demo.html from a local web server.

const $ = (selector) => document.querySelector(selector);
const frame = $('iframe');
const files = new Map(); // id -> { blob, name, public }
const calls = (window.calls = []); // for checking what was sent
window.files = files;

if (!/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
  document.body.textContent = 'This page only works on your own computer.';
  throw new Error('local only');
}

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

  if (url.searchParams.has('session')) {
    const target = url.searchParams.get('session');
    files.set(target, { ...files.get(target), name: url.searchParams.get('name'), blob: body });
    return json({ id: target });
  }
  if (url.pathname.startsWith('/upload')) {
    if (!signedIn) return refuse(401, 'authError');
    if (mode() === 'full') return refuse(403, 'storageQuotaExceeded');
    if (method === 'PATCH' && !(file && mine)) return refuse(404, 'notFound');
    const target = id || `practice-${crypto.randomUUID()}`;
    return json({}, 200, { Location: `https://www.googleapis.com/upload/drive/v3/files?session=${target}&name=${encodeURIComponent(JSON.parse(body).name)}` });
  }
  if (sub === 'permissions') {
    if (mode() === 'public') return refuse(403, 'publishOutNotPermitted');
    file.public = true;
    return json({});
  }
  if (method === 'DELETE') {
    if (!file || !mine) return refuse(404, 'notFound');
    files.delete(id);
    return new Response(null, { status: 204 });
  }
  if (!file?.public) return refuse(404, 'notFound');
  return url.searchParams.get('alt') === 'media' ? new Response(file.blob) : json({ id });
}

frame.addEventListener('load', async () => {
  const app = frame.contentWindow;
  const realFetch = app.fetch.bind(app);
  app.fetch = (input, options) => {
    const url = new URL(input.url ?? input, app.location.href);
    return url.hostname === 'www.googleapis.com' ? google(url, options) : realFetch(input, options);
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
