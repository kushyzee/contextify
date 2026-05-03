export function stripHtml(input) {
  if (typeof input !== "string") return "";
  return input
    .replace(/<[^>]*>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

export function sanitizeList(items) {
  if (!Array.isArray(items)) return [];
  return items.map(stripHtml).filter(Boolean);
}

export function sanitizeSummary(raw) {
  return {
    bullets: sanitizeList(raw?.bullets),
    keyInsights: sanitizeList(raw?.keyInsights),
    readingTime: stripHtml(String(raw?.readingTime || "")),
    wordCount: Number.isFinite(raw?.wordCount) ? raw.wordCount : 0,
    cached: Boolean(raw?.cached),
    cachedAt: raw?.cachedAt || null,
  };
}
