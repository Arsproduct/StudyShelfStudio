import {
  DEFAULT_APP_SETTINGS,
  UnitV3Schema,
  computeDifficultyBand,
  computeSourceMetrics,
  type AppSettings,
  type BookRecord,
  type BookScoreRecord,
  type CompletedLectureRecord,
  type DailyStat,
  type FsrsRating,
  type QuestionV3,
  type ReviewCard,
  type StudyLog,
  type UnitRecord,
  type UnitV3,
} from '../domain/schema';
import { createNewReviewCard, reviewCard as fsrsReviewCard } from '../domain/fsrs';
import {
  applyAssessmentResults,
  createInitialBookScore,
  recordPracticeAnswer,
  type AssessmentItemResult,
} from '../domain/ranking';
import {
  calculateAnswerXp,
  calculateLectureXp,
  formatLocalDateKey,
} from '../domain/gamification';
import {
  createLocalSnapshot,
  db,
  generateUuid,
  readSnapshotPayload,
  type SnapshotPayload,
  type StudyShelfDB,
} from './db';

// ============================================================================
// Sync Meta & Device Identity
// ============================================================================

export async function getSyncMetaValue<T>(
  key: string,
  dbInstance: StudyShelfDB = db,
): Promise<T | undefined> {
  const rec = await dbInstance.syncMeta.get(key);
  return rec ? (rec.value as T) : undefined;
}

export async function setSyncMetaValue<T>(
  key: string,
  value: T,
  dbInstance: StudyShelfDB = db,
  nowMs: number = Date.now(),
): Promise<void> {
  await dbInstance.syncMeta.put({ key, value, updatedAt: nowMs });
}

export async function getOrCreateDeviceId(
  dbInstance: StudyShelfDB = db,
  nowMs: number = Date.now(),
): Promise<string> {
  const existing = await getSyncMetaValue<string>('deviceId', dbInstance);
  if (existing && existing.trim().length > 0) {
    return existing;
  }
  const created = `dev-${generateUuid().slice(0, 12)}`;
  await setSyncMetaValue('deviceId', created, dbInstance, nowMs);
  return created;
}

// ============================================================================
// Settings Operations
// ============================================================================

export async function getAppSettings(
  dbInstance: StudyShelfDB = db,
): Promise<AppSettings> {
  const rec = await dbInstance.settings.get('app');
  if (!rec) return { ...DEFAULT_APP_SETTINGS };
  return { ...DEFAULT_APP_SETTINGS, ...rec.value };
}

export async function updateAppSettings(
  patch: Partial<AppSettings>,
  dbInstance: StudyShelfDB = db,
  nowMs: number = Date.now(),
): Promise<AppSettings> {
  const current = await getAppSettings(dbInstance);
  const next: AppSettings = { ...current, ...patch };
  await dbInstance.settings.put({ key: 'app', value: next, updatedAt: nowMs });
  return next;
}

// ============================================================================
// Books & Units CRUD (Tombstone-Aware for Conflict-Safe Sync)
// ============================================================================

export async function listActiveBooks(
  dbInstance: StudyShelfDB = db,
): Promise<BookRecord[]> {
  const all = await dbInstance.books.toArray();
  return all
    .filter((b) => b.deletedAt == null)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function listActiveUnitsByBook(
  bookId: string,
  dbInstance: StudyShelfDB = db,
): Promise<UnitRecord[]> {
  const units = await dbInstance.units.where('bookId').equals(bookId).toArray();
  return units
    .filter((u) => u.deletedAt == null)
    .sort((a, b) => {
      const partDiff = (a.data.part?.order ?? 0) - (b.data.part?.order ?? 0);
      if (partDiff !== 0) return partDiff;
      const chDiff = (a.data.chapter?.order ?? 0) - (b.data.chapter?.order ?? 0);
      if (chDiff !== 0) return chDiff;
      return a.data.unit.order - b.data.unit.order;
    });
}

export async function getUnitById(
  unitId: string,
  dbInstance: StudyShelfDB = db,
): Promise<UnitRecord | undefined> {
  const rec = await dbInstance.units.get(unitId);
  if (!rec || rec.deletedAt != null) return undefined;
  return rec;
}

export async function upsertUnit(
  rawUnit: UnitV3,
  options: { nowMs?: number } = {},
  dbInstance: StudyShelfDB = db,
): Promise<{ book: BookRecord; unit: UnitRecord }> {
  const validated = UnitV3Schema.parse(rawUnit);
  const nowMs = options.nowMs ?? Date.now();
  const bookId = validated.book.book_id;
  const unitId = validated.unit.unit_id;

  return dbInstance.transaction(
    'rw',
    [dbInstance.books, dbInstance.units, dbInstance.bookScores],
    async () => {
      const existingBook = await dbInstance.books.get(bookId);
      const book: BookRecord = {
        bookId,
        title: validated.book.title,
        shortTitle: validated.book.short_title,
        themeColor: validated.book.theme_color,
        structureType: validated.book.structure_type,
        createdAt: existingBook?.createdAt ?? nowMs,
        updatedAt: nowMs,
        deletedAt: null,
      };
      await dbInstance.books.put(book);

      const unitData: UnitV3 = {
        ...validated,
        unit: {
          ...validated.unit,
          updatedAt: nowMs,
        },
      };
      const unit: UnitRecord = {
        unitId,
        bookId,
        data: unitData,
        updatedAt: nowMs,
        deletedAt: null,
      };
      await dbInstance.units.put(unit);

      const existingScore = await dbInstance.bookScores.get(bookId);
      if (!existingScore) {
        await dbInstance.bookScores.put(createInitialBookScore(bookId, nowMs));
      }

      return { book, unit };
    },
  );
}

export async function upsertUnitsBulk(
  rawUnits: ReadonlyArray<UnitV3>,
  options: { nowMs?: number } = {},
  dbInstance: StudyShelfDB = db,
): Promise<{ bookCount: number; unitCount: number }> {
  const nowMs = options.nowMs ?? Date.now();
  const validatedUnits = rawUnits.map((u) => UnitV3Schema.parse(u));
  const touchedBooks = new Set<string>();

  await dbInstance.transaction(
    'rw',
    [dbInstance.books, dbInstance.units, dbInstance.bookScores],
    async () => {
      for (const validated of validatedUnits) {
        const bookId = validated.book.book_id;
        touchedBooks.add(bookId);

        const existingBook = await dbInstance.books.get(bookId);
        await dbInstance.books.put({
          bookId,
          title: validated.book.title,
          shortTitle: validated.book.short_title,
          themeColor: validated.book.theme_color,
          structureType: validated.book.structure_type,
          createdAt: existingBook?.createdAt ?? nowMs,
          updatedAt: nowMs,
          deletedAt: null,
        });

        await dbInstance.units.put({
          unitId: validated.unit.unit_id,
          bookId,
          data: {
            ...validated,
            unit: { ...validated.unit, updatedAt: nowMs },
          },
          updatedAt: nowMs,
          deletedAt: null,
        });

        const existingScore = await dbInstance.bookScores.get(bookId);
        if (!existingScore) {
          await dbInstance.bookScores.put(createInitialBookScore(bookId, nowMs));
        }
      }
    },
  );

  return { bookCount: touchedBooks.size, unitCount: validatedUnits.length };
}

export async function updateBookMetadata(
  bookId: string,
  patch: {
    title?: string;
    shortTitle?: string;
    themeColor?: string;
  },
  nowMs: number = Date.now(),
  dbInstance: StudyShelfDB = db,
): Promise<BookRecord> {
  return dbInstance.transaction('rw', [dbInstance.books, dbInstance.units], async () => {
    const existing = await dbInstance.books.get(bookId);
    if (!existing || existing.deletedAt !== null) {
      throw new Error(`教材が見つかりません: ${bookId}`);
    }

    const nextTitle = patch.title?.trim() || existing.title;
    const nextShortTitle = patch.shortTitle?.trim() || existing.shortTitle;
    const nextThemeColor = patch.themeColor?.trim() || existing.themeColor;

    const updatedBook: BookRecord = {
      ...existing,
      title: nextTitle,
      shortTitle: nextShortTitle,
      themeColor: nextThemeColor,
      updatedAt: nowMs,
    };
    await dbInstance.books.put(updatedBook);

    // Keep embedded book metadata in each active unit consistent for exports & sync
    const units = await dbInstance.units.where('bookId').equals(bookId).toArray();
    for (const u of units) {
      if (u.deletedAt !== null) continue;
      await dbInstance.units.put({
        ...u,
        updatedAt: nowMs,
        data: {
          ...u.data,
          book: {
            ...u.data.book,
            title: nextTitle,
            short_title: nextShortTitle,
            theme_color: nextThemeColor,
          },
        },
      });
    }

    return updatedBook;
  });
}

export async function softDeleteBook(
  bookId: string,
  nowMs: number = Date.now(),
  dbInstance: StudyShelfDB = db,
): Promise<void> {
  await dbInstance.transaction('rw', [dbInstance.books, dbInstance.units], async () => {
    const existing = await dbInstance.books.get(bookId);
    if (existing) {
      await dbInstance.books.put({
        ...existing,
        updatedAt: nowMs,
        deletedAt: nowMs,
      });
    }
    const units = await dbInstance.units.where('bookId').equals(bookId).toArray();
    for (const u of units) {
      await dbInstance.units.put({
        ...u,
        updatedAt: nowMs,
        deletedAt: nowMs,
      });
    }
  });
}

export async function softDeleteUnit(
  unitId: string,
  nowMs: number = Date.now(),
  dbInstance: StudyShelfDB = db,
): Promise<void> {
  await dbInstance.transaction('rw', [dbInstance.books, dbInstance.units], async () => {
    const existing = await dbInstance.units.get(unitId);
    if (!existing) return;
    await dbInstance.units.put({
      ...existing,
      updatedAt: nowMs,
      deletedAt: nowMs,
    });
    const book = await dbInstance.books.get(existing.bookId);
    if (book) {
      await dbInstance.books.put({ ...book, updatedAt: nowMs });
    }
  });
}

export async function updateQuestionInUnit(
  unitId: string,
  updatedQuestion: QuestionV3,
  nowMs: number = Date.now(),
  dbInstance: StudyShelfDB = db,
): Promise<UnitRecord> {
  return dbInstance.transaction('rw', [dbInstance.books, dbInstance.units], async () => {
    const existing = await dbInstance.units.get(unitId);
    if (!existing || existing.deletedAt !== null) {
      throw new Error(`単元が見つかりません: ${unitId}`);
    }

    const idx = existing.data.questions.findIndex(
      (q) => q.question_id === updatedQuestion.question_id,
    );
    if (idx === -1) {
      throw new Error(`問題が見つかりません: ${updatedQuestion.question_id}`);
    }

    const normalizedQuestion: QuestionV3 = {
      ...updatedQuestion,
      difficulty_band: computeDifficultyBand(updatedQuestion.difficulty),
    };

    const nextQuestions = [...existing.data.questions];
    nextQuestions[idx] = normalizedQuestion;

    const nextUnitData: UnitV3 = UnitV3Schema.parse({
      ...existing.data,
      unit: { ...existing.data.unit, updatedAt: nowMs },
      questions: nextQuestions,
      source_metrics: computeSourceMetrics(
        existing.data.lecture_cards,
        nextQuestions,
        existing.data.source_metrics,
      ),
    });

    const nextRecord: UnitRecord = {
      ...existing,
      data: nextUnitData,
      updatedAt: nowMs,
    };
    await dbInstance.units.put(nextRecord);

    const book = await dbInstance.books.get(existing.bookId);
    if (book) {
      await dbInstance.books.put({ ...book, updatedAt: nowMs });
    }

    return nextRecord;
  });
}

// ============================================================================
// Atomic Learning Progress Transactions
// ============================================================================

export interface RecordQuestionAttemptInput {
  questionId: string;
  bookId: string;
  unitId: string;
  conceptTag: string;
  difficulty: number;
  discrimination?: number;
  isCorrect: boolean;
  rating: FsrsRating;
  mode: StudyLog['mode'];
  durationMs?: number;
  comboCount?: number;
  nowMs?: number;
  localDateKey?: string;
}

export interface RecordQuestionAttemptResult {
  reviewCard: ReviewCard;
  studyLog: StudyLog;
  dailyStat: DailyStat;
  bookScore: BookScoreRecord;
  xpEarned: number;
}

export async function recordQuestionAttempt(
  input: RecordQuestionAttemptInput,
  dbInstance: StudyShelfDB = db,
): Promise<RecordQuestionAttemptResult> {
  const nowMs = input.nowMs ?? Date.now();
  const dateKey = input.localDateKey ?? formatLocalDateKey(new Date(nowMs));
  const durationMs = Math.max(0, Math.round(input.durationMs ?? 0));

  return dbInstance.transaction(
    'rw',
    [
      dbInstance.units,
      dbInstance.reviewCards,
      dbInstance.studyLogs,
      dbInstance.dailyStats,
      dbInstance.bookScores,
      dbInstance.settings,
    ],
    async () => {
      const settingsRec = await dbInstance.settings.get('app');
      const targetRetention =
        settingsRec?.value?.targetRetention ?? DEFAULT_APP_SETTINGS.targetRetention;

      // 1. Update FSRS v5 ReviewCard
      const existingCard =
        (await dbInstance.reviewCards.get(input.questionId)) ??
        createNewReviewCard(input.questionId, input.bookId, input.unitId, nowMs);
      const scheduled = fsrsReviewCard(existingCard, input.rating, nowMs, {
        targetRetention,
      });
      const updatedCard = scheduled.card;
      await dbInstance.reviewCards.put(updatedCard);

      // 2. Append StudyLog with UUID
      const studyLog: StudyLog = {
        id: generateUuid(),
        questionId: input.questionId,
        bookId: input.bookId,
        unitId: input.unitId,
        conceptTag: input.conceptTag,
        difficulty: input.difficulty,
        isCorrect: input.isCorrect,
        rating: input.rating,
        mode: input.mode,
        durationMs,
        answeredAt: nowMs,
      };
      await dbInstance.studyLogs.put(studyLog);

      // 3. Update DailyStat (effort axis)
      const xpEarned = calculateAnswerXp({
        isCorrect: input.isCorrect,
        difficulty: input.difficulty,
        comboCount: input.comboCount,
      });
      const prevStat = await dbInstance.dailyStats.get(dateKey);
      const dailyStat: DailyStat = {
        date: dateKey,
        questionsAnswered: (prevStat?.questionsAnswered ?? 0) + 1,
        correctCount: (prevStat?.correctCount ?? 0) + (input.isCorrect ? 1 : 0),
        lecturesCompleted: prevStat?.lecturesCompleted ?? 0,
        xpEarned: (prevStat?.xpEarned ?? 0) + xpEarned,
        studyTimeMs: (prevStat?.studyTimeMs ?? 0) + durationMs,
        freezeUsed: prevStat?.freezeUsed,
      };
      await dbInstance.dailyStats.put(dailyStat);

      // 4. Update BookScoreRecord (non-decreasing for practice/review/weakness)
      const prevScore =
        (await dbInstance.bookScores.get(input.bookId)) ??
        createInitialBookScore(input.bookId, nowMs);

      let bookScore = prevScore;
      if (input.mode !== 'assessment') {
        const bookUnits = await dbInstance.units
          .where('bookId')
          .equals(input.bookId)
          .toArray();
        const activeUnits = bookUnits.filter((u) => u.deletedAt === null);
        const totalBookQuestions = activeUnits.reduce(
          (sum, u) => sum + u.data.questions.length,
          0,
        );
        const highDiffTotalInBook = activeUnits.reduce(
          (sum, u) =>
            sum + u.data.questions.filter((q) => q.difficulty >= 71).length,
          0,
        );
        const bookCards = await dbInstance.reviewCards
          .where('bookId')
          .equals(input.bookId)
          .toArray();

        bookScore = recordPracticeAnswer(
          prevScore,
          {
            questionId: input.questionId,
            difficulty: input.difficulty,
            discrimination: input.discrimination,
            isCorrect: input.isCorrect,
            nowMs,
          },
          totalBookQuestions > 0
            ? {
                totalBookQuestions,
                reviewCards: bookCards,
                nowMs,
                highDiffTotalInBook,
              }
            : undefined,
        );
        await dbInstance.bookScores.put(bookScore);
      }

      return {
        reviewCard: updatedCard,
        studyLog,
        dailyStat,
        bookScore,
        xpEarned,
      };
    },
  );
}

export async function recordAssessmentSession(
  bookId: string,
  results: ReadonlyArray<AssessmentItemResult>,
  nowMs: number = Date.now(),
  dbInstance: StudyShelfDB = db,
): Promise<BookScoreRecord> {
  return dbInstance.transaction(
    'rw',
    [dbInstance.units, dbInstance.reviewCards, dbInstance.bookScores],
    async () => {
      const prev =
        (await dbInstance.bookScores.get(bookId)) ??
        createInitialBookScore(bookId, nowMs);

      const bookUnits = await dbInstance.units
        .where('bookId')
        .equals(bookId)
        .toArray();
      const activeUnits = bookUnits.filter((u) => u.deletedAt === null);
      const totalBookQuestions = activeUnits.reduce(
        (sum, u) => sum + u.data.questions.length,
        0,
      );
      const highDiffTotalInBook = activeUnits.reduce(
        (sum, u) =>
          sum + u.data.questions.filter((q) => q.difficulty >= 71).length,
        0,
      );
      const bookCards = await dbInstance.reviewCards
        .where('bookId')
        .equals(bookId)
        .toArray();

      const updated = applyAssessmentResults(
        prev,
        results,
        totalBookQuestions > 0
          ? {
              totalBookQuestions,
              reviewCards: bookCards,
              nowMs,
              highDiffTotalInBook,
            }
          : undefined,
        nowMs,
      );
      await dbInstance.bookScores.put(updated);
      return updated;
    },
  );
}

export async function markLectureCompleted(
  unitId: string,
  bookId: string,
  cardCount: number,
  nowMs: number = Date.now(),
  dbInstance: StudyShelfDB = db,
  localDateKey?: string,
  durationMs: number = 0,
): Promise<{ record: CompletedLectureRecord; xpEarned: number; alreadyCompleted: boolean }> {
  const dateKey = localDateKey ?? formatLocalDateKey(new Date(nowMs));
  const safeDurationMs = Number.isFinite(durationMs) ? Math.max(0, Math.round(durationMs)) : 0;

  return dbInstance.transaction(
    'rw',
    [dbInstance.completedLectures, dbInstance.dailyStats],
    async () => {
      const existing = await dbInstance.completedLectures.get(unitId);
      if (existing) {
        if (safeDurationMs > 0) {
          const prevStat = await dbInstance.dailyStats.get(dateKey);
          await dbInstance.dailyStats.put({
            date: dateKey,
            questionsAnswered: prevStat?.questionsAnswered ?? 0,
            correctCount: prevStat?.correctCount ?? 0,
            lecturesCompleted: prevStat?.lecturesCompleted ?? 0,
            xpEarned: prevStat?.xpEarned ?? 0,
            studyTimeMs: (prevStat?.studyTimeMs ?? 0) + safeDurationMs,
            freezeUsed: prevStat?.freezeUsed,
          });
        }
        return { record: existing, xpEarned: 0, alreadyCompleted: true };
      }

      const record: CompletedLectureRecord = {
        unitId,
        bookId,
        completedAt: nowMs,
      };
      await dbInstance.completedLectures.put(record);

      const xpEarned = calculateLectureXp(cardCount);
      const prevStat = await dbInstance.dailyStats.get(dateKey);
      await dbInstance.dailyStats.put({
        date: dateKey,
        questionsAnswered: prevStat?.questionsAnswered ?? 0,
        correctCount: prevStat?.correctCount ?? 0,
        lecturesCompleted: (prevStat?.lecturesCompleted ?? 0) + 1,
        xpEarned: (prevStat?.xpEarned ?? 0) + xpEarned,
        studyTimeMs: (prevStat?.studyTimeMs ?? 0) + safeDurationMs,
        freezeUsed: prevStat?.freezeUsed,
      });

      return { record, xpEarned, alreadyCompleted: false };
    },
  );
}

export async function setCardMasteredExcluded(
  questionId: string,
  excluded: boolean,
  dbInstance: StudyShelfDB = db,
): Promise<ReviewCard | undefined> {
  const existing = await dbInstance.reviewCards.get(questionId);
  if (!existing) return undefined;
  const updated: ReviewCard = { ...existing, masteredExcluded: excluded };
  await dbInstance.reviewCards.put(updated);
  return updated;
}

export async function resetReviewCard(
  questionId: string,
  nowMs: number = Date.now(),
  dbInstance: StudyShelfDB = db,
): Promise<ReviewCard | undefined> {
  const existing = await dbInstance.reviewCards.get(questionId);
  if (!existing) return undefined;
  const reset = createNewReviewCard(
    existing.questionId,
    existing.bookId,
    existing.unitId,
    nowMs,
  );
  await dbInstance.reviewCards.put(reset);
  return reset;
}

// ============================================================================
// Full Dataset Operations (Used by Backup, Restore, and Sync)
// ============================================================================

export async function exportAllDataset(
  dbInstance: StudyShelfDB = db,
): Promise<SnapshotPayload> {
  return readSnapshotPayload(dbInstance, DEFAULT_APP_SETTINGS);
}

export interface ResetLearningProgressOptions {
  nowMs?: number;
  createPreResetSnapshot?: boolean;
}

export interface ResetLearningProgressResult {
  resetAt: number;
  preservedBookCount: number;
  preservedUnitCount: number;
}

/**
 * Resets ONLY learning progress (reviewCards, studyLogs, dailyStats, completedLectures,
 * bookScores, streakFreezes) while strictly preserving books, units, cloud sync config,
 * device identity, PAT token, and all user preferences.
 * Records `progressResetAt` so subsequent cloud syncs NEVER resurrect pre-reset progress.
 */
export async function resetLearningProgress(
  options: ResetLearningProgressOptions = {},
  dbInstance: StudyShelfDB = db,
): Promise<ResetLearningProgressResult> {
  const nowMs = options.nowMs ?? Date.now();
  const shouldSnapshot = options.createPreResetSnapshot !== false;

  if (shouldSnapshot) {
    const [cardsCount, logsCount, statsCount, lecturesCount] = await Promise.all([
      dbInstance.reviewCards.count(),
      dbInstance.studyLogs.count(),
      dbInstance.dailyStats.count(),
      dbInstance.completedLectures.count(),
    ]);
    if (cardsCount + logsCount + statsCount + lecturesCount > 0) {
      await createLocalSnapshot('pre_reset', dbInstance, nowMs);
    }
  }

  let preservedBookCount = 0;
  let preservedUnitCount = 0;

  await dbInstance.transaction(
    'rw',
    [
      dbInstance.books,
      dbInstance.units,
      dbInstance.reviewCards,
      dbInstance.studyLogs,
      dbInstance.dailyStats,
      dbInstance.completedLectures,
      dbInstance.bookScores,
      dbInstance.settings,
      dbInstance.syncMeta,
    ],
    async () => {
      const [allBooks, allUnits, settingsRec] = await Promise.all([
        dbInstance.books.toArray(),
        dbInstance.units.toArray(),
        dbInstance.settings.get('app'),
      ]);

      const activeBooks = allBooks.filter((b) => b.deletedAt == null);
      const activeUnits = allUnits.filter((u) => u.deletedAt == null);
      preservedBookCount = activeBooks.length;
      preservedUnitCount = activeUnits.length;

      await Promise.all([
        dbInstance.reviewCards.clear(),
        dbInstance.studyLogs.clear(),
        dbInstance.dailyStats.clear(),
        dbInstance.completedLectures.clear(),
        dbInstance.bookScores.clear(),
      ]);

      if (activeBooks.length > 0) {
        await dbInstance.bookScores.bulkPut(
          activeBooks.map((b) => createInitialBookScore(b.bookId, nowMs)),
        );
      }

      const prevSettings: AppSettings = settingsRec?.value
        ? { ...DEFAULT_APP_SETTINGS, ...settingsRec.value }
        : { ...DEFAULT_APP_SETTINGS };

      await dbInstance.settings.put({
        key: 'app',
        value: {
          ...prevSettings,
          streakFreezes: 0,
          progressResetAt: nowMs,
        },
        updatedAt: nowMs,
      });

      await dbInstance.syncMeta.put({
        key: 'progressResetAt',
        value: nowMs,
        updatedAt: nowMs,
      });
    },
  );

  return {
    resetAt: nowMs,
    preservedBookCount,
    preservedUnitCount,
  };
}

export async function clearAllUserData(
  dbInstance: StudyShelfDB = db,
  options: { includeSnapshots?: boolean; includeSyncMeta?: boolean } = {},
): Promise<void> {
  const tables = [
    dbInstance.books,
    dbInstance.units,
    dbInstance.reviewCards,
    dbInstance.studyLogs,
    dbInstance.dailyStats,
    dbInstance.completedLectures,
    dbInstance.bookScores,
    dbInstance.settings,
  ];
  if (options.includeSnapshots) tables.push(dbInstance.snapshots as never);
  if (options.includeSyncMeta) tables.push(dbInstance.syncMeta as never);

  await dbInstance.transaction('rw', tables, async () => {
    await Promise.all(tables.map((t) => t.clear()));
  });
}

export async function replaceAllDataset(
  payload: SnapshotPayload,
  dbInstance: StudyShelfDB = db,
  nowMs: number = Date.now(),
): Promise<void> {
  await dbInstance.transaction(
    'rw',
    [
      dbInstance.books,
      dbInstance.units,
      dbInstance.reviewCards,
      dbInstance.studyLogs,
      dbInstance.dailyStats,
      dbInstance.completedLectures,
      dbInstance.bookScores,
      dbInstance.settings,
    ],
    async () => {
      await Promise.all([
        dbInstance.books.clear(),
        dbInstance.units.clear(),
        dbInstance.reviewCards.clear(),
        dbInstance.studyLogs.clear(),
        dbInstance.dailyStats.clear(),
        dbInstance.completedLectures.clear(),
        dbInstance.bookScores.clear(),
      ]);

      if (payload.books.length > 0) await dbInstance.books.bulkPut(payload.books);
      if (payload.units.length > 0) await dbInstance.units.bulkPut(payload.units);
      if (payload.reviewCards.length > 0) {
        await dbInstance.reviewCards.bulkPut(payload.reviewCards);
      }
      if (payload.studyLogs.length > 0) {
        await dbInstance.studyLogs.bulkPut(payload.studyLogs);
      }
      if (payload.dailyStats.length > 0) {
        await dbInstance.dailyStats.bulkPut(payload.dailyStats);
      }
      if (payload.completedLectures.length > 0) {
        await dbInstance.completedLectures.bulkPut(payload.completedLectures);
      }
      if (payload.bookScores.length > 0) {
        await dbInstance.bookScores.bulkPut(payload.bookScores);
      }
      await dbInstance.settings.put({
        key: 'app',
        value: { ...DEFAULT_APP_SETTINGS, ...payload.settings },
        updatedAt: nowMs,
      });
    },
  );
}
