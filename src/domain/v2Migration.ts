// Lossless Migration Engine: StudyShelf v2.0.0 -> v3.0.0
// Pure TypeScript — zero DOM / React dependencies.

import {
  BackupV2Schema,
  UnitV2Schema,
  UnitV3Schema,
  computeDifficultyBand,
  computeSourceMetrics,
  type AbilityEntryV2,
  type BookRecord,
  type BookScoreRecord,
  type CompletedLectureRecord,
  type HistoryEntryV2,
  type ReviewCard,
  type UnitRecord,
  type UnitV2,
  type UnitV3,
} from './schema';
import { FSRS_STATE, MS_PER_DAY } from './fsrs';
import { getScoreOnlyTier } from './ranking';

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.min(max, Math.max(min, v));
}

// ============================================================================
// Unit v2.0.0 -> v3.0.0 Lossless Conversion
// ============================================================================

export function migrateUnitV2ToV3(raw: unknown): UnitV3 {
  // Idempotent: if already valid v3.0.0, return parsed v3.0.0
  const asV3 = UnitV3Schema.safeParse(raw);
  if (asV3.success) {
    return asV3.data;
  }

  const parsedV2: UnitV2 = UnitV2Schema.parse(raw);

  const migratedQuestions = parsedV2.questions.map((q) => ({
    ...q,
    difficulty_band: q.difficulty_band ?? computeDifficultyBand(q.difficulty),
    explanation: {
      core: q.explanation.core,
      distractor_analysis: q.explanation.distractor_analysis ?? '',
      takeaway: q.explanation.takeaway ?? '',
    },
  }));

  const migratedCards = parsedV2.lecture_cards.map((card) => ({
    ...card,
    memory_hook: card.memory_hook ?? '',
  }));

  const unitV3: UnitV3 = {
    schema_version: '3.0.0',
    book: parsedV2.book,
    part: parsedV2.part ?? null,
    chapter: parsedV2.chapter ?? null,
    unit: parsedV2.unit,
    source_metrics: computeSourceMetrics(migratedCards, migratedQuestions, parsedV2.source_metrics),
    lecture_cards: migratedCards,
    questions: migratedQuestions,
  };

  return UnitV3Schema.parse(unitV3);
}

// ============================================================================
// History v2 -> FSRS v5 ReviewCard Lossless Conversion
// ============================================================================

export function migrateHistoryEntryToFsrsCard(
  questionId: string,
  bookId: string,
  unitId: string,
  entry: HistoryEntryV2,
  nowMs: number = Date.now(),
): ReviewCard {
  const attempts = Math.max(0, Math.floor(entry.attempts));
  const correctCount = Math.min(attempts, Math.max(0, Math.floor(entry.correctCount)));
  const streak = Math.max(0, Math.floor(entry.streak));
  const lapses = Math.max(0, attempts - correctCount);
  const accuracy = attempts > 0 ? correctCount / attempts : 0;

  const lastReviewedAt =
    typeof entry.lastAnsweredAt === 'number' && Number.isFinite(entry.lastAnsweredAt)
      ? entry.lastAnsweredAt
      : null;

  let scheduledDays: number;
  if (
    lastReviewedAt !== null &&
    typeof entry.nextReviewAt === 'number' &&
    Number.isFinite(entry.nextReviewAt) &&
    entry.nextReviewAt > lastReviewedAt
  ) {
    scheduledDays = clamp((entry.nextReviewAt - lastReviewedAt) / MS_PER_DAY, 0.25, 3650);
  } else if (attempts === 0) {
    scheduledDays = 0;
  } else if (!entry.lastResult) {
    scheduledDays = 0.5;
  } else {
    scheduledDays = clamp(Math.pow(2.2, Math.max(0, streak - 1)) * 1.5, 1, 365);
  }

  let state = FSRS_STATE.New;
  let stability = 0;
  if (attempts > 0) {
    if (!entry.lastResult) {
      state = FSRS_STATE.Relearning;
      stability = clamp(Math.min(scheduledDays, 1.5), 0.4, 2.0);
    } else {
      state = FSRS_STATE.Review;
      const unsureFactor = entry.isUnsure ? 0.75 : 1.0;
      stability = clamp(scheduledDays * unsureFactor, 0.5, 3650);
    }
  }

  const rawDifficulty =
    5.0 +
    (1 - accuracy) * 3.5 +
    (entry.isUnsure ? 1.0 : 0) -
    Math.min(streak, 5) * 0.25;
  const difficulty = attempts > 0 ? clamp(rawDifficulty, 1, 10) : 0;

  const due =
    typeof entry.nextReviewAt === 'number' && Number.isFinite(entry.nextReviewAt)
      ? entry.nextReviewAt
      : lastReviewedAt !== null
        ? lastReviewedAt + Math.round(scheduledDays * MS_PER_DAY)
        : nowMs;

  const elapsedDays =
    lastReviewedAt !== null ? Math.max(0, (nowMs - lastReviewedAt) / MS_PER_DAY) : 0;

  return {
    questionId,
    bookId,
    unitId,
    state,
    stability: Number(stability.toFixed(6)),
    difficulty: Number(difficulty.toFixed(6)),
    elapsedDays: Number(elapsedDays.toFixed(4)),
    scheduledDays: Number(scheduledDays.toFixed(4)),
    reps: attempts,
    lapses,
    due,
    lastReviewedAt,
    masteredExcluded: false,
    totalAttempts: attempts,
    totalCorrect: correctCount,
  };
}

// ============================================================================
// Ability v2 (theta 0..100) -> BookScoreRecord (0..1000 & Unified Tier)
// ============================================================================

export function migrateAbilityToBookScore(
  bookId: string,
  ability: AbilityEntryV2,
  nowMs: number = Date.now(),
): BookScoreRecord {
  const theta = clamp(ability.theta, 0, 100);
  const score = clamp(Math.round(theta * 10), 0, 1000);
  const answeredCount = Math.max(0, Math.floor(ability.answeredCount));
  const tier = getScoreOnlyTier(score, answeredCount);

  return {
    bookId,
    score,
    tier,
    theta: Number(theta.toFixed(4)),
    rd: clamp(ability.rd, 6, 35),
    answeredCount,
    uniqueSolvedIds: Array.from(new Set(ability.uniqueSolvedIds)),
    highDiffAttempts: Math.max(0, Math.floor(ability.highDiffAttempts ?? 0)),
    highDiffCorrect: Math.max(0, Math.floor(ability.highDiffCorrect ?? 0)),
    assessmentCount: 0,
    updatedAt: ability.lastUpdatedAt ?? nowMs,
  };
}

// ============================================================================
// Full Backup v2.0.0 -> v3.0.0 Lossless Migration
// ============================================================================

export interface MigratedV3Dataset {
  sourceVersion: '2.0.0';
  exportedAt: string | null;
  books: BookRecord[];
  units: UnitRecord[];
  reviewCards: ReviewCard[];
  completedLectures: CompletedLectureRecord[];
  bookScores: BookScoreRecord[];
  unmappedHistoryIds: string[];
  stats: {
    bookCount: number;
    unitCount: number;
    lectureCardCount: number;
    questionCount: number;
    svgCount: number;
    historyCount: number;
    completedLectureCount: number;
  };
}

export function migrateBackupV2ToV3(raw: unknown, nowMs: number = Date.now()): MigratedV3Dataset {
  const backup = BackupV2Schema.parse(raw);
  const state = backup.state;
  const fallbackTs = state.updatedAt ?? nowMs;

  const books: BookRecord[] = [];
  const units: UnitRecord[] = [];

  // Lookup indexes so history & completedLectures link cleanly to exact bookId & unitId
  const questionOwnerIndex = new Map<string, { bookId: string; unitId: string }>();
  const unitOwnerIndex = new Map<string, string>(); // unitId -> bookId

  let lectureCardCount = 0;
  let questionCount = 0;
  let svgCount = 0;

  for (const [bookKey, bookV2] of Object.entries(state.books)) {
    const bookId = bookV2.book_id || bookKey;
    books.push({
      bookId,
      title: bookV2.title,
      shortTitle: bookV2.short_title,
      themeColor: bookV2.theme_color,
      structureType: bookV2.structure_type,
      createdAt: bookV2.createdAt ?? fallbackTs,
      updatedAt: bookV2.updatedAt ?? fallbackTs,
      deletedAt: null,
    });

    const rawUnits = Array.isArray(bookV2.units) ? bookV2.units : Object.values(bookV2.units);
    for (const unitV2 of rawUnits) {
      const migratedUnit = migrateUnitV2ToV3(unitV2);
      const unitId = migratedUnit.unit.unit_id;
      const unitUpdatedAt = migratedUnit.unit.updatedAt ?? bookV2.updatedAt ?? fallbackTs;

      units.push({
        unitId,
        bookId,
        data: migratedUnit,
        updatedAt: unitUpdatedAt,
        deletedAt: null,
      });

      unitOwnerIndex.set(unitId, bookId);
      lectureCardCount += migratedUnit.lecture_cards.length;
      questionCount += migratedUnit.questions.length;

      for (const lc of migratedUnit.lecture_cards) {
        if (lc.stimulus?.type === 'svg') svgCount += 1;
      }
      for (const q of migratedUnit.questions) {
        questionOwnerIndex.set(q.question_id, { bookId, unitId });
        if (q.stimulus?.type === 'svg') svgCount += 1;
      }
    }
  }

  // Migrate progress.history -> ReviewCard[]
  const reviewCards: ReviewCard[] = [];
  const unmappedHistoryIds: string[] = [];

  for (const [questionId, historyEntry] of Object.entries(state.progress.history)) {
    const owner = questionOwnerIndex.get(questionId);
    const bookId = owner?.bookId ?? books[0]?.bookId ?? 'unknown';
    const unitId = owner?.unitId ?? 'unknown';
    if (!owner) {
      unmappedHistoryIds.push(questionId);
    }
    reviewCards.push(
      migrateHistoryEntryToFsrsCard(questionId, bookId, unitId, historyEntry, fallbackTs),
    );
  }

  // Migrate progress.completedLectures -> CompletedLectureRecord[]
  const completedLectures: CompletedLectureRecord[] = [];
  for (const [unitId, completedAt] of Object.entries(state.progress.completedLectures)) {
    const bookId = unitOwnerIndex.get(unitId) ?? books[0]?.bookId ?? 'unknown';
    completedLectures.push({
      unitId,
      bookId,
      completedAt,
    });
  }

  // Migrate progress.abilities ("book:<bookId>") -> BookScoreRecord[]
  const bookScores: BookScoreRecord[] = [];
  const scoredBookIds = new Set<string>();

  for (const [abilityKey, abilityEntry] of Object.entries(state.progress.abilities)) {
    if (abilityKey.startsWith('book:')) {
      const bookId = abilityKey.slice('book:'.length);
      bookScores.push(migrateAbilityToBookScore(bookId, abilityEntry, fallbackTs));
      scoredBookIds.add(bookId);
    }
  }

  // Ensure every migrated book has a BookScoreRecord
  for (const book of books) {
    if (!scoredBookIds.has(book.bookId)) {
      bookScores.push({
        bookId: book.bookId,
        score: 0,
        tier: 'Unranked',
        theta: 35,
        rd: 25,
        answeredCount: 0,
        uniqueSolvedIds: [],
        highDiffAttempts: 0,
        highDiffCorrect: 0,
        assessmentCount: 0,
        updatedAt: fallbackTs,
      });
    }
  }

  return {
    sourceVersion: '2.0.0',
    exportedAt: backup.exported_at ?? null,
    books,
    units,
    reviewCards,
    completedLectures,
    bookScores,
    unmappedHistoryIds,
    stats: {
      bookCount: books.length,
      unitCount: units.length,
      lectureCardCount,
      questionCount,
      svgCount,
      historyCount: reviewCards.length,
      completedLectureCount: completedLectures.length,
    },
  };
}
