# GPT Exporter (Firefox)

## Features
- Works on **chatgpt.com**
- Choose export format:
  - Markdown, Text, JSON, CSV, Image (PNG), PDF (Print)
- Choose content scope:
  - All (default), Questions (User), Answers (Robot), None
- Select exactly what you want via checkboxes
- Cleaner Markdown conversion: paragraphs, lists, bold/italic, links, inline code, fenced code blocks

## PDF export note
PDF export opens a printable HTML page and triggers the print dialog.
In the print dialog, choose **Save to PDF**.

## Install (temporary)
1) Firefox → about:debugging
2) This Firefox → Load Temporary Add-on…
3) Select `manifest.json` from this folder

Chrome / Edge: open `chrome://extensions`, enable Developer mode, select **Load unpacked**, and choose this folder.

## Use
- Open a conversation on chatgpt.com
- Click the extension icon (opens/closes the panel)
- Choose format + scope + selection
- Click **Export**

Shortcut: **Alt + Shift + M**

## Troubleshooting
- If items look wrong, press **Refresh** (ChatGPT UI/DOM may change).

## What’s new in 1.1.0

- Fixes downloads in recent Firefox versions (PNG and text exports).

- Shared links at `chatgpt.com/share/...` can be exported.
- Works in Chrome and Edge as well as Firefox 121 or newer.
- A refreshed panel and redesigned PDF, PNG, Markdown, and Text exports make conversations easier to read.
- Human-readable exports use You and ChatGPT; JSON keys and CSV role values remain unchanged.
- Long PNG exports split into multiple images.
- Works again on the current chatgpt.com layout.
- Keeps tables, code blocks with language, lists, cards, boxes, grids, citation chips, links, and KaTeX math in every format.
- PDF prints real tables and code instead of converted text.
- On opening and Refresh, the panel scrolls through the chat once to collect turns that ChatGPT unloads off-screen, then returns to your previous position.
- Run `npm install && npm test` for jsdom tests using synthetic fixtures in `tests/fixtures`.

## Development

Run `npm install && npm test`.

To see the panel and the exports in a real browser without loading the add-on, serve the repo root
(`python3 -m http.server 8765`) and open `http://localhost:8765/tests/preview.html`.
Exports appear in the left pane instead of being downloaded.
