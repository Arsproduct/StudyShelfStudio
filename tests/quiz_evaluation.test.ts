import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSampleBookUnits } from '../src/storage/sampleBook';
import type { QuestionV3 } from '../src/domain/schema';
import {
  createInitialDraft,
  deterministicShuffle,
  evaluateQuestionAnswer,
  injectClozeTermsIntoHtml,
  isDraftComplete,
  parseClozeTemplate,
} from '../src/domain/quizEvaluation';

const sampleQuestions = createSampleBookUnits()[0]!.questions;

function getSampleQuestion<T extends QuestionV3['type']>(
  type: T,
): Extract<QuestionV3, { type: T }> {
  const found = sampleQuestions.find((q) => q.type === type);
  if (!found) {
    throw new Error(`Sample question of type ${type} not found`);
  }
  return found as Extract<QuestionV3, { type: T }>;
}

describe('Phase 9: Pure 7-Format Question Evaluation Logic', () => {
  it('1) single_choice: evaluates exact choice match and rejects wrong/empty', () => {
    const q = getSampleQuestion('single_choice');
    const init = createInitialDraft(q);
    expect(isDraftComplete(q, init)).toBe(false);
    expect(evaluateQuestionAnswer(q, init).isCorrect).toBe(false);

    const correctDraft = { type: 'single_choice' as const, choiceId: q.answer };
    expect(isDraftComplete(q, correctDraft)).toBe(true);
    expect(evaluateQuestionAnswer(q, correctDraft).isCorrect).toBe(true);

    const wrongDraft = { type: 'single_choice' as const, choiceId: 'D' };
    expect(isDraftComplete(q, wrongDraft)).toBe(true);
    expect(evaluateQuestionAnswer(q, wrongDraft).isCorrect).toBe(false);
  });

  it('2) multi_select: evaluates order-insensitive set equality and guards duplicates/counts', () => {
    const q = getSampleQuestion('multi_select'); // select_count: 2, answer: ['A', 'B']
    expect(isDraftComplete(q, { type: 'multi_select', choiceIds: ['A'] })).toBe(false);
    expect(isDraftComplete(q, { type: 'multi_select', choiceIds: ['A', 'A'] })).toBe(false);
    expect(isDraftComplete(q, { type: 'multi_select', choiceIds: ['A', 'B', 'C'] })).toBe(false);

    // Order-insensitive match: ['B', 'A'] === ['A', 'B']
    const reversedCorrect = { type: 'multi_select' as const, choiceIds: ['B', 'A'] };
    expect(isDraftComplete(q, reversedCorrect)).toBe(true);
    const resOk = evaluateQuestionAnswer(q, reversedCorrect);
    expect(resOk.isCorrect).toBe(true);
    expect(resOk.itemCorrectness?.['A']).toBe(true);
    expect(resOk.itemCorrectness?.['B']).toBe(true);

    // Partial mismatch
    const partialWrong = { type: 'multi_select' as const, choiceIds: ['A', 'C'] };
    expect(isDraftComplete(q, partialWrong)).toBe(true);
    const resPartial = evaluateQuestionAnswer(q, partialWrong);
    expect(resPartial.isCorrect).toBe(false);
    expect(resPartial.itemCorrectness?.['A']).toBe(true);
    expect(resPartial.itemCorrectness?.['B']).toBe(false);
    expect(resPartial.itemCorrectness?.['C']).toBe(false);

    // Duplicate IDs should fail even if length matches
    expect(
      evaluateQuestionAnswer(q, { type: 'multi_select', choiceIds: ['A', 'A'] }).isCorrect,
    ).toBe(false);
  });

  it('3) true_false: handles both false and true expected answers and null guard', () => {
    const qFalse = getSampleQuestion('true_false'); // answer: false
    expect(isDraftComplete(qFalse, { type: 'true_false', value: null })).toBe(false);
    expect(evaluateQuestionAnswer(qFalse, { type: 'true_false', value: null }).isCorrect).toBe(false);
    expect(evaluateQuestionAnswer(qFalse, { type: 'true_false', value: false }).isCorrect).toBe(true);
    expect(evaluateQuestionAnswer(qFalse, { type: 'true_false', value: true }).isCorrect).toBe(false);

    const qTrue: Extract<QuestionV3, { type: 'true_false' }> = {
      ...qFalse,
      answer: true,
    };
    expect(evaluateQuestionAnswer(qTrue, { type: 'true_false', value: true }).isCorrect).toBe(true);
    expect(evaluateQuestionAnswer(qTrue, { type: 'true_false', value: false }).isCorrect).toBe(false);
  });

  it('4) cloze_choice: evaluates multi-blank matches, per-blank correctness, and unsorted blank definitions', () => {
    const q = getSampleQuestion('cloze_choice'); // blanks 1 & 2, answer: ['$-E_a / R$', '触媒Y']
    expect(isDraftComplete(q, { type: 'cloze_choice', selections: { 1: '$-E_a / R$' } })).toBe(false);

    const okDraft = {
      type: 'cloze_choice' as const,
      selections: { 1: '$-E_a / R$', 2: '触媒Y' },
    };
    expect(isDraftComplete(q, okDraft)).toBe(true);
    const okRes = evaluateQuestionAnswer(q, okDraft);
    expect(okRes.isCorrect).toBe(true);
    expect(okRes.itemCorrectness).toEqual({ '1': true, '2': true });

    // One blank wrong
    const halfDraft = {
      type: 'cloze_choice' as const,
      selections: { 1: '$-E_a / R$', 2: '無触媒' },
    };
    const halfRes = evaluateQuestionAnswer(q, halfDraft);
    expect(halfRes.isCorrect).toBe(false);
    expect(halfRes.itemCorrectness).toEqual({ '1': true, '2': false });

    // Out-of-order blanks array in payload should still align by numeric index
    const unsortedBlanksQ: Extract<QuestionV3, { type: 'cloze_choice' }> = {
      ...q,
      payload: {
        ...q.payload,
        blanks: [q.payload.blanks[1]!, q.payload.blanks[0]!],
      },
    };
    expect(evaluateQuestionAnswer(unsortedBlanksQ, okDraft).isCorrect).toBe(true);
  });

  it('5) ordering: evaluates exact sequence and rejects reversed or incomplete sequences', () => {
    const q = getSampleQuestion('ordering'); // answer: ['1', '2', '3']
    expect(isDraftComplete(q, { type: 'ordering', orderedIds: ['1', '2'] })).toBe(false);
    expect(isDraftComplete(q, { type: 'ordering', orderedIds: ['1', '1', '2'] })).toBe(false);

    const exact = { type: 'ordering' as const, orderedIds: ['1', '2', '3'] };
    expect(isDraftComplete(q, exact)).toBe(true);
    expect(evaluateQuestionAnswer(q, exact).isCorrect).toBe(true);

    const swapped = { type: 'ordering' as const, orderedIds: ['1', '3', '2'] };
    const swappedRes = evaluateQuestionAnswer(q, swapped);
    expect(swappedRes.isCorrect).toBe(false);
    expect(swappedRes.itemCorrectness).toEqual({ '1': true, '3': false, '2': false });
  });

  it('6) matching: evaluates full pair correspondence and catches swapped/missing/extra keys', () => {
    const q = getSampleQuestion('matching'); // answer: { L1: 'R1', L2: 'R2', L3: 'R3' }
    expect(isDraftComplete(q, { type: 'matching', pairs: { L1: 'R1', L2: 'R2' } })).toBe(false);

    const exact = {
      type: 'matching' as const,
      pairs: { L3: 'R3', L1: 'R1', L2: 'R2' }, // key order shouldn't matter
    };
    expect(isDraftComplete(q, exact)).toBe(true);
    const exactRes = evaluateQuestionAnswer(q, exact);
    expect(exactRes.isCorrect).toBe(true);
    expect(exactRes.itemCorrectness).toEqual({ L1: true, L2: true, L3: true });

    const swapped = {
      type: 'matching' as const,
      pairs: { L1: 'R2', L2: 'R1', L3: 'R3' },
    };
    const swappedRes = evaluateQuestionAnswer(q, swapped);
    expect(swappedRes.isCorrect).toBe(false);
    expect(swappedRes.itemCorrectness).toEqual({ L1: false, L2: false, L3: true });

    const extraKey = {
      type: 'matching' as const,
      pairs: { L1: 'R1', L2: 'R2', L3: 'R3', L99: 'R99' },
    };
    expect(evaluateQuestionAnswer(q, extraKey).isCorrect).toBe(false);
  });

  it('7) short_recall: requires revealed model answer and explicit self-grade', () => {
    const q = getSampleQuestion('short_recall');
    expect(
      isDraftComplete(q, { type: 'short_recall', revealed: false, selfCorrect: true }),
    ).toBe(false);
    expect(
      evaluateQuestionAnswer(q, { type: 'short_recall', revealed: false, selfCorrect: true })
        .isCorrect,
    ).toBe(false);

    expect(
      isDraftComplete(q, { type: 'short_recall', revealed: true, selfCorrect: null }),
    ).toBe(false);

    expect(
      evaluateQuestionAnswer(q, { type: 'short_recall', revealed: true, selfCorrect: true })
        .isCorrect,
    ).toBe(true);

    expect(
      evaluateQuestionAnswer(q, { type: 'short_recall', revealed: true, selfCorrect: false })
        .isCorrect,
    ).toBe(false);
  });
});

describe('Phase 9: Cloze Template Parser, Deterministic Shuffle & Cloze-Term Injection', () => {
  it('parses [[1]] and [[2]] markers alongside KaTeX expressions cleanly', () => {
    const segs = parseClozeTemplate('式 $k = A$ の傾きは [[1]] で、最大は [[2]] である。');
    expect(segs).toEqual([
      { kind: 'html', html: '式 $k = A$ の傾きは ' },
      { kind: 'blank', blankIndex: 1 },
      { kind: 'html', html: ' で、最大は ' },
      { kind: 'blank', blankIndex: 2 },
      { kind: 'html', html: ' である。' },
    ]);
  });

  it('deterministically shuffles without returning the pre-solved identity order', () => {
    const input = ['1', '2', '3'];
    const a = deterministicShuffle(input, 'sample-u01-q05', true);
    const b = deterministicShuffle(input, 'sample-u01-q05', true);
    expect(a).toEqual(b);
    expect([...a].sort()).toEqual(['1', '2', '3']);
    expect(a).not.toEqual(input);

    // 2-element edge case also avoids identity
    expect(deterministicShuffle(['A', 'B'], 'two-item-seed', true)).toEqual(['B', 'A']);
  });

  it('wraps cloze_terms in <mark> without double-wrapping existing <mark> or corrupting KaTeX math', () => {
    const raw =
      '<p>すでに <mark>活性化エネルギー</mark> を含み、さらに 触媒 により $E_a < 100$ の 触媒反応 が進む。</p>';
    const result = injectClozeTermsIntoHtml(raw, ['活性化エネルギー', '触媒']);

    // Existing <mark> must NOT be nested as <mark><mark>...</mark></mark>
    expect(result).not.toContain('<mark><mark>');
    expect(result).toContain('<mark>活性化エネルギー</mark>');
    // Unmarked occurrences become <mark>触媒</mark>
    expect(result).toContain('<mark>触媒</mark>');
    // KaTeX math with inequality remains untouched
    expect(result).toContain('$E_a < 100$');
  });

  it('preserves src/domain/ purity (no DOM, React, Dexie, or Zustand imports)', () => {
    const source = readFileSync(
      resolve(process.cwd(), 'src/domain/quizEvaluation.ts'),
      'utf8',
    );
    expect(source).not.toMatch(/from ['"]react/);
    expect(source).not.toMatch(/from ['"]dexie/);
    expect(source).not.toMatch(/from ['"]zustand/);
    expect(source).not.toMatch(/\b(window|document)\b/);
  });
});
