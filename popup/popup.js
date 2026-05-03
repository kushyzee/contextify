let currentState = "idle";

const STATES = {
  idle: document.getElementById("stateIdle"),
  loading: document.getElementById("stateLoading"),
  success: document.getElementById("stateSuccess"),
  cached: document.getElementById("stateCached"),
  error: document.getElementById("stateError"),
  "no-content": document.getElementById("stateNoContent"),
};

/**
 * Transition to a named state. All other states are hidden.
 * @param {'idle'|'loading'|'success'|'cached'|'error'|'no-content'} state
 */
function setState(state) {
  currentState = state;
  for (const [name, el] of Object.entries(STATES)) {
    if (!el) continue;
    el.hidden = name !== state;
  }
}

// ── DOM Refs ─────────────────────────────────────────────────
const summarizeBtn = document.getElementById("summarizeBtn");
const refreshBtn = document.getElementById("refreshBtn");
const retryBtn = document.getElementById("retryBtn");
const errorResetBtn = document.getElementById("errorResetBtn");
const noContentResetBtn = document.getElementById("noContentResetBtn");
const cachedRefreshBtn = document.getElementById("cachedRefreshBtn");
const copyBtn = document.getElementById("copyBtn");
const cachedCopyBtn = document.getElementById("cachedCopyBtn");
const themeToggle = document.getElementById("themeToggle");

// Idle
const idlePageTitle = document.getElementById("idlePageTitle");
const idlePageUrl = document.getElementById("idlePageUrl");

// Success
const successBullets = document.getElementById("successBullets");
const successInsights = document.getElementById("successInsights");
const successReadingTime = document.getElementById("successReadingTime");
const successWordCount = document.getElementById("successWordCount");

// Cached
const cachedBullets = document.getElementById("cachedBullets");
const cachedInsights = document.getElementById("cachedInsights");
const cachedReadingTime = document.getElementById("cachedReadingTime");
const cachedWordCount = document.getElementById("cachedWordCount");
const cachedTimestamp = document.getElementById("cachedTimestamp");

// Error
const errorTitle = document.getElementById("errorTitle");
const errorMessage = document.getElementById("errorMessage");
const errorHint = document.getElementById("errorHint");

// ── Theme ─────────────────────────────────────────────────────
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

// ── Page Info (Idle State) ────────────────────────────────────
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
  } catch (err) {
    idlePageTitle.textContent = "Could not read page info";
    console.warn("[Contextify Popup] Tab query failed:", err);
  }
}

// ── Render Helpers ────────────────────────────────────────────
/**
 * Sanitize a plain text string for safe innerHTML insertion.
 * Full sanitizer lives in utils/sanitizer.js; this is the popup-local version.
 * @param {string} text
 * @returns {string}
 */
function sanitizeText(text) {
  const el = document.createElement("div");
  el.textContent = text;
  return el.innerHTML;
}

/**
 * Render bullet/insight lists.
 * @param {HTMLElement} container
 * @param {string[]} items
 */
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

/**
 * Update badge text content while preserving the SVG icon.
 * @param {HTMLElement} badge
 * @param {string} text
 */
function setBadgeText(badge, text) {
  const svg = badge.querySelector("svg");
  badge.textContent = text;
  if (svg) badge.prepend(svg);
}

/**
 * Render the full summary into a target set of elements.
 * Reused for both success and cached states.
 */
function renderSummary(
  { bullets, keyInsights, readingTime, wordCount },
  targets,
) {
  renderList(targets.bullets, bullets);
  renderList(targets.insights, keyInsights);
  setBadgeText(targets.readingTime, `${readingTime || "—"} read`);
  setBadgeText(targets.wordCount, `${wordCount ?? "—"} words`);
}

// ── Copy to Clipboard ─────────────────────────────────────────
async function handleCopy(btn) {
  const bullets = [
    ...(btn === copyBtn ? successBullets : cachedBullets).querySelectorAll(
      "li",
    ),
  ].map((li) => `• ${li.textContent}`);
  const insights = [
    ...(btn === copyBtn ? successInsights : cachedInsights).querySelectorAll(
      "li",
    ),
  ].map((li) => `→ ${li.textContent}`);
  const text = `Summary\n${bullets.join("\n")}\n\nKey Insights\n${insights.join("\n")}`;
  try {
    await navigator.clipboard.writeText(text);
    btn.classList.add("btn--copied");
    const orig = btn.innerHTML;
    btn.textContent = "✓ Copied!";
    setTimeout(() => {
      btn.innerHTML = orig;
      btn.classList.remove("btn--copied");
    }, 2000);
  } catch (err) {
    console.warn("[Contextify Popup] Clipboard write failed:", err);
  }
}

copyBtn?.addEventListener("click", () => handleCopy(copyBtn));
cachedCopyBtn?.addEventListener("click", () => handleCopy(cachedCopyBtn));

// ── Error Display ─────────────────────────────────────────────
const ERROR_HINTS = {
  INVALID_API_KEY:
    "Your Gemini API key appears to be invalid. Check background/config.js.",
  RATE_LIMIT: "API rate limit reached. Wait a moment and try again.",
  NETWORK_ERROR:
    "Could not reach the Gemini API. Check your internet connection.",
  NO_CONTENT: "No readable content found on this page.",
  EXTRACTION_FAILED:
    "Content extraction failed. The page may be using an unsupported format.",
  UNEXPECTED_ERROR:
    "An unexpected error occurred. Try reloading the extension.",
};

function showError(code, message) {
  errorTitle.textContent = "Something went wrong";
  errorMessage.textContent = message || "An error occurred.";
  errorHint.textContent = ERROR_HINTS[code] || "";
  setState("error");
}

// ── Summarize Flow ────────────────────────────────────────────
async function triggerSummarize(forceRefresh = false) {
  setState("loading");

  try {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    if (!tab?.id) {
      showError("UNEXPECTED_ERROR", "Could not identify the active tab.");
      return;
    }

    // Stage 4 will fully implement this message exchange.
    // For Stage 1, we just log and show a stub success after a short delay.
    console.log(
      "[Contextify Popup] Sending summarize message for tab:",
      tab.id,
    );

    const response = await chrome.runtime.sendMessage({
      action: "summarize",
      tabId: tab.id,
      url: tab.url,
      forceRefresh,
    });

    console.log("[Contextify Popup] Response received:", response);

    if (!response?.success) {
      showError(
        response?.error || "UNEXPECTED_ERROR",
        response?.hint || "No response from service worker.",
      );
      return;
    }

    const data = response.data;

    if (data?.cached && !forceRefresh) {
      // Show cached state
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
      // Show fresh success state
      renderSummary(data, {
        bullets: successBullets,
        insights: successInsights,
        readingTime: successReadingTime,
        wordCount: successWordCount,
      });
      setState("success");
    }
  } catch (err) {
    console.error("[Contextify Popup] Summarize error:", err);
    showError("UNEXPECTED_ERROR", err.message);
  }
}

/** Format a cached timestamp for display. */
function formatTimestamp(isoString) {
  try {
    const date = new Date(isoString);
    const now = new Date();
    const diffMs = now - date;
    const diffMin = Math.floor(diffMs / 60000);
    if (diffMin < 1) return "just now";
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffH = Math.floor(diffMin / 60);
    if (diffH < 24) return `${diffH}h ago`;
    return date.toLocaleDateString();
  } catch {
    return "";
  }
}

// ── Button Listeners ──────────────────────────────────────────
summarizeBtn?.addEventListener("click", () => triggerSummarize(false));
refreshBtn?.addEventListener("click", () => triggerSummarize(true));
cachedRefreshBtn?.addEventListener("click", () => triggerSummarize(true));
retryBtn?.addEventListener("click", () => triggerSummarize(false));
errorResetBtn?.addEventListener("click", () => setState("idle"));
noContentResetBtn?.addEventListener("click", () => setState("idle"));

// ── Init ──────────────────────────────────────────────────────
(async function init() {
  await loadTheme();
  await loadPageInfo();
  setState("idle");
  console.log("[Contextify Popup] Initialized.");
})();
