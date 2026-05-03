const CACHE_PREFIX = "cache::";
const CACHE_MAX_AGE_MS = 1000 * 60 * 60 * 24; // 24 hours

export async function getCache(url) {
  try {
    const key = CACHE_PREFIX + url;
    const result = await chrome.storage.local.get(key);
    const entry = result[key];

    if (!entry) return null;

    // Expire entries older than 24 hours
    const age = Date.now() - new Date(entry.cachedAt).getTime();
    if (age > CACHE_MAX_AGE_MS) {
      console.log("[Contextify Storage] Cache expired for:", url);
      await clearCache(url);
      return null;
    }

    return entry;
  } catch (err) {
    console.warn("[Contextify Storage] getCache error:", err);
    return null;
  }
}

export async function setCache(url, data) {
  try {
    const key = CACHE_PREFIX + url;
    const entry = {
      bullets: data.bullets || [],
      keyInsights: data.keyInsights || [],
      readingTime: data.readingTime || "—",
      wordCount: data.wordCount || 0,
      cachedAt: new Date().toISOString(),
    };
    await chrome.storage.local.set({ [key]: entry });
    console.log("[Contextify Storage] Cached summary for:", url);
  } catch (err) {
    console.warn("[Contextify Storage] setCache error:", err);
  }
}

export async function clearCache(url) {
  try {
    const key = CACHE_PREFIX + url;
    await chrome.storage.local.remove(key);
    console.log("[Contextify Storage] Cache cleared for:", url);
  } catch (err) {
    console.warn("[Contextify Storage] clearCache error:", err);
  }
}

export async function clearAllCache() {
  try {
    const all = await chrome.storage.local.get(null);
    const keys = Object.keys(all).filter((k) => k.startsWith(CACHE_PREFIX));
    if (keys.length) {
      await chrome.storage.local.remove(keys);
      console.log(
        "[Contextify Storage] Cleared all cache entries:",
        keys.length,
      );
    }
  } catch (err) {
    console.warn("[Contextify Storage] clearAllCache error:", err);
  }
}

export async function getSetting(key, defaultValue = null) {
  try {
    const result = await chrome.storage.local.get(key);
    return result[key] !== undefined ? result[key] : defaultValue;
  } catch (err) {
    console.warn("[Contextify Storage] getSetting error:", err);
    return defaultValue;
  }
}

export async function setSetting(key, value) {
  try {
    await chrome.storage.local.set({ [key]: value });
  } catch (err) {
    console.warn("[Contextify Storage] setSetting error:", err);
  }
}
