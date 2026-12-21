# Bookshelf

Turn a photo of a bookshelf into an interactive catalogue, in the browser at [mco.dev/bookshelf](https://mco.dev/bookshelf/). Upload a picture and every spine becomes a hotspot: hover over it to see the title, or click for details. Scanning uses Anthropic's Claude with your own API key, and you can try it first on an example shelf without one.

The app is plain HTML, CSS and JavaScript modules: edit the files at the repo root directly, there is no build step for them. Open `index.html` from any web server to run it.

All its text is in `languages/`, in English, French, Spanish and German, and `i18n.js` puts it on the page. After changing any, run `node build/check-i18n.mjs`, which finds missing or mismatched translations. A downloaded shelf carries the viewer's text in the language you were using.

## Sharing

"Share a link" saves the shelf as one JSON file in the sharer's own Google Drive and lets anyone with the link read it. Opening `#/shared/<file id>` fetches that file straight from Google. Nothing is stored on mco.dev. The code is in `drive.js`; the Google project it uses is in `config.js`, and while that's empty the app hides sharing.

To try it without Google, open `test/demo.html` from a local web server. It runs the app with an in-memory Drive and can act out the ways sharing fails.

### Setting up the Google project

Do this once, in the [Google Cloud console](https://console.cloud.google.com/). Don't attach a billing account: Drive's Standard Tier is free and slows down rather than charging if it's ever over its limits.

1. Create a project called Bookshelf, and enable the **Google Drive API** in it.
2. Under **Google Auth Platform**, set the app up with the audience **External**. Under **Branding**, enter the name Bookshelf, the home page `https://mco.dev/bookshelf/`, the privacy policy `https://mco.dev/privacy/#bookshelf` and the authorized domain `mco.dev`.
3. Under **Data Access**, add the scope `https://www.googleapis.com/auth/drive.file` and no others. It's a non-sensitive scope, so it needs no security review.
4. Under **Clients**, create a client of type **Web application**. Authorized JavaScript origins: `https://mco.dev`, plus `http://localhost:4174` and `http://localhost:4175` for testing. It needs no redirect URIs. Copy the client ID into `config.js`; the client secret isn't used.
5. Under **APIs & Services → Credentials**, create an **API key**. Restrict it to the websites `https://mco.dev/*`, `http://localhost:4174/*` and `http://localhost:4175/*`, and to the Google Drive API. Copy it into `config.js`.
6. Under **Audience**, choose **Publish app**. Until then only the test users you list can share.
7. Under **Branding**, verify the branding so that Google's sign-in window shows the app's name. Google asks you to prove you own mco.dev in Search Console.

## Vendored code

`build/` only rebuilds the third-party code the page loads from `vendor/`:

- `anthropic.js`: the Anthropic SDK and Zod, bundled for the browser
- `interestfor.min.js`: polyfill for hover tooltips in Firefox and Safari

Run it after upgrading a dependency:

```bash
cd build
npm install
npm run build
```

## Publishing

This repo is mounted in [mco-gh/mco.dev](https://github.com/mco-gh/mco.dev) as a git submodule at `static/bookshelf`, so everything in it is served under `mco.dev/bookshelf/`. After pushing a change here, update the submodule pointer there to publish it:

```bash
cd mco.dev
git submodule update --remote static/bookshelf
git commit -am "Update bookshelf"
git push
```

## Install on a phone

The app is an installable web app: `manifest.webmanifest` describes it, and `sw.js`
is a network-first service worker, so it is always current when online and still
opens offline. Nothing needs bumping on release. The icons in `icons/` are rendered
from the SVG sources by `bash build/icons/render.sh` (needs Google Chrome).

## License

Code by Marc Cohen is licensed under the [Apache License 2.0](LICENSE). If you
redistribute it or build on it, keep the [NOTICE](NOTICE) file with your copy, as the
license requires. I'd also appreciate a credit in your README and on any website or app
you make from it, such as: *Based on [Bookshelf](https://github.com/mco-gh/bookshelf) by Marc Cohen.*
Third-party code and data keep their own licenses, as noted above and in `vendor/`.
