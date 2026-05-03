import { getCache, setCache, clearCache } from "../utils/storage.js";

const PROXY_URL = "https://contextify-proxy.vercel.app/api/summarize";

const VALID_ACTIONS = new Set(["summarize", "clearCache"]);

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!isValidMessage(message)) {
    sendResponse({
      success: false,
      error: "INVALID_MESSAGE",
      hint: "Malformed message.",
    });
    return false;
  }

  if (message.action === "summarize") {
    handleSummarize(message, sendResponse);
    return true;
  }

  if (message.action === "clearCache") {
    handleClearCache(message, sendResponse);
    return true;
  }

  sendResponse({ success: false, error: "UNKNOWN_ACTION" });
  return false;
});

function isValidMessage(message) {
  if (!message || typeof message !== "object") return false;
  if (typeof message.action !== "string") return false;
  if (!VALID_ACTIONS.has(message.action)) return false;
  if (message.action === "summarize" && typeof message.tabId !== "number")
    return false;
  return true;
}

async function handleSummarize(message, sendResponse) {
  const { tabId, url, forceRefresh } = message;

  try {
    if (!forceRefresh) {
      const cached = await getCache(url);
      if (cached) {
        console.log("[Contextify SW] Cache hit for:", url);
        return sendResponse({
          success: true,
          data: {
            ...cached,
            cached: true,
            cachedAt: cached.cachedAt,
          },
        });
      }
    }

    const extracted = await extractContentFromTab(tabId);

    if (!extracted.success) {
      return sendResponse({
        success: false,
        error: extracted.error,
        hint: extracted.hint,
      });
    }

    console.log("[Contextify SW] Extracted:", {
      wordCount: extracted.wordCount,
      contentLength: extracted.content?.length,
      title: extracted.title,
    });

    const summary = await callProxy({
      title: extracted.title,
      content: extracted.content,
      wordCount: extracted.wordCount,
    });

    if (!summary.success) {
      return sendResponse({
        success: false,
        error: summary.error,
        hint: summary.hint,
      });
    }

    await setCache(url, summary.data);

    sendResponse({ success: true, data: summary.data });
  } catch (err) {
    console.error("[Contextify SW] handleSummarize error:", err);
    sendResponse({
      success: false,
      error: "UNEXPECTED_ERROR",
      hint: err.message,
    });
  }
}

async function handleClearCache(message, sendResponse) {
  try {
    if (!message.url) {
      return sendResponse({
        success: false,
        error: "MISSING_URL",
        hint: "No URL provided to clear.",
      });
    }
    await clearCache(message.url);
    sendResponse({ success: true });
  } catch (err) {
    sendResponse({
      success: false,
      error: "CACHE_CLEAR_FAILED",
      hint: err.message,
    });
  }
}

async function callProxy(payload) {
  try {
    const res = await fetch(PROXY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    const data = await res.json();

    if (!res.ok) {
      console.error("[Contextify SW] Proxy error:", res.status, data);
      return {
        success: false,
        error: data.error || "PROXY_ERROR",
        hint: data.hint || `Proxy returned status ${res.status}.`,
      };
    }

    return {
      success: true,
      data: {
        bullets: data.bullets || [],
        keyInsights: data.keyInsights || [],
        readingTime: data.readingTime || "—",
        wordCount: data.wordCount || 0,
        cached: false,
        cachedAt: null,
      },
    };
  } catch (err) {
    console.error("[Contextify SW] callProxy network error:", err);
    return {
      success: false,
      error: "NETWORK_ERROR",
      hint: "Could not reach the Contextify proxy. Check your internet connection.",
    };
  }
}

async function extractContentFromTab(tabId) {
  try {
    return await sendMessageToTab(tabId, { action: "extractContent" });
  } catch (err) {
    if (isNotInjectedError(err)) {
      console.log("[Contextify SW] Injecting content script...");
      try {
        await chrome.scripting.executeScript({
          target: { tabId },
          files: ["content/content.js"],
        });
        await sleep(150);
        return await sendMessageToTab(tabId, { action: "extractContent" });
      } catch (injectErr) {
        return {
          success: false,
          error: "INJECTION_FAILED",
          hint: "Could not inject content script. This page may be restricted (e.g. chrome:// pages, PDF viewer).",
        };
      }
    }
    return { success: false, error: "EXTRACTION_FAILED", hint: err.message };
  }
}

function sendMessageToTab(tabId, message) {
  return new Promise((resolve, reject) => {
    chrome.tabs.sendMessage(tabId, message, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      if (!response) {
        reject(new Error("No response from content script."));
        return;
      }
      resolve(response);
    });
  });
}

function isNotInjectedError(err) {
  const msg = err.message?.toLowerCase() || "";
  return (
    msg.includes("could not establish connection") ||
    msg.includes("receiving end does not exist") ||
    msg.includes("no tab with id")
  );
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

chrome.runtime.onInstalled.addListener((details) => {
  console.log("[Contextify SW] Installed/updated:", details.reason);
});

console.log("[Contextify SW] Service worker registered.");
