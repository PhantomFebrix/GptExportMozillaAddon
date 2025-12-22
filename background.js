async function getActiveTab() {
  const tabs = await browser.tabs.query({ active: true, currentWindow: true });
  return tabs?.[0];
}

browser.action.onClicked.addListener(async () => {
  const tab = await getActiveTab();
  if (!tab?.id) return;
  try {
    await browser.tabs.sendMessage(tab.id, { type: "TOGGLE_PANEL" });
  } catch (e) {
    try {
      await browser.scripting.executeScript({
        target: { tabId: tab.id },
        files: ["content.js"]
      });
      await browser.tabs.sendMessage(tab.id, { type: "TOGGLE_PANEL" });
    } catch (_) { }
  }
});

browser.runtime.onMessage.addListener(async (msg) => {
  if (!msg?.type) return;

  if (msg.type === "DOWNLOAD_FILE") {
    const { content, mime, filename } = msg;
    const blob = new Blob([content], { type: mime || "application/octet-stream" });
    const url = URL.createObjectURL(blob);
    try {
      await browser.downloads.download({
        url,
        filename: filename || "export.bin",
        saveAs: true
      });
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    }
    return;
  }

  if (msg.type === "DOWNLOAD_URL") {
    // Download a provided URL (e.g., data:image/png;base64,...)
    const { url, filename } = msg;
    try {
      await browser.downloads.download({
        url,
        filename: filename || "export.png",
        saveAs: true
      });
    } catch (e) {
      console.error("Download failed:", e);
    }
    return;
  }

  if (msg.type === "DOWNLOAD_BASE64") {
    // Download a base64 data URL (used for PNG export)
    const { data, filename } = msg;
    try {
      await browser.downloads.download({
        url: data,
        filename: filename || "export.png",
        saveAs: true
      });
    } catch (e) {
      console.error("Base64 download failed:", e);
    }
    return;
  }
});
