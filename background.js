// Background service worker: applies CSS/JS updates on behalf of content
// scripts using chrome.scripting (insertCSS/removeCSS/executeScript).
// This path is privileged and is NOT subject to the page's own
// Content-Security-Policy - unlike appending <style>/<script> elements
// directly from the page context, which strict-CSP sites (script-src
// without the exact host, no 'unsafe-inline', etc.) will block outright.

chrome.runtime.onMessage.addListener((message, sender) => {
  const tabId = sender.tab && sender.tab.id;
  if (tabId === undefined) return;

  if (message.type === "apply-css") {
    applyCss(tabId, message.newCss, message.oldCss);
  } else if (message.type === "apply-js") {
    applyJs(tabId, message.content);
  }
});

async function applyCss(tabId, newCss, oldCss) {
  try {
    // Insert the fresh stylesheet first (zero flash), then drop the
    // previous override once the new rules are already active.
    await chrome.scripting.insertCSS({ target: { tabId }, css: newCss });
    if (oldCss) {
      await chrome.scripting.removeCSS({ target: { tabId }, css: oldCss });
    }
  } catch (err) {
    console.warn("Live Reload: failed to apply CSS update", err);
  }
}

async function applyJs(tabId, content) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      world: "MAIN",
      func: (code) => {
        try {
          // eslint-disable-next-line no-new-func
          new Function(code)();
        } catch (err) {
          console.error("Live Reload: injected script threw an error", err);
        }
      },
      args: [content],
    });
  } catch (err) {
    console.warn("Live Reload: failed to execute JS update", err);
  }
}
