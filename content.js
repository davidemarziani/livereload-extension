// Content script: for pages matching a configured rule, watches the CSS/JS
// files the page itself already loads (via <link rel="stylesheet"> and
// <script src>) by re-fetching them periodically, and live-applies them
// when their served content changes. No local disk access involved - this
// tracks whatever the server is actually serving, works on any site
// (localhost or production) as long as it matches a rule's URL pattern.
//
// Applying the update is delegated to the background service worker via
// chrome.scripting (insertCSS/removeCSS/executeScript): that path bypasses
// the page's own Content-Security-Policy, unlike appending <style>/<script>
// elements directly from here, which strict CSP sites can and do block.

const POLL_INTERVAL_MS = 1000;
const CACHEBUST_PARAM = "_lr";

let pollTimer = null;
let mutationObserver = null;
let currentRule = null;

// key: normalized resource URL (no cachebust param) -> watch state
const watched = new Map();

// --- URL / matching helpers -------------------------------------------------

// Turns a chrome-style match pattern (e.g. "*://localhost:3000/*") into a RegExp.
function patternToRegExp(pattern) {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp(`^${escaped}$`);
}

function matchesPattern(pattern, url) {
  try {
    return patternToRegExp(pattern).test(url);
  } catch {
    return false;
  }
}

function isSameOrigin(url) {
  try {
    return new URL(url, location.href).origin === location.origin;
  } catch {
    return false;
  }
}

function normalizeUrl(url) {
  const u = new URL(url, location.href);
  u.searchParams.delete(CACHEBUST_PARAM);
  return u.toString();
}

function withCachebust(url) {
  const u = new URL(url, location.href);
  u.searchParams.set(CACHEBUST_PARAM, Date.now().toString());
  return u.toString();
}

function passesFilter(url, pathFilter) {
  if (pathFilter && pathFilter.trim()) return url.includes(pathFilter.trim());
  return isSameOrigin(url); // default: only watch same-origin assets
}

// --- Fetching ---------------------------------------------------------------

async function fetchFresh(url) {
  const res = await fetch(withCachebust(url), { cache: "no-store", credentials: "same-origin" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

// --- Watching -----------------------------------------------------------

function collectAssets(pathFilter) {
  const links = [...document.querySelectorAll('link[rel="stylesheet"][href]')].filter((l) =>
    passesFilter(l.href, pathFilter),
  );
  const scripts = [...document.querySelectorAll("script[src]")].filter((s) =>
    passesFilter(s.src, pathFilter),
  );
  return { links, scripts };
}

async function trackNewAssets(pathFilter) {
  const { links, scripts } = collectAssets(pathFilter);

  for (const link of links) {
    const url = normalizeUrl(link.href);
    if (watched.has(url)) continue;
    try {
      const content = await fetchFresh(url);
      watched.set(url, { type: "css", content, overrideCss: null });
    } catch {
      // Unreadable (CORS, 404, opaque response, ...) - skip silently.
    }
  }

  for (const script of scripts) {
    const url = normalizeUrl(script.src);
    if (watched.has(url)) continue;
    try {
      const content = await fetchFresh(url);
      watched.set(url, { type: "js", content });
    } catch {
      // Skip unreadable scripts.
    }
  }
}

async function pollWatchedAssets() {
  for (const [url, state] of watched.entries()) {
    try {
      const fresh = await fetchFresh(url);
      if (fresh !== state.content) {
        state.content = fresh;
        if (state.type === "css") applyCssUpdate(url, state, fresh);
        else applyJsUpdate(url, fresh);
      }
    } catch {
      // Transient network error - try again next tick.
    }
  }
}

// Asks the background service worker to insert the fresh stylesheet (via
// chrome.scripting.insertCSS) and drop the previous override, if any. Later
// rules win in the cascade, so inserting-then-removing never flashes.
function applyCssUpdate(url, state, freshCss) {
  chrome.runtime.sendMessage({ type: "apply-css", newCss: freshCss, oldCss: state.overrideCss });
  state.overrideCss = freshCss;
  showToast(`\u{1F504} ${shortName(url)} updated`);
}

// JS can't be "reloaded" in place - the old execution already happened. We
// ask the background service worker to run the fresh content in the page's
// main world via chrome.scripting.executeScript.
function applyJsUpdate(url, freshJs) {
  chrome.runtime.sendMessage({ type: "apply-js", content: freshJs });
  showToast(`\u{1F504} ${shortName(url)} re-executed`);
}

function shortName(url) {
  try {
    return new URL(url).pathname.split("/").pop() || url;
  } catch {
    return url;
  }
}

function showToast(text) {
  const toast = document.createElement("div");
  toast.textContent = text;
  Object.assign(toast.style, {
    position: "fixed",
    bottom: "16px",
    right: "16px",
    zIndex: 2147483647,
    background: "#1f2937",
    color: "#f9fafb",
    padding: "8px 12px",
    borderRadius: "6px",
    font: "12px/1.4 -apple-system, system-ui, sans-serif",
    boxShadow: "0 2px 8px rgba(0,0,0,0.25)",
    opacity: "0",
    transition: "opacity 150ms ease",
    pointerEvents: "none",
  });
  document.documentElement.appendChild(toast);
  requestAnimationFrame(() => (toast.style.opacity = "1"));
  setTimeout(() => {
    toast.style.opacity = "0";
    setTimeout(() => toast.remove(), 200);
  }, 1500);
}

// --- Lifecycle ---------------------------------------------------------

function stopWatching() {
  if (pollTimer) clearInterval(pollTimer);
  if (mutationObserver) mutationObserver.disconnect();
  pollTimer = null;
  mutationObserver = null;
  watched.clear();
  currentRule = null;
}

async function startWatching(rule) {
  stopWatching();
  currentRule = rule;

  await trackNewAssets(rule.pathFilter);

  // Pick up <link>/<script> tags added later (code-split bundles, SPA nav, ...).
  mutationObserver = new MutationObserver(() => trackNewAssets(rule.pathFilter));
  mutationObserver.observe(document.documentElement, { childList: true, subtree: true });

  pollTimer = setInterval(pollWatchedAssets, POLL_INTERVAL_MS);
}

async function evaluateRules() {
  const { rules = [] } = await chrome.storage.local.get("rules");
  const matched = rules.find((r) => r.enabled && matchesPattern(r.pattern, location.href));

  if (!matched && currentRule) {
    stopWatching();
  } else if (matched && (!currentRule || currentRule.id !== matched.id)) {
    startWatching(matched);
  }
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.rules) evaluateRules();
});

evaluateRules();
