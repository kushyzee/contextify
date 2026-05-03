const LOADING_MESSAGES = [
  "Analyzing page…",
  "Reading the content…",
  "Extracting key ideas…",
  "Thinking it through…",
  "Almost there…",
];

let loadingInterval = null;
let timeoutHandle = null;
let timeoutWarnHandle = null;

function startLoadingCycle() {
  const el = document.getElementById("loadingMessage");
  let i = 0;
  el.textContent = LOADING_MESSAGES[0];
  loadingInterval = setInterval(() => {
    i = (i + 1) % LOADING_MESSAGES.length;
    el.textContent = LOADING_MESSAGES[i];
  }, 2500);
}

function stopLoadingCycle() {
  clearInterval(loadingInterval);
  clearTimeout(timeoutHandle);
  clearTimeout(timeoutWarnHandle);
  loadingInterval = null;
  timeoutHandle = null;
  timeoutWarnHandle = null;

  const warn = document.getElementById("loadingTimeout");
  if (warn) warn.classList.remove("loading__timeout--visible");
}

let currentState = "idle";

const STATES = {
  idle: document.getElementById("stateIdle"),
  loading: document.getElementById("stateLoading"),
  success: document.getElementById("stateSuccess"),
  cached: document.getElementById("stateCached"),
  error: document.getElementById("stateError"),
  "no-content": document.getElementById("stateNoContent"),
};

function setState(state) {
  if (currentState === "loading" && state !== "loading") stopLoadingCycle();
  if (state === "loading") startLoadingCycle();

  currentState = state;

  for (const [name, el] of Object.entries(STATES)) {
    if (!el) continue;
    el.hidden = name !== state;
  }

  const active = STATES[state];
  if (active) {
    requestAnimationFrame(() => active.focus());
  }
}

const summarizeBtn = document.getElementById("summarizeBtn");
const refreshBtn = document.getElementById("refreshBtn");
const retryBtn = document.getElementById("retryBtn");
const errorResetBtn = document.getElementById("errorResetBtn");
const noContentResetBtn = document.getElementById("noContentResetBtn");
const cachedRefreshBtn = document.getElementById("cachedRefreshBtn");
const cachedNewBtn = document.getElementById("cachedNewBtn");
const copyBtn = document.getElementById("copyBtn");
const cachedCopyBtn = document.getElementById("cachedCopyBtn");
const themeToggle = document.getElementById("themeToggle");
const firstRunBanner = document.getElementById("firstRunBanner");

const idlePageTitle = document.getElementById("idlePageTitle");
const idlePageUrl = document.getElementById("idlePageUrl");

const successBullets = document.getElementById("successBullets");
const successInsights = document.getElementById("successInsights");
const successReadingTime = document.getElementById("successReadingTime");
const successWordCount = document.getElementById("successWordCount");

const cachedBullets = document.getElementById("cachedBullets");
const cachedInsights = document.getElementById("cachedInsights");
const cachedReadingTime = document.getElementById("cachedReadingTime");
const cachedWordCount = document.getElementById("cachedWordCount");
const cachedTimestamp = document.getElementById("cachedTimestamp");

const errorTitle = document.getElementById("errorTitle");
const errorMessage = document.getElementById("errorMessage");
const errorHint = document.getElementById("errorHint");

const RESTRICTED_PREFIXES = [
  "chrome://",
  "chrome-extension://",
  "about:",
  "edge://",
  "brave://",
  "opera://",
  "file://",
];

function isRestrictedUrl(url = "") {
  return RESTRICTED_PREFIXES.some((prefix) => url.startsWith(prefix));
}

function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
}

async function loadTheme() {
  try {
    const result = await chrome.storage.local.get("theme");
    applyTheme(result.theme || "light");
  } catch {
    applyTheme("light");
  }
}

themeToggle?.addEventListener("click", async () => {
  const current =
    document.documentElement.getAttribute("data-theme") || "light";
  const next = current === "light" ? "dark" : "light";
  applyTheme(next);
  try {
    await chrome.storage.local.set({ theme: next });
  } catch (err) {
    console.warn("[Contextify Popup] Could not persist theme:", err);
  }
});

async function loadPageInfo() {
  try {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    if (tab) {
      idlePageTitle.textContent = tab.title || "Untitled Page";
      idlePageUrl.textContent = tab.url || "";
    }
    return tab;
  } catch (err) {
    idlePageTitle.textContent = "Could not read page info";
    console.warn("[Contextify Popup] Tab query failed:", err);
    return null;
  }
}

function sanitizeText(text) {
  const el = document.createElement("div");
  el.textContent = text;
  return el.innerHTML;
}

function renderList(container, items) {
  container.innerHTML = "";
  if (!items?.length) {
    const li = document.createElement("li");
    li.textContent = "No items returned.";
    container.appendChild(li);
    return;
  }
  for (const item of items) {
    const li = document.createElement("li");
    li.innerHTML = sanitizeText(item);
    container.appendChild(li);
  }
}

function setBadgeText(badge, text) {
  const svg = badge.querySelector("svg");
  badge.textContent = text;
  if (svg) badge.prepend(svg);
}

function renderSummary(
  { bullets, keyInsights, readingTime, wordCount },
  targets,
) {
  renderList(targets.bullets, bullets);
  renderList(targets.insights, keyInsights);
  setBadgeText(targets.readingTime, `${readingTime || "—"} read`);
  setBadgeText(targets.wordCount, `${wordCount ?? "—"} words`);
}

async function handleCopy(btn) {
  const isSuccess = btn === copyBtn;
  const bList = isSuccess ? successBullets : cachedBullets;
  const iList = isSuccess ? successInsights : cachedInsights;

  const bullets = [...bList.querySelectorAll("li")].map(
    (li) => `• ${li.textContent}`,
  );
  const insights = [...iList.querySelectorAll("li")].map(
    (li) => `→ ${li.textContent}`,
  );
  const text = `Summary\n${bullets.join("\n")}\n\nKey Insights\n${insights.join("\n")}`;

  try {
    await navigator.clipboard.writeText(text);
    const origHTML = btn.innerHTML;
    btn.classList.add("btn--copied");
    btn.textContent = "✓ Copied!";
    setTimeout(() => {
      btn.innerHTML = origHTML;
      btn.classList.remove("btn--copied");
    }, 2000);
  } catch (err) {
    console.warn("[Contextify Popup] Clipboard write failed:", err);
  }
}

copyBtn?.addEventListener("click", () => handleCopy(copyBtn));
cachedCopyBtn?.addEventListener("click", () => handleCopy(cachedCopyBtn));

const ERROR_HINTS = {
  INVALID_API_KEY:
    "The Gemini API key on the proxy server is invalid or missing.",
  RATE_LIMIT: "Gemini rate limit reached. Wait a moment and try again.",
  NETWORK_ERROR:
    "Could not reach the proxy server. Check your internet connection.",
  NO_CONTENT: "No readable content found on this page.",
  INSUFFICIENT_CONTENT:
    "This page has too little text to summarize. Try an article or blog post.",
  EXTRACTION_FAILED:
    "Content extraction failed. The page may use an unsupported format.",
  INJECTION_FAILED:
    "This page cannot be summarized (restricted browser page or PDF).",
  SERVER_MISCONFIGURED:
    "The proxy server is missing its API key. Check Vercel environment variables.",
  PROXY_ERROR: "The proxy server returned an error. Try again shortly.",
  UNEXPECTED_ERROR:
    "An unexpected error occurred. Try reloading the extension.",
};

function showError(code, message) {
  errorTitle.textContent = "Something went wrong";
  errorMessage.textContent = message || "An error occurred.";
  errorHint.textContent = ERROR_HINTS[code] || (code ? `Error: ${code}` : "");

  // Restricted pages get softer styling
  if (code === "INJECTION_FAILED") {
    errorHint.classList.add("error__hint--restricted");
  } else {
    errorHint.classList.remove("error__hint--restricted");
  }

  setState("error");
}

async function triggerSummarize(forceRefresh = false) {
  try {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });

    if (!tab?.id) {
      showError("UNEXPECTED_ERROR", "Could not identify the active tab.");
      return;
    }

    if (isRestrictedUrl(tab.url)) {
      setState("no-content");
      return;
    }

    setState("loading");

    timeoutWarnHandle = setTimeout(() => {
      const warn = document.getElementById("loadingTimeout");
      if (warn) warn.classList.add("loading__timeout--visible");
    }, 8000);

    const responsePromise = new Promise((resolve) => {
      chrome.runtime.sendMessage(
        { action: "summarize", tabId: tab.id, url: tab.url, forceRefresh },
        (res) => {
          if (chrome.runtime.lastError) {
            resolve({
              success: false,
              error: "UNEXPECTED_ERROR",
              hint: chrome.runtime.lastError.message,
            });
            return;
          }
          resolve(
            res || {
              success: false,
              error: "UNEXPECTED_ERROR",
              hint: "Service worker returned no response.",
            },
          );
        },
      );
    });

    const timeoutPromise = new Promise((resolve) =>
      setTimeout(
        () =>
          resolve({
            success: false,
            error: "UNEXPECTED_ERROR",
            hint: "Request timed out after 15 seconds. The page may be too large or the server unreachable.",
          }),
        15000,
      ),
    );

    const response = await Promise.race([responsePromise, timeoutPromise]);

    console.log("[Contextify Popup] Response:", response);

    if (!response?.success) {
      if (
        response?.error === "INSUFFICIENT_CONTENT" ||
        response?.error === "NO_CONTENT"
      ) {
        setState("no-content");
        return;
      }
      showError(response?.error || "UNEXPECTED_ERROR", response?.hint);
      return;
    }

    const data = response.data;

    if (data?.cached && !forceRefresh) {
      renderSummary(data, {
        bullets: cachedBullets,
        insights: cachedInsights,
        readingTime: cachedReadingTime,
        wordCount: cachedWordCount,
      });
      cachedTimestamp.textContent = data.cachedAt
        ? `Cached ${formatTimestamp(data.cachedAt)}`
        : "Previously cached";
      setState("cached");
    } else {
      renderSummary(data, {
        bullets: successBullets,
        insights: successInsights,
        readingTime: successReadingTime,
        wordCount: successWordCount,
      });
      setState("success");
    }
  } catch (err) {
    console.error("[Contextify Popup] Error:", err);
    showError("UNEXPECTED_ERROR", err.message);
  }
}

function formatTimestamp(isoString) {
  try {
    const diffMin = Math.floor((Date.now() - new Date(isoString)) / 60000);
    if (diffMin < 1) return "just now";
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffH = Math.floor(diffMin / 60);
    if (diffH < 24) return `${diffH}h ago`;
    return new Date(isoString).toLocaleDateString();
  } catch {
    return "";
  }
}

summarizeBtn?.addEventListener("click", () => triggerSummarize(false));
refreshBtn?.addEventListener("click", () => triggerSummarize(true));
cachedRefreshBtn?.addEventListener("click", () => triggerSummarize(true));
cachedNewBtn?.addEventListener("click", () => triggerSummarize(true));
retryBtn?.addEventListener("click", () => triggerSummarize(false));
errorResetBtn?.addEventListener("click", () => setState("idle"));
noContentResetBtn?.addEventListener("click", () => setState("idle"));

document.addEventListener("keydown", (e) => {
  if (
    e.key === "Enter" &&
    currentState === "idle" &&
    document.activeElement !== themeToggle
  ) {
    e.preventDefault();
    triggerSummarize(false);
  }

  if (
    e.key === "Escape" &&
    (currentState === "error" || currentState === "no-content")
  ) {
    setState("idle");
  }
});

(async function init() {
  await loadTheme();
  await loadPageInfo();
  setState("idle");
  summarizeBtn?.focus();
  console.log("[Contextify Popup] Initialized.");
})();
