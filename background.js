const api = globalThis.browser ?? globalThis.chrome;

async function getActiveTab() {
  const tabs = await api.tabs.query({ active: true, currentWindow: true });
  return tabs?.[0];
}

api.action.onClicked.addListener(async () => {
  const tab = await getActiveTab();
  if (!tab?.id) return;
  try {
    await api.tabs.sendMessage(tab.id, { type: "TOGGLE_PANEL" });
  } catch (e) {
    try {
      await api.scripting.executeScript({ target: { tabId: tab.id }, files: ["content.js"] });
      await api.tabs.sendMessage(tab.id, { type: "TOGGLE_PANEL" });
    } catch (_) { }
  }
});

function textDataUrl(content, mime) {
  const bytes = new TextEncoder().encode(content);
  const parts = [];
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    parts.push(String.fromCharCode.apply(null, bytes.subarray(offset, offset + 0x8000)));
  }
  const type = (mime || "application/octet-stream").replace(/;\s*charset\s*=\s*[^;]*/gi, "");
  return `data:${type};charset=utf-8;base64,${btoa(parts.join(""))}`;
}

async function download(message) {
  let url;
  let filename;
  if (message.type === "DOWNLOAD_FILE") {
    if (typeof URL.createObjectURL === "function") {
      url = URL.createObjectURL(new Blob([message.content], {
        type: message.mime || "application/octet-stream"
      }));
      const blobUrl = url;
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
    } else {
      url = textDataUrl(message.content, message.mime);
    }
    filename = message.filename || "export.bin";
  } else {
    url = message.type === "DOWNLOAD_BASE64" ? message.data : message.url;
    if (typeof URL.createObjectURL === "function" && /^data:/i.test(url)) {
      const blob = await (await fetch(url)).blob();
      url = URL.createObjectURL(blob);
      const blobUrl = url;
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
    }
    filename = message.filename || "export.png";
  }
  await api.downloads.download({ url, filename, saveAs: true });
}

api.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !["DOWNLOAD_FILE", "DOWNLOAD_URL", "DOWNLOAD_BASE64"].includes(message.type)) return;
  download(message).then(() => sendResponse({ ok: true }), error => sendResponse({ ok: false, error: String(error) }));
  return true;
});
