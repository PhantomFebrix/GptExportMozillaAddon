/**
 * GPT Exporter (v0.6)
 * - On-page panel to choose:
 *   - Export format: Markdown / Text / JSON / CSV / Image (PNG) / PDF (Print)
 *   - Content: All (default) / Questions (User) / Answers (Robot) / None
 * - Supports selecting individual items via checkboxes.
 *
 * Notes:
 * - "PDF" export opens a printable HTML page (then user saves as PDF via print dialog).
 * - ChatGPT DOM can change; use Refresh.
 */
(function () {
  const PANEL_ID = "gpt-exporter-panel";
  const STYLE_ID = "gpt-exporter-style";

  // ------------------------ utils ------------------------
  function sanitizeFileName(name) {
    return (name || "chatgpt-conversation")
      .replace(/[<>:"/\\|?*\u0000-\u001F]/g, "_")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 120);
  }

  function getConversationTitle() {
    const t = document.title || "chatgpt-conversation";
    return t.replace(" - ChatGPT", "").trim() || "chatgpt-conversation";
  }

  function escapeMdText(s) {
    return String(s).replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  }

  function collapseWhitespace(s) {
    return s.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  }

  function isBlockElement(tag) {
    return ["P", "DIV", "SECTION", "ARTICLE", "MAIN", "ASIDE", "HEADER", "FOOTER",
      "UL", "OL", "LI", "PRE", "BLOCKQUOTE", "HR",
      "H1", "H2", "H3", "H4", "H5", "H6",
      "TABLE", "THEAD", "TBODY", "TR", "TD", "TH"].includes(tag);
  }

  function getText(node) {
    return (node?.textContent ?? "").replace(/\u00a0/g, " ");
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      "\"": "&quot;",
      "'": "&#039;"
    }[c]));
  }

  // Convert markdown to HTML for PDF rendering
  function markdownToHtml(md) {
    if (!md) return "";
    let html = md;

    // Escape HTML first
    html = html.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

    // Code blocks (```...```)
    html = html.replace(/```([\s\S]*?)```/g, (_, code) => {
      return `<pre style="background:rgba(0,0,0,0.06);padding:12px;border-radius:8px;overflow-x:auto;font-family:monospace;font-size:13px;">${code.trim()}</pre>`;
    });

    // Inline code (`...`)
    html = html.replace(/`([^`]+)`/g, '<code style="background:rgba(0,0,0,0.08);padding:2px 6px;border-radius:4px;font-family:monospace;font-size:13px;">$1</code>');

    // Bold (**...** or __...__)
    html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/__([^_]+)__/g, '<strong>$1</strong>');

    // Italic (*...* or _..._)
    html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    html = html.replace(/_([^_]+)_/g, '<em>$1</em>');

    // Links [text](url)
    html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" style="color:#0b57d0;">$1</a>');

    // Headers
    html = html.replace(/^### (.+)$/gm, '<h4 style="margin:12px 0 8px;font-size:1em;">$1</h4>');
    html = html.replace(/^## (.+)$/gm, '<h3 style="margin:14px 0 8px;font-size:1.1em;">$1</h3>');
    html = html.replace(/^# (.+)$/gm, '<h2 style="margin:16px 0 10px;font-size:1.2em;">$1</h2>');

    // Horizontal rules
    html = html.replace(/^---$/gm, '<hr style="border:0;border-top:1px solid rgba(0,0,0,0.12);margin:16px 0;">');

    // Unordered lists (- item or * item)
    html = html.replace(/^[-*] (.+)$/gm, '<li style="margin:4px 0;">$1</li>');
    html = html.replace(/(<li[^>]*>.*<\/li>\n?)+/g, (match) => {
      return `<ul style="margin:8px 0 8px 20px;padding:0;">${match}</ul>`;
    });

    // Ordered lists (1. item)
    html = html.replace(/^\d+\. (.+)$/gm, '<li style="margin:4px 0;">$1</li>');

    // Paragraphs - convert double newlines
    html = html.replace(/\n\n+/g, '</p><p style="margin:8px 0;">');
    html = html.replace(/\n/g, '<br>');

    // Wrap in paragraph
    html = `<p style="margin:8px 0;">${html}</p>`;

    // Clean up empty paragraphs
    html = html.replace(/<p[^>]*><\/p>/g, '');
    html = html.replace(/<p[^>]*><br><\/p>/g, '');

    return html;
  }

  function toCsvValue(s) {
    const v = String(s ?? "");
    if (/[",\n]/.test(v)) return `"${v.replace(/"/g, '""')}"`;
    return v;
  }

  function formatExt(fmt) {
    switch (fmt) {
      case "markdown": return "md";
      case "text": return "txt";
      case "json": return "json";
      case "csv": return "csv";
      case "image": return "png";
      case "pdf": return "html"; // printable page
      default: return "txt";
    }
  }

  // ------------------------ HTML -> Markdown ------------------------
  function nodeToMarkdown(root) {
    const out = [];

    function mdInline(node) {
      if (!node) return "";
      if (node.nodeType === Node.TEXT_NODE) return escapeMdText(node.nodeValue || "");
      if (node.nodeType !== Node.ELEMENT_NODE) return "";

      const el = node;
      const tag = el.tagName;

      if (tag === "BR") return "\n";

      if (tag === "CODE" && !el.closest("pre")) {
        const txt = getText(el).replace(/\n+/g, " ").trim();
        return txt ? "`" + txt.replace(/`/g, "\\`") + "`" : "";
      }

      if (tag === "STRONG" || tag === "B") {
        const inner = Array.from(el.childNodes).map(mdInline).join("");
        return inner.trim() ? `**${inner.trim()}**` : "";
      }

      if (tag === "EM" || tag === "I") {
        const inner = Array.from(el.childNodes).map(mdInline).join("");
        return inner.trim() ? `*${inner.trim()}*` : "";
      }

      if (tag === "A") {
        const href = el.getAttribute("href") || "";
        const text = Array.from(el.childNodes).map(mdInline).join("").trim() || href;
        if (!href) return text;
        return `[${text}](${href})`;
      }

      return Array.from(el.childNodes).map(mdInline).join("");
    }

    function mdBlock(node, indentLevel = 0) {
      if (!node) return;
      if (node.nodeType === Node.TEXT_NODE) {
        const t = escapeMdText(node.nodeValue || "");
        if (t.trim()) out.push(t);
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;

      const el = node;
      const tag = el.tagName;

      if (tag === "PRE") {
        const codeEl = el.querySelector("code");
        const codeText = (codeEl ? codeEl.textContent : el.textContent) || "";
        const cleaned = codeText.replace(/\s+$/g, "");
        out.push("\n```");
        out.push("\n" + cleaned + "\n");
        out.push("```\n");
        return;
      }

      if (/H[1-6]/.test(tag)) {
        const level = Number(tag.slice(1));
        const text = getText(el).trim();
        if (text) out.push("\n" + "#".repeat(level) + " " + text + "\n");
        return;
      }

      if (tag === "HR") {
        out.push("\n---\n");
        return;
      }

      if (tag === "BLOCKQUOTE") {
        const localOut = [];
        const savedPush = out.push.bind(out);
        out.push = (...args) => localOut.push(...args);

        Array.from(el.childNodes).forEach((c) => mdBlock(c, indentLevel));

        out.push = savedPush;

        const inner = collapseWhitespace(localOut.join(""));
        if (inner) {
          const prefixed = inner
            .split("\n")
            .map((line) => (line.trim() ? `> ${line}` : ">"))
            .join("\n");
          out.push("\n" + prefixed + "\n");
        }
        return;
      }

      if (tag === "UL" || tag === "OL") {
        const isOrdered = tag === "OL";
        const items = Array.from(el.children).filter((c) => c.tagName === "LI");
        if (!items.length) return;

        items.forEach((li, idx) => {
          const bullet = isOrdered ? `${idx + 1}. ` : `- `;
          const indent = "  ".repeat(indentLevel);

          const liParts = [];
          const nestedBlocks = [];

          Array.from(li.childNodes).forEach((c) => {
            if (c.nodeType === Node.ELEMENT_NODE && ["UL", "OL", "PRE", "BLOCKQUOTE"].includes(c.tagName)) {
              nestedBlocks.push(c);
            } else {
              liParts.push(mdInline(c));
            }
          });

          const line = liParts.join("").replace(/\n+/g, " ").trim();
          out.push(`\n${indent}${bullet}${line}`);

          nestedBlocks.forEach((nb) => {
            out.push("\n");
            mdBlock(nb, indentLevel + 1);
          });
        });

        out.push("\n");
        return;
      }

      if (tag === "P") {
        const text = Array.from(el.childNodes).map(mdInline).join("").trim();
        if (text) out.push("\n" + text + "\n");
        return;
      }

      if (tag === "TABLE") {
        const rows = Array.from(el.querySelectorAll("tr"));
        if (!rows.length) return;
        const grid = rows.map((tr) =>
          Array.from(tr.querySelectorAll("th,td")).map((cell) =>
            getText(cell).trim().replace(/\s+/g, " ")
          )
        );
        const maxCols = Math.max(...grid.map(r => r.length));
        const norm = grid.map(r => r.concat(Array(Math.max(0, maxCols - r.length)).fill("")));
        const header = norm[0];
        const sep = header.map(() => "---");
        const lines = [];
        lines.push("| " + header.join(" | ") + " |");
        lines.push("| " + sep.join(" | ") + " |");
        for (let i = 1; i < norm.length; i++) {
          lines.push("| " + norm[i].join(" | ") + " |");
        }
        out.push("\n" + lines.join("\n") + "\n");
        return;
      }

      if (isBlockElement(tag)) {
        Array.from(el.childNodes).forEach((c) => mdBlock(c, indentLevel));
        return;
      }

      const inline = Array.from(el.childNodes).map(mdInline).join("");
      if (inline.trim()) out.push(inline);
    }

    const contentRoot =
      root.querySelector?.('[data-message-content]') ||
      root.querySelector?.(".markdown") ||
      root;

    Array.from(contentRoot.childNodes).forEach((c) => mdBlock(c, 0));
    return collapseWhitespace(out.join(""));
  }

  // ------------------------ message detection ------------------------
  function extractRole(el) {
    const attrRole = el.getAttribute?.("data-message-author-role");
    if (attrRole) return attrRole;

    const aria = (el.getAttribute?.("aria-label") || "").toLowerCase();
    if (aria.includes("assistant")) return "assistant";
    if (aria.includes("user")) return "user";
    return "unknown";
  }

  function detectMessageNodes() {
    const main = document.querySelector("main") || document.body;

    const roleNodes = Array.from(main.querySelectorAll("[data-message-author-role]"));
    if (roleNodes.length) return roleNodes;

    const articles = Array.from(main.querySelectorAll("article"));
    if (articles.length) return articles;

    return Array.from(main.querySelectorAll("div"))
      .filter((d) => (d.textContent || "").trim().length > 0)
      .slice(0, 500);
  }

  function buildMessages() {
    const nodes = detectMessageNodes();
    const msgs = [];

    for (const n of nodes) {
      const role = extractRole(n);
      if (role !== "user" && role !== "assistant") continue;

      const txt = (n.textContent || "").trim();
      if (!txt || txt.length < 2) continue;

      const md = nodeToMarkdown(n);
      if (!md) continue;

      msgs.push({
        role,
        md,
        text: txt,
        preview: txt.replace(/\s+/g, " ").slice(0, 180)
      });
    }
    return msgs;
  }

  function buildPairs(msgs) {
    const pairs = [];
    for (let i = 0; i < msgs.length; i++) {
      if (msgs[i].role !== "user") continue;
      const user = msgs[i];

      let j = i + 1;
      while (j < msgs.length && msgs[j].role !== "assistant") j++;

      if (j < msgs.length) {
        const robot = msgs[j];
        pairs.push({
          userMd: user.md,
          robotMd: robot.md,
          userText: user.text,
          robotText: robot.text,
          userPreview: user.preview,
          robotPreview: robot.preview
        });
        i = j;
      }
    }
    return pairs;
  }

  // ------------------------ export builders ------------------------
  function buildExportData(scope, selectionIdxs, msgs, pairs) {
    // scope: all|questions|answers
    if (scope === "questions") {
      const items = msgs.filter(m => m.role === "user");
      const selected = selectionIdxs.map(i => items[i]).filter(Boolean);
      return { kind: "items", role: "user", items, selected };
    }
    if (scope === "answers") {
      const items = msgs.filter(m => m.role === "assistant");
      const selected = selectionIdxs.map(i => items[i]).filter(Boolean);
      return { kind: "items", role: "robot", items, selected };
    }
    // all -> pairs
    const selectedPairs = selectionIdxs.map(i => pairs[i]).filter(Boolean);
    return { kind: "pairs", pairs, selected: selectedPairs };
  }

  function exportMarkdown(title, data) {
    const out = [];
    out.push(`# ${title}`);
    out.push("");
    out.push(`> Exported from chatgpt.com on ${new Date().toISOString()}`);
    out.push("");

    if (data.kind === "pairs") {
      data.selected.forEach((p, k) => {
        out.push(`## Pair ${k + 1}`);
        out.push("");
        out.push(`### User`);
        out.push("");
        out.push(p.userMd);
        out.push("");
        out.push(`### Robot`);
        out.push("");
        out.push(p.robotMd);
        out.push("");
        out.push("---");
        out.push("");
      });
    } else {
      const label = data.role === "user" ? "Questions" : "Answers";
      out.push(`## ${label}`);
      out.push("");
      data.selected.forEach((m, k) => {
        out.push(`### ${data.role === "user" ? "User" : "Robot"} ${k + 1}`);
        out.push("");
        out.push(m.md);
        out.push("");
        out.push("---");
        out.push("");
      });
    }
    return out.join("\n");
  }

  function exportText(title, data) {
    const out = [];
    out.push(title);
    out.push("");
    out.push(`Exported from chatgpt.com on ${new Date().toISOString()}`);
    out.push("");

    if (data.kind === "pairs") {
      data.selected.forEach((p, k) => {
        out.push(`Pair ${k + 1}`);
        out.push("User:");
        out.push(p.userText);
        out.push("");
        out.push("Robot:");
        out.push(p.robotText);
        out.push("");
        out.push("-----");
        out.push("");
      });
    } else {
      data.selected.forEach((m, k) => {
        out.push(`${data.role === "user" ? "User" : "Robot"} ${k + 1}:`);
        out.push(m.text);
        out.push("");
        out.push("-----");
        out.push("");
      });
    }
    return out.join("\n");
  }

  function exportJSON(title, data) {
    const payload = {
      title,
      exported_at: new Date().toISOString(),
      scope: data.kind === "pairs" ? "all" : (data.role === "user" ? "questions" : "answers"),
      items: []
    };

    if (data.kind === "pairs") {
      payload.items = data.selected.map((p, idx) => ({
        index: idx + 1,
        user: { markdown: p.userMd, text: p.userText },
        robot: { markdown: p.robotMd, text: p.robotText }
      }));
    } else {
      payload.items = data.selected.map((m, idx) => ({
        index: idx + 1,
        role: data.role === "user" ? "user" : "robot",
        markdown: m.md,
        text: m.text
      }));
    }

    return JSON.stringify(payload, null, 2);
  }

  function exportCSV(data) {
    const rows = [];
    if (data.kind === "pairs") {
      rows.push(["pair_index", "role", "content"].join(","));
      data.selected.forEach((p, idx) => {
        rows.push([idx + 1, "user", toCsvValue(p.userText)].join(","));
        rows.push([idx + 1, "robot", toCsvValue(p.robotText)].join(","));
      });
    } else {
      rows.push(["index", "role", "content"].join(","));
      data.selected.forEach((m, idx) => {
        rows.push([idx + 1, data.role === "user" ? "user" : "robot", toCsvValue(m.text)].join(","));
      });
    }
    return rows.join("\n");
  }

  async function exportImagePNG(title, data, opts) {
    // opts: { darkMode, fontScale, includeTitle, includeMeta }
    const dark = !!opts.darkMode;
    const fontScale = Number(opts.fontScale || 100) / 100;

    const lines = [];
    if (opts.includeTitle) lines.push(title);
    if (opts.includeMeta) lines.push(`Exported from chatgpt.com on ${new Date().toISOString()}`);
    if (opts.includeTitle || opts.includeMeta) lines.push("");

    if (data.kind === "pairs") {
      data.selected.forEach((p, k) => {
        lines.push(`Pair ${k + 1}`);
        lines.push("User:");
        lines.push(p.userText);
        lines.push("");
        lines.push("Robot:");
        lines.push(p.robotText);
        lines.push("");
        lines.push("-----");
        lines.push("");
      });
    } else {
      data.selected.forEach((m, k) => {
        lines.push(`${data.role === "user" ? "User" : "Robot"} ${k + 1}:`);
        lines.push(m.text);
        lines.push("");
        lines.push("-----");
        lines.push("");
      });
    }

    const text = lines.join("\n").replace(/\t/g, "  ");
    const fontSize = Math.round(16 * fontScale);
    const lineHeight = Math.round(fontSize * 1.4);
    const padding = Math.round(24 * fontScale);
    const maxWidth = 1400;

    // measure
    const measureCanvas = document.createElement("canvas");
    const mctx = measureCanvas.getContext("2d");
    mctx.font = `${fontSize}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;

    const wrapped = [];
    const paragraphs = text.split("\n");
    for (const para of paragraphs) {
      if (!para) { wrapped.push(""); continue; }
      // naive wrap by words
      const words = para.split(" ");
      let line = "";
      for (const w of words) {
        const test = line ? line + " " + w : w;
        const width = mctx.measureText(test).width;
        if (width > (maxWidth - padding * 2) && line) {
          wrapped.push(line);
          line = w;
        } else {
          line = test;
        }
      }
      wrapped.push(line);
    }

    const height = padding * 2 + wrapped.length * lineHeight;
    const canvas = document.createElement("canvas");
    canvas.width = maxWidth;
    canvas.height = Math.max(height, 200);
    const ctx = canvas.getContext("2d");

    // background
    ctx.fillStyle = dark ? "#111111" : "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // text
    ctx.fillStyle = dark ? "#f1f1f1" : "#111111";
    ctx.font = `${fontSize}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
    ctx.textBaseline = "top";

    let y = padding;
    for (const line of wrapped) {
      ctx.fillText(line, padding, y);
      y += lineHeight;
    }

    const dataUrl = canvas.toDataURL("image/png");
    return dataUrl;
  }

  function exportPrintableHTML(title, data, pdfOpts) {
    const pageFormat = pdfOpts.pageFormat || "A4";
    const marginPreset = pdfOpts.pageMargin || "Normal";
    const dark = !!pdfOpts.darkMode;
    const fontScale = Number(pdfOpts.fontScale || 100) / 100;
    const includeTOC = !!pdfOpts.tableOfContents;
    const includeName = !!pdfOpts.userName;
    const includeEmail = !!pdfOpts.userEmail;
    const dateTimeMode = pdfOpts.dateTimeMode || "Hidden"; // Hidden / Shown
    const removePageNumber = !!pdfOpts.removePageNumber;

    const marginMap = {
      "Narrow": "8mm",
      "Normal": "12mm",
      "Wide": "18mm"
    };
    const margin = marginMap[marginPreset] || "12mm";

    const userInfoParts = [];
    if (includeName) userInfoParts.push(`<span class="meta-item">Name: __________</span>`);
    if (includeEmail) userInfoParts.push(`<span class="meta-item">Email: __________</span>`);

    const showDateTime = dateTimeMode === "Shown";
    const metaLine = [
      showDateTime ? `Exported: ${new Date().toISOString()}` : null,
      userInfoParts.length ? userInfoParts.join(" ") : null
    ].filter(Boolean).join(" • ");

    // Build sections and toc
    const sections = [];
    if (data.kind === "pairs") {
      data.selected.forEach((p, k) => {
        sections.push({
          id: `pair-${k + 1}`,
          title: `Pair ${k + 1}`,
          html: `
            <h2 id="pair-${k + 1}">Pair ${k + 1}</h2>
            <h3>User</h3>
            <div class="block">${markdownToHtml(p.userMd)}</div>
            <h3>Robot</h3>
            <div class="block">${markdownToHtml(p.robotMd)}</div>
          `
        });
      });
    } else {
      const heading = data.role === "user" ? "Questions" : "Answers";
      data.selected.forEach((m, k) => {
        sections.push({
          id: `item-${k + 1}`,
          title: `${heading} ${k + 1}`,
          html: `
            <h2 id="item-${k + 1}">${heading} ${k + 1}</h2>
            <div class="block">${markdownToHtml(m.md)}</div>
          `
        });
      });
    }

    const tocHtml = includeTOC ? `
      <div class="toc">
        <h2>Table of Contents</h2>
        <ol>
          ${sections.map(s => `<li><a href="#${s.id}">${escapeHtml(s.title)}</a></li>`).join("")}
        </ol>
      </div>
      <hr>
    ` : "";

    const pageNumberCss = removePageNumber ? "" : `
      @media print {
        body { counter-reset: page; }
        .page-number:before { content: "Page " counter(page); }
        .page-number { position: fixed; bottom: 6mm; right: ${margin}; font-size: 10px; opacity: .65; }
      }
    `;

    const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <title>${escapeHtml(pdfOpts.contentTitle || title)}</title>
  <style>
    @page { size: ${pageFormat}; margin: ${margin}; }
    body {
      font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
      font-size: ${Math.round(16 * fontScale)}px;
      line-height: 1.5;
      background: ${dark ? "#111" : "#fff"};
      color: ${dark ? "#f2f2f2" : "#111"};
    }
    a { color: ${dark ? "#8ab4ff" : "#0b57d0"}; }
    .title { font-size: ${Math.round(26 * fontScale)}px; font-weight: 800; margin: 0 0 8px 0; }
    .meta { font-size: ${Math.round(12 * fontScale)}px; opacity: .8; margin-bottom: 14px; }
    .meta-item { margin-right: 12px; }
    h2 { margin-top: 18px; }
    h3 { margin-top: 12px; }
    .block {
      border: 1px solid ${dark ? "rgba(255,255,255,0.18)" : "rgba(0,0,0,0.12)"};
      border-radius: 10px;
      padding: 12px;
      background: ${dark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.03)"};
      margin: 8px 0 12px 0;
      white-space: normal;
      word-wrap: break-word;
    }
    hr { border: 0; border-top: 1px solid ${dark ? "rgba(255,255,255,0.18)" : "rgba(0,0,0,0.12)"}; margin: 16px 0; }
    .toc ol { margin: 8px 0 0 18px; }
    ${pageNumberCss}
  </style>
</head>
<body>
  <div class="title">${escapeHtml(pdfOpts.contentTitle || title)}</div>
  ${metaLine ? `<div class="meta">${metaLine}</div>` : ""}
  ${tocHtml}
  ${sections.map(s => s.html + "<hr>").join("")}
  ${removePageNumber ? "" : `<div class="page-number"></div>`}
  <script>
    // Open print dialog automatically
    setTimeout(() => { try { window.print(); } catch(e) {} }, 300);
  </script>
</body>
</html>`;

    return html;
  }

  // ------------------------ UI ------------------------
  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      #${PANEL_ID} {
        position: fixed;
        right: 16px;
        bottom: 16px;
        width: 420px;
        max-height: 80vh;
        display: flex;
        flex-direction: column;
        overflow: hidden;
        z-index: 2147483647;
        background: rgba(20,20,20,0.92);
        color: #fff;
        border: 1px solid rgba(255,255,255,0.15);
        border-radius: 14px;
        box-shadow: 0 10px 30px rgba(0,0,0,0.35);
        backdrop-filter: blur(8px);
        font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
      }
      #${PANEL_ID} * { box-sizing: border-box; }
      #${PANEL_ID} .hdr {
        display: flex; align-items: center; justify-content: space-between;
        padding: 10px 10px 8px 12px; border-bottom: 1px solid rgba(255,255,255,0.12); gap: 10px;
      }
      #${PANEL_ID} .hdr .title { font-size: 13px; font-weight: 750; line-height: 1.2; }
      #${PANEL_ID} .hdr .sub { font-size: 11px; opacity: 0.75; margin-top: 2px; }
      #${PANEL_ID} .hdr .x {
        border: 0; color: #fff; background: rgba(255,255,255,0.12);
        width: 28px; height: 28px; border-radius: 10px; cursor: pointer;
        font-size: 16px; line-height: 28px;
      }
      #${PANEL_ID} .toolbar {
        display: grid; grid-template-columns: 1fr 1fr; gap: 10px;
        padding: 10px; border-bottom: 1px solid rgba(255,255,255,0.12);
      }
      #${PANEL_ID} .field { display: flex; flex-direction: column; gap: 6px; }
      #${PANEL_ID} .label { font-size: 11px; opacity: .8; }
      #${PANEL_ID} select, #${PANEL_ID} input[type="text"] {
        width: 100%; padding: 8px 10px; border-radius: 10px;
        border: 1px solid rgba(255,255,255,0.16);
        background: rgba(255,255,255,0.08); color: #fff;
        outline: none;
      }
      #${PANEL_ID} .scroll { flex: 1 1 auto; overflow: auto; }
#${PANEL_ID} .btnbar {
        display: flex; gap: 8px; padding: 10px; border-bottom: 1px solid rgba(255,255,255,0.12); flex-wrap: wrap;
      }
      #${PANEL_ID} button.btn {
        border: 0; cursor: pointer; padding: 8px 10px; border-radius: 10px;
        background: rgba(255,255,255,0.12); color: #fff; font-size: 12px;
      }
      #${PANEL_ID} button.btn.primary {
        background: rgba(80,160,255,0.92); color: #091321; font-weight: 750;
      }
      #${PANEL_ID} .body { overflow: visible; padding: 10px; }

      #${PANEL_ID} .item {
        border: 1px solid rgba(255,255,255,0.12); border-radius: 12px;
        padding: 10px; margin-bottom: 8px; background: rgba(255,255,255,0.06);
      }
      #${PANEL_ID} .item label { display: flex; gap: 8px; align-items: flex-start; cursor: pointer; }
      #${PANEL_ID} .item input[type="checkbox"] { margin-top: 3px; transform: scale(1.1); }
      #${PANEL_ID} .item .t { font-size: 12px; font-weight: 750; margin-bottom: 6px; }
      #${PANEL_ID} .item .meta { font-size: 11px; opacity: 0.72; margin-top: 4px; }
      #${PANEL_ID} .item .preview { font-size: 11px; margin-top: 2px; opacity: 0.95; line-height: 1.35; white-space: pre-wrap; }
      #${PANEL_ID} .hint { padding: 0 10px 12px 10px; font-size: 11px; opacity: 0.75; }

      #${PANEL_ID} .footer { padding: 10px; border-top: 1px solid rgba(255,255,255,0.12); display: flex; gap: 8px; }
      #${PANEL_ID} .options { padding: 10px; border-top: 1px solid rgba(255,255,255,0.12); }

      #${PANEL_ID} .options .optgrid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 8px; }
      #${PANEL_ID} .options .optrow { display: flex; align-items: center; gap: 8px; }
      #${PANEL_ID} .options input[type="checkbox"] { transform: scale(1.1); }
      #${PANEL_ID} .options input[type="number"] {
        width: 100%; padding: 8px 10px; border-radius: 10px;
        border: 1px solid rgba(255,255,255,0.16);
        background: rgba(255,255,255,0.08); color: #fff;
        outline: none;
      }
      #${PANEL_ID} .pill {
        display:inline-flex; align-items:center; gap:6px;
        padding: 6px 10px; border-radius: 999px;
        background: rgba(255,255,255,0.10);
        font-size: 11px; opacity: .85;
      }
    `;
    document.documentElement.appendChild(style);
  }

  function createPanel() {
    ensureStyle();

    let msgs = buildMessages();
    let pairs = buildPairs(msgs);

    const panel = document.createElement("div");
    panel.id = PANEL_ID;

    panel.innerHTML = `
      <div class="hdr">
        <div>
          <div class="title">GPT Exporter</div>
          <div class="sub">Format + scope + selection • Press “Refresh” to rescan</div>
        </div>
        <button class="x" title="Close" aria-label="Close">×</button>
      </div>

      <div class="toolbar">
        <div class="field">
          <div class="label">Export format</div>
          <select id="ge-format">
            <option value="markdown">to MARKDOWN</option>
            <option value="text">to TEXT</option>
            <option value="json">to JSON</option>
            <option value="csv">to CSV</option>
            <option value="image">to IMAGE (PNG)</option>
            <option value="pdf">to PDF (Print)</option>
          </select>
        </div>
        <div class="field">
          <div class="label">Content</div>
          <select id="ge-scope">
            <option value="all">All (default)</option>
            <option value="questions">Questions</option>
            <option value="answers">Answers</option>
            <option value="none">None</option>
          </select>
        </div>
        <div class="field">
          <div class="label">File name</div>
          <input id="ge-filename" type="text" placeholder="Leave empty for auto" />
        </div>
        <div class="field">
          <div class="label">Content title</div>
          <input id="ge-title" type="text" placeholder="Leave empty to use page title" />
        </div>
      </div>

      <div class="btnbar">
        <button class="btn" data-act="refresh">Refresh</button>
        <button class="btn" data-act="all">Select all</button>
        <button class="btn" data-act="none">Select none</button>
        <span class="pill" id="ge-count">0 selected</span>
      </div>

      <div class="scroll">

      <div class="body" id="ge-list"></div>

      <div class="options" id="ge-options" style="display:none;"></div>

      <div class="hint">Shortcut: Alt + Shift + M • PDF opens a printable page (use Save as PDF)</div>

      </div>

      <div class="footer">
        <button class="btn primary" data-act="export">Export</button>
        <button class="btn" data-act="close">Close</button>
      </div>
    `;

    const listEl = panel.querySelector("#ge-list");
    const formatEl = panel.querySelector("#ge-format");
    const scopeEl = panel.querySelector("#ge-scope");
    const fileEl = panel.querySelector("#ge-filename");
    const titleEl = panel.querySelector("#ge-title");
    const countEl = panel.querySelector("#ge-count");
    const optionsEl = panel.querySelector("#ge-options");

    function getState() {
      return {
        format: formatEl.value,
        scope: scopeEl.value,
        filename: fileEl.value.trim(),
        contentTitle: titleEl.value.trim()
      };
    }

    function currentItemsForScope(scope) {
      if (scope === "questions") return msgs.filter(m => m.role === "user");
      if (scope === "answers") return msgs.filter(m => m.role === "assistant");
      if (scope === "all") return pairs;
      return [];
    }

    function renderOptions(format) {
      optionsEl.style.display = "none";
      optionsEl.innerHTML = "";

      if (format === "image") {
        optionsEl.style.display = "block";
        optionsEl.innerHTML = `
          <div class="label">Image options</div>
          <div class="optgrid">
            <div class="field">
              <div class="label">Font size (%)</div>
              <input id="img-font" type="number" min="50" max="200" value="100" />
            </div>
            <div class="field">
              <div class="label">Dark mode</div>
              <div class="optrow">
                <input id="img-dark" type="checkbox" />
                <span class="label">Enabled</span>
              </div>
            </div>
            <div class="field">
              <div class="label">Include title</div>
              <div class="optrow">
                <input id="img-title" type="checkbox" checked />
                <span class="label">Enabled</span>
              </div>
            </div>
            <div class="field">
              <div class="label">Include date/time</div>
              <div class="optrow">
                <input id="img-meta" type="checkbox" checked />
                <span class="label">Enabled</span>
              </div>
            </div>
          </div>
        `;
      }

      if (format === "pdf") {
        optionsEl.style.display = "block";
        optionsEl.innerHTML = `
          <div class="label">PDF options (Print)</div>
          <div class="optgrid">
            <div class="field">
              <div class="label">Page format</div>
              <select id="pdf-format">
                <option value="A4" selected>A4</option>
                <option value="Letter">Letter</option>
                <option value="Legal">Legal</option>
              </select>
            </div>
            <div class="field">
              <div class="label">Page margin</div>
              <select id="pdf-margin">
                <option value="Narrow">Narrow</option>
                <option value="Normal" selected>Normal</option>
                <option value="Wide">Wide</option>
              </select>
            </div>
            <div class="field">
              <div class="label">Font size (%)</div>
              <input id="pdf-font" type="number" min="50" max="200" value="100" />
            </div>
            <div class="field">
              <div class="label">Dark mode</div>
              <div class="optrow">
                <input id="pdf-dark" type="checkbox" />
                <span class="label">Enabled</span>
              </div>
            </div>
            <div class="field">
              <div class="label">Table of contents</div>
              <div class="optrow">
                <input id="pdf-toc" type="checkbox" />
                <span class="label">Enabled</span>
              </div>
            </div>
            <div class="field">
              <div class="label">User info</div>
              <div class="optrow">
                <input id="pdf-name" type="checkbox" />
                <span class="label">Name</span>
              </div>
              <div class="optrow" style="margin-top:6px;">
                <input id="pdf-email" type="checkbox" />
                <span class="label">Email</span>
              </div>
            </div>
            <div class="field">
              <div class="label">Date & time</div>
              <select id="pdf-dt">
                <option value="Hidden" selected>Hidden</option>
                <option value="Shown">Shown</option>
              </select>
            </div>
            <div class="field">
              <div class="label">Remove page number</div>
              <div class="optrow">
                <input id="pdf-nopage" type="checkbox" />
                <span class="label">Enabled</span>
              </div>
            </div>
          </div>
          <div class="hint" style="padding: 8px 0 0 0;">Tip: In the print dialog, choose “Save to PDF”.</div>
        `;
      }
    }

    function renderList() {
      const { scope } = getState();
      const items = currentItemsForScope(scope);
      listEl.innerHTML = "";

      if (scope === "none") {
        listEl.innerHTML = `<div class="item"><div class="preview">Nothing selected. Choose a Content scope.</div></div>`;
        updateCount();
        return;
      }

      if (!items.length) {
        listEl.innerHTML = `<div class="item"><div class="preview">No items found. Open a conversation and press “Refresh”.</div></div>`;
        updateCount();
        return;
      }

      if (scope === "all") {
        items.forEach((p, idx) => {
          const card = document.createElement("div");
          card.className = "item";
          card.innerHTML = `
            <label>
              <input type="checkbox" data-idx="${idx}" checked />
              <div>
                <div class="t">Pair #${idx + 1}</div>
                <div class="meta">User</div>
                <div class="preview">${escapeHtml(p.userPreview || "")}</div>
                <div class="meta">Robot</div>
                <div class="preview">${escapeHtml(p.robotPreview || "")}</div>
              </div>
            </label>
          `;
          listEl.appendChild(card);
        });
      } else if (scope === "questions") {
        items.forEach((m, idx) => {
          const card = document.createElement("div");
          card.className = "item";
          card.innerHTML = `
            <label>
              <input type="checkbox" data-idx="${idx}" checked />
              <div>
                <div class="t">Question #${idx + 1}</div>
                <div class="meta">User</div>
                <div class="preview">${escapeHtml(m.preview || "")}</div>
              </div>
            </label>
          `;
          listEl.appendChild(card);
        });
      } else if (scope === "answers") {
        items.forEach((m, idx) => {
          const card = document.createElement("div");
          card.className = "item";
          card.innerHTML = `
            <label>
              <input type="checkbox" data-idx="${idx}" checked />
              <div>
                <div class="t">Answer #${idx + 1}</div>
                <div class="meta">Robot</div>
                <div class="preview">${escapeHtml(m.preview || "")}</div>
              </div>
            </label>
          `;
          listEl.appendChild(card);
        });
      }

      updateCount();
    }

    function getSelectedIdxs() {
      return Array.from(panel.querySelectorAll('input[type="checkbox"][data-idx]'))
        .filter(cb => cb.checked)
        .map(cb => Number(cb.dataset.idx))
        .filter(n => Number.isFinite(n));
    }

    function updateCount() {
      const c = getSelectedIdxs().length;
      countEl.textContent = `${c} selected`;
    }

    function setAll(val) {
      panel.querySelectorAll('input[type="checkbox"][data-idx]').forEach(cb => cb.checked = val);
      updateCount();
    }

    async function doExport() {
      const st = getState();
      if (st.scope === "none") {
        alert("Choose a Content scope first.");
        return;
      }
      const selectedIdxs = getSelectedIdxs();
      if (!selectedIdxs.length) {
        alert("No items selected.");
        return;
      }

      const title = st.contentTitle || getConversationTitle();
      const safeTitle = sanitizeFileName(title);

      const data = buildExportData(st.scope, selectedIdxs, msgs, pairs);

      let filename = st.filename;
      if (!filename) {
        filename = `${safeTitle}.${formatExt(st.format)}`;
      } else {
        // if user didn't include extension, add one
        if (!/\.[a-z0-9]+$/i.test(filename)) filename += "." + formatExt(st.format);
      }
      filename = sanitizeFileName(filename);

      if (st.format === "markdown") {
        const md = exportMarkdown(title, data);
        await browser.runtime.sendMessage({ type: "DOWNLOAD_FILE", content: md, mime: "text/markdown;charset=utf-8", filename });
        return;
      }
      if (st.format === "text") {
        const txt = exportText(title, data);
        await browser.runtime.sendMessage({ type: "DOWNLOAD_FILE", content: txt, mime: "text/plain;charset=utf-8", filename });
        return;
      }
      if (st.format === "json") {
        const js = exportJSON(title, data);
        await browser.runtime.sendMessage({ type: "DOWNLOAD_FILE", content: js, mime: "application/json;charset=utf-8", filename });
        return;
      }
      if (st.format === "csv") {
        const csv = exportCSV(data);
        await browser.runtime.sendMessage({ type: "DOWNLOAD_FILE", content: csv, mime: "text/csv;charset=utf-8", filename });
        return;
      }
      if (st.format === "image") {
        const imgFont = panel.querySelector("#img-font")?.value || "100";
        const imgDark = !!panel.querySelector("#img-dark")?.checked;
        const imgTitle = !!panel.querySelector("#img-title")?.checked;
        const imgMeta = !!panel.querySelector("#img-meta")?.checked;
        const dataUrl = await exportImagePNG(title, data, { fontScale: imgFont, darkMode: imgDark, includeTitle: imgTitle, includeMeta: imgMeta });
        // Convert data URL to blob and send to background for download
        try {
          const response = await fetch(dataUrl);
          const blob = await response.blob();
          const reader = new FileReader();
          reader.onloadend = async () => {
            const base64 = reader.result;
            await browser.runtime.sendMessage({ type: "DOWNLOAD_BASE64", data: base64, filename });
          };
          reader.readAsDataURL(blob);
        } catch (e) {
          // Fallback: try direct anchor download
          const a = document.createElement("a");
          a.href = dataUrl;
          a.download = filename;
          a.style.display = "none";
          document.body.appendChild(a);
          a.click();
          setTimeout(() => document.body.removeChild(a), 100);
        }
        return;
      }
      if (st.format === "pdf") {
        const pdfOpts = {
          contentTitle: st.contentTitle || title,
          pageFormat: panel.querySelector("#pdf-format")?.value || "A4",
          pageMargin: panel.querySelector("#pdf-margin")?.value || "Normal",
          darkMode: !!panel.querySelector("#pdf-dark")?.checked,
          fontScale: panel.querySelector("#pdf-font")?.value || "100",
          tableOfContents: !!panel.querySelector("#pdf-toc")?.checked,
          userName: !!panel.querySelector("#pdf-name")?.checked,
          userEmail: !!panel.querySelector("#pdf-email")?.checked,
          dateTimeMode: panel.querySelector("#pdf-dt")?.value || "Hidden",
          removePageNumber: !!panel.querySelector("#pdf-nopage")?.checked
        };

        // Build HTML with auto-print and auto-close script
        const htmlContent = exportPrintableHTML(title, data, pdfOpts);
        // Remove the existing print script and add our own that closes after
        const htmlWithAutoClose = htmlContent.replace(
          /<script>[\s\S]*?<\/script>/,
          `<script>
            window.onload = function() {
              setTimeout(function() {
                window.print();
                // Close window after print dialog is dismissed
                setTimeout(function() { window.close(); }, 500);
              }, 200);
            };
          </script>`
        );

        const blob = new Blob([htmlWithAutoClose], { type: "text/html;charset=utf-8" });
        const blobUrl = URL.createObjectURL(blob);
        const printWindow = window.open(blobUrl, "_blank");

        if (!printWindow) {
          // Popup blocked - fallback to download HTML
          alert("Popup blocked! Downloading HTML file instead. Open it and print to PDF.");
          const a = document.createElement("a");
          a.href = blobUrl;
          a.download = filename.replace(/\.html$/, "") + ".html";
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
        }

        // Clean up blob URL after some time
        setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
        return;
      }
    }

    // initial setup
    renderOptions(formatEl.value);
    renderList();

    formatEl.addEventListener("change", () => {
      renderOptions(formatEl.value);
    });

    scopeEl.addEventListener("change", () => {
      renderList();
    });

    listEl.addEventListener("change", (e) => {
      if (e.target && e.target.matches('input[type="checkbox"][data-idx]')) updateCount();
    });

    panel.addEventListener("click", async (e) => {
      const btn = e.target.closest("button");
      if (!btn) return;
      const act = btn.getAttribute("data-act");
      if (!act) return;

      if (act === "close") { panel.remove(); return; }
      if (act === "refresh") {
        msgs = buildMessages();
        pairs = buildPairs(msgs);
        renderList();
        return;
      }
      if (act === "all") { setAll(true); return; }
      if (act === "none") { setAll(false); return; }
      if (act === "export") { await doExport(); return; }
    });

    panel.querySelector(".x").addEventListener("click", () => panel.remove());
    document.documentElement.appendChild(panel);
  }

  function togglePanel() {
    const existing = document.getElementById(PANEL_ID);
    if (existing) existing.remove();
    else createPanel();
  }

  browser.runtime.onMessage.addListener((msg) => {
    if (msg?.type === "TOGGLE_PANEL") togglePanel();
  });

  window.addEventListener("keydown", (e) => {
    if (e.altKey && e.shiftKey && (e.key === "M" || e.key === "m")) togglePanel();
  });
})();
