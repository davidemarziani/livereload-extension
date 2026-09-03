# Live Reload CSS & JS (from server)

Chrome extension (Manifest V3) that periodically re-checks the `.css`/`.js`
files a page loads from the server (the `<link rel="stylesheet">` and
`<script src>` tags already on the page) and live-applies them whenever the
content served by the server changes, without reloading the page.

- **CSS**: when the file changes on the server, it's applied on the fly via
  `chrome.scripting.insertCSS`/`removeCSS`, with no flash and no reload.
- **JS**: when the file changes on the server, its content is re-executed
  in the page via `chrome.scripting.executeScript`, without reloading the
  page.
- **CSP-proof**: applying updates goes through the extension's service
  worker (`chrome.scripting`), a privileged channel that Chrome does **not**
  subject to the page's Content-Security-Policy - unlike injecting
  `<style>`/`<script>` directly into the DOM from the page, which sites
  with a strict CSP (e.g. `script-src` without the exact host or without
  `'unsafe-inline'`) will block.
- **Scope**: only applies to tabs whose URL matches the patterns you
  configure (e.g. `*://localhost:3000/*`, but it works just as well on a
  production site: `*://mysite.com/*`).
- **No local folder**: nothing to pick on disk - everything starts from
  what the page is already loading.

## Installation

1. Open `chrome://extensions`.
2. Turn on "Developer mode" in the top right.
3. Click "Load unpacked" and select this folder (`livereload-extension`).
4. The extension's icon will show up in the toolbar (pin it via the puzzle
   piece icon if you don't see it right away).

## Usage

1. Click the extension's icon to open the popup.
2. Under "Add a site", type a URL pattern (e.g. `*://localhost:3000/*` or
   `*://mysite.com/*`).
3. (Optional) "File path filter": to limit watching to certain files only,
   type a substring that must appear in the CSS/JS URL (e.g. `/assets/`).
   Leave it empty and every CSS/JS file loaded from the **same origin** as
   the page is watched (third-party files, like Google Fonts or analytics
   scripts, are excluded by default).
4. Click "Add". The rule applies immediately, even to tabs that are already
   open and match the pattern (no need to reload them).
5. From then on, whenever the server serves a new version of a watched
   CSS/JS file (you save the file and your dev server/build recompiles it,
   or you deploy), the extension detects it within about a second and
   applies it live.

## Limitations to know about

- **Polling, not push**: checks happen every ~1 second via `fetch` with
  `cache: 'no-store'` (there's no native "the file on the server changed"
  browser event), so there's a latency of roughly one second.
- **CORS**: for files on **domains other than** the page's own, the check
  `fetch` can fail if that domain doesn't expose permissive CORS headers -
  in that case the file is simply skipped (this is why, by default, only
  same-origin files are watched).
- **`connect-src`**: the periodic check uses `fetch()`, which is still
  subject to the CSP's `connect-src` directive (different from
  `script-src`). On sites that restrict it to their own origin, the check
  still works fine for same-origin files (the default case).
- **JS side effects**: re-executing a script doesn't "reset" the state its
  first run already created (event listeners, global variables, etc. stay
  around). This is the intended behavior, needed to avoid a full page
  reload.
- **Files added after load** (code-split bundles, SPA navigation): picked
  up automatically thanks to a `MutationObserver` watching for new
  `<link>`/`<script>` elements added to the DOM.

## File structure

- `manifest.json` - extension configuration (MV3).
- `content.js` - injected into every page: checks whether the current URL
  matches a rule, discovers which CSS/JS to watch, polls them, and asks the
  service worker to apply any detected updates.
- `background.js` - service worker: applies CSS/JS updates via
  `chrome.scripting`, bypassing the page's CSP.
- `popup.html` / `popup.js` / `popup.css` - UI for managing rules (URL
  pattern + optional path filter).
