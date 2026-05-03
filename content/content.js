if (
  window.location.href.startsWith("chrome://") ||
  window.location.href.startsWith("chrome-extension://") ||
  window.location.href.startsWith("about:") ||
  window.location.href.startsWith("edge://")
) {
  throw new Error("[Contextify CS] Restricted page, exiting.");
}

const NOISE_TAGS = new Set([
  "script",
  "style",
  "noscript",
  "iframe",
  "object",
  "embed",
  "nav",
  "header",
  "footer",
  "aside",
  "form",
  "dialog",
  "figure",
  "figcaption",
]);

const NOISE_PATTERNS = [
  "nav",
  "navbar",
  "navigation",
  "sidebar",
  "side-bar",
  "footer",
  "header",
  "masthead",
  "banner",
  "cookie",
  "advertisement",
  "advert",
  "ad-",
  "-ad",
  "promo",
  "popup",
  "modal",
  "overlay",
  "subscribe",
  "newsletter",
  "related",
  "recommended",
  "trending",
  "comments",
  "comment-",
  "social",
  "share",
  "sharing",
  "breadcrumb",
  "pagination",
  "menu",
  "toolbar",
  "widget",
  "skip-link",
];

function isNoise(el) {
  if (NOISE_TAGS.has(el.tagName.toLowerCase())) return true;
  const combined = `${el.className || ""} ${el.id || ""}`.toLowerCase();
  return NOISE_PATTERNS.some((p) => combined.includes(p));
}

function stripNoise(el) {
  const clone = el.cloneNode(true);
  NOISE_TAGS.forEach((tag) => {
    clone.querySelectorAll(tag).forEach((n) => n.remove());
  });
  clone.querySelectorAll("*").forEach((child) => {
    const combined = `${child.className || ""} ${child.id || ""}`.toLowerCase();
    if (NOISE_PATTERNS.some((p) => combined.includes(p))) child.remove();
  });
  return clone;
}

function getLargestTextBlock() {
  const candidates = document.querySelectorAll("div, section, article");
  let best = null;
  let bestLen = 0;
  candidates.forEach((el) => {
    if (isNoise(el)) return;
    const text = el.innerText?.trim() || "";
    if (text.length > bestLen) {
      bestLen = text.length;
      best = el;
    }
  });
  return best;
}

function countWords(text) {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function estimateReadingTime(wordCount) {
  const mins = Math.ceil(wordCount / 200);
  return mins <= 1 ? "1 min" : `${mins} min`;
}

function extractPageContent() {
  try {
    const title = document.title?.trim() || "";
    const url = window.location.href;

    let sourceEl =
      document.querySelector("article") ||
      document.querySelector("main") ||
      getLargestTextBlock() ||
      document.body;

    if (!sourceEl) {
      return {
        success: false,
        error: "NO_ELEMENT",
        hint: "No extractable element found.",
      };
    }

    const cleaned = stripNoise(sourceEl);
    const rawText = cleaned.innerText || cleaned.textContent || "";
    const content = rawText
      .replace(/\n{3,}/g, "\n\n")
      .replace(/[ \t]{2,}/g, " ")
      .trim();

    if (content.length < 100) {
      return {
        success: false,
        error: "INSUFFICIENT_CONTENT",
        hint: "Page has less than 100 characters of readable text.",
        wordCount: 0,
      };
    }

    const wordCount = countWords(content);
    const readingTime = estimateReadingTime(wordCount);

    return { success: true, title, url, content, wordCount, readingTime };
  } catch (err) {
    return { success: false, error: "EXTRACTION_FAILED", hint: err.message };
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message.action !== "string") return false;

  if (message.action === "extractContent") {
    const result = extractPageContent();
    console.log("[Contextify CS] Extraction result:", {
      success: result.success,
      wordCount: result.wordCount,
      error: result.error || null,
    });
    sendResponse(result);
    return false;
  }

  return false;
});

console.log("[Contextify CS] Content script ready on:", window.location.href);
