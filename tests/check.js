// Acceptance checks: node tests/check.js  (exit code 0 = all pass)
const path = require("path");
const { exportAll, exportOne } = require("./harness");

const CONTENT = path.join(__dirname, "..", "content.js");
const FIX = (n) => path.join(__dirname, "fixtures", n);

let failures = 0;
function check(name, cond, detail) {
  if (cond) console.log("  ok   " + name);
  else { failures++; console.log("  FAIL " + name + (detail ? "\n       " + String(detail).slice(0, 400).replace(/\n/g, "\n       ") : "")); }
}
const has = (s, sub) => typeof s === "string" && s.includes(sub);
const UI_NOISE = ["Copy code", "Enable word wrap", "Run code", "ChatGPT said", "You said", "Copy message", "Edit message"];

function checkFixtureShape() {
  const fs = require("fs");
  const { JSDOM } = require("jsdom");
  const doc = new JSDOM(fs.readFileSync(FIX("chatgpt-2026-12.html"), "utf8")).window.document;
  const turns = Array.from(doc.querySelectorAll("[data-virtualized-turn]"));
  check("fixture: turns are siblings, not nested",
    turns.length === 2 && turns.every((t) => t.parentElement === turns[0].parentElement));
}

async function checkModern() {
  console.log("fixture: chatgpt-2026-12.html");
  checkFixtureShape();
  const r = await exportAll(CONTENT, FIX("chatgpt-2026-12.html"));
  const S = (o) => (typeof o === "string" ? o : JSON.stringify(o));
  const md = S(r.markdown.output), txt = S(r.text.output), pdf = S(r.pdf.output), csv = S(r.csv.output), img = S(r.image.output);
  let json; try { json = JSON.parse(r.json.output); } catch (e) { json = null; }

  check("finds 2 pairs", r.markdown.itemCount === 2, r.markdown.itemCount);
  // --- Markdown
  check("md: user text, with its line break", has(md, "Compare snake_case vs camelCase in a table, show code, and draw a card.\nSecond line of my question."), md);
  check("md: no UI chrome", UI_NOISE.every((n) => !has(md, n)), UI_NOISE.filter((n) => has(md, n)));
  check("md: table header", has(md, "| Style | Example | Used in |"), md);
  check("md: table separator", /\| *-{3,} *\| *-{3,} *\| *-{3,} *\|/.test(md || ""));
  check("md: table row keeps inline format, escapes pipe", has(md, "| **snake_case** | `my_var_name` | Python \\| Rust |"), md);
  check("md: link in table", has(md, "[JavaScript](https://developer.mozilla.org/)"));
  check("md: fenced code with language and exact lines",
    has(md, "```python\ndef my_func(a_b):\n    x = a_b ** 2 * 3  # __init__ <tag>\n\n    return x\n```"), md);
  check("md: title -> heading", /^#{2,4} Naming styles$/m.test(md || ""));
  check("md: inline code", has(md, "`snake_case`"));
  check("md: bullet list", /^- First point$/m.test(md || "") && /^- Second point with \*\*bold\*\*$/m.test(md || ""));
  check("md: numbered list", /^1\. Step one$/m.test(md || "") && /^2\. Step two$/m.test(md || ""));
  check("md: citation chip kept as text", has(md, "MDN Web Docs") && has(md, "+2"));
  check("md: card text", ["**CLIENT**", "Sends the request.", "SERVER SIDE", "**API**", "1. Validates input.", "2. Queries the index."].every((s) => has(md, s)), md);
  check("md: card row kept on one line", /Client.*tools\/list.*Server/.test(md || ""));
  check("md: grid items", has(md, "Fetch") && has(md, "Get the full item") && has(md, "Re-search"));
  check("md: inline math as TeX", has(md, "$x^2$") && !has(md, "x2x^2"));
  check("md: blockquote", /^> A quoted line\.$/m.test(md || ""));
  check("md: no favicon image", !has(md, "favicon.png"));
  check("md: link wrapped in popover-trigger kept", /^- \[Docs page\]\(https:\/\/example\.com\/docs\)$/m.test(md), md);
  check("pdf: link wrapped in popover-trigger kept", /<a href="https:\/\/example\.com\/docs">Docs page<\/a>/.test(pdf));

  // --- Text
  check("text: no UI chrome", UI_NOISE.every((n) => !has(txt, n)), UI_NOISE.filter((n) => has(txt, n)));
  check("text: table cells separated", /Style\s*[|\t]\s*Example\s*[|\t]\s*Used in/.test(txt) && !has(txt, "StyleExample"), txt);
  check("text: code indentation kept", has(txt, "    x = a_b ** 2 * 3"));
  check("text: list items on own lines", /^\s*[-•*] First point$/m.test(txt), txt);
  check("text: math once", !has(txt, "x2x^2"));

  // --- PNG (the canvas stub records every fillText call, one per line)
  const drawn = img.split("\n");
  check("image: no UI chrome", UI_NOISE.every((n) => !has(img, n)), UI_NOISE.filter((n) => has(img, n)));
  check("image: table cells drawn separately", ["Style", "Example", "Used in", "my_var_name"].every((t) => drawn.some((l) => l.trim() === t)), img);
  check("image: code line drawn whole with indentation", drawn.some((l) => l === "    x = a_b ** 2 * 3  # __init__ <tag>"), img);
  check("image: code language label", drawn.some((l) => /^python$/i.test(l.trim())));
  check("image: role labels", drawn.some((l) => l.trim() === "You") && drawn.some((l) => l.trim() === "ChatGPT"), img);
  check("image: math once", has(img, "x^2") && !has(img, "x2x^2"));

  // --- Design: human-readable formats say You / ChatGPT, never User / Robot / Pair
  for (const [name, s] of [["markdown", md], ["text", txt], ["pdf", pdf], ["image", img]]) {
    check(`${name}: no Robot/Pair labels`, !/\bRobot\b|\bPair\b/.test(s), (s.match(/.{0,40}\b(Robot|Pair)\b.{0,40}/) || [])[0]);
  }
  check("markdown: role labels", /^\*\*You\*\*$/m.test(md) && /^\*\*ChatGPT\*\*$/m.test(md), md);
  check("markdown: exchange heading from the question", /^## 1\. Compare snake_case vs camelCase/m.test(md), md);
  check("markdown: meta line", /Exported from ChatGPT/.test(md) && /2 exchanges/.test(md), md.slice(0, 200));
  check("text: role labels", /^\[1\] You$/m.test(txt) && /^\[1\] ChatGPT$/m.test(txt), txt.slice(0, 300));
  check("pdf: question bubble and answer blocks", /class="bubble"/.test(pdf) && /class="answer"/.test(pdf));
  check("pdf: tables/code kept whole across pages", /page-break-inside:\s*avoid|break-inside:\s*avoid/.test(pdf));
  check("panel: previews say You / ChatGPT", r.markdown.panelText && /\bYou\b/.test(r.markdown.panelText) &&
    /ChatGPT/.test(r.markdown.panelText) && !/\bRobot\b|\bPair\b/.test(r.markdown.panelText), r.markdown.panelText);

  check("csv: 4 data rows (2 pairs x 2)", (csv || "").split("\n").filter((l) => /^\d+,(user|robot),/.test(l)).length === 4, csv);
  check("csv: table cells separated", /Style\s*[|\t]\s*Example/.test(csv || ""));

  // --- JSON
  check("json: parses with 2 items", json && json.items.length === 2);
  if (json && json.items.length === 2) {
    const [p1, p2] = json.items;
    check("pairing: answer 1 holds only turn 1", has(p1.robot.markdown, "Naming styles") &&
      !has(p1.robot.markdown, "Request flow"), p1.robot.markdown);
    check("pairing: answer 2 holds only turn 2", has(p2.robot.markdown, "Request flow") &&
      !has(p2.robot.markdown, "Naming styles"), p2.robot.markdown);
    check("pairing: questions match", has(p1.user.text, "Compare snake_case") && p2.user.text === "Now draw the flow as cards.");
  }
  check("json: markdown field has table and code", json && has(json.items[0].robot.markdown, "| Style |") && has(json.items[0].robot.markdown, "```python"));

  // --- PDF (printable HTML)
  check("pdf: real table", /<table[\s>]/.test(pdf || "") && /<th[^>]*>\s*(<[^>]+>\s*)*Style/.test(pdf || ""), pdf && pdf.slice(0, 300));
  check("pdf: code in <pre>, not mangled", /<pre[\s\S]*a_b \*\* 2 \* 3[\s\S]*<\/pre>/.test(pdf || "") && !/<pre[\s\S]*<em>[\s\S]*<\/pre>/.test(pdf || ""));
  check("pdf: code language label", /python/i.test(pdf || ""));
  check("pdf: lists", /<ul[\s>]/.test(pdf || "") && /<ol[\s>]/.test(pdf || ""));
  check("pdf: no UI chrome", UI_NOISE.every((n) => !has(pdf, n)));
  check("pdf: no page data-* or event attributes leaked", !/ on[a-z]+=/i.test((pdf || "").replace(/<script>[\s\S]*?<\/script>/g, "")) && !/data-d-component/.test(pdf || ""));
  check("pdf: no svg icons", !/<svg/i.test(pdf || ""));
  check("pdf: blockquote", /<blockquote/.test(pdf || ""));
  check("pdf: no empty card frames", !/<div class="card">\s*<\/div>/.test(pdf || ""));

  // --- scopes
  const q = await exportAll(CONTENT, FIX("chatgpt-2026-12.html"), { scope: "questions" });
  check("scope questions: 2 items", q.markdown.itemCount === 2 && has(q.markdown.output, "Now draw the flow as cards."));
  const a = await exportAll(CONTENT, FIX("chatgpt-2026-12.html"), { scope: "answers" });
  check("scope answers: 2 items", a.markdown.itemCount === 2 && has(a.markdown.output, "Naming styles"));
}

async function checkDelayedChat() {
  const fs = require("fs");
  const result = await exportOne(fs.readFileSync(CONTENT, "utf8"),
    fs.readFileSync(FIX("chatgpt-2026-12.html"), "utf8"), "json", {
      beforeOpen(w) {
        const turns = Array.from(w.document.querySelectorAll("[data-virtualized-turn]"));
        const parent = turns[0].parentElement;
        turns.forEach(turn => turn.remove());
        w.setTimeout(() => turns.forEach(turn => parent.appendChild(turn)), 600);
      }
    });
  let data;
  try { data = JSON.parse(result.output); } catch (_) {}
  check("scan: waits for delayed chat containers", result.itemCount === 2 && data?.items.length === 2 &&
    has(data.items[0].robot.markdown, "Naming styles") &&
    has(data.items[1].robot.markdown, "Request flow"), result.output);
}

async function checkDelayedAnswer() {
  const fs = require("fs");
  const result = await exportOne(fs.readFileSync(CONTENT, "utf8"),
    fs.readFileSync(FIX("chatgpt-2026-12.html"), "utf8"), "json", {
      beforeOpen(w) {
        const turn = w.document.querySelectorAll("[data-turn-key]")[1];
        const response = turn.querySelector("[data-dil-response]");
        const original = response.innerHTML;
        response.innerHTML = "";
        const scroll = turn.closest(".thread-scroll-container");
        Object.defineProperties(scroll, {
          scrollHeight: { value: 3000 }, clientHeight: { value: 500 },
          scrollTop: { value: 0, writable: true }
        });
        // Simulate the mount mutation before the assistant content arrives.
        w.setTimeout(() => turn.appendChild(w.document.createElement("div")), 10);
        w.setTimeout(() => { response.innerHTML = original; }, 50);
      }
    });
  let data;
  try { data = JSON.parse(result.output); } catch (_) {}
  check("scan: delayed assistant is paired", result.itemCount === 2 && data?.items.length === 2 &&
    has(data.items[1].robot.markdown, "Request flow"), result.output);
}

async function checkScanOrder() {
  const fs = require("fs");
  const result = await exportOne(fs.readFileSync(CONTENT, "utf8"),
    fs.readFileSync(FIX("chatgpt-2026-12.html"), "utf8"), "json", {
      beforeOpen(w) {
        const first = w.document.querySelector("[data-virtualized-turn]");
        const parent = first.parentElement;
        const last = first.nextElementSibling;
        const scroll = first.closest(".thread-scroll-container");
        first.remove();
        let top = 400;
        let windowTimer;
        Object.defineProperties(scroll, {
          scrollHeight: { value: 900 }, clientHeight: { value: 500 },
          scrollTop: { get: () => top, set: value => {
            top = value;
            w.clearTimeout(windowTimer);
            windowTimer = w.setTimeout(() => {
              if (value === 0) {
                last.remove();
                parent.appendChild(first);
              } else {
                first.remove();
                parent.appendChild(last);
              }
            }, 50);
          } }
        });
      }
    });
  let data;
  try { data = JSON.parse(result.output); } catch (_) {}
  check("scan: disjoint top and bottom windows retain chat order", result.itemCount === 2 &&
    has(data?.items[0]?.user.text, "Compare snake_case") &&
    has(data?.items[1]?.user.text, "Now draw the flow"), result.output);
}

async function checkShare() {
  console.log("fixture: chatgpt-share-2026-12.html (/share/ page)");
  const r = await exportAll(CONTENT, FIX("chatgpt-share-2026-12.html"), { url: "https://chatgpt.com/share/0000-test" });
  const md = String(r.markdown.output), txt = String(r.text.output), pdf = String(r.pdf.output);
  check("share: finds 3 exchanges (one with an empty question)", r.markdown.itemCount === 3, r.markdown.itemCount);
  check("share: answer with empty question kept", has(md, "Hello! This answer has no visible question above it."));
  check("share: user text", has(md, "Show a typescript example and a table.") && has(md, "Is this screenshot useful?"));
  check("share: table", has(md, "| Part | Owner |") && has(md, "| Search API | Server team |"), md);
  check("share: code fence with language and lines", has(md, "```typescript\nsearch({\n    query: string\n})\n```"), md);
  const noise = ["Kodu kopyala", "Yanıtı kopyala", "Şunu dedin", "ChatGPT:", "Düzenle", "hidden link"];
  for (const [name, s] of [["md", md], ["text", txt], ["pdf", pdf], ["image", String(r.image.output)]]) {
    check(`share ${name}: no UI chrome`, noise.every((n) => !has(s, n)), noise.filter((n) => has(s, n)));
  }
  check("share: code label not leaked as its own line", !/^typescript$/m.test(md), md);
  check("share: writing block content kept", has(md, "Hi team, could you share the tool schema?") && has(md, "Thanks."));
  check("share: text around blocks", has(md, "**split**") && has(md, "Done."));
  check("share: pdf table and pre", /<table[\s>]/.test(pdf) && /<pre[\s\S]*query: string[\s\S]*<\/pre>/.test(pdf));
  let json = null; try { json = JSON.parse(r.json.output); } catch {}
  check("share: pairing", json && json.items.length === 3 && json.items[1].robot.markdown.includes("Search API") && !json.items[1].robot.markdown.includes("metadata step") &&
    json.items[2].robot.markdown.includes("metadata step"));
}

async function checkShareHydration() {
  const fs = require("fs");
  const result = await exportOne(fs.readFileSync(CONTENT, "utf8"),
    fs.readFileSync(FIX("chatgpt-share-2026-12.html"), "utf8"), "markdown", {
      url: "https://chatgpt.com/share/0000-test",
      beforeOpen(w) {
        const root = w.document.querySelectorAll(
          'li[data-message-role="assistant"] [data-assistant-markdown-root]'
        )[1];
        const original = root.innerHTML;
        root.innerHTML = "";
        w.setTimeout(() => { root.innerHTML = original; }, 300);
      }
    });
  check("share: waits for delayed assistant hydration", result.itemCount === 3 &&
    has(result.output, "| Part | Owner |"), result.output);
  const allDelayed = await exportOne(fs.readFileSync(CONTENT, "utf8"),
    fs.readFileSync(FIX("chatgpt-share-2026-12.html"), "utf8"), "markdown", {
      url: "https://chatgpt.com/share/0000-test",
      beforeOpen(w) {
        const roots = Array.from(w.document.querySelectorAll(
          'li[data-message-role="assistant"] [data-assistant-markdown-root]'
        ));
        const contents = roots.map(root => root.innerHTML);
        roots.forEach(root => { root.innerHTML = ""; });
        w.setTimeout(() => roots.forEach((root, index) => { root.innerHTML = contents[index]; }), 1800);
      }
    });
  check("share: waits when all answers initially empty", allDelayed.itemCount === 3 &&
    ["Hello! This answer", "| Part | Owner |", "Yes, it shows the metadata step."].every(text =>
      has(allDelayed.output, text)), allDelayed.output);
}

async function checkChromeAndManifest() {
  console.log("chrome namespace + manifest");
  let r = null, err = null;
  try { r = await exportAll(CONTENT, FIX("chatgpt-2026-12.html"), { ns: "chrome" }); } catch (e) { err = String(e); }
  check("chrome: works with only chrome.* defined", r && r.markdown.itemCount === 2 &&
    Object.values(r).every((x) => typeof x.output === "string" && x.output.length > 50), err);
  const m = JSON.parse(require("fs").readFileSync(require("path").join(__dirname, "..", "manifest.json"), "utf8"));
  check("manifest: background for both browsers", m.background && Array.isArray(m.background.scripts) &&
    m.background.scripts.includes("background.js") && m.background.service_worker === "background.js", m.background);
  check("manifest: gecko min 121", m.browser_specific_settings?.gecko?.strict_min_version === "121.0");
  const bg = require("fs").readFileSync(require("path").join(__dirname, "..", "background.js"), "utf8");
  // Firefox hangs on text data: URL downloads from the background (measured), Chrome's service worker has no
  // URL.createObjectURL: blob URL behind feature detection, data: URL as the fallback.
  check("background: blob URL only behind feature detection", /typeof URL\.createObjectURL === "function"/.test(bg));
  check("background: data: URL fallback kept for service workers", /base64/.test(bg) && /btoa\(/.test(bg));
  check("background: namespace shim", /globalThis\.browser\s*\?\?\s*globalThis\.chrome/.test(bg));
}

async function checkLegacy() {
  console.log("fixture: legacy.html (older markup)");
  const r = await exportAll(CONTENT, FIX("legacy.html"));
  const md = String(r.markdown.output);
  check("legacy: finds 1 pair", r.markdown.itemCount === 1, r.markdown.itemCount);
  check("legacy: table", has(md, "| Name |"));
  check("legacy: code fence with language", has(md, "```python\ndef my_func(a_b):"), md);
  check("legacy: no Copy code", !has(md, "Copy code"));
  check("legacy: pdf has table", /<table[\s>]/.test(r.pdf.output || ""));
  check("legacy: all formats produce output", Object.values(r).every((x) => typeof x.output === "string" && x.output.length > 50));
}

(async () => {
  await checkModern();
  await checkDelayedChat();
  await checkDelayedAnswer();
  await checkScanOrder();
  await checkShare();
  await checkShareHydration();
  await checkChromeAndManifest();
  await checkLegacy();
  console.log(failures ? `\n${failures} check(s) failed` : "\nall checks passed");
  process.exit(failures ? 1 : 0);
})();
