# Claude Token Tracker

A Chrome extension that estimates how many tokens you've used in a Claude.ai conversation, so you know when you're approaching the context limit and should start a fresh chat.

![progress bar: green → yellow → red as you approach the limit]

---

## What it does

- **Live token counter** — estimates your current token usage as you chat, updating with every new message
- **Progress bar** — turns yellow at 75% and red at 90% of the 200k token limit
- **File & image warnings** — if you've uploaded files or images, the widget warns you that the estimate is lower than the actual count (those tokens are computed server-side and can't be read by the extension)
- **Handoff export** — click "Export Handoff Summary" to get a formatted prompt you can paste into a new chat, carrying over the key context from your current conversation
- **Draggable** — drag the widget anywhere on the page so it doesn't get in the way

---

## Why this exists

Claude has a 200,000-token context window. As a conversation grows very long, the model's responses get worse — it starts forgetting earlier context, loses coherence, and makes more mistakes. This extension helps you notice before that happens, so you can export a summary and continue in a fresh chat.

Token estimates are **approximate** (~90% accurate for text-only chats). Accuracy drops if you've uploaded documents or images, because the extension can't read the content of those files — it only sees that they exist.

---

## Install

> No Chrome Web Store required. Load it directly in under a minute.

1. [Download this repo](https://github.com/KikoKerem/claude-token-tracker/archive/refs/heads/main.zip) and unzip it
2. Open Chrome and go to `chrome://extensions`
3. Turn on **Developer mode** (toggle in the top-right corner)
4. Click **Load unpacked**
5. Select the unzipped `claude-token-tracker` folder
6. Open any chat on [claude.ai](https://claude.ai) — the widget appears in the bottom-right corner

---

## Usage

| What you see | What it means |
|---|---|
| Green bar | You're well within the limit |
| Yellow bar + warning | At 75% — think about wrapping up soon |
| Red bar + warning | At 90% — export a handoff now |
| ⚠️ Files or images detected | Estimate is an undercount — treat the bar as a minimum |

### Exporting a handoff

1. Click **Export Handoff Summary** on the widget
2. Copy the generated prompt
3. Open a new chat (or new project chat) on Claude.ai
4. Paste the prompt — Claude will pick up the context and continue

---

## Known limitations

- **Uploaded documents** — the extension detects that a file was uploaded but cannot read its contents, so those tokens aren't counted. It shows a warning instead.
- **Images** — adds a fixed ~1,500 token estimate per image, which is a rough average. Actual cost varies by image size.
- **Thinking tokens** — if Claude is using extended thinking (internal reasoning), those tokens are not visible to the extension.
- **DOM changes** — the extension reads claude.ai's page structure. If Anthropic updates their UI significantly, the selectors may need updating.

---

## How token estimation works

Claude uses roughly 1 token per 4 characters of text. The extension reads all visible message content from the page and applies this ratio. It's not exact, but it's accurate enough to tell you whether you're at 40k tokens or 180k tokens — which is all you need to make a handoff decision.
