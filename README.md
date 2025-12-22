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

## Use
- Open a conversation on chatgpt.com
- Click the extension icon (opens/closes the panel)
- Choose format + scope + selection
- Click **Export**

Shortcut: **Alt + Shift + M**

## Troubleshooting
- If items look wrong, press **Refresh** (ChatGPT UI/DOM may change).
