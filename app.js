// Bookshelf: scan a photo, keep the result in this browser, browse it, and
// download it as a file or share it from Google Drive. Everything runs in the page;
// there is no server.

import * as drive from './drive.js';
import { buildHtmlFile, buildSharedFile, buildZipFile, download, fileStem, importShelfFile, readSharedFile, sharedBooks } from './export.js';
import { deleteShelf, getShelf, listShelves, saveShelf } from './store.js';
import { mountShelf } from './viewer.js';
import { setupCamera } from './camera.js';
import { language, languagePicker, locale, startLanguage, t, tn } from './i18n.js';
import { NOTES } from './demo/notes.js';

startLanguage('bookshelf.lang');

// `interestfor` (hover/focus/long-press tooltips) is native in Chromium only.
if (!('interestForElement' in HTMLButtonElement.prototype)) {
  await import('./vendor/interestfor.min.js');
}

const $ = (id) => document.getElementById(id);

// The About dialog opens declaratively (command="show-modal"); these cover browsers
// that lack invoker commands or <dialog closedby>.
const aboutDialog = $('about-dialog');
if (!('commandForElement' in HTMLButtonElement.prototype)) {
  document.querySelector('[commandfor="about-dialog"]').addEventListener('click', () => aboutDialog.showModal());
}
if (!('closedBy' in HTMLDialogElement.prototype)) {
  const outside = (event) => {
    const r = aboutDialog.getBoundingClientRect();
    return event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom;
  };
  let pressedOutside = false;
  aboutDialog.addEventListener('pointerdown', (event) => {
    pressedOutside = outside(event);
  });
  aboutDialog.addEventListener('pointerup', (event) => {
    if (pressedOutside && outside(event)) aboutDialog.close();
  });
}

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'text') node.textContent = value;
    else if (key === 'class') node.className = value;
    else node.setAttribute(key, value);
  }
  node.append(...children);
  return node;
}

const newId = () => crypto.randomUUID().replaceAll('-', '').slice(0, 12);

// --- Home-page example ----------------------------------------------------------
// A real scanned shelf, small, so the first thing a visitor sees is what the app makes.

let demoShelf;
let demoMounted;
/** The example, with its books described in the language you're using. */
function showDemo() {
  if (!demoShelf) return;
  const notes = NOTES[language()];
  const books = demoShelf.books.map((book, i) => (notes ? { ...book, genre: notes[i][0], blurb: notes[i][1] } : book));
  demoMounted?.destroy();
  demoMounted = mountShelf($('demo-root'), { ...demoShelf, books }, { imageUrl: 'demo/games.jpg', t, tn, compact: true, idPrefix: 'demo-' });
}

fetch('demo/games.json')
  .then((response) => (response.ok ? response.json() : Promise.reject()))
  .then((demo) => {
    $('demo-root').style.aspectRatio = '';
    demoShelf = demo;
    showDemo();
  })
  .catch(() => {
    document.querySelector('.demo').hidden = true; // the app works without its example
  });

// --- The visitor's API key --------------------------------------------------------
//
// Scanning calls Anthropic directly from this page with the visitor's own key.
// The key lives in sessionStorage (until the tab closes) or, if they ask,
// localStorage. It is never sent anywhere except api.anthropic.com.

const KEY_NAME = 'bookshelf.apiKey';
const readKey = () => sessionStorage.getItem(KEY_NAME) ?? localStorage.getItem(KEY_NAME) ?? '';

function showKeyState() {
  const key = readKey();
  $('key-state').textContent = key
    ? t(localStorage.getItem(KEY_NAME) ? 'key.onDevice' : 'key.untilClose', { end: key.slice(-4) })
    : t('key.none');
  $('forget-key').hidden = !key;
}

$('key-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const key = $('api-key').value.trim();
  if (!key) return;
  sessionStorage.removeItem(KEY_NAME);
  localStorage.removeItem(KEY_NAME);
  ($('remember-key').checked ? localStorage : sessionStorage).setItem(KEY_NAME, key);
  $('api-key').value = '';
  $('scan-error').textContent = '';
  showKeyState();
});

$('forget-key').addEventListener('click', () => {
  sessionStorage.removeItem(KEY_NAME);
  localStorage.removeItem(KEY_NAME);
  showKeyState();
});

showKeyState();

// --- Scanning -----------------------------------------------------------------

const uploadForm = $('upload-form');
const photoInput = $('photo');

uploadForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const file = photoInput.files[0];
  if (!file) return;

  const submit = uploadForm.querySelector('button[type="submit"]');
  const bar = $('progress-bar');
  submit.disabled = true;
  $('scan-error').textContent = '';
  $('scan-progress').hidden = false;
  bar.removeAttribute('value'); // indeterminate until the scan reports steps
  $('scan-status').textContent = t('scan.ready');

  try {
    const key = readKey();
    if (!key) {
      $('api-key').focus();
      throw Object.assign(new Error(t('scan.needKey')), { name: 'ScanError' });
    }
    // The scanner and the Claude SDK are only downloaded when a scan starts.
    const [{ scanPhoto }, { createAsk }] = await Promise.all([import('./scan/pipeline.js'), import('./scan/claude.js')]);
    const result = await scanPhoto(file, {
      ask: createAsk(key),
      onProgress(progress) {
        bar.max = progress.total;
        bar.value = progress.done;
        $('scan-status').textContent = progress.message;
      },
    });

    const shelf = await saveShelf({
      id: newId(),
      name: file.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 80) || 'Bookshelf',
      createdAt: new Date().toISOString(),
      width: result.width,
      height: result.height,
      books: result.books,
      image: result.image,
    });
    uploadForm.reset();
    $('scan-status').textContent = t('scan.complete');
    location.hash = `#/shelf/${shelf.id}`;
  } catch (error) {
    $('scan-status').textContent = '';
    console.error(error);
    $('scan-error').textContent = error.name === 'ScanError' ? error.message : t('scan.failed');
  } finally {
    submit.disabled = false;
    $('scan-progress').hidden = true;
  }
});

// Dropping a photo onto the form is the same as choosing it.
for (const type of ['dragenter', 'dragover']) {
  uploadForm.addEventListener(type, (event) => {
    event.preventDefault();
    uploadForm.classList.add('dragging');
  });
}
for (const type of ['dragleave', 'drop']) {
  uploadForm.addEventListener(type, () => uploadForm.classList.remove('dragging'));
}
uploadForm.addEventListener('drop', (event) => {
  event.preventDefault();
  if (event.dataTransfer.files.length) photoInput.files = event.dataTransfer.files;
});

// A photo from the camera goes into the same file field, with a preview.
let takenUrl = null;
function clearTaken() {
  $('photo-taken').hidden = true;
  if (takenUrl) URL.revokeObjectURL(takenUrl);
  takenUrl = null;
}
setupCamera({
  t,
  locale,
  onPhoto(file) {
    const files = new DataTransfer();
    files.items.add(file);
    photoInput.files = files.files;
    clearTaken();
    takenUrl = URL.createObjectURL(file);
    $('photo-taken-image').src = takenUrl;
    $('photo-taken').hidden = false;
    uploadForm.querySelector('button[type="submit"]').focus();
  },
});
photoInput.addEventListener('change', clearTaken);
uploadForm.addEventListener('reset', clearTaken);
uploadForm.addEventListener('drop', clearTaken);

// --- Opening a saved shelf ------------------------------------------------------

$('open-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const file = $('saved-file').files[0];
  if (!file) return;
  $('open-error').textContent = '';
  try {
    const shelf = await saveShelf({ id: newId(), ...(await importShelfFile(file)) });
    event.target.reset();
    location.hash = `#/shelf/${shelf.id}`;
  } catch (error) {
    $('open-error').textContent = error.message;
  }
});

// --- Home: shelves kept in this browser -----------------------------------------

let objectUrls = [];
function imageUrlFor(blob) {
  const url = URL.createObjectURL(blob);
  objectUrls.push(url);
  return url;
}
function releaseImageUrls() {
  for (const url of objectUrls) URL.revokeObjectURL(url);
  objectUrls = [];
}

let mounted = null;
let currentShelf = null;

async function showHome() {
  mounted?.destroy();
  mounted = null;
  currentShelf = null;
  releaseImageUrls();
  $('viewer').hidden = true;
  $('home').hidden = false;
  document.title = 'Bookshelf';

  const shelves = await listShelves();
  const formatDate = new Intl.DateTimeFormat(locale(), { dateStyle: 'medium' });
  $('library').hidden = shelves.length === 0;
  $('scan-list').replaceChildren(
    ...shelves.map((shelf) => {
      const remove = el('button', { type: 'button', class: 'danger', 'aria-label': t('delete.name', { name: shelf.name }), text: t('delete') });
      remove.addEventListener('click', async () => {
        if (!confirm(t(shelf.shared ? 'delete.askShared' : 'delete.ask', { name: shelf.name }))) return;
        await deleteShelf(shelf.id);
        showHome();
      });
      return el(
        'li',
        { class: 'scan-card' },
        // The picture opens the shelf too. It's left out of the tab order and hidden from screen
        // readers, which already reach the same place through the shelf's name.
        el(
          'a',
          { href: `#/shelf/${shelf.id}`, class: 'card-photo', tabindex: '-1', 'aria-hidden': 'true' },
          el('img', { src: imageUrlFor(shelf.image), alt: '', loading: 'lazy', width: shelf.width, height: shelf.height }),
        ),
        el(
          'div',
          { class: 'card-body' },
          el(
            'div',
            {},
            el('a', { href: `#/shelf/${shelf.id}`, text: shelf.name }),
            el('p', { class: 'hint', text: `${tn('books', shelf.books.length)} · ${formatDate.format(new Date(shelf.createdAt))}` }),
          ),
          remove,
        ),
      );
    }),
  );
}

// --- Shelf page -------------------------------------------------------------------

/** Clear the shelf page and show or hide the parts for the shelf's owner. */
function resetViewer(isMine) {
  mounted?.destroy();
  mounted = null;
  currentShelf = null;
  releaseImageUrls();
  for (const id of ['download-status', 'share-status', 'share-error', 'shared-status', 'shared-error']) $(id).textContent = '';
  $('shared-note').hidden = isMine;
  $('keep').hidden = !isMine;
  $('share').hidden = !isMine || !drive.canShare();
  $('home').hidden = true;
  $('viewer').hidden = false;
}

async function showShelf(id) {
  const shelf = await getShelf(id);
  if (!shelf) {
    location.hash = '#/';
    return;
  }
  resetViewer(true);
  currentShelf = shelf;
  showShareState();

  $('viewer-title').textContent = shelf.name;
  $('shelf-name').value = shelf.name;
  document.title = `${shelf.name} · Bookshelf`;

  mounted = mountShelf($('shelf-root'), shelf, {
    imageUrl: imageUrlFor(shelf.image),
    t,
    tn,
    // Corrections are saved straight back to this browser's copy.
    async onEdit(book, { title, author }) {
      const changed = title !== book.title || author !== book.author;
      // The model's notes described the book it thought this was.
      const updated = changed ? { ...book, title, author, blurb: '', genre: '', legibility: 'clear', edited: true } : book;
      currentShelf.books = currentShelf.books.map((b) => (b.id === book.id ? updated : b));
      await saveShelf(currentShelf);
      return updated;
    },
    async onRemove(book) {
      currentShelf.books = currentShelf.books.filter((b) => b.id !== book.id);
      await saveShelf(currentShelf);
    },
  });

  $('viewer-title').focus();
}

// --- Sharing a link -----------------------------------------------------------------

function showShareState(confirming = false) {
  const link = currentShelf.shared;
  $('share-start').hidden = Boolean(link) || confirming;
  $('share-confirm').hidden = Boolean(link) || !confirming;
  $('share-done').hidden = !link;
  $('share-link').value = link ? drive.linkUrl(link) : '';
  $('share-send').hidden = !navigator.share;
  // Google's script has to be there before a click can open its sign-in window.
  if (link && drive.canShare()) drive.prepare().catch(() => {});
}

/** Record a shelf's link, even if they've moved to another page or edited it meanwhile. */
async function setShared(id, link) {
  const saved = await getShelf(id);
  if (saved) {
    if (link) saved.shared = link;
    else delete saved.shared;
    await saveShelf(saved);
  }
  if (currentShelf?.id === id) {
    currentShelf.shared = link;
    showShareState();
  }
}

/** Run one sharing step, with the buttons off and its progress or problem shown. */
async function shareStep(working, done, action) {
  const { id } = currentShelf;
  const buttons = $('share').querySelectorAll('button');
  const say = (where, text) => {
    if (currentShelf?.id === id) $(where).textContent = text;
  };
  for (const button of buttons) button.disabled = true;
  say('share-error', '');
  say('share-status', working);
  try {
    await action(currentShelf);
    say('share-status', done);
  } catch (error) {
    console.error(error);
    say('share-status', '');
    say('share-error', t(`share.error.${error.name === 'DriveError' && error.code !== 'missing' ? error.code : 'failed'}`));
  } finally {
    for (const button of buttons) button.disabled = false;
  }
}

$('share-begin').addEventListener('click', async () => {
  showShareState(true);
  await shareStep('', '', () => drive.prepare());
  $('share-google').focus();
});
$('share-cancel').addEventListener('click', () => {
  $('share-error').textContent = '';
  showShareState();
  $('share-begin').focus();
});

async function saveToDrive(shelf) {
  await drive.prepare();
  const link = await drive.share({
    name: `${shelf.name} (Bookshelf)`,
    books: sharedBooks(shelf),
    photo: shelf.image,
    makeFile: () => buildSharedFile(shelf),
    link: shelf.shared,
  });
  await setShared(shelf.id, link);
}
$('share-google').addEventListener('click', async () => {
  await shareStep(t('share.saving'), t('share.ready'), saveToDrive);
  if (currentShelf?.shared) $('share-copy').focus();
});
$('share-update').addEventListener('click', () => shareStep(t('share.saving'), t('share.updated'), saveToDrive));
$('share-stop').addEventListener('click', async () => {
  if (!confirm(t('share.stopAsk'))) return;
  await shareStep(t('share.stopping'), t('share.stopped'), async (shelf) => {
    await drive.prepare();
    await drive.stopSharing(shelf.shared);
    await setShared(shelf.id, undefined);
  });
  if (currentShelf && !currentShelf.shared) $('share-begin').focus();
});

$('share-link').addEventListener('focus', (event) => event.target.select());
$('share-copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('share-link').value);
    $('share-status').textContent = t('share.copied');
  } catch {
    $('share-link').focus(); // selected, ready to copy by hand
  }
});
$('share-send').addEventListener('click', () => {
  navigator.share({ title: currentShelf.name, url: $('share-link').value }).catch(() => {}); // they closed it
});

// --- Someone else's shelf, opened from a link -------------------------------------------

async function showShared(link) {
  const here = location.hash;
  resetViewer(false);
  $('viewer-title').textContent = t('shared.title');
  $('shared-note').textContent = t('shared.note');
  $('shared-status').textContent = t('shared.loading');
  document.title = 'Bookshelf';
  try {
    const data = await drive.readShared(link);
    const shelf = await readSharedFile(data).catch(() => {
      throw new drive.DriveError('missing', 'not a shelf');
    });
    if (location.hash !== here) return; // they've gone elsewhere meanwhile
    mounted?.destroy(); // the language may have changed, starting this twice
    $('shared-status').textContent = '';
    $('viewer-title').textContent = shelf.name;
    document.title = `${shelf.name} · Bookshelf`;
    mounted = mountShelf($('shelf-root'), shelf, { imageUrl: imageUrlFor(shelf.image), t, tn });
    $('viewer-title').focus();
  } catch (error) {
    console.error(error);
    if (location.hash !== here) return;
    $('shared-status').textContent = '';
    $('shared-note').hidden = true;
    $('shared-error').textContent = t(
      error.code === 'missing' ? 'shared.missing' : error.code === 'refused' ? 'shared.refused' : error.code === 'outdated' ? 'shared.outdated' : 'shared.failed',
    );
  }
}

async function saveAs(build, extension) {
  const status = $('download-status');
  status.textContent = t('download.preparing');
  try {
    download(await build(currentShelf), `${fileStem(currentShelf)}.${extension}`);
    status.textContent = t('download.done', { file: `${fileStem(currentShelf)}.${extension}` });
  } catch {
    status.textContent = t('download.failed');
  }
}
$('download-html').addEventListener('click', () => saveAs(buildHtmlFile, 'html'));
$('download-zip').addEventListener('click', () => saveAs(buildZipFile, 'zip'));

$('rename-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const name = $('shelf-name').value.trim();
  if (!name || !currentShelf) return;
  currentShelf.name = name;
  await saveShelf(currentShelf);
  $('viewer-title').textContent = name;
  document.title = `${name} · Bookshelf`;
  $('download-status').textContent = t('renamed');
});

// --- Routing ------------------------------------------------------------------------

function route() {
  for (const item of document.querySelectorAll('.about-sharing')) item.hidden = !drive.canShare();
  const match = location.hash.match(/^#\/shelf\/([a-f0-9]{12})$/);
  const link = drive.parseLink(location.hash);
  if (match) showShelf(match[1]);
  else if (link) showShared(link);
  else showHome();
}

addEventListener('hashchange', route);
route();

languagePicker($('lang'), () => {
  showKeyState();
  showDemo();
  route();
});

// ── Appearance: Light (the default), Dark or System, saved in this browser. The choice is written
// to <meta name="color-scheme">, which the stylesheet follows. ──
{
  const schemeMeta = document.querySelector('meta[name="color-scheme"]');
  for (const input of document.querySelectorAll('input[name="scheme"]')) {
    input.checked = input.value === schemeMeta.content;
    input.addEventListener('change', () => {
      schemeMeta.content = input.value;
      try {
        // Saved even when it's System: with nothing saved, the app starts in Light.
        localStorage.setItem('bookshelf-scheme', input.value);
      } catch { /* the choice still applies for this visit */ }
    });
  }
}

// Settings opens declaratively too; cover browsers without invoker commands.
if (!('commandForElement' in HTMLButtonElement.prototype)) {
  document.querySelector('[commandfor="settings-dialog"]').addEventListener('click', () => document.getElementById('settings-dialog').showModal());
}
