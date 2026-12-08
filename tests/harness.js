// Loads the real content.js into jsdom on a saved/synthetic ChatGPT page,
// opens the panel and runs every export format through the real UI.
const fs = require("fs");
const { JSDOM, VirtualConsole } = require("jsdom");

const FORMATS = ["markdown", "text", "json", "csv", "pdf", "image"];

async function exportOne(contentJs, html, format, {
  scope = "all", url = "https://chatgpt.com/c/test", ns = "browser", beforeOpen
} = {}) {
  const dom = new JSDOM(html, {
    url,
    runScripts: "outside-only",
    pretendToBeVisual: true,
    virtualConsole: new VirtualConsole()
  });
  const w = dom.window;
  let result = null;
  const drawn = [];

  w.alert = (m) => { result = { alert: String(m) }; };
  w[ns] = {
    runtime: {
      onMessage: { addListener() {} },
      sendMessage: async (m) => { result = { message: m }; }
    }
  };
  w.URL.createObjectURL = (blob) => { w.__lastBlob = blob; return "blob:test"; };
  w.URL.revokeObjectURL = () => {};
  w.open = () => ({});
  w.HTMLElement.prototype.scrollIntoView = function () {};
  w.HTMLCanvasElement.prototype.getContext = function () {
    return new Proxy({
      measureText: (t) => ({ width: String(t).length * 8 }),
      fillText: (t) => drawn.push(String(t))
    }, {
      get: (target, prop) => (prop in target ? target[prop] : () => {}),
      set: () => true
    });
  };
  w.HTMLCanvasElement.prototype.toDataURL = () => "data:image/png;base64,AAAA";
  w.fetch = async () => ({ blob: async () => new w.Blob(["x"]) });

  w.eval(contentJs);
  if (beforeOpen) beforeOpen(w);
  w.dispatchEvent(new w.KeyboardEvent("keydown", { altKey: true, shiftKey: true, key: "M" }));
  const panel = w.document.getElementById("gpt-exporter-panel");
  if (!panel) throw new Error("panel did not open");

  // Let any async scan triggered by opening the panel finish.
  await waitFor(() => panel.querySelectorAll("[data-idx]").length > 0 || /No items/.test(panel.textContent), 5000);

  const scopeEl = panel.querySelector("#ge-scope");
  scopeEl.value = scope; scopeEl.dispatchEvent(new w.Event("change"));
  const fmtEl = panel.querySelector("#ge-format");
  fmtEl.value = format; fmtEl.dispatchEvent(new w.Event("change"));
  const itemCount = panel.querySelectorAll("[data-idx]").length;
  const panelText = panel.textContent.replace(/\s+/g, " ");

  panel.querySelector('[data-act="export"]').click();
  await waitFor(() => result || w.__lastBlob, 5000);
  await new Promise((r) => setTimeout(r, 30));

  let output;
  if (result?.alert) output = { alert: result.alert };
  else if (format === "pdf") output = w.__lastBlob ? await readBlob(w, w.__lastBlob) : undefined;
  else if (format === "image") output = drawn.join("\n");
  else output = result?.message?.content;
  w.close(); // drop the page's pending timers so node can exit
  return { itemCount, output, panelText, filename: result?.message?.filename };
}

function readBlob(w, blob) {
  return new Promise((resolve) => {
    const fr = new w.FileReader();
    fr.onload = () => resolve(fr.result);
    fr.readAsText(blob);
  });
}

async function waitFor(cond, ms) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (cond()) return true;
    await new Promise((r) => setTimeout(r, 10));
  }
  return false;
}

async function exportAll(contentPath, htmlPath, opts) {
  const contentJs = fs.readFileSync(contentPath, "utf8");
  const html = fs.readFileSync(htmlPath, "utf8");
  const out = {};
  for (const f of FORMATS) out[f] = await exportOne(contentJs, html, f, opts);
  return out;
}

module.exports = { exportAll, exportOne, FORMATS };

// CLI: node tests/harness.js <page.html> [outDir]
if (require.main === module) {
  const path = require("path");
  const [page, outDir = "tests/out"] = process.argv.slice(2);
  const ext = { markdown: "md", text: "txt", json: "json", csv: "csv", pdf: "html", image: "image.txt" };
  exportAll(path.join(__dirname, "..", "content.js"), page).then((all) => {
    fs.mkdirSync(outDir, { recursive: true });
    for (const [fmt, r] of Object.entries(all)) {
      const body = typeof r.output === "string" ? r.output : JSON.stringify(r.output);
      fs.writeFileSync(path.join(outDir, "export." + ext[fmt]), body);
      console.log(`${fmt.padEnd(8)} items=${r.itemCount} chars=${body.length}`);
    }
  }).catch((e) => { console.error(e); process.exit(1); });
}
