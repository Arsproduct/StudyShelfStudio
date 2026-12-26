// Pure TypeScript HTML & SVG Whitelist Sanitizer + Math Token Protection
// Zero DOM / React dependencies — runs identically in Node.js CLI and browsers.

export interface MathToken {
  placeholder: string;
  expression: string;
  displayMode: boolean;
  raw: string;
}

export interface MathProtectedResult {
  text: string;
  tokens: MathToken[];
}

// ============================================================================
// Stage 1: Math Token Protection ($$...$$ and $...$)
// ============================================================================

const DANGEROUS_IN_MATH_TAG_RE =
  /<\/?(?:script|iframe|object|embed|svg|img|style|link|meta|form|input|button|body|html|base|applet|marquee|foreignobject|audio|video)\b[^>]*>/gi;
const DANGEROUS_IN_MATH_PROTO_RE = /\b(?:javascript|vbscript|data)\s*:/gi;
const DANGEROUS_IN_MATH_EVENT_RE = /\bon[a-z]+\s*=/gi;

function neutralizeDangerousMathPayload(expr: string): string {
  return expr
    .replace(DANGEROUS_IN_MATH_TAG_RE, '')
    .replace(DANGEROUS_IN_MATH_PROTO_RE, '')
    .replace(DANGEROUS_IN_MATH_EVENT_RE, '');
}

/**
 * Extracts $$...$$ (display) and $...$ (inline) math tokens and replaces them
 * with inert placeholders containing no HTML metacharacters.
 * Escaped dollar signs (`\$`) are preserved as literal text.
 */
export function protectMathTokens(input: string): MathProtectedResult {
  if (!input || !input.includes('$')) {
    return { text: input ?? '', tokens: [] };
  }

  const tokens: MathToken[] = [];
  let out = '';
  let i = 0;
  const n = input.length;

  while (i < n) {
    // Handle escaped dollar sign `\$`
    if (input[i] === '\\' && i + 1 < n && input[i + 1] === '$') {
      out += '\\$';
      i += 2;
      continue;
    }

    if (input[i] === '$') {
      // Display math $$...$$
      if (i + 1 < n && input[i + 1] === '$') {
        const closeIdx = findClosingDoubleDollar(input, i + 2);
        if (closeIdx !== -1) {
          const expr = input.slice(i + 2, closeIdx);
          const safeExpr = neutralizeDangerousMathPayload(expr);
          const placeholder = `@@SS_MATH_BLOCK_${tokens.length}@@`;
          tokens.push({
            placeholder,
            expression: safeExpr,
            displayMode: true,
            raw: `$$${safeExpr}$$`,
          });
          out += placeholder;
          i = closeIdx + 2;
          continue;
        }
      } else {
        // Inline math $...$
        const closeIdx = findClosingSingleDollar(input, i + 1);
        if (closeIdx !== -1) {
          const expr = input.slice(i + 1, closeIdx);
          if (expr.length > 0) {
            const safeExpr = neutralizeDangerousMathPayload(expr);
            const placeholder = `@@SS_MATH_INLINE_${tokens.length}@@`;
            tokens.push({
              placeholder,
              expression: safeExpr,
              displayMode: false,
              raw: `$${safeExpr}$`,
            });
            out += placeholder;
            i = closeIdx + 1;
            continue;
          }
        }
      }
    }

    out += input[i];
    i += 1;
  }

  return { text: out, tokens };
}

function findClosingDoubleDollar(input: string, start: number): number {
  let i = start;
  while (i + 1 < input.length) {
    if (input[i] === '\\' && input[i + 1] === '$') {
      i += 2;
      continue;
    }
    if (input[i] === '$' && input[i + 1] === '$') {
      return i;
    }
    i += 1;
  }
  return -1;
}

function findClosingSingleDollar(input: string, start: number): number {
  let i = start;
  while (i < input.length) {
    const ch = input[i];
    if (ch === '\n' || ch === '\r') {
      return -1;
    }
    if (ch === '\\' && i + 1 < input.length && input[i + 1] === '$') {
      i += 2;
      continue;
    }
    if (ch === '$') {
      // Avoid matching `$$` as an empty/weird inline close
      if (i + 1 < input.length && input[i + 1] === '$') {
        return -1;
      }
      return i;
    }
    i += 1;
  }
  return -1;
}

export function restoreMathTokens(
  sanitizedText: string,
  tokens: ReadonlyArray<MathToken>,
  renderer?: (token: MathToken) => string,
): string {
  let result = sanitizedText;
  for (const token of tokens) {
    const replacement = renderer ? renderer(token) : token.raw;
    result = result.split(token.placeholder).join(replacement);
  }
  return result;
}

// ============================================================================
// Entity Decoding & URL Safety Helpers
// ============================================================================

function decodeEntitiesForProtocolCheck(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex: string) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#([0-9]+);?/g, (_, dec: string) => {
      const cp = parseInt(dec, 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&colon;/gi, ':')
    .replace(/&tab;/gi, '')
    .replace(/&newline;/gi, '')
    .replace(/[\u0000-\u0020]+/g, '');
}

function isSafeHref(rawValue: string): boolean {
  const normalized = decodeEntitiesForProtocolCheck(rawValue).toLowerCase();
  if (!normalized) return false;
  if (
    normalized.startsWith('javascript:') ||
    normalized.startsWith('vbscript:') ||
    normalized.startsWith('data:') ||
    normalized.startsWith('file:')
  ) {
    return false;
  }
  if (
    normalized.startsWith('https://') ||
    normalized.startsWith('http://') ||
    normalized.startsWith('mailto:') ||
    normalized.startsWith('#') ||
    normalized.startsWith('/')
  ) {
    return true;
  }
  // Reject unknown schemes like foo:bar
  if (/^[a-z][a-z0-9+.-]*:/i.test(normalized)) {
    return false;
  }
  return true;
}

function isSafeClassName(rawValue: string): boolean {
  return /^[a-zA-Z0-9_\-:\s/]+$/.test(rawValue);
}

function escapeAttrValue(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// ============================================================================
// Pure-TS Tag & Attribute Tokenizer
// ============================================================================

interface ParsedAttribute {
  name: string;
  value: string;
}

function parseAttributes(attrString: string): ParsedAttribute[] {
  const attrs: ParsedAttribute[] = [];
  const re =
    /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(attrString)) !== null) {
    const name = match[1];
    if (!name) continue;
    const value = match[2] ?? match[3] ?? match[4] ?? '';
    attrs.push({ name, value });
  }
  return attrs;
}

function stripForbiddenContainers(
  input: string,
  forbiddenContainerTags: ReadonlySet<string>,
): string {
  let result = input;
  // Strip HTML comments, CDATA, processing instructions
  result = result
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '')
    .replace(/<\?[\s\S]*?\?>/g, '');

  // Iteratively strip forbidden container elements and their inner text
  for (const tag of forbiddenContainerTags) {
    const pairRe = new RegExp(
      `<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`,
      'gi',
    );
    let prev = '';
    while (prev !== result) {
      prev = result;
      result = result.replace(pairRe, '');
    }
    // Also remove any unclosed/dangling opening tag up to end if it's script/style
    if (tag === 'script' || tag === 'style') {
      const unclosedRe = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*$`, 'gi');
      result = result.replace(unclosedRe, '');
    }
  }
  return result;
}

// ============================================================================
// Stage 2A: Whitelist HTML Sanitizer
// ============================================================================

const ALLOWED_HTML_TAGS = new Set([
  'b',
  'strong',
  'i',
  'em',
  'u',
  's',
  'del',
  'ins',
  'sub',
  'sup',
  'mark',
  'code',
  'pre',
  'br',
  'hr',
  'p',
  'div',
  'span',
  'ul',
  'ol',
  'li',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'blockquote',
  'small',
  'ruby',
  'rt',
  'rp',
  'dl',
  'dt',
  'dd',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'a',
]);

const VOID_HTML_TAGS = new Set(['br', 'hr']);

const FORBIDDEN_HTML_CONTAINERS = new Set([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'applet',
  'noscript',
  'template',
  'textarea',
  'title',
  'form',
  'select',
  'option',
  'svg',
  'math',
]);

const ALLOWED_HTML_ATTRS_BY_TAG: Record<string, ReadonlySet<string>> = {
  '*': new Set(['class', 'title', 'dir', 'lang']),
  th: new Set(['colspan', 'rowspan', 'scope']),
  td: new Set(['colspan', 'rowspan']),
  a: new Set(['href', 'target', 'rel']),
};

function sanitizeHtmlAttributes(tag: string, rawAttrs: string): string {
  const attrs = parseAttributes(rawAttrs);
  const globalAllowed = ALLOWED_HTML_ATTRS_BY_TAG['*']!;
  const tagAllowed = ALLOWED_HTML_ATTRS_BY_TAG[tag];

  const kept: string[] = [];
  let hasHref = false;

  for (const attr of attrs) {
    const lowerName = attr.name.toLowerCase();
    // Never allow any event handler or style
    if (lowerName.startsWith('on') || lowerName === 'style' || lowerName === 'srcdoc') {
      continue;
    }
    if (!globalAllowed.has(lowerName) && !(tagAllowed && tagAllowed.has(lowerName))) {
      continue;
    }

    if (lowerName === 'class') {
      if (!isSafeClassName(attr.value)) continue;
      kept.push(`class="${escapeAttrValue(attr.value)}"`);
      continue;
    }

    if (lowerName === 'href') {
      if (!isSafeHref(attr.value)) continue;
      hasHref = true;
      kept.push(`href="${escapeAttrValue(attr.value)}"`);
      continue;
    }

    if (lowerName === 'target') {
      if (attr.value === '_blank' || attr.value === '_self') {
        kept.push(`target="${attr.value}"`);
      }
      continue;
    }

    if (lowerName === 'rel') {
      continue; // Managed safely below when href is present
    }

    if (lowerName === 'colspan' || lowerName === 'rowspan') {
      if (!/^\d{1,3}$/.test(attr.value)) continue;
      kept.push(`${lowerName}="${attr.value}"`);
      continue;
    }

    kept.push(`${lowerName}="${escapeAttrValue(attr.value)}"`);
  }

  if (tag === 'a' && hasHref) {
    kept.push('rel="noopener noreferrer"');
  }

  return kept.length > 0 ? ' ' + kept.join(' ') : '';
}

/**
 * Pure-TS whitelist HTML sanitizer (assumes math tokens were already protected
 * if KaTeX expressions containing `<` or `>` are present).
 */
export function sanitizeHtml(rawHtml: string): string {
  if (!rawHtml) return '';

  const cleaned = stripForbiddenContainers(rawHtml, FORBIDDEN_HTML_CONTAINERS);

  // Process HTML tags strictly
  return cleaned.replace(
    /<\s*(\/?)\s*([a-zA-Z][a-zA-Z0-9:-]*)([^>]*?)(\/?)\s*>/g,
    (_full, slash: string, rawTag: string, rawAttrs: string, selfClose: string) => {
      const tag = rawTag.toLowerCase();
      if (!ALLOWED_HTML_TAGS.has(tag)) {
        return '';
      }
      if (slash === '/') {
        return VOID_HTML_TAGS.has(tag) ? '' : `</${tag}>`;
      }
      const safeAttrs = sanitizeHtmlAttributes(tag, rawAttrs);
      if (VOID_HTML_TAGS.has(tag) || selfClose === '/') {
        return `<${tag}${safeAttrs} />`;
      }
      return `<${tag}${safeAttrs}>`;
    },
  );
}

/**
 * Runs Stages 1 & 2 of the 3-stage pipeline:
 * 1) Protect $$...$$ and $...$ math tokens
 * 2) Whitelist-sanitize HTML
 * Returns `{ sanitizedHtml, tokens }` ready for Stage 3 KaTeX rendering in UI.
 */
export function prepareSafeMathHtml(rawHtml: string): {
  sanitizedHtml: string;
  tokens: MathToken[];
} {
  const { text, tokens } = protectMathTokens(rawHtml);
  const sanitizedHtml = sanitizeHtml(text);
  return { sanitizedHtml, tokens };
}

/**
 * Sanitizes HTML while preserving safe KaTeX `$...$` / `$$...$$` math tokens
 * intact (including inequalities like `$x < y > z$`) and neutralizing all XSS.
 */
export function sanitizeHtmlPreservingMath(rawHtml: string): string {
  const { sanitizedHtml, tokens } = prepareSafeMathHtml(rawHtml);
  return restoreMathTokens(sanitizedHtml, tokens);
}

// ============================================================================
// Stage 2B: Whitelist SVG Sanitizer
// ============================================================================

const ALLOWED_SVG_TAGS = new Set([
  'svg',
  'g',
  'defs',
  'lineargradient',
  'radialgradient',
  'stop',
  'clippath',
  'mask',
  'marker',
  'pattern',
  'symbol',
  'use',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'path',
  'text',
  'tspan',
  'title',
  'desc',
]);

const SVG_CANONICAL_CASE: Record<string, string> = {
  lineargradient: 'linearGradient',
  radialgradient: 'radialGradient',
  clippath: 'clipPath',
};

const FORBIDDEN_SVG_CONTAINERS = new Set([
  'script',
  'foreignobject',
  'iframe',
  'object',
  'embed',
  'style',
  'animate',
  'set',
  'animatetransform',
  'animatemotion',
  'handler',
  'a',
]);

const ALLOWED_SVG_ATTRS = new Set([
  'viewbox',
  'width',
  'height',
  'xmlns',
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'd',
  'points',
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-width',
  'stroke-dasharray',
  'stroke-dashoffset',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-opacity',
  'opacity',
  'transform',
  'font-size',
  'font-family',
  'font-weight',
  'font-style',
  'letter-spacing',
  'text-anchor',
  'dominant-baseline',
  'alignment-baseline',
  'dx',
  'dy',
  'offset',
  'stop-color',
  'stop-opacity',
  'gradientunits',
  'gradienttransform',
  'id',
  'class',
  'clip-path',
  'mask',
  'marker-start',
  'marker-mid',
  'marker-end',
  'markerwidth',
  'markerheight',
  'refx',
  'refy',
  'orient',
  'preserveaspectratio',
  'href',
  'xlink:href',
]);

const SVG_ATTR_CANONICAL_CASE: Record<string, string> = {
  viewbox: 'viewBox',
  gradientunits: 'gradientUnits',
  gradienttransform: 'gradientTransform',
  markerwidth: 'markerWidth',
  markerheight: 'markerHeight',
  refx: 'refX',
  refy: 'refY',
  preserveaspectratio: 'preserveAspectRatio',
};

function isSafeSvgAttrValue(lowerName: string, value: string): boolean {
  const decoded = decodeEntitiesForProtocolCheck(value).toLowerCase();
  if (
    decoded.includes('javascript:') ||
    decoded.includes('vbscript:') ||
    decoded.includes('data:') ||
    decoded.includes('expression(')
  ) {
    return false;
  }

  // href / xlink:href inside SVG may only reference local `#id`
  if (lowerName === 'href' || lowerName === 'xlink:href') {
    return /^#[a-zA-Z0-9_-]+$/.test(value.trim());
  }

  // url(...) in fill/stroke/clip-path/mask/marker-* may only reference local `#id`
  if (/url\s*\(/i.test(value)) {
    const matches = value.matchAll(/url\s*\(([^)]+)\)/gi);
    for (const m of matches) {
      const inner = (m[1] ?? '').trim().replace(/^["']|["']$/g, '');
      if (!/^#[a-zA-Z0-9_-]+$/.test(inner)) {
        return false;
      }
    }
  }

  if (lowerName === 'xmlns') {
    return value.trim() === 'http://www.w3.org/2000/svg';
  }

  return true;
}

function sanitizeSvgAttributes(rawAttrs: string): string {
  const attrs = parseAttributes(rawAttrs);
  const kept: string[] = [];

  for (const attr of attrs) {
    const lowerName = attr.name.toLowerCase();
    if (lowerName.startsWith('on') || lowerName === 'style') {
      continue;
    }
    if (!ALLOWED_SVG_ATTRS.has(lowerName)) {
      continue;
    }
    if (!isSafeSvgAttrValue(lowerName, attr.value)) {
      continue;
    }
    const canonicalName = SVG_ATTR_CANONICAL_CASE[lowerName] ?? lowerName;
    kept.push(`${canonicalName}="${escapeAttrValue(attr.value)}"`);
  }

  return kept.length > 0 ? ' ' + kept.join(' ') : '';
}

/**
 * Pure-TS whitelist SVG sanitizer. Strips all scripts, event handlers,
 * foreignObject, animations, and external/javascript URLs while preserving
 * clean diagrams from v2.0.0 and v3.0.0 units.
 */
export function sanitizeSvg(rawSvg: string): string {
  if (!rawSvg) return '';

  const cleaned = stripForbiddenContainers(rawSvg, FORBIDDEN_SVG_CONTAINERS);

  return cleaned.replace(
    /<\s*(\/?)\s*([a-zA-Z][a-zA-Z0-9:-]*)([^>]*?)(\/?)\s*>/g,
    (_full, slash: string, rawTag: string, rawAttrs: string, selfClose: string) => {
      const lowerTag = rawTag.toLowerCase();
      if (!ALLOWED_SVG_TAGS.has(lowerTag)) {
        return '';
      }
      const canonicalTag = SVG_CANONICAL_CASE[lowerTag] ?? lowerTag;
      if (slash === '/') {
        return `</${canonicalTag}>`;
      }
      const safeAttrs = sanitizeSvgAttributes(rawAttrs);
      if (selfClose === '/') {
        return `<${canonicalTag}${safeAttrs} />`;
      }
      return `<${canonicalTag}${safeAttrs}>`;
    },
  );
}

/**
 * Strips all HTML tags to extract plain text (useful for length/lint checks and TTS).
 */
export function stripHtmlToPlainText(html: string): string {
  if (!html) return '';
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}
