# Bookshelf

Turn a photo of a bookshelf into an interactive catalogue, in the browser at [mco.dev/bookshelf](https://mco.dev/bookshelf/). Upload a picture and every spine becomes a hotspot: hover over it to see the title, or click for details. Scanning uses Anthropic's Claude with your own API key, and you can try it first on an example shelf without one.

The app is plain HTML, CSS and JavaScript modules: edit the files at the repo root directly, there is no build step for them. Open `index.html` from any web server to run it.

All its text is in `languages/`, in English, French, Spanish and German, and `i18n.js` puts it on the page. After changing any, run `node build/check-i18n.mjs`, which finds missing or mismatched translations. A downloaded shelf carries the viewer's text in the language you were using.

## Sharing

"Share a link" saves the shelf in the sharer's own Google Drive, as a folder that anyone with the link can read. The folder holds the books, as JSON text in a Google Doc, and the photo. Opening `#/shared/<folder id>` fetches both straight from Google. Nothing is stored on mco.dev. The code is in `drive.js`; the Google project it uses is in `config.js`, and while that's empty the app hides sharing.

It's a Doc because Google sometimes refuses to let visitors who aren't signed in download files (`alt=media` with only an API key). Its refusal has no CORS header, so in the browser it looks like a lost connection. It comes and goes: on 27 December 2026 every download from one network failed, and an hour later they all worked. While downloads were being refused, exporting a Doc's text, Drive's photo previews and file details all still worked.

Links made before folders lead to a single JSON file, which does need a download. When Google refuses it, the page says so and suggests asking the sharer to choose "Update link". That saves a folder and notes its id in the old file's description, so the old address works again.

To try it without Google, open `test/demo.html` from a local web server. It runs the app with an in-memory Drive and can act out the ways sharing fails.

### Setting up the Google project

Do this once. Each link opens the right page of the Google Cloud console. **On every page, check that the project menu at the top left says Bookshelf**, because the console opens whichever project you used last.

#### Part 1: get it working for you

**1. Create the project**

1. Open [New project](https://console.cloud.google.com/projectcreate), name it `Bookshelf` and click **Create**.
2. If the form insists on a billing account, choose one, then disconnect it once the project exists: open [Billing projects](https://console.cloud.google.com/billing/projects), find the Bookshelf row, and choose **⋮ → Disable billing**. Sharing doesn't need billing, and without it nothing can be charged.

**2. Turn on the Drive API**

1. Open the [Google Drive API page](https://console.cloud.google.com/apis/library/drive.googleapis.com) and click the blue **Enable** button. If it says **Manage** instead, it's already on.

**3. Describe the app to Google**

1. Open [Google Auth Platform](https://console.cloud.google.com/auth/overview) and click **Get started**. (To find it by hand, type "Google Auth Platform" in the search box at the top of the console.)
2. App name: `Bookshelf`. User support email: yours; people see it when they sign in. Click **Next**.
3. Audience: **External**. Click **Next**.
4. Contact information: your email. Click **Next**, agree to the policy, then click **Continue** and **Create**.
5. Open [Audience](https://console.cloud.google.com/auth/audience). Under **Test users**, click **Add users** and add your own Google address.
6. Open [Data Access](https://console.cloud.google.com/auth/scopes) and click **Add or remove scopes**. Tick the one ending in `/auth/drive.file`, or paste this into the box for adding scopes by hand. Don't add any others. Click **Update**, then **Save**.

   ```
   https://www.googleapis.com/auth/drive.file
   ```

**4. Create the client ID**

1. Open [Clients](https://console.cloud.google.com/auth/clients) and click **Create client**.
2. Application type: **Web application**. Name: `Bookshelf`.
3. Under **Authorized JavaScript origins**, add these three, with no slash at the end. Leave **Authorized redirect URIs** empty.

   ```
   https://mco.dev
   http://localhost:4174
   http://localhost:4175
   ```

4. Click **Create**, and paste the **client ID** (it ends in `.apps.googleusercontent.com`) into `clientId` in `config.js`. Ignore the client secret, and never put it in this repo.

**5. Create the API key**

1. Open [Credentials](https://console.cloud.google.com/apis/credentials) and choose **Create credentials → API key**. Name it `Bookshelf`.
2. Under **Select API restrictions**, tick **Google Drive API** and nothing else. If it isn't in the list, step 2 hasn't been done in this project. Ignore the note about service accounts, which is for other APIs.
3. Further down, under the application restrictions, choose **Websites** and add these three. Unlike the origins above, they end in `/*`.

   ```
   https://mco.dev/*
   http://localhost:4174/*
   http://localhost:4175/*
   ```

4. Click **Create**, and paste the key into `apiKey` in `config.js`.

The client ID and API key aren't secrets: every visitor's browser sees them, and the restrictions limit where they work. Changes can take a few minutes to reach Google's servers.

Now test it from a local web server on port 4174 or 4175, or push `config.js` and test it on mco.dev. Pushing it shows sharing to everyone, but until Part 2 is done, Google only lets your test users share. Sign in with the address you added as a test user.

#### Part 2: open it to everyone

1. Open [Branding](https://console.cloud.google.com/auth/branding) and fill in the following, then save.
   - Application home page: `https://mco.dev/bookshelf/`
   - Privacy policy: `https://mco.dev/privacy/#bookshelf` (publish what it says about Google Drive first)
   - Authorized domain: `mco.dev`
2. Prove you own mco.dev in [Search Console](https://search.google.com/search-console), with the same Google account.
3. Open [Audience](https://console.cloud.google.com/auth/audience) and click **Publish app**. Until you do, only your test users can share.
4. Back in [Branding](https://console.cloud.google.com/auth/branding), click **Verify branding**, so that Google's sign-in window shows the app's name. Google says it usually takes a few minutes, or a few days if a person has to check it.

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

This repo is mounted in [mco-gh/mco.dev](https://github.com/mco-gh/mco.dev) as a git submodule at `apps/bookshelf`, so everything in it is served under `mco.dev/bookshelf/`. After pushing a change here, update the submodule pointer there to publish it:

```bash
cd mco.dev
git submodule update --remote apps/bookshelf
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
