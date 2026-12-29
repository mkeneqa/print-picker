// The picked content is passed to the preview page through session storage (memory only),
// and the preview page deletes it once loaded. It is never sent to a server.
chrome.action.onClicked.addListener(async (tab) => {
  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["extract.js", "picker.js"],
    });
  } catch (err) {
    // Chrome blocks extensions on chrome:// pages and the Web Store.
    console.warn("Print Picker can't run here:", err.message);
    await chrome.action.setBadgeText({ tabId: tab.id, text: "✕" });
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== "print-picker") return;
  (async () => {
    try {
      const id = crypto.randomUUID();
      await chrome.storage.session.set({ [id]: message.payload });
      await chrome.tabs.create({
        url: chrome.runtime.getURL(`preview.html#${id}`),
        index: sender.tab.index + 1,
        openerTabId: sender.tab.id,
      });
      sendResponse({ ok: true });
    } catch (err) {
      sendResponse({ ok: false, error: err.message });
    }
  })();
  return true;
});
