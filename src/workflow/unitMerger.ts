// Split-Dense Mode Unit Merger
// Pure TypeScript — depends ONLY on src/domain/ and src/workflow/jsonCleaner.ts.

import {
  LectureCardV2Schema,
  LectureCardV3Schema,
  QuestionV2Schema,
  QuestionV3Schema,
  UnitV2Schema,
  UnitV3Schema,
  computeDifficultyBand,
  computeSourceMetrics,
  type LectureCardV3,
  type QuestionV3,
  type SourceMetrics,
  type UnitV3,
} from '../domain/schema';
import { migrateUnitV2ToV3 } from '../domain/v2Migration';
import { lintUnit, type LintReport } from '../domain/questionLinter';
import { cleanAndParseJson } from './jsonCleaner';

export type MergeConflictStrategy = 'rename' | 'error';

export interface MergeConflict {
  kind: 'duplicate_card_id' | 'duplicate_question_id' | 'unit_id_mismatch' | 'book_id_mismatch';
  partIndex: number;
  originalId: string;
  resolvedId?: string;
  message: string;
}

export interface MergedPartSummary {
  partIndex: number;
  sourceVersion: '3.0.0' | '2.0.0' | 'partial';
  cardCount: number;
  questionCount: number;
  cleanerFixes: string[];
}

export interface MergeUnitsOptions {
  /** How to handle duplicate card_id / question_id across parts (default: 'rename') */
  conflictStrategy?: MergeConflictStrategy;
  /** Reject merge if a continuation part explicitly declares a different unit_id (default: false -> warn) */
  strictUnitIdMatch?: boolean;
}

export type MergeUnitsResult =
  | {
      ok: true;
      unit: UnitV3;
      conflicts: MergeConflict[];
      partSummaries: MergedPartSummary[];
      lintReport: LintReport;
    }
  | {
      ok: false;
      error: string;
      conflicts: MergeConflict[];
      partErrors?: string[];
    };

// ============================================================================
// Helpers: Normalize Base Part & Continuation Parts (v3 / v2 / Minimal Meta)
// ============================================================================

function parseInputPiece(
  raw: string | unknown,
  partIndex: number,
  target: 'unit' | 'auto',
): { ok: true; data: unknown; fixes: string[] } | { ok: false; error: string } {
  if (typeof raw === 'string') {
    const cleaned = cleanAndParseJson(raw, { target });
    if (!cleaned.ok) {
      return {
        ok: false,
        error: `Part ${partIndex + 1} のJSON解析に失敗しました: ${cleaned.error}`,
      };
    }
    return { ok: true, data: cleaned.data, fixes: cleaned.appliedFixes };
  }
  if (raw === null || raw === undefined || typeof raw !== 'object') {
    return {
      ok: false,
      error: `Part ${partIndex + 1} が有効なJSONオブジェクトまたは配列ではありません。`,
    };
  }
  return { ok: true, data: raw, fixes: [] };
}

function normalizeBasePart(rawObj: unknown): {
  ok: true;
  unit: UnitV3;
  sourceVersion: '3.0.0' | '2.0.0';
} | {
  ok: false;
  error: string;
} {
  // Exact v3.0.0
  const v3 = UnitV3Schema.safeParse(rawObj);
  if (v3.success) {
    return { ok: true, unit: structuredClone(v3.data), sourceVersion: '3.0.0' };
  }

  // Exact v2.0.0
  const v2 = UnitV2Schema.safeParse(rawObj);
  if (v2.success) {
    return { ok: true, unit: migrateUnitV2ToV3(v2.data), sourceVersion: '2.0.0' };
  }

  // Relaxed Part 1: source_metrics or questions might be omitted in split Part 1
  if (rawObj && typeof rawObj === 'object' && !Array.isArray(rawObj)) {
    const obj = rawObj as Record<string, unknown>;
    const rawVersion = obj['schema_version'];
    if (obj['book'] && obj['unit']) {
      const candidate = {
        ...obj,
        schema_version: rawVersion === '2.0.0' ? '2.0.0' : '3.0.0',
        lecture_cards: Array.isArray(obj['lecture_cards']) ? obj['lecture_cards'] : [],
        questions: Array.isArray(obj['questions']) ? obj['questions'] : [],
        source_metrics:
          obj['source_metrics'] && typeof obj['source_metrics'] === 'object'
            ? {
                source_pages: 0,
                estimated_char_count: 0,
                key_concepts_count: 0,
                key_concepts: [],
                total_cards: 0,
                total_questions: 0,
                difficulty_summary: {
                  min: 0,
                  max: 0,
                  avg: 0,
                  bands: { basic: 0, standard: 0, advanced: 0 },
                },
                type_distribution: {},
                ...(obj['source_metrics'] as Record<string, unknown>),
              }
            : computeSourceMetrics([], []),
      };

      if (candidate.schema_version === '2.0.0') {
        const relaxedV2 = UnitV2Schema.safeParse(candidate);
        if (relaxedV2.success) {
          return { ok: true, unit: migrateUnitV2ToV3(relaxedV2.data), sourceVersion: '2.0.0' };
        }
      } else {
        const relaxedV3 = UnitV3Schema.safeParse(candidate);
        if (relaxedV3.success) {
          return { ok: true, unit: structuredClone(relaxedV3.data), sourceVersion: '3.0.0' };
        }
      }
    }
  }

  const issues = v3.error.issues
    .slice(0, 8)
    .map((iss) => `${iss.path.join('.') || '(root)'}: ${iss.message}`)
    .join('; ');
  return {
    ok: false,
    error: `Part 1 は書籍・単元メタデータを含む正の単元JSONである必要があります: ${issues}`,
  };
}

interface ExtractedContinuationPart {
  sourceVersion: '3.0.0' | '2.0.0' | 'partial';
  declaredUnitId?: string;
  declaredBookId?: string;
  cards: LectureCardV3[];
  questions: QuestionV3[];
  keyConcepts: string[];
  sourcePages?: number;
  estimatedCharCount?: number;
}

function parseCardList(rawCards: unknown[]): { cards: LectureCardV3[]; errors: string[] } {
  const cards: LectureCardV3[] = [];
  const errors: string[] = [];

  rawCards.forEach((rawCard, idx) => {
    const v3 = LectureCardV3Schema.safeParse(rawCard);
    if (v3.success) {
      cards.push(structuredClone(v3.data));
      return;
    }
    const v2 = LectureCardV2Schema.safeParse(rawCard);
    if (v2.success) {
      cards.push({
        ...structuredClone(v2.data),
        memory_hook: v2.data.memory_hook ?? '',
      });
      return;
    }
    const detail = v3.error.issues
      .slice(0, 4)
      .map((iss) => `${iss.path.join('.') || '(card)'}: ${iss.message}`)
      .join('; ');
    errors.push(`lecture_cards[${idx}]: ${detail}`);
  });

  return { cards, errors };
}

function parseQuestionList(rawQuestions: unknown[]): { questions: QuestionV3[]; errors: string[] } {
  const questions: QuestionV3[] = [];
  const errors: string[] = [];

  rawQuestions.forEach((rawQ, idx) => {
    const v3 = QuestionV3Schema.safeParse(rawQ);
    if (v3.success) {
      questions.push(structuredClone(v3.data));
      return;
    }
    const v2 = QuestionV2Schema.safeParse(rawQ);
    if (v2.success) {
      questions.push({
        ...structuredClone(v2.data),
        difficulty_band: v2.data.difficulty_band ?? computeDifficultyBand(v2.data.difficulty),
        explanation: {
          core: v2.data.explanation.core,
          distractor_analysis: v2.data.explanation.distractor_analysis ?? '',
          takeaway: v2.data.explanation.takeaway ?? '',
        },
      });
      return;
    }
    const detail = v3.error.issues
      .slice(0, 4)
      .map((iss) => `${iss.path.join('.') || '(question)'}: ${iss.message}`)
      .join('; ');
    errors.push(`questions[${idx}]: ${detail}`);
  });

  return { questions, errors };
}

function extractContinuationPart(
  rawData: unknown,
  partIndex: number,
): { ok: true; part: ExtractedContinuationPart } | { ok: false; error: string } {
  // Raw array of questions
  if (Array.isArray(rawData)) {
    const parsedQ = parseQuestionList(rawData);
    if (parsedQ.errors.length > 0) {
      return {
        ok: false,
        error: `Part ${partIndex + 1} の問題配列に不正なデータがあります: ${parsedQ.errors.join(' / ')}`,
      };
    }
    return {
      ok: true,
      part: {
        sourceVersion: 'partial',
        cards: [],
        questions: parsedQ.questions,
        keyConcepts: [],
      },
    };
  }

  if (!rawData || typeof rawData !== 'object') {
    return {
      ok: false,
      error: `Part ${partIndex + 1} はJSONオブジェクトまたは問題配列である必要があります。`,
    };
  }

  // Full v3.0.0 unit
  const fullV3 = UnitV3Schema.safeParse(rawData);
  if (fullV3.success) {
    return {
      ok: true,
      part: {
        sourceVersion: '3.0.0',
        declaredUnitId: fullV3.data.unit.unit_id,
        declaredBookId: fullV3.data.book.book_id,
        cards: structuredClone(fullV3.data.lecture_cards),
        questions: structuredClone(fullV3.data.questions),
        keyConcepts: fullV3.data.source_metrics.key_concepts ?? [],
        sourcePages: fullV3.data.source_metrics.source_pages,
        estimatedCharCount: fullV3.data.source_metrics.estimated_char_count,
      },
    };
  }

  // Full v2.0.0 unit
  const fullV2 = UnitV2Schema.safeParse(rawData);
  if (fullV2.success) {
    const migrated = migrateUnitV2ToV3(fullV2.data);
    return {
      ok: true,
      part: {
        sourceVersion: '2.0.0',
        declaredUnitId: migrated.unit.unit_id,
        declaredBookId: migrated.book.book_id,
        cards: migrated.lecture_cards,
        questions: migrated.questions,
        keyConcepts: migrated.source_metrics.key_concepts ?? [],
        sourcePages: migrated.source_metrics.source_pages,
        estimatedCharCount: migrated.source_metrics.estimated_char_count,
      },
    };
  }

  // Partial / minimal-meta continuation JSON
  const obj = rawData as Record<string, unknown>;
  const rawCards = Array.isArray(obj['lecture_cards']) ? obj['lecture_cards'] : [];
  const rawQuestions = Array.isArray(obj['questions']) ? obj['questions'] : [];

  if (rawCards.length === 0 && rawQuestions.length === 0) {
    return {
      ok: false,
      error: `Part ${partIndex + 1} に lecture_cards または questions が含まれていません。`,
    };
  }

  const parsedCards = parseCardList(rawCards);
  const parsedQuestions = parseQuestionList(rawQuestions);
  const combinedErrors = [...parsedCards.errors, ...parsedQuestions.errors];
  if (combinedErrors.length > 0) {
    return {
      ok: false,
      error: `Part ${partIndex + 1} にスキーマ違反があります: ${combinedErrors.join(' / ')}`,
    };
  }

  const unitField =
    obj['unit'] && typeof obj['unit'] === 'object'
      ? (obj['unit'] as Record<string, unknown>)
      : null;
  const bookField =
    obj['book'] && typeof obj['book'] === 'object'
      ? (obj['book'] as Record<string, unknown>)
      : null;

  const declaredUnitId =
    typeof unitField?.['unit_id'] === 'string'
      ? unitField['unit_id']
      : typeof obj['unit_id'] === 'string'
        ? obj['unit_id']
        : undefined;

  const declaredBookId =
    typeof bookField?.['book_id'] === 'string'
      ? bookField['book_id']
      : typeof obj['book_id'] === 'string'
        ? obj['book_id']
        : undefined;

  const smField =
    obj['source_metrics'] && typeof obj['source_metrics'] === 'object'
      ? (obj['source_metrics'] as Record<string, unknown>)
      : null;
  const keyConcepts = Array.isArray(smField?.['key_concepts'])
    ? smField!['key_concepts'].filter((k): k is string => typeof k === 'string')
    : [];

  const sourceVersion =
    obj['schema_version'] === '2.0.0'
      ? '2.0.0'
      : obj['schema_version'] === '3.0.0'
        ? '3.0.0'
        : 'partial';

  return {
    ok: true,
    part: {
      sourceVersion,
      declaredUnitId,
      declaredBookId,
      cards: parsedCards.cards,
      questions: parsedQuestions.questions,
      keyConcepts,
      sourcePages:
        typeof smField?.['source_pages'] === 'number' ? smField['source_pages'] : undefined,
      estimatedCharCount:
        typeof smField?.['estimated_char_count'] === 'number'
          ? smField['estimated_char_count']
          : undefined,
    },
  };
}

function makeUniqueId(baseId: string, usedIds: ReadonlySet<string>, partIndex: number): string {
  const firstCandidate = `${baseId}-p${partIndex + 1}`;
  if (!usedIds.has(firstCandidate)) {
    return firstCandidate;
  }
  let suffix = 2;
  while (usedIds.has(`${firstCandidate}-${suffix}`)) {
    suffix += 1;
  }
  return `${firstCandidate}-${suffix}`;
}

// ============================================================================
// Main Public API: mergeSplitUnits
// ============================================================================

/**
 * Merges multiple split-dense parts (e.g. Part 1 lecture + Part 2 basic/standard +
 * Part 3 advanced/charts) into a single canonical v3.0.0 unit using Part 1 as the
 * authoritative metadata source. Supports mixed v2.0.0/v3.0.0 parts and minimal-meta
 * continuation parts, detects/resolves ID duplicates, and recomputes `source_metrics`.
 */
export function mergeSplitUnits(
  rawParts: ReadonlyArray<string | unknown>,
  options?: MergeUnitsOptions,
): MergeUnitsResult {
  const conflictStrategy: MergeConflictStrategy = options?.conflictStrategy ?? 'rename';
  const strictUnitIdMatch = options?.strictUnitIdMatch ?? false;

  if (rawParts.length === 0) {
    return {
      ok: false,
      error: '結合するパーツが指定されていません。',
      conflicts: [],
    };
  }

  // Parse Part 1 as canonical base
  const parsedFirst = parseInputPiece(rawParts[0], 0, 'unit');
  if (!parsedFirst.ok) {
    return {
      ok: false,
      error: parsedFirst.error,
      conflicts: [],
      partErrors: [parsedFirst.error],
    };
  }

  const baseNorm = normalizeBasePart(parsedFirst.data);
  if (!baseNorm.ok) {
    return {
      ok: false,
      error: baseNorm.error,
      conflicts: [],
      partErrors: [baseNorm.error],
    };
  }

  const baseUnit = baseNorm.unit;
  const conflicts: MergeConflict[] = [];
  const partSummaries: MergedPartSummary[] = [
    {
      partIndex: 0,
      sourceVersion: baseNorm.sourceVersion,
      cardCount: baseUnit.lecture_cards.length,
      questionCount: baseUnit.questions.length,
      cleanerFixes: parsedFirst.fixes,
    },
  ];

  const mergedCards: LectureCardV3[] = [];
  const mergedQuestions: QuestionV3[] = [];
  const usedCardIds = new Set<string>();
  const usedQuestionIds = new Set<string>();
  const keyConceptsSet = new Set<string>(baseUnit.source_metrics.key_concepts ?? []);

  let sourcePages = baseUnit.source_metrics.source_pages ?? 0;
  let estimatedCharCount = baseUnit.source_metrics.estimated_char_count ?? 0;

  // Register Part 1 cards & questions (also check internal duplicates within Part 1)
  for (const card of baseUnit.lecture_cards) {
    let cardId = card.card_id;
    if (usedCardIds.has(cardId)) {
      const resolvedId = makeUniqueId(cardId, usedCardIds, 0);
      conflicts.push({
        kind: 'duplicate_card_id',
        partIndex: 0,
        originalId: cardId,
        resolvedId: conflictStrategy === 'rename' ? resolvedId : undefined,
        message: `Part 1 内で card_id "${cardId}" が重複しています。`,
      });
      if (conflictStrategy === 'rename') {
        cardId = resolvedId;
      }
    }
    usedCardIds.add(cardId);
    mergedCards.push({ ...card, card_id: cardId });
  }

  for (const q of baseUnit.questions) {
    let qId = q.question_id;
    if (usedQuestionIds.has(qId)) {
      const resolvedId = makeUniqueId(qId, usedQuestionIds, 0);
      conflicts.push({
        kind: 'duplicate_question_id',
        partIndex: 0,
        originalId: qId,
        resolvedId: conflictStrategy === 'rename' ? resolvedId : undefined,
        message: `Part 1 内で question_id "${qId}" が重複しています。`,
      });
      if (conflictStrategy === 'rename') {
        qId = resolvedId;
      }
    }
    usedQuestionIds.add(qId);
    mergedQuestions.push({ ...q, question_id: qId });
  }

  // Process Part 2..N
  const partErrors: string[] = [];
  for (let i = 1; i < rawParts.length; i += 1) {
    const parsedPiece = parseInputPiece(rawParts[i], i, 'auto');
    if (!parsedPiece.ok) {
      partErrors.push(parsedPiece.error);
      continue;
    }

    const extracted = extractContinuationPart(parsedPiece.data, i);
    if (!extracted.ok) {
      partErrors.push(extracted.error);
      continue;
    }

    const part = extracted.part;

    if (part.declaredBookId && part.declaredBookId !== baseUnit.book.book_id) {
      conflicts.push({
        kind: 'book_id_mismatch',
        partIndex: i,
        originalId: part.declaredBookId,
        resolvedId: baseUnit.book.book_id,
        message: `Part ${i + 1} の book_id ("${part.declaredBookId}") が Part 1 ("${baseUnit.book.book_id}") と異なります（Part 1 を正として結合）。`,
      });
    }

    if (part.declaredUnitId && part.declaredUnitId !== baseUnit.unit.unit_id) {
      conflicts.push({
        kind: 'unit_id_mismatch',
        partIndex: i,
        originalId: part.declaredUnitId,
        resolvedId: baseUnit.unit.unit_id,
        message: `Part ${i + 1} の unit_id ("${part.declaredUnitId}") が Part 1 ("${baseUnit.unit.unit_id}") と異なります。`,
      });
      if (strictUnitIdMatch) {
        partErrors.push(
          `Part ${i + 1} の unit_id ("${part.declaredUnitId}") が Part 1 ("${baseUnit.unit.unit_id}") と一致しません。`,
        );
        continue;
      }
    }

    for (const card of part.cards) {
      let cardId = card.card_id;
      if (usedCardIds.has(cardId)) {
        const resolvedId = makeUniqueId(cardId, usedCardIds, i);
        conflicts.push({
          kind: 'duplicate_card_id',
          partIndex: i,
          originalId: cardId,
          resolvedId: conflictStrategy === 'rename' ? resolvedId : undefined,
          message: `Part ${i + 1} の card_id "${cardId}" が重複しています${conflictStrategy === 'rename' ? `（"${resolvedId}" へ自動改名）` : ''}。`,
        });
        if (conflictStrategy === 'rename') {
          cardId = resolvedId;
        }
      }
      usedCardIds.add(cardId);
      mergedCards.push({ ...card, card_id: cardId });
    }

    for (const q of part.questions) {
      let qId = q.question_id;
      if (usedQuestionIds.has(qId)) {
        const resolvedId = makeUniqueId(qId, usedQuestionIds, i);
        conflicts.push({
          kind: 'duplicate_question_id',
          partIndex: i,
          originalId: qId,
          resolvedId: conflictStrategy === 'rename' ? resolvedId : undefined,
          message: `Part ${i + 1} の question_id "${qId}" が重複しています${conflictStrategy === 'rename' ? `（"${resolvedId}" へ自動改名）` : ''}。`,
        });
        if (conflictStrategy === 'rename') {
          qId = resolvedId;
        }
      }
      usedQuestionIds.add(qId);
      mergedQuestions.push({ ...q, question_id: qId });
    }

    for (const kc of part.keyConcepts) {
      const trimmedKc = kc.trim();
      if (trimmedKc) keyConceptsSet.add(trimmedKc);
    }
    if (part.sourcePages && part.sourcePages > sourcePages) {
      sourcePages = part.sourcePages;
    }
    if (part.estimatedCharCount && part.estimatedCharCount > estimatedCharCount) {
      estimatedCharCount = part.estimatedCharCount;
    }

    partSummaries.push({
      partIndex: i,
      sourceVersion: part.sourceVersion,
      cardCount: part.cards.length,
      questionCount: part.questions.length,
      cleanerFixes: parsedPiece.fixes,
    });
  }

  if (partErrors.length > 0) {
    return {
      ok: false,
      error: partErrors.join('\n'),
      conflicts,
      partErrors,
    };
  }

  if (
    conflictStrategy === 'error' &&
    conflicts.some(
      (c) => c.kind === 'duplicate_card_id' || c.kind === 'duplicate_question_id',
    )
  ) {
    return {
      ok: false,
      error: 'パーツ間で重複した card_id / question_id が検出されたため結合を中止しました。',
      conflicts,
    };
  }

  // Normalize sequential card order (1..N)
  const orderedCards = mergedCards.map((card, idx) => ({
    ...card,
    order: idx + 1,
  }));

  const existingMetricsPartial: Partial<SourceMetrics> = {
    source_pages: sourcePages,
    estimated_char_count: estimatedCharCount,
    key_concepts: Array.from(keyConceptsSet),
  };

  const mergedUnit: UnitV3 = UnitV3Schema.parse({
    ...baseUnit,
    schema_version: '3.0.0',
    lecture_cards: orderedCards,
    questions: mergedQuestions,
    source_metrics: computeSourceMetrics(orderedCards, mergedQuestions, existingMetricsPartial),
  });

  const lintReport = lintUnit(mergedUnit);

  return {
    ok: true,
    unit: mergedUnit,
    conflicts,
    partSummaries,
    lintReport,
  };
}
