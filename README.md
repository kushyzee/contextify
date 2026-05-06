# Contextify: AI Page Summarizer

A Chrome Extension (Manifest V3) that extracts any webpage into structured insights using Google Gemini 2.5 Flash, powered by a secure proxy server.

---

## Table of Contents

- [Installation](#installation)
- [Proxy Server Setup](#proxy-server-setup)
- [Architecture](#architecture)
- [AI Integration](#ai-integration)
- [Security Decisions](#security-decisions)
- [Trade-offs](#trade-offs)
- [File Reference](#file-reference)

---

[link to contextify repo](https://github.com/kushyzee/contextify-proxy)

## Installation

This extension is not listed on the Chrome Web Store. Install it locally in developer mode.

### Step 1: Clone the repository

```bash
git clone https://github.com/kushyzee/contextify.git
cd contextify
```

### Step 2: Deploy the proxy server

The extension requires the proxy server to be running before it works. If for any reason the Gemini API isn't working, then you should set up a proxy server with your own Gemini API key. See [Proxy Server Setup](#proxy-server-setup) below; it takes about 5 minutes on Vercel's free tier.

### Step 3: Load the extension in Chrome

1. Open Chrome and navigate to `chrome://extensions`
2. Enable **Developer mode** using the toggle in the top-right corner
3. Click **Load unpacked**
4. Select the `contextify/` project folder
5. The Contextify icon will appear in your browser toolbar

### Step 4: Use it

1. Navigate to any article, blog post, or documentation page
2. Click the Contextify icon in the toolbar
3. Press **Summarize Page** or hit **Enter**
4. Your structured summary appears in seconds

---

## Proxy Server Setup

The proxy server is a separate Vercel project that holds the Gemini API key. The extension calls the proxy, and the proxy calls Gemini. The key never exists anywhere in the extension codebase.

### Step 1: Get a Gemini API key

Go to [Google AI Studio](https://aistudio.google.com/api-keys) and generate a free API key.

### Step 2: Deploy to Vercel

```bash
git clone https://github.com/kushyzee/contextify-proxy.git
cd contextify-proxy
```

Then either:

**Option A: Vercel CLI**

```bash
npm install -g vercel
vercel deploy
```

**Option B: Vercel Dashboard**

1. Go to [vercel.com](https://vercel.com) and sign in
2. Click **Add New Project**
3. Import your `contextify-proxy` GitHub repository
4. Scroll down to the bottom of the page and click **Environment Variables**
5. Add a new variable:
   - **Name:** `GEMINI_API_KEY`
   - **Value:** your key from Step 1
6. Click **Deploy** (no build settings needed)

### Step 3: Copy your deployment URL

Your proxy URL will look like:

```md
https://contextify-proxy.vercel.app/api/summarize
```

Paste this into `PROXY_URL` in `background/service-worker.js`

```javascript
const PROXY_URL = "https://contextify-proxy.vercel.app/api/summarize";
```

---

## Architecture

```md
contextify/ Chrome Extension
├── manifest.json MV3 config: permissions, service worker, popup
├── background/
│ └── service-worker.js Message hub: orchestrates extraction, proxy call, caching
├── content/
│ ├── content.js Injected into pages: extracts readable content from DOM
│ └── highlighter.js (Stage 7 bonus) In-page key sentence highlighting
├── popup/
│ ├── popup.html All 6 UI states in a single HTML file
│ ├── popup.js State machine, messaging, theme, clipboard
│ └── popup.css Design system: dark/light theme, animations
├── utils/
│ ├── storage.js chrome.storage.local cache helpers
│ └── sanitizer.js XSS sanitization for all AI output
└── icons/ Extension icons at 16px, 48px, 128px

contextify-proxy/ Vercel Proxy Server
├── api/
│ └── summarize.js Serverless function: holds API key, calls Gemini
├── package.json
└── vercel.json Function timeout and routing config
```

### Message Flow

```md
User clicks "Summarize Page"
│
[ popup.js ]
chrome.runtime.sendMessage({ action: 'summarize', tabId, url })
│
[ service-worker.js ] 1. Check chrome.storage.local cache for this URL
└─ Cache hit -> return cached data immediately (Cached state)
└─ Cache miss -> continue 2. Send { action: 'extractContent' } to content.js on active tab
│
[ content.js ]
Heuristic extraction: article -> main -> largest block -> body fallback
Strip noise: nav, footer, sidebar, ads, scripts
Return { title, content, wordCount, readingTime }
│
[ service-worker.js ] 3. POST { title, content, wordCount } to proxy server
│
[ contextify-proxy/api/summarize.js ] (Vercel — server-side) 4. Read GEMINI_API_KEY from environment variable 5. Call Gemini 2.0 Flash API 6. Parse, validate, sanitize response 7. Return { bullets[], keyInsights[], readingTime, wordCount }
│
[ service-worker.js ] 8. Cache result in chrome.storage.local with timestamp 9. sendResponse({ success: true, data })
│
[ popup.js ] 10. Render Success state with bullets, insights, reading time
```

### UI States

| State          | When shown                                                             |
| -------------- | ---------------------------------------------------------------------- |
| **Idle**       | On popup open: displays page title and Summarize button                |
| **Loading**    | While extraction and AI call are in progress: cycling messages         |
| **Success**    | Fresh AI summary returned: bullets, insights, reading time, word count |
| **Cached**     | Summary retrieved from local cache: shows timestamp and Refresh option |
| **Error**      | Any failure: typed error code with a specific, actionable hint         |
| **No Content** | Page has insufficient readable text or is a restricted browser page    |

---

## AI Integration

| Property             | Detail                                                                                     |
| -------------------- | ------------------------------------------------------------------------------------------ |
| **Provider**         | Google Gemini 2.5 Flash                                                                    |
| **Model string**     | `gemini-2.5-flash`                                                                         |
| **Endpoint**         | `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent` |
| **Called from**      | `contextify-proxy/api/summarize.js` (server-side only)                                     |
| **Response format**  | Forced JSON via `response_mime_type: 'application/json'`                                   |
| **Max content sent** | 12,000 characters (~3,000 tokens) well within Flash's context window                       |
| **Temperature**      | 0.3 low for consistent, factual output                                                     |

### Prompt Design

The prompt instructs Gemini to return a strict JSON structure:

```json
{
  "bullets": ["5 factual sentences about the content"],
  "keyInsights": ["3 meaningful takeaways or implications"],
  "readingTime": "X min"
}
```

`response_mime_type: 'application/json'` is set in `generationConfig` so Gemini returns bare JSON without markdown fences regardless of the model version. A secondary extraction fallback (`firstBrace`/`lastBrace` slicing) catches any edge cases where formatting leaks through.

### Content Extraction

Before any AI call, the content script extracts readable text using a heuristic priority chain:

1. `<article>` element: most reliable signal of main content
2. `<main>` element: semantic landmark
3. Largest `<div>` or `<section>` by character count: fallback for non-semantic pages
4. `document.body`: last resort

Noise is stripped from a **non-destructive clone** of the selected element: the live DOM is never mutated. Stripped elements include: `nav`, `header`, `footer`, `aside`, `form`, `script`, `style`, and any element whose class or ID matches 30+ patterns including `sidebar`, `advertisement`, `cookie`, `subscribe`, `pagination`, and `comments`.

---

## Security Decisions

### API key on the proxy server, not in the extension

The Gemini API key lives exclusively in Vercel's environment variables. It is never written to any file in either repository, never transmitted to the extension, and never visible in any browser context. This satisfies the requirement that the API key must not be exposed in the frontend and was the primary driver for introducing the proxy architecture.

Any alternative that stores the key client-side; including `chrome.storage.local`, hardcoded strings, or gitignored config files is readable by anyone with DevTools access to the extension. The proxy eliminates this class of risk entirely.

### AI calls from service worker only

The service worker is the only extension component that makes network requests. Popup scripts and content scripts are both injectable and inspectable contexts, restricting outbound AI calls to the service worker is a defence-in-depth measure even though the proxy already protects the key.

### XSS sanitization on all AI output

`utils/sanitizer.js` strips HTML tags from all strings before they reach the DOM. The popup uses `element.textContent` assignment via `sanitizeText()` rather than `innerHTML` for list items, ensuring AI-generated text cannot execute arbitrary markup regardless of what Gemini returns. Sanitization runs on both the proxy (before the response leaves the server) and the popup (before anything is inserted into the DOM).

### Minimal permissions

`manifest.json` declares only the permissions the extension actually uses:

| Permission  | Why it's needed                                     |
| ----------- | --------------------------------------------------- |
| `activeTab` | Read the current tab's URL and title                |
| `scripting` | Inject content script into the active tab on demand |
| `storage`   | Cache summaries and persist the theme preference    |
| `tabs`      | Query the active tab from the popup                 |

`host_permissions` is scoped to `https://contextify-proxy.vercel.app/` rather than `<all_urls>`, limiting which domains the service worker can fetch from.

### Message validation

Every message received by the service worker is validated for shape and action type before processing. Unknown or malformed messages are rejected with a typed error response, the service worker never processes unrecognised input.

### No committed secrets

Neither repository contains any API key, token, or credential in any file; committed, gitignored, or otherwise. The proxy repository has no secrets file at all.

---

## Trade-offs

### No bundler

Keeping the extension as plain JavaScript with no build step means anyone can clone and load it immediately without installing Node.js or running a build command. The cost is that content scripts cannot use ES module imports

### Cache per exact URL

Summaries are cached against the exact URL string. This works well for static pages and articles but misses cache hits when the same content is served at slightly different URLs (e.g. with or without trailing slashes, or with UTM parameters). A production implementation would normalise URLs before use as cache keys. Cache entries expire after 24 hours automatically.

### Content extraction limitations

The heuristic extractor works well on article-style pages but can struggle with heavily JavaScript-rendered SPAs where content is injected after the initial DOM load. Since the content script runs at `document_idle`, dynamically rendered content that loads significantly after the initial parse may be missed. A production implementation could use a `MutationObserver` to wait for content stabilisation before extracting.

---

## File Reference

### Extension (`contextify/`)

| File                           | Purpose                                                                               |
| ------------------------------ | ------------------------------------------------------------------------------------- |
| `manifest.json`                | MV3 manifest: declares permissions, service worker, popup, content scripts, and icons |
| `background/service-worker.js` | Receives messages from popup, orchestrates extraction and proxy calls, manages cache  |
| `content/content.js`           | Injected into every page: extracts readable content using heuristic DOM traversal     |
| `content/highlighter.js`       | Placeholder for bonus in-page key sentence highlighting                               |
| `popup/popup.html`             | Single HTML file containing all 6 UI states                                           |
| `popup/popup.js`               | State machine, message passing, theme persistence, clipboard, keyboard handling       |
| `popup/popup.css`              | Full design system with CSS custom properties, dark/light themes, and animations      |
| `utils/extractor.js`           | Canonical reference for the content extraction logic (inlined in content.js)          |
| `utils/storage.js`             | Typed wrappers around chrome.storage.local for cache and settings                     |
| `utils/sanitizer.js`           | XSS sanitization: strips HTML from all AI-generated strings before DOM insertion      |
| `icons/`                       | Extension icons at 16px, 48px, and 128px as required by Chrome                        |

### Proxy (`contextify-proxy/`)

| File               | Purpose                                                                                             |
| ------------------ | --------------------------------------------------------------------------------------------------- |
| `api/summarize.js` | Vercel serverless function: validates input, calls Gemini, sanitizes and returns structured summary |
| `package.json`     | Node project metadata                                                                               |
| `vercel.json`      | Configures 30-second function timeout and routing                                                   |
