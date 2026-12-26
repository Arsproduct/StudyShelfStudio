// AI Output JSON Cleaner & Extractor
// Pure TypeScript — depends ONLY on src/domain/ (zero React/DOM/Dexie/Node deps).

import {
  UnitV2Schema,
  UnitV3Schema,
  type UnitV3,
} from '../domain/schema';
import { migrateUnitV2ToV3 } from '../domain/v2Migration';

export type JsonCleanTarget = 'auto' | 'unit' | 'patch';

export interface RepairSyntaxResult {
  repaired: string;
  fixes: string[];
}

export type CleanJsonResult<T = unknown> =
  | {
      ok: true;
      data: T;
      cleanedJson: string;
      candidateCount: number;
      selectedSource: 'code_fence' | 'extracted_span' | 'raw';
      appliedFixes: string[];
    }
  | {
      ok: false;
      error: string;
      candidateCount: number;
      appliedFixes: string[];
    };

export type ExtractUnitResult =
  | {
      ok: true;
      unit: UnitV3;
      sourceVersion: '2.0.0' | '3.0.0';
      cleanedJson: string;
      appliedFixes: string[];
    }
  | {
      ok: false;
      error: string;
      issues?: string[];
      appliedFixes: string[];
    };

// ============================================================================
// Known LaTeX commands starting with valid JSON escape chars (t, f, b, r, n)
// ============================================================================

const LATEX_CMDS_BY_FIRST_CHAR: Record<string, ReadonlyArray<string>> = {
  t: [
    'text',
    'textbf',
    'textit',
    'textrm',
    'texttt',
    'textsf',
    'textsc',
    'theta',
    'Theta',
    'times',
    'tau',
    'tilde',
    'triangle',
    'triangledown',
    'triangleleft',
    'triangleright',
    'tfrac',
    'top',
    'tan',
    'tanh',
    'to',
  ],
  f: [
    'frac',
    'forall',
    'flat',
    'footnotesize',
    'frown',
  ],
  b: [
    'beta',
    'bar',
    'begin',
    'binom',
    'big',
    'Big',
    'bigg',
    'Bigg',
    'bigl',
    'bigr',
    'Bigl',
    'Bigr',
    'boldsymbol',
    'boxed',
    'bullet',
    'bot',
    'bowtie',
    'bmod',
    'bf',
    'bm',
  ],
  r: [
    'right',
    'rightarrow',
    'Rightarrow',
    'rightleftharpoons',
    'rightharpoonup',
    'rightharpoondown',
    'rho',
    'rangle',
    'rceil',
    'rfloor',
    'rvert',
    'rVert',
    'rm',
    'ref',
  ],
  n: [
    'neq',
    'ne',
    'nu',
    'nabla',
    'notin',
    'neg',
    'natural',
    'ni',
    'nless',
    'ngtr',
    'nleq',
    'ngeq',
    'nsubseteq',
    'not',
    'newline',
  ],
};

function isAsciiLetter(ch: string | undefined): boolean {
  if (!ch) return false;
  const code = ch.charCodeAt(0);
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

function isHexDigit(ch: string | undefined): boolean {
  if (!ch) return false;
  const code = ch.charCodeAt(0);
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 70) ||
    (code >= 97 && code <= 102)
  );
}

/**
 * Checks whether a single backslash at `idx` inside a JSON string (followed by
 * one of `t`, `f`, `b`, `r`, `n`) is actually an unescaped LaTeX command
 * such as `\text{...}`, `\frac`, `\beta`, `\right`, `\neq`.
 */
function isUnescapedLatexCommand(
  src: string,
  backslashIdx: number,
  inMath: boolean,
): boolean {
  const first = src[backslashIdx + 1];
  if (!first) return false;
  const candidates = LATEX_CMDS_BY_FIRST_CHAR[first];
  if (!candidates) return false;

  // Extract contiguous ASCII letters starting at backslashIdx + 1
  let end = backslashIdx + 1;
  while (end < src.length && isAsciiLetter(src[end])) {
    end += 1;
  }
  const word = src.slice(backslashIdx + 1, end);
  if (!word) return false;

  // Exact match against known LaTeX command list
  if (candidates.includes(word)) {
    // Short ambiguous commands like \to, \ne, \ni, \bf, \bm, \rm require math context or `{` / `_` / `^`
    if (word.length <= 2) {
      const nextChar = src[end];
      return inMath || nextChar === '{' || nextChar === '_' || nextChar === '^';
    }
    return true;
  }

  // Inside $...$ or $$...$$ math mode, \t, \f, \b, \r followed by 2+ letters is
  // virtually never an intentional control char (tab/form-feed/backspace/CR)
  if (inMath && first !== 'n' && word.length >= 2) {
    return true;
  }

  return false;
}

// ============================================================================
// Character-by-Character JSON Syntax Repairer
// ============================================================================

/**
 * Safely repairs common LLM JSON syntax issues without corrupting valid JSON:
 * - Strips UTF-8 BOM and zero-width characters
 * - Strips JS line/block comments outside strings
 * - Removes trailing commas before `}` or `]` outside strings
 * - Repairs unescaped LaTeX backslashes (\Delta, \text{...}, \frac, \alpha, \beta, etc.)
 * - Escapes raw control characters (unescaped newlines/tabs) inside string literals
 */
export function repairJsonStringSyntax(rawJson: string): RepairSyntaxResult {
  const fixesSet = new Set<string>();
  let src = rawJson;

  if (src.startsWith('\uFEFF')) {
    src = src.slice(1);
    fixesSet.add('BOM除去');
  }
  if (/[\u200B-\u200D\u2060]/.test(src)) {
    src = src.replace(/[\u200B-\u200D\u2060]/g, '');
    fixesSet.add('ゼロ幅文字除去');
  }
  src = src.trim();

  // Pass 1: Scan strings & strip comments outside strings + repair escapes & control chars inside strings
  let pass1 = '';
  let i = 0;
  const n = src.length;
  let inString = false;
  let inMathSingle = false;
  let inMathDouble = false;
  let prevWasEscapedBackslash = false;

  while (i < n) {
    const ch = src[i]!;

    if (!inString) {
      prevWasEscapedBackslash = false;
      // Strip single-line comments `// ...` outside strings
      if (ch === '/' && i + 1 < n && src[i + 1] === '/') {
        fixesSet.add('行コメント除去');
        i += 2;
        while (i < n && src[i] !== '\n' && src[i] !== '\r') {
          i += 1;
        }
        continue;
      }
      // Strip block comments `/* ... */` outside strings
      if (ch === '/' && i + 1 < n && src[i + 1] === '*') {
        fixesSet.add('ブロックコメント除去');
        i += 2;
        while (i + 1 < n && !(src[i] === '*' && src[i + 1] === '/')) {
          i += 1;
        }
        i = Math.min(n, i + 2);
        continue;
      }

      if (ch === '"') {
        inString = true;
        inMathSingle = false;
        inMathDouble = false;
      }
      pass1 += ch;
      i += 1;
      continue;
    }

    // Inside JSON string literal
    if (ch === '"') {
      inString = false;
      inMathSingle = false;
      inMathDouble = false;
      prevWasEscapedBackslash = false;
      pass1 += ch;
      i += 1;
      continue;
    }

    // Track `$` / `$$` math context inside string literals (skip literal `\$` preceded by `\\`)
    if (ch === '$') {
      if (prevWasEscapedBackslash) {
        prevWasEscapedBackslash = false;
        pass1 += '$';
        i += 1;
        continue;
      }
      if (i + 1 < n && src[i + 1] === '$') {
        if (!inMathSingle) {
          inMathDouble = !inMathDouble;
        }
        pass1 += '$$';
        i += 2;
        continue;
      } else {
        if (!inMathDouble) {
          inMathSingle = !inMathSingle;
        }
        pass1 += '$';
        i += 1;
        continue;
      }
    }

    if (ch === '\\') {
      prevWasEscapedBackslash = false;
      if (i + 1 >= n) {
        // Dangling trailing backslash before EOF
        pass1 += '\\\\';
        fixesSet.add('末尾単独バックスラッシュ修復');
        i += 1;
        continue;
      }

      const next = src[i + 1]!;

      // Already escaped backslash `\\`: emit as-is and advance 2
      if (next === '\\') {
        pass1 += '\\\\';
        prevWasEscapedBackslash = true;
        i += 2;
        continue;
      }

      // Valid quote or slash escape
      if (next === '"' || next === '/') {
        pass1 += '\\' + next;
        i += 2;
        continue;
      }

      // Unicode escape `\uXXXX`
      if (next === 'u') {
        const hasFourHex =
          i + 5 < n &&
          isHexDigit(src[i + 2]) &&
          isHexDigit(src[i + 3]) &&
          isHexDigit(src[i + 4]) &&
          isHexDigit(src[i + 5]);
        if (hasFourHex) {
          pass1 += src.slice(i, i + 6);
          i += 6;
          continue;
        }
        // Invalid `\u...` (e.g. `\underline`, `\uparrow`) -> double-escape backslash
        pass1 += '\\\\u';
        fixesSet.add('LaTeXエスケープ修復');
        i += 2;
        continue;
      }

      // Valid JSON single-letter escapes `b, f, n, r, t` — check if actually LaTeX command!
      if (next === 'b' || next === 'f' || next === 'n' || next === 'r' || next === 't') {
        const inMath = inMathSingle || inMathDouble;
        if (isUnescapedLatexCommand(src, i, inMath)) {
          pass1 += '\\\\' + next;
          fixesSet.add('LaTeXエスケープ修復');
          i += 2;
          continue;
        }
        pass1 += '\\' + next;
        i += 2;
        continue;
      }

      // Any other `\X` (e.g. `\Delta`, `\alpha`, `\sigma`, `\cdot`, `\{`, `\$`, etc.)
      // is INVALID in JSON -> double-escape!
      pass1 += '\\\\' + next;
      fixesSet.add('LaTeXエスケープ修復');
      i += 2;
      continue;
    }

    prevWasEscapedBackslash = false;

    // Raw unescaped control characters inside string literals
    if (ch === '\n') {
      pass1 += '\\n';
      fixesSet.add('文字列内生改行エスケープ');
      inMathSingle = false;
      i += 1;
      continue;
    }
    if (ch === '\r') {
      pass1 += '\\r';
      fixesSet.add('文字列内生改行エスケープ');
      i += 1;
      continue;
    }
    if (ch === '\t') {
      pass1 += '\\t';
      fixesSet.add('文字列内生タブエスケープ');
      i += 1;
      continue;
    }

    pass1 += ch;
    i += 1;
  }

  // Pass 2: Remove trailing commas before `}` or `]` outside strings
  let pass2 = '';
  inString = false;
  for (let idx = 0; idx < pass1.length; idx += 1) {
    const ch = pass1[idx]!;
    if (inString) {
      pass2 += ch;
      if (ch === '\\' && idx + 1 < pass1.length) {
        pass2 += pass1[idx + 1]!;
        idx += 1;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      pass2 += ch;
      continue;
    }

    if (ch === ',') {
      // Look ahead skipping whitespace
      let look = idx + 1;
      while (look < pass1.length && /\s/.test(pass1[look]!)) {
        look += 1;
      }
      if (look < pass1.length && (pass1[look] === '}' || pass1[look] === ']')) {
        fixesSet.add('末尾カンマ除去');
        continue;
      }
    }

    pass2 += ch;
  }

  return {
    repaired: pass2,
    fixes: Array.from(fixesSet),
  };
}

// ============================================================================
// Candidate Extraction (Code Fences + Balanced JSON Spans)
// ============================================================================

interface RawCandidate {
  text: string;
  source: 'code_fence' | 'extracted_span' | 'raw';
  langHint: string;
  order: number;
}

function extractCodeFenceCandidates(input: string): RawCandidate[] {
  const results: RawCandidate[] = [];
  const fenceRe = /```([a-zA-Z0-9_-]*)[ \t]*\r?\n([\s\S]*?)```/g;
  let match: RegExpExecArray | null;
  let order = 0;

  while ((match = fenceRe.exec(input)) !== null) {
    const langHint = (match[1] ?? '').trim().toLowerCase();
    const body = (match[2] ?? '').trim();
    if (body.length > 0) {
      results.push({
        text: body,
        source: 'code_fence',
        langHint,
        order,
      });
      order += 1;
    }
  }

  // Also handle unclosed trailing code fence (e.g. ```json\n{...} without closing ```)
  if (results.length === 0) {
    const unclosedRe = /```([a-zA-Z0-9_-]*)[ \t]*\r?\n([\s\S]+)$/;
    const unclosed = unclosedRe.exec(input);
    if (unclosed && unclosed[2]) {
      const body = unclosed[2].trim();
      if (body.length > 0) {
        results.push({
          text: body,
          source: 'code_fence',
          langHint: (unclosed[1] ?? '').trim().toLowerCase(),
          order: 0,
        });
      }
    }
  }

  return results;
}

/**
 * Extracts balanced top-level `{ ... }` and `[ ... ]` JSON-like spans from arbitrary prose.
 */
function extractBalancedJsonSpans(input: string): RawCandidate[] {
  const results: RawCandidate[] = [];
  const n = input.length;
  let i = 0;
  let order = 0;

  while (i < n) {
    const ch = input[i];
    if (ch !== '{' && ch !== '[') {
      i += 1;
      continue;
    }

    const stack: string[] = [ch === '{' ? '}' : ']'];
    let j = i + 1;
    let inString = false;

    while (j < n && stack.length > 0) {
      const c = input[j]!;
      if (inString) {
        if (c === '\\') {
          j += 2;
          continue;
        }
        if (c === '"') {
          inString = false;
        }
        j += 1;
        continue;
      }

      if (c === '"') {
        inString = true;
      } else if (c === '{') {
        stack.push('}');
      } else if (c === '[') {
        stack.push(']');
      } else if (c === '}' || c === ']') {
        if (stack[stack.length - 1] === c) {
          stack.pop();
        } else {
          // Mismatched bracket -> abort this starting position
          break;
        }
      }
      j += 1;
    }

    if (stack.length === 0) {
      const slice = input.slice(i, j).trim();
      if (slice.length >= 2) {
        results.push({
          text: slice,
          source: 'extracted_span',
          langHint: '',
          order,
        });
        order += 1;
      }
      i = j;
    } else {
      i += 1;
    }
  }

  return results;
}

// ============================================================================
// Candidate Scoring (Select Main StudyShelf JSON over Small Examples/Notes)
// ============================================================================

function isQuestionLikeObject(item: unknown): boolean {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
  const obj = item as Record<string, unknown>;
  return (
    typeof obj['question_id'] === 'string' &&
    typeof obj['type'] === 'string' &&
    typeof obj['prompt_html'] === 'string'
  );
}

function scoreParsedCandidate(
  parsed: unknown,
  candidate: RawCandidate,
  target: JsonCleanTarget,
): number {
  let score = 0;

  if (candidate.source === 'code_fence') {
    score += 20;
    if (candidate.langHint === 'json' || candidate.langHint === 'jsonc') {
      score += 30;
    }
  }

  if (Array.isArray(parsed)) {
    const qCount = parsed.filter(isQuestionLikeObject).length;
    if (target === 'patch') {
      score += qCount > 0 ? 1000 + qCount * 20 : 100;
    } else if (target === 'auto') {
      score += qCount > 0 ? 400 + qCount * 10 : 10;
    } else {
      score += qCount > 0 ? 120 : 5;
    }
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    const hasSchemaVersion =
      obj['schema_version'] === '3.0.0' || obj['schema_version'] === '2.0.0';
    const hasBook = typeof obj['book'] === 'object' && obj['book'] !== null;
    const hasUnit = typeof obj['unit'] === 'object' && obj['unit'] !== null;
    const hasQuestions = Array.isArray(obj['questions']);
    const hasCards = Array.isArray(obj['lecture_cards']);
    const questionsArray = hasQuestions ? (obj['questions'] as unknown[]) : [];
    const qCount = questionsArray.filter(isQuestionLikeObject).length;

    if (target === 'patch') {
      if (hasQuestions && qCount > 0 && !hasBook && !hasCards) {
        score += 1100 + qCount * 20;
      } else if (hasQuestions && qCount > 0) {
        score += 800 + qCount * 10;
      } else if (hasQuestions) {
        score += 300;
      }
    } else {
      if (UnitV3Schema.safeParse(parsed).success || UnitV2Schema.safeParse(parsed).success) {
        score += 1500;
      } else if (hasSchemaVersion && (hasBook || hasUnit) && (hasQuestions || hasCards)) {
        score += 1000;
      } else if ((hasQuestions || hasCards) && (hasBook || hasUnit || hasSchemaVersion)) {
        score += 750;
      } else if (hasQuestions || hasCards) {
        score += 500 + qCount * 10;
      } else if (obj['backup_version'] === '2.0.0') {
        score += 600;
      }
    }
  }

  // Prefer larger payloads as tie-breaker (real content vs tiny illustrative snippet)
  score += Math.min(200, Math.floor(candidate.text.length / 50));

  return score;
}

// ============================================================================
// Main Public API: cleanAndParseJson & extractUnitFromText
// ============================================================================

export function cleanAndParseJson<T = unknown>(
  rawInput: string,
  options?: { target?: JsonCleanTarget },
): CleanJsonResult<T> {
  const target = options?.target ?? 'auto';
  const trimmed = (rawInput ?? '').replace(/^\uFEFF/, '').trim();
  const topFixes: string[] = [];

  if ((rawInput ?? '').startsWith('\uFEFF')) {
    topFixes.push('BOM除去');
  }

  if (!trimmed) {
    return {
      ok: false,
      error: '入力が空です。JSONまたはチャット出力を貼り付けてください。',
      candidateCount: 0,
      appliedFixes: topFixes,
    };
  }

  // Gather candidates from code fences first, then balanced spans, then raw input
  const fenceCandidates = extractCodeFenceCandidates(trimmed);
  const candidates: RawCandidate[] = [...fenceCandidates];

  // Also extract balanced spans inside prose or inside code fences that had extra commentary
  const spanCandidates = extractBalancedJsonSpans(trimmed);
  for (const span of spanCandidates) {
    if (!candidates.some((c) => c.text === span.text)) {
      candidates.push(span);
    }
  }

  if (!candidates.some((c) => c.text === trimmed)) {
    candidates.push({
      text: trimmed,
      source: 'raw',
      langHint: '',
      order: candidates.length,
    });
  }

  interface ParsedCandidate {
    data: unknown;
    cleanedJson: string;
    candidate: RawCandidate;
    score: number;
    fixes: string[];
  }

  const parsedList: ParsedCandidate[] = [];
  let lastError = '有効なJSONを検出できませんでした。';

  for (const cand of candidates) {
    const fixes = [...topFixes];
    if (cand.source === 'code_fence') {
      fixes.push('コードブロック抽出');
    } else if (cand.source === 'extracted_span' && cand.text.length < trimmed.length) {
      fixes.push('前後解説文除去');
    }

    // Also try extracting inner balanced span if a code fence contained leading/trailing notes
    const toTry: string[] = [cand.text];
    if (cand.source === 'code_fence' && !/^[{\[]/.test(cand.text)) {
      const innerSpans = extractBalancedJsonSpans(cand.text);
      for (const inner of innerSpans) {
        toTry.push(inner.text);
      }
    }

    for (const piece of toTry) {
      const { repaired, fixes: syntaxFixes } = repairJsonStringSyntax(piece);
      try {
        const data: unknown = JSON.parse(repaired);
        const mergedFixes = Array.from(new Set([...fixes, ...syntaxFixes]));
        parsedList.push({
          data,
          cleanedJson: repaired,
          candidate: cand,
          score: scoreParsedCandidate(data, cand, target),
          fixes: mergedFixes,
        });
        break;
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }
    }
  }

  if (parsedList.length === 0) {
    return {
      ok: false,
      error: `JSONの解析に失敗しました: ${lastError}`,
      candidateCount: candidates.length,
      appliedFixes: topFixes,
    };
  }

  // Pick the highest-scoring candidate (tie-break: later/larger or earlier fence)
  parsedList.sort((a, b) => b.score - a.score || b.cleanedJson.length - a.cleanedJson.length);
  const best = parsedList[0]!;

  return {
    ok: true,
    data: best.data as T,
    cleanedJson: best.cleanedJson,
    candidateCount: parsedList.length,
    selectedSource: best.candidate.source,
    appliedFixes: best.fixes,
  };
}

/**
 * Extracts, cleans, validates, and normalizes a StudyShelf v2.0.0 or v3.0.0 unit
 * from raw Gemini chat output or raw JSON text.
 */
export function extractUnitFromText(rawInput: string): ExtractUnitResult {
  const cleaned = cleanAndParseJson(rawInput, { target: 'unit' });
  if (!cleaned.ok) {
    return {
      ok: false,
      error: cleaned.error,
      appliedFixes: cleaned.appliedFixes,
    };
  }

  const v3Check = UnitV3Schema.safeParse(cleaned.data);
  if (v3Check.success) {
    return {
      ok: true,
      unit: v3Check.data,
      sourceVersion: '3.0.0',
      cleanedJson: cleaned.cleanedJson,
      appliedFixes: cleaned.appliedFixes,
    };
  }

  const v2Check = UnitV2Schema.safeParse(cleaned.data);
  if (v2Check.success) {
    const migrated = migrateUnitV2ToV3(v2Check.data);
    return {
      ok: true,
      unit: migrated,
      sourceVersion: '2.0.0',
      cleanedJson: cleaned.cleanedJson,
      appliedFixes: [...cleaned.appliedFixes, 'v2.0.0→v3.0.0自動移行'],
    };
  }

  const issues = v3Check.error.issues.slice(0, 12).map((iss) => {
    const pathStr = iss.path.length > 0 ? iss.path.join('.') : '(root)';
    return `${pathStr}: ${iss.message}`;
  });

  return {
    ok: false,
    error: '単元JSONのスキーマ検証に失敗しました（v3.0.0 / v2.0.0 形式に適合していません）。',
    issues,
    appliedFixes: cleaned.appliedFixes,
  };
}
