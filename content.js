/**
 * GPT Exporter (v1.1.0)
 * - On-page panel to choose:
 *   - Export format: Markdown / Text / JSON / CSV / Image (PNG) / PDF (Print)
 *   - Content: All (default) / Questions (User) / Answers (Robot) / None
 * - Supports selecting individual items via checkboxes.
 * - Reads current ChatGPT [data-turn-key] turns, data-d-component rich blocks,
 *   and CodeMirror code, as well as the older conversation layout.
 *
 * Notes:
 * - "PDF" export opens a printable HTML page (then user saves as PDF via print dialog).
 * - ChatGPT DOM can change; use Refresh.
 */
(function () {
  const api = globalThis.browser ?? globalThis.chrome;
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

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      "\"": "&quot;",
      "'": "&#039;"
    }[c]));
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

  // Render only conversation content, constructing fresh HTML for print output.
  function elementHtml(tag, content, attrs = {}) {
    const el = document.createElement(tag);
    Object.entries(attrs).forEach(([key, value]) => el.setAttribute(key, value));
    el.innerHTML = content;
    return el.outerHTML;
  }

  function safeUrl(value, image = false) {
    try {
      const url = new URL(value, document.baseURI);
      if (url.protocol === "http:" || url.protocol === "https:") return value;
      if (image && /^data:image\//i.test(value)) return value;
    } catch (_) {}
    return "";
  }

  function renderContent(root, mode) {
    if (mode === "blocks") return htmlToBlocks(renderContent(root, "html"));
    const html = mode === "html";
    const md = mode === "md";
    const esc = value => html ? escapeHtml(value) : value;
    const wrap = (tag, value, attrs) => elementHtml(tag, value, attrs);
    const block = value => value ? value + (html ? "" : "\n\n") : "";
    const clean = value => value.replace(/\s+/g, " ").trim();

    function children(el, inline = false) {
      return Array.from(el.childNodes)
        .filter(node => inline || node.nodeType !== Node.TEXT_NODE || node.nodeValue.trim())
        .map(node => render(node, inline)).join("");
    }

    function renderList(el, indent = "") {
      const ordered = el.tagName === "OL";
      const items = Array.from(el.children).filter(child => child.tagName === "LI");
      if (html) {
        return wrap(ordered ? "ol" : "ul", items.map(li => wrap("li", children(li))).join(""));
      }
      return items.map((li, index) => {
        const marker = ordered ? `${index + 1}. ` : "- ";
        const nested = Array.from(li.querySelectorAll("ul,ol"))
          .filter(node => node.closest("li") === li);
        const clone = li.cloneNode(true);
        clone.querySelectorAll("ul,ol").forEach(node => node.remove());
        const line = indent + marker + clean(children(clone, true));
        const nestedIndent = indent + " ".repeat(ordered ? 3 : 2);
        return line + (nested.length ? "\n" + nested.map(node => renderList(node, nestedIndent)).join("\n") : "");
      }).join("\n");
    }

    function renderMath(el) {
      const tex = el.querySelector("annotation[encoding=\"application/x-tex\"]")?.textContent || "";
      if (!tex) return "";
      const display = el.classList.contains("katex-display");
      let value = tex;
      if (html) value = wrap("code", escapeHtml(tex), { class: "math" });
      else if (md) value = display ? `$$${tex}$$` : `$${tex}$`;
      return display ? block(value) : value;
    }

    function renderCode(el) {
      const box = el.querySelector(".cm-content[role=\"textbox\"]");
      const code = el.querySelector("code");
      const text = box
        ? Array.from(box.querySelectorAll(".cm-line")).map(line => line.textContent).join("\n")
        : (code || el).textContent.replace(/\n$/, "");
      const label = box?.getAttribute("data-language") || code?.getAttribute("data-code-language") ||
        code?.className.match(/language-([\w+-]+)/)?.[1] ||
        el.querySelector("[data-markdown-copy=\"exclude\"]")?.textContent || el.querySelector("div")?.textContent || "";
      const lang = label.trim().split(/\s+/)[0].toLowerCase();
      if (html) {
        const header = lang ? wrap("div", escapeHtml(lang), { class: "code-lang" }) : "";
        return header + wrap("pre", wrap("code", escapeHtml(text)));
      }
      if (!md) return block(text);
      const longest = Math.max(0, ...Array.from(text.matchAll(/`+/g), match => match[0].length));
      const fence = "`".repeat(Math.max(3, longest + 1));
      return block(fence + lang + "\n" + text + "\n" + fence);
    }

    function renderTable(el) {
      const rows = Array.from(el.querySelectorAll("tr"))
        .map(tr => Array.from(tr.children).filter(cell => cell.matches("th,td")));
      if (!rows.length) return "";
      if (html) {
        const cells = (row, tag) => row.map(cell => wrap(tag, children(cell, true))).join("");
        const head = wrap("thead", wrap("tr", cells(rows[0], "th")));
        const body = wrap("tbody", rows.slice(1).map(row => wrap("tr", cells(row, "td"))).join(""));
        return wrap("table", head + body);
      }
      const values = rows.map(row => row.map(cell => {
        const value = clean(children(cell, true));
        return md ? value.replace(/\|/g, "\\|") : value;
      }));
      if (!md) return block(values.map(row => row.join(" | ")).join("\n"));
      const width = Math.max(...values.map(row => row.length));
      const line = row => "| " + Array.from({ length: width }, (_, index) => row[index] || "").join(" | ") + " |";
      return block([line(values[0]), line(Array(width).fill("---")), ...values.slice(1).map(line)].join("\n"));
    }

    function renderBadge(el) {
      const parts = Array.from(el.children).map(child => clean(children(child, true))).filter(Boolean);
      const value = `(Source: ${parts.join(" ")})`;
      return html ? wrap("p", escapeHtml(value)) : block(value);
    }

    function renderRow(el) {
      const parts = Array.from(el.children).map(child => clean(children(child))).filter(Boolean);
      const value = parts.join(" → ");
      if (!value.trim()) return "";
      return html ? wrap("div", value, { class: "row" }) : block(value);
    }

    function renderGrid(el) {
      const items = Array.from(el.children).map(child => {
        const value = html ? escapeHtml(renderContent(child, "text")) : children(child);
        return value.split(/\s*\n+\s*/).map(clean).filter(Boolean).join(" — ");
      }).filter(Boolean);
      if (!items.length) return "";
      return html ? wrap("ul", items.map(item => wrap("li", item)).join(""))
        : block(items.map(item => "- " + item).join("\n"));
    }

    function renderCard(el, component) {
      const value = children(el);
      if (!value.trim()) return "";
      if (!html) return value;
      return wrap("div", value, ["box", "card"].includes(component) ? { class: "card" } : {});
    }

    function renderHeading(el, component) {
      let value = clean(children(el, true));
      if (md) value = value.replace(/\*\*/g, "");
      const level = component === "title" ? 3 : Math.min(6, Number(el.tagName[1]) + 1);
      if (html) return wrap("h" + Math.min(4, Math.max(2, level)), value);
      return block(md ? "#".repeat(level) + " " + value : value);
    }

    function renderInline(el) {
      const tag = el.tagName;
      if (tag === "BR") return html ? "<br>" : "\n";
      if (tag === "IMG") {
        const src = el.getAttribute("src") || "";
        const alt = el.getAttribute("alt") || "";
        if (!safeUrl(src, true)) return "";
        return html ? wrap("img", "", { src, alt }) : md ? `![${alt}](${src})` : alt;
      }
      const value = children(el, true);
      if (["STRONG", "B", "EM", "I"].includes(tag)) {
        if (!value.trim()) return value;
        const bold = tag === "STRONG" || tag === "B";
        if (html) return wrap(bold ? "strong" : "em", value);
        return md ? (bold ? `**${value.trim()}**` : `*${value.trim()}*`) : value;
      }
      if (tag === "CODE") {
        return html ? wrap("code", value) : md ? "`" + value.replace(/`/g, "\\`") + "`" : value;
      }
      if (tag === "A") {
        const href = el.getAttribute("href") || "";
        if (html) return safeUrl(href) ? wrap("a", value, { href }) : value;
        return md && href ? `[${value}](${href})` : value;
      }
      return value;
    }

    function render(node, inline = false) {
      if (node.nodeType === Node.TEXT_NODE) return esc((node.nodeValue || "").replace(/\u00a0/g, " "));
      if (node.nodeType !== Node.ELEMENT_NODE) return "";
      const el = node;
      const tag = el.tagName;
      const component = el.getAttribute("data-d-component");
      const chrome = "[data-markdown-copy=\"exclude\"],button,svg,[aria-hidden=\"true\"]," +
        ".katex-html,h4[data-conversation-role],.sr-only,[hidden],[data-message-attribution]," +
        "[data-message-actions],[data-message-content-controls],[data-conversation-part=controls]," +
        "[data-user-file-attachments]";
      if (el.matches(chrome) || ["icon", "favicon"].includes(component)) return "";
      if (el.classList.contains("katex-display") || el.classList.contains("katex")) return renderMath(el);
      if (el.matches("[data-assistant-writing-block]")) {
        const content = el.querySelector("[data-assistant-writing-block-content]");
        return content ? renderCard(content, "card") : "";
      }
      if (tag === "DIV" && el.nextElementSibling?.matches("pre")) {
        const language = el.nextElementSibling.querySelector("code[data-code-language]")
          ?.getAttribute("data-code-language");
        if (language && el.textContent.trim().toLowerCase() === language.toLowerCase()) return "";
      }
      if (el.matches("[data-code-block],pre")) return renderCode(el);
      if (tag === "TABLE") return renderTable(el);
      if (tag === "UL" || tag === "OL") return block(renderList(el));
      if (tag === "BLOCKQUOTE") {
        const value = children(el).trim();
        if (html) return wrap("blockquote", value);
        return block(md ? value.split("\n").map(line => line ? "> " + line : ">").join("\n") : value);
      }
      if (tag === "HR" || component === "divider") return html ? "<hr>" : block(md ? "---" : "—");
      if (component === "badge") return renderBadge(el);
      if (component === "row") return renderRow(el);
      if (component === "grid") return renderGrid(el);
      if (["box", "col", "grid-item", "card"].includes(component)) return renderCard(el, component);
      if (component === "caption") {
        const value = children(el, true).trim();
        if (!value) return "";
        return html ? wrap("span", value, { class: "caption" }) : block(value);
      }
      if (/^H[1-6]$/.test(tag)) return renderHeading(el, component);
      if (tag === "P") {
        const value = children(el, true).trim();
        return inline ? value : html ? (value ? wrap("p", value) : "") : block(value);
      }
      if (["BR", "IMG", "STRONG", "B", "EM", "I", "CODE", "A"].includes(tag)) return renderInline(el);
      return children(el, inline);
    }

    const userBubble = root.matches("[data-user-message-bubble]");
    const content = userBubble ? root.querySelector(".whitespace-pre-wrap, [data-user-message-copy]") || root
      : root.querySelector("[data-dil-response], [data-message-content], .markdown") || root;
    const legacyUser = root.getAttribute("data-message-author-role") === "user" &&
      content.querySelector(".whitespace-pre-wrap");
    if (userBubble || legacyUser) {
      const text = (content.querySelector?.(".whitespace-pre-wrap") || content).textContent.trim();
      return html ? wrap("p", escapeHtml(text).replace(/\n/g, "<br>")) : text;
    }
    return render(content).trim();
  }

  function htmlToBlocks(html) {
    const root = document.createElement("div");
    root.innerHTML = html;
    function runs(node, style = {}) {
      if (node.nodeType === Node.TEXT_NODE) return [{ text: node.nodeValue, ...style }];
      if (node.nodeType !== Node.ELEMENT_NODE) return [];
      const next = { ...style };
      if (node.matches("strong,b")) next.bold = true;
      if (node.matches("em,i")) next.italic = true;
      if (node.matches("code")) next.code = true;
      if (node.tagName === "BR") return [{ text: "\n", ...style }];
      if (node.tagName === "IMG") return [{ text: node.alt, ...style }];
      const result = [];
      let previousBlock = false;
      Array.from(node.childNodes).forEach(child => {
        const part = runs(child, next);
        if (!part.length) return;
        const isBlock = child.nodeType === Node.ELEMENT_NODE &&
          (child.matches("p,div,section,article,li") || child.classList.contains("caption"));
        const before = result.map(run => run.text).join("");
        const after = part.map(run => run.text).join("");
        if ((isBlock || previousBlock) && /\S$/.test(before) && /^\S/.test(after)) {
          result.push({ text: " ", ...next });
        }
        result.push(...part);
        previousBlock = isBlock;
      });
      return result;
    }
    function listItems(node, indent = 0) {
      return Array.from(node.children).filter(el => el.tagName === "LI").flatMap((li, index) => {
        const clone = li.cloneNode(true);
        clone.querySelectorAll("ul,ol").forEach(n => n.remove());
        const item = { runs: runs(clone), indent, ordered: node.tagName === "OL", index };
        const nested = Array.from(li.children).filter(el => el.matches("ul,ol"));
        return [item, ...nested.flatMap(el => listItems(el, indent + 1))];
      });
    }
    function walk(node) {
      if (node.nodeType === Node.TEXT_NODE) {
        return node.nodeValue.trim() ? [{ type: "paragraph", runs: runs(node) }] : [];
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return [];
      const tag = node.tagName;
      if (tag === "PRE") {
        return [{ type: "code", lang: node.previousElementSibling?.classList.contains("code-lang")
          ? node.previousElementSibling.textContent : "", lines: node.textContent.split("\n") }];
      }
      if (node.classList.contains("code-lang")) return [];
      if (tag === "TABLE") {
        const rows = Array.from(node.querySelectorAll("tr"))
          .map(tr => Array.from(tr.children).filter(cell => cell.matches("td,th")).map(cell => runs(cell)));
        return [{ type: "table", rows }];
      }
      if (tag === "UL" || tag === "OL") {
        return [{ type: "list", ordered: tag === "OL", items: listItems(node) }];
      }
      if (tag === "BLOCKQUOTE") return [{ type: "quote", blocks: Array.from(node.childNodes).flatMap(walk) }];
      if (tag === "HR") return [{ type: "divider" }];
      if (node.classList.contains("card")) {
        return [{ type: "card", blocks: Array.from(node.childNodes).flatMap(walk) }];
      }
      if (node.classList.contains("caption")) return [{ type: "caption", runs: runs(node) }];
      if (/^H[1-6]$/.test(tag)) return [{ type: "heading", runs: runs(node) }];
      if (tag === "P" || node.classList.contains("row")) return [{ type: "paragraph", runs: runs(node) }];
      return Array.from(node.childNodes).flatMap(walk);
    }
    return Array.from(root.childNodes).flatMap(walk);
  }

  function toMarkdown(el) { return renderContent(el, "md"); }
  function toPlainText(el) { return renderContent(el, "text"); }
  function toSafeHtml(el) { return renderContent(el, "html"); }

  function extractRole(el) {
    const role = el.getAttribute("data-message-author-role");
    if (role) return role;
    const aria = (el.getAttribute("aria-label") || "").toLowerCase();
    return aria.includes("assistant") ? "assistant" : aria.includes("user") ? "user" : "unknown";
  }

  function extractTurn(turn) {
    const messages = [];
    const owned = selector => Array.from(turn.querySelectorAll(selector))
      .filter(el => el.closest("[data-turn-key]") === turn);
    const user = owned("[data-user-message-bubble]")[0];
    if (user) messages.push({ role: "user", elements: [user] });
    const bodies = owned("[data-response-body]");
    const fallback = owned("[data-chatgpt-assistant-response]")[0];
    if (bodies.length || fallback) {
      messages.push({ role: "assistant", elements: bodies.length ? bodies : [fallback] });
    }
    return messages;
  }

  function detectMessageNodes() {
    const main = document.querySelector("main") || document.body;
    const turns = Array.from(main.querySelectorAll("[data-turn-key]"));
    if (turns.length) {
      const seen = new Set();
      return turns.flatMap(turn => {
        const key = turn.getAttribute("data-turn-key");
        if (seen.has(key)) return [];
        seen.add(key);
        return extractTurn(turn);
      });
    }
    const shared = Array.from(main.querySelectorAll("ol[data-conversation-transcript] > li[data-message-role]"));
    if (shared.length) {
      return shared.flatMap(item => {
        const role = item.getAttribute("data-message-role");
        const el = role === "user" ? item.querySelector("[data-user-message-bubble]")
          : role === "assistant" ? item.querySelector("[data-assistant-markdown-root]") : null;
        return el ? [{ role, elements: [el] }] : [];
      });
    }
    const roleNodes = Array.from(main.querySelectorAll("[data-message-author-role]"));
    const nodes = roleNodes.length ? roleNodes : Array.from(main.querySelectorAll("article"));
    return nodes.map(el => ({ role: extractRole(el), elements: [el] }));
  }

  function convertMessage(role, elements) {
    const combine = (renderer, separator) => elements.map(renderer).filter(Boolean).join(separator);
    const text = combine(toPlainText, "\n\n");
    const md = combine(toMarkdown, "\n\n");
    const html = combine(toSafeHtml, "");
    const blocks = role === "user"
      ? text.split("\n").map(line => ({ type: "paragraph", runs: [{ text: line }] }))
      : elements.flatMap(el => renderContent(el, "blocks"));
    if (!text && !md && !html) return null;
    return { role, md, text, html, blocks, preview: text.replace(/\s+/g, " ").slice(0, 180) };
  }

  function convertMessages(nodes) {
    return nodes.filter(message => message.role === "user" || message.role === "assistant")
      .map(message => convertMessage(message.role, message.elements)).filter(Boolean);
  }

  function buildMessages() {
    return convertMessages(detectMessageNodes());
  }

  function findScrollContainer(first) {
    let ancestor = first.parentElement;
    let preferred = null;
    let scrollable = null;
    while (ancestor) {
      const hasOverflow = ancestor.scrollHeight > ancestor.clientHeight;
      if (hasOverflow && !preferred && ancestor.matches(".thread-scroll-container, [data-thread-reading]")) {
        preferred = ancestor;
      }
      if (hasOverflow && !scrollable && /(auto|scroll)/.test(getComputedStyle(ancestor).overflowY)) {
        scrollable = ancestor;
      }
      ancestor = ancestor.parentElement;
    }
    return preferred || scrollable || document.scrollingElement;
  }

  async function scanMessages(progress) {
    const selectors = "[data-turn-key], ol[data-conversation-transcript] > li[data-message-role], " +
      "[data-message-author-role]";
    if (!document.querySelector(selectors)) {
      progress("Waiting for the chat to load…");
      const deadline = Date.now() + 10000;
      while (!document.querySelector(selectors) && Date.now() < deadline) {
        await new Promise(resolve => setTimeout(resolve, Math.min(300, deadline - Date.now())));
      }
    }
    const first = document.querySelector("[data-turn-key]");
    if (!first) {
      const transcript = document.querySelector("ol[data-conversation-transcript]");
      if (transcript?.querySelector("li[data-message-role]")) {
        const start = Date.now();
        let lastLength = -1;
        let stableSince = start;
        while (Date.now() - start < 10000) {
          const answers = Array.from(transcript.querySelectorAll('li[data-message-role="assistant"]'));
          const texts = answers.map(answer =>
            answer.querySelector("[data-assistant-markdown-root]")?.textContent.trim() || "");
          const length = texts.reduce((sum, text) => sum + text.length, 0);
          const ready = texts.filter(Boolean).length;
          progress(ready, answers.length);
          if (length !== lastLength) { lastLength = length; stableSince = Date.now(); }
          if (ready === answers.length || (length > 0 && Date.now() - stableSince >= 1500)) break;
          await new Promise(resolve => setTimeout(resolve, 200));
        }
      }
      return buildMessages();
    }
    const container = findScrollContainer(first);
    const seen = new Map();
    const order = [];
    let reported = -1;
    const collect = () => {
      const turns = Array.from(document.querySelectorAll("[data-turn-key]"));
      const keys = turns.map(turn => turn.getAttribute("data-turn-key"));
      keys.forEach((key, index) => {
        if (order.includes(key)) return;
        const preceding = keys.slice(0, index).reverse().find(candidate => order.includes(candidate));
        const following = keys.slice(index + 1).find(candidate => order.includes(candidate));
        if (preceding !== undefined) order.splice(order.indexOf(preceding) + 1, 0, key);
        else if (following !== undefined) order.splice(order.indexOf(following), 0, key);
        else order.push(key);
      });
      turns.forEach(turn => {
        const key = turn.getAttribute("data-turn-key");
        const previous = seen.get(key);
        if (previous?.complete) return;
        const raw = extractTurn(turn);
        const messages = convertMessages(raw);
        const complete = messages.length === raw.length;
        if (messages.length && (!previous || messages.length > previous.messages.length || complete)) {
          seen.set(key, { messages, complete });
        }
      });
      if (seen.size !== reported) {
        reported = seen.size;
        progress(seen.size);
      }
    };
    if (!container || !container.clientHeight || container.scrollHeight <= container.clientHeight) {
      collect();
      return order.flatMap(key => seen.get(key)?.messages || []);
    }
    const original = container.scrollTop;
    const containerTop = container.getBoundingClientRect().top;
    const anchorElement = Array.from(document.querySelectorAll("[data-turn-key]"))
      .find(turn => turn.getBoundingClientRect().bottom > containerTop);
    const anchor = anchorElement ? {
      key: anchorElement.getAttribute("data-turn-key"),
      offset: anchorElement.getBoundingClientRect().top - containerTop
    } : null;
    const deadline = Date.now() + 120000;
    const signature = () => Array.from(document.querySelectorAll("[data-turn-key]")).map(turn => {
      const key = turn.getAttribute("data-turn-key");
      const counts = Array.from(turn.querySelectorAll("[data-dil-response]"))
        .map(response => response.childElementCount);
      const user = turn.querySelector("[data-user-message-bubble]");
      return [key, counts, user?.textContent.length || 0];
    }).map(part => JSON.stringify(part)).join("|");
    const waitForSettling = async (maxWait = 2000, limit = deadline) => {
      const start = Date.now();
      let stableSince = start;
      let last = signature();
      collect();
      while (Date.now() - stableSince < 250 && Date.now() - start < maxWait && Date.now() < limit) {
        await new Promise(resolve => setTimeout(resolve, 80));
        collect();
        const current = signature();
        if (current !== last) {
          last = current;
          stableSince = Date.now();
        }
      }
    };
    try {
      for (let round = 0; round < 10 && Date.now() < deadline; round++) {
        const firstKey = document.querySelector("[data-turn-key]")?.getAttribute("data-turn-key");
        const height = container.scrollHeight;
        container.scrollTop = 0;
        await waitForSettling();
        const currentKey = document.querySelector("[data-turn-key]")?.getAttribute("data-turn-key");
        if (container.scrollTop <= 1 && firstKey === currentKey && height === container.scrollHeight) break;
      }
      order.splice(0, order.length, ...new Set(Array.from(document.querySelectorAll("[data-turn-key]"))
        .map(turn => turn.getAttribute("data-turn-key"))));
      let steps = 0;
      while (steps++ < 400 && Date.now() < deadline) {
        const bottom = Math.max(0, container.scrollHeight - container.clientHeight);
        if (container.scrollTop >= bottom) break;
        const previous = container.scrollTop;
        container.scrollTop = Math.min(bottom, previous + Math.max(1, container.clientHeight * 0.8));
        await waitForSettling();
        if (container.scrollTop <= previous) break;
      }
    } finally {
      try {
        collect();
        for (const key of seen.keys()) if (!order.includes(key)) order.push(key);
      } finally {
        container.scrollTop = original;
        await new Promise(resolve => setTimeout(resolve, 150));
        if (anchor) {
          const mounted = () => Array.from(document.querySelectorAll("[data-turn-key]"));
          const findAnchor = () => mounted().find(el => el.getAttribute("data-turn-key") === anchor.key);
          const restoreDeadline = Date.now() + 15000;
          for (let step = 0; step < 60 && !findAnchor() && Date.now() < restoreDeadline; step++) {
            const target = order.indexOf(anchor.key);
            const indices = mounted().map(el => order.indexOf(el.getAttribute("data-turn-key")))
              .filter(index => index >= 0);
            if (target < 0 || !indices.length) break;
            const firstIndex = Math.min(...indices);
            const lastIndex = Math.max(...indices);
            const direction = target < firstIndex ? -1 : target > lastIndex ? 1 :
              target - firstIndex < lastIndex - target ? -1 : 1;
            const previous = container.scrollTop;
            container.scrollTop += direction * 0.8 * container.clientHeight;
            await waitForSettling(1000, restoreDeadline);
            if (container.scrollTop === previous) break;
          }
          for (let attempt = 0; attempt < 3; attempt++) {
            const turn = findAnchor();
            if (!turn) { container.scrollTop = original; break; }
            const difference = turn.getBoundingClientRect().top - container.getBoundingClientRect().top - anchor.offset;
            if (Math.abs(difference) <= 4) break;
            container.scrollTop += difference;
            await new Promise(resolve => setTimeout(resolve, 150));
          }
        }
        await new Promise(resolve => setTimeout(resolve, 300));
        collect();
      }
    }
    for (const key of seen.keys()) if (!order.includes(key)) order.push(key);
    return order.flatMap(key => seen.get(key)?.messages || []);
  }

  function buildPairs(msgs) {
    const pairs = [];
    const empty = { blocks: [], md: "", html: "", text: "", preview: "" };
    for (let i = 0; i < msgs.length; i++) {
      let user = empty;
      let robot = msgs[i];
      if (robot.role === "user") {
        user = robot;
        let next = i + 1;
        while (next < msgs.length && msgs[next].role !== "assistant") next++;
        if (next >= msgs.length) break;
        robot = msgs[next];
        i = next;
      }
      pairs.push({
        userBlocks: user.blocks, robotBlocks: robot.blocks,
        userMd: user.md, robotMd: robot.md, userHtml: user.html, robotHtml: robot.html,
        userText: user.text, robotText: robot.text, userPreview: user.preview, robotPreview: robot.preview
      });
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

  function exchangeTitle(text) {
    const first = (text || "").split("\n")[0].replace(/\s+/g, " ").trim();
    return first.length > 70 ? first.slice(0, 70) + "…" : first || "(question not shown)";
  }

  function exportMeta(data, showDate = true) {
    const date = new Date();
    const pad = n => String(n).padStart(2, "0");
    const stamp = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
      `${pad(date.getHours())}:${pad(date.getMinutes())}`;
    const count = data.selected.length;
    const noun = data.kind === "pairs" ? "exchange" : "message";
    return ["Exported from ChatGPT", showDate ? stamp : "", `${count} ${noun}${count === 1 ? "" : "s"}`]
      .filter(Boolean).join(" · ");
  }

  function exportMarkdown(title, data) {
    const out = [`# ${title}`, "", `*${exportMeta(data)}*`, "", "---", ""];
    data.selected.forEach((item, index) => {
      const number = index + 1;
      const heading = data.kind === "pairs" ? exchangeTitle(item.userText)
        : data.role === "user" ? exchangeTitle(item.text) : "";
      out.push(data.kind === "items" && data.role === "robot" ? `## Answer ${number}` : `## ${number}. ${heading}`);
      out.push("");
      if (data.kind === "pairs") {
        if (item.userText) out.push("**You**", "", item.userMd, "");
        out.push("**ChatGPT**", "", item.robotMd);
      } else {
        out.push(data.role === "user" ? "**You**" : "**ChatGPT**", "", item.md);
      }
      out.push("", "---", "");
    });
    return out.join("\n");
  }

  function exportText(title, data) {
    const out = [title, exportMeta(data), "═".repeat(60), ""];
    data.selected.forEach((item, index) => {
      const number = index + 1;
      if (data.kind === "pairs") {
        if (item.userText) out.push(`[${number}] You`, item.userText, "");
        out.push(`[${number}] ChatGPT`, item.robotText);
      } else {
        out.push(`[${number}] ${data.role === "user" ? "You" : "ChatGPT"}`, item.text);
      }
      out.push("", "─".repeat(60), "");
    });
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

  function exportImagePNG(title, data, opts) {
    const dark = !!opts.darkMode;
    const scale = Math.max(0.5, Math.min(2, Number(opts.fontScale || 100) / 100));
    const width = 1200, padding = 40, maxHeight = 16000;
    const measure = document.createElement("canvas").getContext("2d");
    const groups = [];
    const palette = {
      text: dark ? "#ececec" : "#1f1f1f", muted: dark ? "#aaa" : "#777",
      bubble: dark ? "#2a2a2a" : "#f3f3f3", code: dark ? "#0d0d0d" : "#f6f8fa",
      codeHeader: dark ? "#252525" : "#e9ecef",
      border: dark ? "#555" : "#ccc", background: dark ? "#171717" : "#fff"
    };
    const font = (size, bold = false, italic = false, mono = false) =>
      `${italic ? "italic " : ""}${bold ? "bold " : ""}${size * scale}px ${mono ? "monospace" : "system-ui"}`;
    function textWidth(text, typeface) {
      measure.font = typeface;
      return measure.measureText(text).width;
    }
    function wrapText(text, typeface, available) {
      const result = [];
      for (const original of String(text).split("\n")) {
        if (!original) { result.push(""); continue; }
        let line = "";
        for (const token of original.match(/\s+|\S+/g) || []) {
          if (line && textWidth(line + token, typeface) > available) {
            result.push(line.replace(/\s+$/, ""));
            line = token.trimStart();
          } else line += token;
          while (textWidth(line, typeface) > available && line.length > 1) {
            let end = line.length - 1;
            while (end > 1 && textWidth(line.slice(0, end), typeface) > available) end--;
            result.push(line.slice(0, end));
            line = line.slice(end);
          }
        }
        result.push(line);
      }
      return result;
    }
    function addGroup(height, draw) { groups.push({ height, draw }); }
    function textGroup(text, x, size, color, bold = false, mono = false, available = width - padding * 2) {
      const typeface = font(size, bold, false, mono);
      const lines = wrapText(text, typeface, available);
      const lineHeight = size * scale * 1.5;
      addGroup(lines.length * lineHeight + 5, (ctx, y) => {
        ctx.fillStyle = color; ctx.font = typeface;
        lines.forEach((line, i) => ctx.fillText(line, x, y + i * lineHeight));
      });
    }
    function runText(runs) { return (runs || []).map(run => run.text).join(""); }
    function layoutRuns(runs, size, available, bold = false) {
      const tokens = (runs || []).flatMap(run =>
        (run.text.match(/\n|[^\S\n]+|[^\s]+/g) || []).map(text => ({ ...run, text })));
      const lines = [[]];
      let used = 0;
      for (const token of tokens) {
        if (token.text === "\n") { lines.push([]); used = 0; continue; }
        const face = font(size, bold || token.bold, token.italic, token.code);
        let remaining = token.text;
        while (remaining) {
          let length = remaining.length;
          if (used && textWidth(remaining, face) + used > available) {
            lines.push([]); used = 0;
          }
          while (length > 1 && textWidth(remaining.slice(0, length), face) > available) length--;
          const text = remaining.slice(0, length);
          const width = textWidth(text, face);
          const line = lines[lines.length - 1];
          const last = line[line.length - 1];
          if (last && last.face === face && !!last.code === !!token.code) {
            last.text += text;
            last.width += width;
          } else {
            line.push({ ...token, text, face, width });
          }
          used += width;
          remaining = remaining.slice(length);
          if (remaining) { lines.push([]); used = 0; }
        }
      }
      return lines;
    }
    function drawRuns(ctx, lines, x, y, lineHeight) {
      lines.forEach((line, i) => {
        let left = x;
        line.forEach(run => {
          if (run.code) {
            ctx.fillStyle = palette.bubble;
            ctx.fillRect(left, y + i * lineHeight, run.width, lineHeight);
          }
          ctx.fillStyle = palette.text; ctx.font = run.face;
          ctx.fillText(run.text, left, y + i * lineHeight);
          left += run.width;
        });
      });
    }
    function paragraph(block, x, available) {
      const lineHeight = 24 * scale;
      const lines = layoutRuns(block.runs, 16, available);
      addGroup(lines.length * lineHeight + 8, (ctx, y) => drawRuns(ctx, lines, x, y, lineHeight));
    }
    function drawBlocks(blocks, x = padding, available = width - padding * 2) {
      blocks.forEach(block => {
        if (block.type === "paragraph" || block.type === "caption") {
          paragraph(block, x, available);
        } else if (block.type === "heading") {
          textGroup(runText(block.runs), x, 20, palette.text, true, false, available);
        } else if (block.type === "list") {
          block.items.forEach(item => {
            const marker = item.ordered ? `${item.index + 1}. ` : "• ";
            paragraph({ runs: [{ text: marker }, ...item.runs] }, x + item.indent * 24 * scale, available);
          });
        } else if (block.type === "code") {
          const face = font(13, false, false, true), lineHeight = 19 * scale;
          const lines = block.lines.flatMap(line => wrapText(line, face, available - 24));
          const height = (lines.length + (block.lang ? 1 : 0)) * lineHeight + 20;
          addGroup(height, (ctx, y) => {
            ctx.fillStyle = palette.code; rounded(ctx, x, y, available, height - 5, 8, true);
            let top = y + 10;
            if (block.lang) {
              ctx.fillStyle = palette.codeHeader;
              rounded(ctx, x, y, available, lineHeight + 10, 8, true);
              ctx.fillRect(x, y + 8, available, lineHeight + 2);
              ctx.font = face; ctx.fillStyle = palette.text;
              ctx.fillText(block.lang, x + 12, top);
              top += lineHeight;
            }
            ctx.font = face; ctx.fillStyle = palette.text;
            lines.forEach((line, i) => ctx.fillText(line, x + 12, top + i * lineHeight));
          });
          addGroup(14 * scale, () => {});
        } else if (block.type === "table") {
          drawTable(block, x, available);
          addGroup(14 * scale, () => {});
        } else if (block.type === "divider") {
          addGroup(20, (ctx, y) => { ctx.fillStyle = palette.border; ctx.fillRect(x, y + 8, available, 1); });
        } else if (block.type === "card" || block.type === "quote") {
          const start = groups.length;
          drawBlocks(block.blocks, x + 16, available - 32);
          const inner = groups.splice(start);
          const height = inner.reduce((sum, group) => sum + group.height, 0) + 24;
          if (!inner.length) return;
          addGroup(height, (ctx, y) => {
            ctx.strokeStyle = palette.border; rounded(ctx, x, y, available, height - 5, 12, false);
            let top = y + 12;
            inner.forEach(group => { group.draw(ctx, top); top += group.height; });
          });
          addGroup(14 * scale, () => {});
        }
      });
    }
    function drawTable(block, x, available) {
      const columns = Math.max(0, ...block.rows.map(row => row.length));
      if (!columns) return;
      const face = font(13);
      const widths = Array.from({ length: columns }, (_, col) => {
        const natural = Math.max(60, ...block.rows.map(row => textWidth(runText(row[col] || []), face) + 20));
        return natural;
      });
      const total = widths.reduce((sum, value) => sum + value, 0);
      if (total > available) widths.forEach((value, i) => { widths[i] = value * available / total; });
      block.rows.forEach((row, index) => {
        const cells = widths.map((w, i) => layoutRuns(row[i] || [], 13, w - 12, !index));
        const lineHeight = 19 * scale;
        const height = Math.max(...cells.map(cell => cell.length)) * lineHeight + 12;
        addGroup(height, (ctx, y) => {
          let left = x;
          cells.forEach((lines, col) => {
            if (!index) { ctx.fillStyle = palette.bubble; ctx.fillRect(left, y, widths[col], height); }
            ctx.strokeStyle = palette.border; ctx.strokeRect(left, y, widths[col], height);
            drawRuns(ctx, lines, left + 6, y + 6, lineHeight);
            left += widths[col];
          });
        });
      });
    }
    function rounded(ctx, x, y, w, h, radius, fill) {
      ctx.beginPath();
      if (typeof ctx.roundRect === "function") ctx.roundRect(x, y, w, h, radius);
      else {
        ctx.moveTo(x + radius, y); ctx.lineTo(x + w - radius, y); ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
        ctx.lineTo(x + w, y + h - radius); ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
        ctx.lineTo(x + radius, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
        ctx.lineTo(x, y + radius); ctx.quadraticCurveTo(x, y, x + radius, y); ctx.closePath();
      }
      if (fill) ctx.fill(); else ctx.stroke();
    }
    function questionBubble(blocks) {
      const start = groups.length;
      const bubbleWidth = (width - padding * 2) * 0.8;
      const x = width - padding - bubbleWidth;
      drawBlocks(blocks, x + 16, bubbleWidth - 32);
      const inside = groups.splice(start);
      const height = inside.reduce((sum, group) => sum + group.height, 0) + 24;
      addGroup(height, (ctx, y) => {
        ctx.fillStyle = palette.bubble; rounded(ctx, x, y, bubbleWidth, height - 5, 18, true);
        let top = y + 12;
        inside.forEach(group => { group.draw(ctx, top); top += group.height; });
      });
    }
    if (opts.includeTitle) textGroup(title, padding, 28, palette.text, true);
    if (opts.includeMeta) {
      textGroup(exportMeta(data), padding, 13, palette.muted);
      addGroup(18 * scale, () => {});
    }
    data.selected.forEach(item => {
      const question = data.kind === "pairs" ? (item.userText ? item.userBlocks : null)
        : data.role === "user" ? item.blocks : null;
      const answer = data.kind === "pairs" ? item.robotBlocks : data.role === "robot" ? item.blocks : null;
      if (question) { textGroup("You", padding, 13, palette.muted, true); questionBubble(question); }
      if (answer) { textGroup("ChatGPT", padding, 13, palette.muted, true); drawBlocks(answer); }
      drawBlocks([{ type: "divider" }]);
    });
    const chunks = [];
    groups.forEach(group => {
      const limit = maxHeight - padding * 2;
      if (group.height <= limit) { chunks.push(group); return; }
      for (let offset = 0; offset < group.height; offset += limit) {
        const partHeight = Math.min(limit, group.height - offset);
        chunks.push({ height: partHeight, draw: (ctx, y) => {
          ctx.save(); ctx.beginPath(); ctx.rect(0, y, width, partHeight); ctx.clip();
          group.draw(ctx, y - offset); ctx.restore();
        } });
      }
    });
    const pages = [[]];
    let height = padding * 2;
    chunks.forEach(group => {
      if (height + group.height > maxHeight && pages[pages.length - 1].length) {
        pages.push([]); height = padding * 2;
      }
      pages[pages.length - 1].push(group);
      height += group.height;
    });
    return pages.map(page => {
      const pageHeight = Math.max(200, padding * 2 + page.reduce((sum, group) => sum + group.height, 0));
      const canvas = document.createElement("canvas");
      canvas.width = width * 2; canvas.height = pageHeight * 2;
      const ctx = canvas.getContext("2d");
      ctx.scale(2, 2); ctx.fillStyle = palette.background; ctx.fillRect(0, 0, width, pageHeight);
      ctx.textBaseline = "top";
      let y = padding;
      page.forEach(group => { group.draw(ctx, y); y += group.height; });
      return canvas.toDataURL("image/png");
    });
  }

  function exportPrintableHTML(title, data, opts) {
    const dark = !!opts.darkMode;
    const margin = { Narrow: "8mm", Normal: "12mm", Wide: "18mm" }[opts.pageMargin] || "12mm";
    const scale = Number(opts.fontScale || 100) / 100;
    const sections = data.selected.map((item, i) => {
      const question = data.kind === "pairs" ? item.userHtml : data.role === "user" ? item.html : "";
      const answer = data.kind === "pairs" ? item.robotHtml : data.role === "robot" ? item.html : "";
      const label = data.kind === "pairs" ? exchangeTitle(item.userText)
        : data.role === "user" ? exchangeTitle(item.text) : `Answer ${i + 1}`;
      const user = question ? `<div class="who">You</div><div class="bubble">${question}</div>` : "";
      const robot = answer ? `<div class="who">ChatGPT</div><div class="answer">${answer}</div>` : "";
      return { label, html: `<section class="turn" id="turn-${i + 1}">` +
        `<div class="turn-no">${i + 1}</div>${user}${robot}</section>` };
    });
    const toc = opts.tableOfContents ? `<nav class="toc"><h2>Contents</h2><ol>` +
      sections.map((s, i) => `<li><a href="#turn-${i + 1}">${escapeHtml(s.label)}</a></li>`).join("") +
      `</ol></nav>` : "";
    const fields = [opts.userName ? "Name: __________" : "", opts.userEmail ? "Email: __________" : ""]
      .filter(Boolean).join(" · ");
    const meta = escapeHtml(exportMeta(data, opts.dateTimeMode === "Shown") + (fields ? " · " + fields : ""));
    const pageNumber = opts.removePageNumber ? "" : `
      @media print { body { counter-reset: page; }
        .page-number:before { content: "Page " counter(page); }
        .page-number { position: fixed; bottom: 6mm; right: ${margin}; font-size: 10px; opacity: .65; } }`;
    return `<!doctype html>
<html><head><meta charset="utf-8"><title>${escapeHtml(opts.contentTitle || title)}</title>
<style>
  @page { size: ${opts.pageFormat || "A4"}; margin: ${margin}; }
  body { max-width: 780px; margin: 24px auto; font-family: system-ui, sans-serif;
    font-size: ${15 * scale}px; line-height: 1.6; color: ${dark ? "#ececec" : "#1f1f1f"};
    background: ${dark ? "#171717" : "#fff"}; }
  @media print { body { max-width: none; margin: 0; } }
  a { color: ${dark ? "#8ab4ff" : "#0b57d0"}; }
  .title { font-size: ${26 * scale}px; font-weight: 700; }
  .meta, .turn-no { font-size: 12px; opacity: .7; }
  .turn { border-bottom: 1px solid ${dark ? "#444" : "#ddd"}; padding: 18px 0; }
  .who { font-weight: 700; margin: 10px 0 4px; }
  .bubble { margin-left: auto; max-width: 85%; background: ${dark ? "#2a2a2a" : "#f3f3f3"};
    border-radius: 18px; padding: 10px 16px; }
  .bubble p:first-child, .answer p:first-child { margin-top: 0; }
  .bubble p:last-child, .answer p:last-child { margin-bottom: 0; }
  table { border-collapse: collapse; width: 100%; margin: 12px 0; font-size: 13px; }
  th, td { border: 1px solid ${dark ? "#555" : "#ccc"}; padding: 6px; text-align: left; }
  th { background: ${dark ? "#333" : "#eee"}; }
  tbody tr:nth-child(even) { background: ${dark ? "#222" : "#f8f8f8"}; }
  pre { border-radius: 8px; background: ${dark ? "#0d0d0d" : "#f6f8fa"};
    padding: 12px; overflow-x: auto; white-space: pre-wrap; font: 12.5px monospace; }
  .code-lang { font: 0.8em monospace; opacity: .8; margin-top: 8px; padding: 6px 12px;
    background: ${dark ? "#252525" : "#e9ecef"}; border-radius: 8px 8px 0 0; }
  .code-lang + pre { margin-top: 0; border-radius: 0 0 8px 8px; }
  code { font-family: monospace; background: ${dark ? "#333" : "#eee"}; }
  pre code { background: transparent; }
  .card { border: 1px solid ${dark ? "#666" : "#ccc"}; border-radius: 12px; padding: 12px 14px; margin: 10px 0; }
  .card .card { border-color: ${dark ? "#444" : "#e5e5e5"}; }
  .caption { display: block; font-size: 12px; opacity: .7; }
  .row { margin: 8px 0; }
  blockquote { border-left: 3px solid #aaa; padding-left: 12px; margin-left: 0; }
  hr { border: 0; border-top: 1px solid ${dark ? "#444" : "#ddd"}; }
  img { max-width: 100%; }
  pre, table, .card, .bubble, img { break-inside: avoid; page-break-inside: avoid; }
  ${pageNumber}
</style></head><body>
<div class="title">${escapeHtml(opts.contentTitle || title)}</div><div class="meta">${meta}</div><hr>
${toc}${sections.map(section => section.html).join("")}
${opts.removePageNumber ? "" : '<div class="page-number"></div>'}
<script>setTimeout(() => { try { window.print(); } catch(e) {} }, 300);</script>
</body></html>`;
  }

  // ------------------------ UI ------------------------
  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      #${PANEL_ID} { --surface:#fff; --ink:#202123; --muted:#687078; --edge:#e4e5e7; --soft:#f5f5f5;
        position:fixed; right:16px; bottom:16px; width:380px; max-width:calc(100vw - 32px); max-height:85vh;
        display:flex; flex-direction:column; overflow:hidden; z-index:2147483647; background:var(--surface);
        color:var(--ink); border:1px solid var(--edge); border-radius:16px; box-shadow:0 12px 36px #0003;
        font:13px system-ui,sans-serif; }
      @media (prefers-color-scheme:dark) { #${PANEL_ID} { --surface:#242424; --ink:#ececec;
        --muted:#aaa; --edge:#444; --soft:#333; } }
      html.dark #${PANEL_ID}, html[data-theme="dark"] #${PANEL_ID} { --surface:#242424; --ink:#ececec;
        --muted:#aaa; --edge:#444; --soft:#333; }
      #${PANEL_ID} * { box-sizing:border-box; }
      #${PANEL_ID} button, #${PANEL_ID} select, #${PANEL_ID} input { font:inherit; color:inherit; }
      #${PANEL_ID} button { cursor:pointer; }
      #${PANEL_ID} :focus-visible { outline:2px solid #10a37f; outline-offset:2px; }
      #${PANEL_ID} .hdr { display:flex; justify-content:space-between; align-items:center; padding:16px; }
      #${PANEL_ID} .hdr > div { min-width:0; }
      #${PANEL_ID} .title { font-size:16px; font-weight:700; }
      #${PANEL_ID} .sub { color:var(--muted); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      #${PANEL_ID} .x { border:0; background:none; font-size:22px; }
      #${PANEL_ID} .scroll { overflow:auto; }
      #${PANEL_ID} .toolbar, #${PANEL_ID} .body, #${PANEL_ID} .options, #${PANEL_ID} .btnbar {
        padding:8px 16px; }
      #${PANEL_ID} .label { color:var(--muted); font-size:12px; margin:4px 0; }
      #${PANEL_ID} .chips { display:grid; grid-template-columns:repeat(3,1fr); gap:6px; }
      #${PANEL_ID} .segments { display:grid; grid-template-columns:repeat(3,1fr); gap:4px; }
      #${PANEL_ID} .chip { border:1px solid var(--edge); border-radius:8px; padding:8px 4px; background:var(--soft); }
      #${PANEL_ID} .chip[aria-pressed="true"] { color:#10a37f; border-color:#10a37f; font-weight:700; }
      #${PANEL_ID} .source-select { position:absolute; width:1px; height:1px; opacity:0; }
      #${PANEL_ID} .btnbar { display:flex; align-items:center; gap:10px; border-top:1px solid var(--edge); }
      #${PANEL_ID} .text-btn { border:0; padding:3px 0; color:#10a37f; background:none; }
      #${PANEL_ID} .pill { margin-left:auto; color:var(--muted); }
      #${PANEL_ID} .item { padding:10px 0; border-bottom:1px solid var(--edge); }
      #${PANEL_ID} .item label { display:flex; gap:10px; align-items:flex-start; cursor:pointer; }
      #${PANEL_ID} .item label > div { min-width:0; flex:1; }
      #${PANEL_ID} .t, #${PANEL_ID} .meta { font-size:12px; font-weight:700; margin-top:3px; }
      #${PANEL_ID} .preview { color:var(--muted); display:-webkit-box; -webkit-line-clamp:2;
        -webkit-box-orient:vertical; overflow:hidden; white-space:pre-wrap; }
      #${PANEL_ID} details { border-top:1px solid var(--edge); padding:12px 16px; }
      #${PANEL_ID} summary { cursor:pointer; font-weight:600; }
      #${PANEL_ID} input[type="text"], #${PANEL_ID} input[type="number"], #${PANEL_ID} select:not(.source-select) {
        width:100%; padding:7px; border:1px solid var(--edge); border-radius:8px; background:var(--surface); }
      #${PANEL_ID} .optgrid { display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-top:8px; }
      #${PANEL_ID} .optrow { display:flex; gap:8px; align-items:center; }
      #${PANEL_ID} .hint { color:var(--muted); font-size:11px; }
      #${PANEL_ID} .footer { border-top:1px solid var(--edge); padding:12px 16px; }
      #${PANEL_ID} .primary { width:100%; border:0; border-radius:9px; padding:11px;
        color:#fff; background:#10a37f; font-weight:700; }
      #${PANEL_ID} .primary:disabled { opacity:.5; cursor:wait; }
      #${PANEL_ID} .status { min-height:16px; font-size:12px; color:#10a37f; }
      #${PANEL_ID} .status.error { color:#d74444; }
      #${PANEL_ID} .progress { height:3px; background:#10a37f; animation:ge-pulse 1s infinite alternate; }
      @keyframes ge-pulse { from { opacity:.3; } to { opacity:1; } }
    `;
    document.documentElement.appendChild(style);
  }

  function createPanel() {
    ensureStyle();

    let msgs = [];
    let pairs = [];
    let scanning = false;

    const panel = document.createElement("div");
    panel.id = PANEL_ID;

    panel.innerHTML = `
      <div class="hdr">
        <div><div class="title">Export chat</div><div class="sub" id="ge-sub"></div></div>
        <button class="x" title="Close" aria-label="Close export panel">×</button>
      </div>
      <div class="scroll">
        <div class="toolbar">
          <div class="label">Export format</div>
          <select id="ge-format" class="source-select" aria-label="Export format">
            <option value="markdown">Markdown</option><option value="text">Text</option>
            <option value="json">JSON</option><option value="csv">CSV</option>
            <option value="image">Image</option><option value="pdf">PDF</option>
          </select>
          <div class="chips" role="group" aria-label="Export format">
            <button class="chip" data-format="markdown" aria-label="Markdown format"
              aria-pressed="true">Markdown</button>
            <button class="chip" data-format="text" aria-label="Text format" aria-pressed="false">Text</button>
            <button class="chip" data-format="json" aria-label="JSON format" aria-pressed="false">JSON</button>
            <button class="chip" data-format="csv" aria-label="CSV format" aria-pressed="false">CSV</button>
            <button class="chip" data-format="image" aria-label="Image format" aria-pressed="false">Image</button>
            <button class="chip" data-format="pdf" aria-label="PDF format" aria-pressed="false">PDF</button>
          </div>
          <div class="label">Content</div>
          <select id="ge-scope" class="source-select" aria-label="Content scope">
            <option value="all">All</option><option value="questions">Questions</option>
            <option value="answers">Answers</option><option value="none">None</option>
          </select>
          <div class="segments" role="group" aria-label="Content scope">
            <button class="chip" data-scope="all" aria-label="All content" aria-pressed="true">All</button>
            <button class="chip" data-scope="questions" aria-label="Questions content"
              aria-pressed="false">Questions</button>
            <button class="chip" data-scope="answers" aria-label="Answers content" aria-pressed="false">Answers</button>
          </div>
        </div>
        <details><summary>Options</summary>
          <div class="field"><div class="label">File name</div>
            <input id="ge-filename" type="text" placeholder="Leave empty for auto" /></div>
          <div class="field"><div class="label">Content title</div>
            <input id="ge-title" type="text" placeholder="Leave empty to use page title" /></div>
          <div class="options" id="ge-options" style="display:none;"></div>
        </details>
        <div class="btnbar">
          <button class="text-btn" data-act="refresh" aria-label="Refresh conversation">Refresh</button>
          <button class="text-btn" data-act="all" aria-label="Select all">Select all</button>
          <button class="text-btn" data-act="none" aria-label="Select none">Select none</button>
          <span class="pill" id="ge-count">0 of 0 selected</span>
        </div>
        <div class="progress" id="ge-progress" hidden></div>
        <div class="body" id="ge-list"></div>
      </div>
      <div class="footer">
        <div class="status" id="ge-status" role="status" aria-live="polite"></div>
        <button class="primary" data-act="export" aria-label="Export selected content">Export</button>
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
      if (!items.length) {
        listEl.textContent = scope === "none" ? "Nothing selected. Choose a content scope." :
          "No items found. Open a conversation and press Refresh.";
        updateCount();
        return;
      }
      items.forEach((item, index) => {
        const card = document.createElement("div");
        card.className = "item";
        const question = scope === "all" ? item.userPreview || "(question not shown)"
          : scope === "questions" ? item.preview : "";
        const answer = scope === "all" ? item.robotPreview : scope === "answers" ? item.preview : "";
        const user = question ? `<div class="t">${index + 1} · You</div>` +
          ` <div class="preview">${escapeHtml(question)}</div>` : "";
        const assistant = answer ? `<div class="meta">${index + 1} · ChatGPT</div>` +
          ` <div class="preview">${escapeHtml(answer)}</div>` : "";
        card.innerHTML = `<label><input type="checkbox" data-idx="${index}" checked ` +
          `aria-label="Select item ${index + 1}" /><div>${user}${assistant}</div></label>`;
        listEl.appendChild(card);
      });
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
      const total = currentItemsForScope(scopeEl.value).length;
      countEl.textContent = `${c} of ${total} selected`;
      const noun = scopeEl.value === "all" ? "exchange" : "message";
      const format = formatEl.options[formatEl.selectedIndex]?.textContent || "Markdown";
      panel.querySelector('[data-act="export"]').textContent =
        `Export ${c} ${noun}${c === 1 ? "" : "s"} as ${format}`;
    }

    function setAll(val) {
      panel.querySelectorAll('input[type="checkbox"][data-idx]').forEach(cb => cb.checked = val);
      updateCount();
    }

    let statusTimer;
    function showStatus(message, error = false) {
      const status = panel.querySelector("#ge-status");
      status.textContent = message;
      status.classList.toggle("error", error);
      clearTimeout(statusTimer);
      statusTimer = setTimeout(() => { status.textContent = ""; }, 3000);
    }

    async function sendDownload(message) {
      let timeout;
      try {
        const response = await Promise.race([
          api.runtime.sendMessage(message),
          new Promise((_, reject) => {
            timeout = setTimeout(() => reject(new Error(
              "Download did not start. Try again or check the browser's download settings."
            )), 20000);
          })
        ]);
        if (response && response.ok === false) throw new Error(response.error || "Download failed.");
      } finally {
        clearTimeout(timeout);
      }
    }

    async function doExport() {
      const st = getState();
      if (st.scope === "none") {
        showStatus("Choose a content scope first.", true);
        return;
      }
      const selectedIdxs = getSelectedIdxs();
      if (!selectedIdxs.length) {
        showStatus("No items selected.", true);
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
        await sendDownload({
          type: "DOWNLOAD_FILE", content: md, mime: "text/markdown;charset=utf-8", filename
        });
        return;
      }
      if (st.format === "text") {
        const txt = exportText(title, data);
        await sendDownload({
          type: "DOWNLOAD_FILE", content: txt, mime: "text/plain;charset=utf-8", filename
        });
        return;
      }
      if (st.format === "json") {
        const js = exportJSON(title, data);
        await sendDownload({
          type: "DOWNLOAD_FILE", content: js, mime: "application/json;charset=utf-8", filename
        });
        return;
      }
      if (st.format === "csv") {
        const csv = exportCSV(data);
        await sendDownload({
          type: "DOWNLOAD_FILE", content: csv, mime: "text/csv;charset=utf-8", filename
        });
        return;
      }
      if (st.format === "image") {
        const imgFont = panel.querySelector("#img-font")?.value || "100";
        const imgDark = !!panel.querySelector("#img-dark")?.checked;
        const imgTitle = !!panel.querySelector("#img-title")?.checked;
        const imgMeta = !!panel.querySelector("#img-meta")?.checked;
        const images = exportImagePNG(title, data, {
          fontScale: imgFont, darkMode: imgDark, includeTitle: imgTitle, includeMeta: imgMeta
        });
        for (let i = 0; i < images.length; i++) {
          const name = images.length === 1 ? filename : filename.replace(/(\.[^.]+)?$/, `-${i + 1}.png`);
          await sendDownload({ type: "DOWNLOAD_BASE64", data: images[i], filename: name });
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
          showStatus("Popup blocked. Downloading printable HTML instead.", true);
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

    async function refreshMessages() {
      if (scanning) return;
      scanning = true;
      panel.querySelector('[data-act="export"]').disabled = true;
      panel.querySelector('[data-act="refresh"]').disabled = true;
      panel.querySelector("#ge-progress").hidden = false;
      listEl.innerHTML = "";
      try {
        msgs = await scanMessages((count, total) => {
          countEl.textContent = typeof count === "string" ? count
            : total === undefined ? `Reading chat… ${count} turns` : `Reading chat… ${count} of ${total} answers`;
        });
        pairs = buildPairs(msgs);
        const label = `${pairs.length} ${pairs.length === 1 ? "exchange" : "exchanges"}`;
        panel.querySelector("#ge-sub").textContent = `${label} · ${getConversationTitle()}`;
      } finally {
        scanning = false;
        panel.querySelector("#ge-progress").hidden = true;
        panel.querySelector('[data-act="export"]').disabled = false;
        panel.querySelector('[data-act="refresh"]').disabled = false;
        renderList();
      }
    }

    // initial setup
    renderOptions(formatEl.value);
    refreshMessages();

    formatEl.addEventListener("change", () => {
      renderOptions(formatEl.value);
      syncChips();
      updateCount();
    });

    scopeEl.addEventListener("change", () => {
      syncChips();
      renderList();
    });

    listEl.addEventListener("change", (e) => {
      if (e.target && e.target.matches('input[type="checkbox"][data-idx]')) updateCount();
    });

    function syncChips() {
      panel.querySelectorAll("[data-format]").forEach(button => {
        button.setAttribute("aria-pressed", String(button.dataset.format === formatEl.value));
      });
      panel.querySelectorAll("[data-scope]").forEach(button => {
        button.setAttribute("aria-pressed", String(button.dataset.scope === scopeEl.value));
      });
    }

    panel.addEventListener("click", async (e) => {
      const btn = e.target.closest("button");
      if (!btn) return;
      if (btn.dataset.format || btn.dataset.scope) {
        const select = btn.dataset.format ? formatEl : scopeEl;
        select.value = btn.dataset.format || btn.dataset.scope;
        select.dispatchEvent(new Event("change"));
        return;
      }
      const act = btn.getAttribute("data-act");
      if (!act) return;

      if (act === "close") { panel.remove(); return; }
      if (act === "refresh") {
        await refreshMessages();
        return;
      }
      if (act === "all") { setAll(true); return; }
      if (act === "none") { setAll(false); return; }
      if (act === "export") {
        panel.querySelector("#ge-status").textContent = "";
        try {
          await doExport();
          if (!panel.querySelector("#ge-status").textContent) showStatus("Saved");
        } catch (error) { showStatus(error.message || "Export failed.", true); }
        return;
      }
    });

    panel.querySelector(".x").addEventListener("click", () => panel.remove());
    panel.addEventListener("keydown", event => {
      if (event.key === "Escape") panel.remove();
    });
    document.documentElement.appendChild(panel);
  }

  function togglePanel() {
    const existing = document.getElementById(PANEL_ID);
    if (existing) existing.remove();
    else createPanel();
  }

  api.runtime.onMessage.addListener((msg) => {
    if (msg?.type === "TOGGLE_PANEL") togglePanel();
  });

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") document.getElementById(PANEL_ID)?.remove();
    if (e.altKey && e.shiftKey && (e.key === "M" || e.key === "m")) togglePanel();
  });
})();
