// Page Reference Normalization & Formatting Utilities
// Pure TypeScript — zero DOM / React dependencies.
// Prevents double-prefix bugs ("p.p.1-6") across legacy v2 data, AI-generated units, and UI display.

const FULLWIDTH_ALNUM_RE = /[Ａ-Ｚａ-ｚ０-９]/g;
const LEADING_PAGE_PREFIX_RE = /^(?:p\.?\s*p\.?|pp\.?|p\.)\s*/i;
const LEADING_BARE_P_BEFORE_DIGIT_RE = /^pp?\s*(?=\d)/i;
const TRAILING_PAGE_SUFFIX_RE = /\s*(?:ページ|頁|pages?)\s*$/i;
const RANGE_DASH_RE = /[〜～–—−－]/g;
const DIGIT_PROLONGED_DASH_RE = /(\d)\s*ー\s*(\d)/g;
const ROMAN_PAGE_RE = /^[ivxlcdm]+(?:\s*[-,]\s*[ivxlcdm]+)*$/i;

function toHalfWidthBasic(text: string): string {
  return text
    .replace(FULLWIDTH_ALNUM_RE, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/．/g, '.')
    .replace(/，/g, ',')
    .replace(/　/g, ' ');
}

/**
 * Normalizes a raw `page_range` or `source_page` value into a clean prefix-free string.
 * Examples:
 * - "p.1-6"          -> "1-6"
 * - "pp. 1-6"        -> "1-6"
 * - "P.12"           -> "12"
 * - "p.p.12-20"      -> "12-20"
 * - "１２〜２０ページ" -> "12-20"
 * - "付録A"           -> "付録A"
 * - null / ""        -> ""
 */
export function normalizePageRefValue(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? String(raw) : '';
  }

  let s = toHalfWidthBasic(String(raw)).trim();
  if (!s) return '';

  // Remove trailing Japanese/English page suffixes first (so "ページ" doesn't collide with dash rules)
  let prev = '';
  while (s !== prev) {
    prev = s;
    s = s.replace(TRAILING_PAGE_SUFFIX_RE, '').trim();
  }

  // Normalize wave dashes / en-dashes / fullwidth hyphens to ASCII hyphen
  s = s.replace(RANGE_DASH_RE, '-').replace(DIGIT_PROLONGED_DASH_RE, '$1-$2');

  // Repeatedly strip any leading p. / pp. / P. / p.p. prefixes
  prev = '';
  while (s !== prev) {
    prev = s;
    s = s.replace(LEADING_PAGE_PREFIX_RE, '').trim();
    s = s.replace(LEADING_BARE_P_BEFORE_DIGIT_RE, '').trim();
  }

  // Strip redundant prefixes after range hyphens or commas (e.g. "12-p.20", "1, p.5")
  s = s.replace(/([-,])\s*(?:p\.?\s*p\.?|pp\.?|p\.)\s*(?=\d|[ivxlcdm])/gi, '$1');
  s = s.replace(/([-,])\s*pp?\s*(?=\d)/gi, '$1');

  // Collapse spacing around hyphens/commas and repeated whitespace
  s = s
    .replace(/\s*-\s*/g, '-')
    .replace(/\s*,\s*/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();

  return s;
}

/**
 * Formats a raw page reference for UI display.
 * - Empty/null -> null
 * - Numeric or Roman-numeral page refs -> single "p." prefix (e.g. "p.1-6", "p.12", "p.iii-v")
 * - Non-numeric labels (e.g. "付録A", "巻末資料") -> returned as-is without "p."
 */
export function formatPageReference(raw: string | number | null | undefined): string | null {
  const normalized = normalizePageRefValue(raw);
  if (!normalized) return null;

  if (/^\d/.test(normalized) || ROMAN_PAGE_RE.test(normalized)) {
    return `p.${normalized}`;
  }

  return normalized;
}

/**
 * Returns true if a non-empty page reference string contains redundant prefixes ("p.", "pp."),
 * suffixes ("ページ", "頁"), fullwidth digits/dashes, or excess whitespace that should be normalized.
 */
export function needsPageRefNormalization(raw: string | number | null | undefined): boolean {
  if (raw === null || raw === undefined) return false;
  if (typeof raw === 'number') return false;
  if (raw.trim().length === 0) return false;
  return raw !== normalizePageRefValue(raw);
}
