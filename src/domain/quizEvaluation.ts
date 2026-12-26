// Pure 7-Type Question Evaluation, Cloze Parsing, Deterministic Shuffling, and Lecture Cloze-Term Injection
// Pure TypeScript — zero DOM / React / Dexie / Zustand dependencies.

import type { QuestionV3 } from './schema';
import { protectMathTokens } from './sanitize';

// ============================================================================
// Draft Answer Types (All 7 Question Formats)
// ============================================================================

export type QuestionDraftAnswer =
  | { type: 'single_choice'; choiceId: string | null }
  | { type: 'multi_select'; choiceIds: string[] }
  | { type: 'true_false'; value: boolean | null }
  | { type: 'cloze_choice'; selections: Record<number, string> }
  | { type: 'ordering'; orderedIds: string[] }
  | { type: 'matching'; pairs: Record<string, string> }
  | { type: 'short_recall'; revealed: boolean; selfCorrect: boolean | null };

export interface QuestionEvaluationResult {
  isCorrect: boolean;
  /** Optional per-blank or per-item breakdown for rich visual feedback */
  itemCorrectness?: Record<string, boolean>;
}

export function createInitialDraft(question: QuestionV3): QuestionDraftAnswer {
  switch (question.type) {
    case 'single_choice':
      return { type: 'single_choice', choiceId: null };
    case 'multi_select':
      return { type: 'multi_select', choiceIds: [] };
    case 'true_false':
      return { type: 'true_false', value: null };
    case 'cloze_choice':
      return { type: 'cloze_choice', selections: {} };
    case 'ordering':
      return { type: 'ordering', orderedIds: [] };
    case 'matching':
      return { type: 'matching', pairs: {} };
    case 'short_recall':
      return { type: 'short_recall', revealed: false, selfCorrect: null };
  }
}

/**
 * Checks whether a draft answer has all required inputs filled to be submitted.
 */
export function isDraftComplete(
  question: QuestionV3,
  draft: QuestionDraftAnswer,
): boolean {
  if (question.type !== draft.type) return false;

  switch (question.type) {
    case 'single_choice':
      return (
        draft.type === 'single_choice' &&
        typeof draft.choiceId === 'string' &&
        draft.choiceId.length > 0
      );

    case 'multi_select': {
      if (draft.type !== 'multi_select') return false;
      const unique = new Set(draft.choiceIds.filter((id) => id.length > 0));
      return unique.size === question.payload.select_count;
    }

    case 'true_false':
      return draft.type === 'true_false' && typeof draft.value === 'boolean';

    case 'cloze_choice': {
      if (draft.type !== 'cloze_choice') return false;
      return question.payload.blanks.every((b) => {
        const val = draft.selections[b.index];
        return typeof val === 'string' && val.length > 0;
      });
    }

    case 'ordering': {
      if (draft.type !== 'ordering') return false;
      const expectedCount = question.payload.items.length;
      const unique = new Set(draft.orderedIds);
      return draft.orderedIds.length === expectedCount && unique.size === expectedCount;
    }

    case 'matching': {
      if (draft.type !== 'matching') return false;
      return question.payload.pairs.every((p) => {
        const mapped = draft.pairs[p.left_id];
        return typeof mapped === 'string' && mapped.length > 0;
      });
    }

    case 'short_recall':
      return (
        draft.type === 'short_recall' &&
        draft.revealed &&
        typeof draft.selfCorrect === 'boolean'
      );
  }
}

/**
 * Evaluates a learner's answer across all 7 v3.0.0 question formats.
 * Pure, deterministic, and strictly typed.
 */
export function evaluateQuestionAnswer(
  question: QuestionV3,
  draft: QuestionDraftAnswer,
): QuestionEvaluationResult {
  if (question.type !== draft.type) {
    return { isCorrect: false };
  }

  switch (question.type) {
    case 'single_choice': {
      const selected = draft.type === 'single_choice' ? draft.choiceId : null;
      return { isCorrect: selected !== null && selected === question.answer };
    }

    case 'multi_select': {
      if (draft.type !== 'multi_select') return { isCorrect: false };
      const expectedSet = new Set(question.answer);
      const selectedSet = new Set(draft.choiceIds.filter((id) => id.length > 0));
      const itemCorrectness: Record<string, boolean> = {};
      for (const c of question.payload.choices) {
        const inExpected = expectedSet.has(c.id);
        const inSelected = selectedSet.has(c.id);
        itemCorrectness[c.id] = inExpected === inSelected;
      }
      if (selectedSet.size !== expectedSet.size) {
        return { isCorrect: false, itemCorrectness };
      }
      for (const id of expectedSet) {
        if (!selectedSet.has(id)) {
          return { isCorrect: false, itemCorrectness };
        }
      }
      return { isCorrect: true, itemCorrectness };
    }

    case 'true_false': {
      if (draft.type !== 'true_false' || draft.value === null) {
        return { isCorrect: false };
      }
      return { isCorrect: draft.value === question.answer };
    }

    case 'cloze_choice': {
      if (draft.type !== 'cloze_choice') return { isCorrect: false };
      const sortedBlanks = [...question.payload.blanks].sort(
        (a, b) => a.index - b.index,
      );
      if (sortedBlanks.length === 0 || question.answer.length < sortedBlanks.length) {
        return { isCorrect: false };
      }
      const itemCorrectness: Record<string, boolean> = {};
      let allMatch = true;
      sortedBlanks.forEach((blank, pos) => {
        const expected = (question.answer[pos] ?? '').trim();
        const actual = (draft.selections[blank.index] ?? '').trim();
        const ok = expected.length > 0 && actual === expected;
        itemCorrectness[String(blank.index)] = ok;
        if (!ok) allMatch = false;
      });
      return { isCorrect: allMatch, itemCorrectness };
    }

    case 'ordering': {
      if (draft.type !== 'ordering') return { isCorrect: false };
      const expected = question.answer;
      const actual = draft.orderedIds;
      const itemCorrectness: Record<string, boolean> = {};
      if (actual.length !== expected.length) {
        actual.forEach((id, idx) => {
          itemCorrectness[id] = expected[idx] === id;
        });
        return { isCorrect: false, itemCorrectness };
      }
      let allMatch = true;
      for (let i = 0; i < expected.length; i += 1) {
        const ok = actual[i] === expected[i];
        itemCorrectness[actual[i]!] = ok;
        if (!ok) allMatch = false;
      }
      return { isCorrect: allMatch, itemCorrectness };
    }

    case 'matching': {
      if (draft.type !== 'matching') return { isCorrect: false };
      const expectedEntries = Object.entries(question.answer);
      if (expectedEntries.length === 0) return { isCorrect: false };

      const itemCorrectness: Record<string, boolean> = {};
      let allMatch = true;

      for (const [leftId, expectedRightId] of expectedEntries) {
        const actualRightId = draft.pairs[leftId];
        const ok = typeof actualRightId === 'string' && actualRightId === expectedRightId;
        itemCorrectness[leftId] = ok;
        if (!ok) allMatch = false;
      }

      // Reject unexpected extra keys
      for (const leftId of Object.keys(draft.pairs)) {
        if (!(leftId in question.answer) && draft.pairs[leftId]) {
          allMatch = false;
        }
      }

      return { isCorrect: allMatch, itemCorrectness };
    }

    case 'short_recall': {
      if (draft.type !== 'short_recall') return { isCorrect: false };
      return { isCorrect: draft.revealed && draft.selfCorrect === true };
    }
  }
}

// ============================================================================
// Cloze Template Parser ([[1]], [[2]], ...)
// ============================================================================

export type ClozeTemplateSegment =
  | { kind: 'html'; html: string }
  | { kind: 'blank'; blankIndex: number };

/**
 * Splits a cloze_choice template_html string around `[[1]]`, `[[2]]`, etc.
 */
export function parseClozeTemplate(templateHtml: string): ClozeTemplateSegment[] {
  if (!templateHtml) return [];
  const segments: ClozeTemplateSegment[] = [];
  const regex = /\[\[(\d+)\]\]/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(templateHtml)) !== null) {
    if (match.index > lastIndex) {
      segments.push({
        kind: 'html',
        html: templateHtml.slice(lastIndex, match.index),
      });
    }
    const blankIndex = Number(match[1]);
    if (Number.isInteger(blankIndex) && blankIndex > 0) {
      segments.push({ kind: 'blank', blankIndex });
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < templateHtml.length) {
    segments.push({
      kind: 'html',
      html: templateHtml.slice(lastIndex),
    });
  }

  return segments;
}

// ============================================================================
// Deterministic Non-Trivial Shuffling (for ordering & matching items)
// ============================================================================

function fnv1aHash(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Deterministically shuffles an array using a string seed (e.g. question_id).
 * When `avoidIdentity` is true and array length >= 2, guarantees the returned order
 * differs from the original input order so ordering/matching questions are never pre-solved.
 */
export function deterministicShuffle<T>(
  items: ReadonlyArray<T>,
  seed: string,
  avoidIdentity: boolean = true,
): T[] {
  const result = [...items];
  if (result.length <= 1) return result;

  let state = fnv1aHash(seed) || 1;
  const nextRand = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };

  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(nextRand() * (i + 1));
    const tmp = result[i]!;
    result[i] = result[j]!;
    result[j] = tmp;
  }

  if (avoidIdentity && result.every((item, idx) => item === items[idx])) {
    // Rotate left by 1 so it is strictly different from identity order
    const first = result.shift()!;
    result.push(first);
  }

  return result;
}

// ============================================================================
// Lecture Cloze Term Auto-Wrapper (Safely augments <mark> without breaking HTML or Math)
// ============================================================================

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Wraps occurrences of `clozeTerms` in `<mark>...</mark>` inside plain-text segments of HTML,
 * while strictly leaving existing `<mark>...</mark>` contents, HTML tags, and KaTeX math
 * (`$...$` / `$$...$$`) completely untouched.
 */
export function injectClozeTermsIntoHtml(
  rawHtml: string,
  clozeTerms?: ReadonlyArray<string>,
): string {
  if (!rawHtml || !clozeTerms || clozeTerms.length === 0) return rawHtml;

  const cleanedTerms = Array.from(
    new Set(
      clozeTerms
        .map((t) => t.trim())
        .filter((t) => t.length > 0 && !t.includes('<') && !t.includes('>')),
    ),
  ).sort((a, b) => b.length - a.length); // longest first to avoid partial overlap

  if (cleanedTerms.length === 0) return rawHtml;

  // Step 1: Protect math tokens so terms inside $...$ / $$...$$ are never corrupted
  const { text: protectedText, tokens } = protectMathTokens(rawHtml);

  // Step 2: Walk HTML tag boundaries and track <mark> nesting depth
  const tokenRegex = /(<\/?[a-zA-Z][^>]*>)/g;
  const parts = protectedText.split(tokenRegex);
  const termRegex = new RegExp(`(${cleanedTerms.map(escapeRegExp).join('|')})`, 'g');

  let insideMark = 0;
  const rebuilt = parts
    .map((part) => {
      if (!part) return part;
      if (part.startsWith('<') && part.endsWith('>')) {
        const lower = part.toLowerCase();
        if (/^<mark[\s>]/.test(lower)) {
          insideMark += 1;
        } else if (/^<\/mark\s*>/.test(lower)) {
          insideMark = Math.max(0, insideMark - 1);
        }
        return part;
      }
      if (insideMark > 0) {
        return part;
      }
      return part.replace(termRegex, '<mark>$1</mark>');
    })
    .join('');

  // Step 3: Restore original math delimiters verbatim
  let restored = rebuilt;
  for (const token of tokens) {
    restored = restored.split(token.placeholder).join(token.raw);
  }
  return restored;
}
