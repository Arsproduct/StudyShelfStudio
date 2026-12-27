import type {
  BookRecord,
  BookScoreRecord,
  CompletedLectureRecord,
  DailyStat,
  ReviewCard,
  StudyLog,
  UnitRecord,
} from '../domain/schema';
import { TIER_DEFINITIONS, getTierIndex } from '../domain/ranking';
import { calculateAnswerXp, formatLocalDateKey } from '../domain/gamification';
import { canonicalizeJson, db, type StudyShelfDB } from './db';
import {
  exportAllDataset,
  getOrCreateDeviceId,
  getSyncMetaValue,
  replaceAllDataset,
  setSyncMetaValue,
} from './repository';
import { scrubSecretFields } from './backup';
import { GitHubRepoSyncProvider } from './providers/githubRepoSync';
import { GitHubGistSyncProvider } from './providers/githubGistSync';

// ============================================================================
// Sync Data Contracts (Shared with Providers via `import type`)
// ============================================================================

export type SyncProviderType = 'none' | 'github_repo' | 'github_gist';

export interface SyncConfigStored {
  provider: SyncProviderType;
  owner?: string;
  repo?: string;
  branch?: string;
  gistId?: string;
  autoSyncEnabled?: boolean;
}

export interface SyncRuntimeConfig extends SyncConfigStored {
  token: string;
  apiBaseUrl?: string;
  fetchImpl?: typeof fetch;
  maxConflictRetries?: number;
}

export interface RemoteManifest {
  schemaVersion: '3.0.0';
  updatedAt: number;
  progressResetAt?: number | null;
  books: Record<
    string,
    {
      bookId: string;
      title: string;
      updatedAt: number;
      deletedAt: number | null;
    }
  >;
  devices: Record<
    string,
    {
      deviceId: string;
      lastSyncedAt: number;
    }
  >;
}

export interface RemoteBookBundle {
  schemaVersion: '3.0.0';
  book: BookRecord;
  units: UnitRecord[];
  updatedAt: number;
}

export interface RemoteDeviceProgress {
  schemaVersion: '3.0.0';
  deviceId: string;
  updatedAt: number;
  progressResetAt?: number | null;
  reviewCards: ReviewCard[];
  studyLogs: StudyLog[];
  dailyStats: DailyStat[];
  completedLectures: CompletedLectureRecord[];
  bookScores: BookScoreRecord[];
}

export interface RemoteSnapshot {
  manifest: RemoteManifest | null;
  manifestSha?: string;
  bookBundles: RemoteBookBundle[];
  bookShas: Record<string, string>;
  deviceProgressList: RemoteDeviceProgress[];
  progressShas: Record<string, string>;
  gistId?: string;
}

export interface SyncConflictHooks {
  remergeBook: (
    localBundle: RemoteBookBundle,
    latestRemote: RemoteBookBundle | null,
  ) => RemoteBookBundle;
  remergeProgress: (
    localProgress: RemoteDeviceProgress,
    latestRemote: RemoteDeviceProgress | null,
  ) => RemoteDeviceProgress;
  remergeManifest: (
    localManifest: RemoteManifest,
    latestRemote: RemoteManifest | null,
  ) => RemoteManifest;
}

export interface RemotePushResult {
  booksPushed: number;
  conflictRetries: number;
  manifestSha?: string;
  bookShas: Record<string, string>;
  progressSha?: string;
  gistId?: string;
}

export interface SyncStatusState {
  status: 'idle' | 'syncing' | 'error';
  lastSyncedAt: number | null;
  lastError: string | null;
}

// ============================================================================
// Secret PAT Store (Strictly isolated from Dexie, Snapshots, Backups & Sync)
// ============================================================================

const SECRET_STORAGE_KEY = 'studyshelf_github_pat_v3';
let memoryTokenFallback: string | null = null;

function hasLocalStorage(): boolean {
  try {
    return (
      typeof window !== 'undefined' &&
      typeof window.localStorage !== 'undefined' &&
      window.localStorage !== null
    );
  } catch {
    return false;
  }
}

export function getStoredSyncToken(): string | null {
  if (hasLocalStorage()) {
    try {
      const val = window.localStorage.getItem(SECRET_STORAGE_KEY);
      return val && val.trim().length > 0 ? val : null;
    } catch {
      return memoryTokenFallback;
    }
  }
  return memoryTokenFallback;
}

export function setStoredSyncToken(token: string): void {
  const trimmed = token.trim();
  if (!trimmed) {
    clearStoredSyncToken();
    return;
  }
  memoryTokenFallback = trimmed;
  if (hasLocalStorage()) {
    try {
      window.localStorage.setItem(SECRET_STORAGE_KEY, trimmed);
    } catch {
      // Fall back to memory only
    }
  }
}

export function clearStoredSyncToken(): void {
  memoryTokenFallback = null;
  if (hasLocalStorage()) {
    try {
      window.localStorage.removeItem(SECRET_STORAGE_KEY);
    } catch {
      // Ignore
    }
  }
}

export async function getSyncConfig(
  dbInstance: StudyShelfDB = db,
): Promise<SyncConfigStored> {
  const stored = await getSyncMetaValue<SyncConfigStored>('syncConfig', dbInstance);
  if (!stored) return { provider: 'none' };
  // Defensive strip in case anything accidental ever got passed
  return scrubSecretFields(stored);
}

export async function saveSyncConfig(
  config: SyncConfigStored,
  dbInstance: StudyShelfDB = db,
  nowMs: number = Date.now(),
): Promise<SyncConfigStored> {
  const clean: SyncConfigStored = scrubSecretFields({
    provider: config.provider,
    owner: config.owner?.trim() || undefined,
    repo: config.repo?.trim() || undefined,
    branch: config.branch?.trim() || undefined,
    gistId: config.gistId?.trim() || undefined,
    autoSyncEnabled: config.autoSyncEnabled ?? true,
  });
  await setSyncMetaValue('syncConfig', clean, dbInstance, nowMs);
  return clean;
}

export async function getSyncStatus(
  dbInstance: StudyShelfDB = db,
): Promise<SyncStatusState> {
  const status = await getSyncMetaValue<SyncStatusState>('syncStatus', dbInstance);
  return (
    status ?? {
      status: 'idle',
      lastSyncedAt: null,
      lastError: null,
    }
  );
}

// ============================================================================
// Pure Conflict-Safe Merge Algorithms
// ============================================================================

/**
 * Picks newest BookRecord by `updatedAt`.
 * On exact timestamp tie, Tombstone (`deletedAt !== null`) wins to safely propagate deletion.
 */
export function pickNewerBook(a: BookRecord, b: BookRecord): BookRecord {
  if (b.updatedAt !== a.updatedAt) {
    return b.updatedAt > a.updatedAt ? b : a;
  }
  if (a.deletedAt !== null && b.deletedAt === null) return a;
  if (b.deletedAt !== null && a.deletedAt === null) return b;
  return b;
}

export function mergeBooks(lists: ReadonlyArray<ReadonlyArray<BookRecord>>): BookRecord[] {
  const map = new Map<string, BookRecord>();
  for (const list of lists) {
    for (const book of list) {
      const prev = map.get(book.bookId);
      map.set(book.bookId, prev ? pickNewerBook(prev, book) : book);
    }
  }
  return Array.from(map.values()).sort((a, b) => a.bookId.localeCompare(b.bookId));
}

/**
 * Picks newest UnitRecord by `updatedAt`.
 * On exact timestamp tie, Tombstone (`deletedAt !== null`) wins.
 */
export function pickNewerUnit(a: UnitRecord, b: UnitRecord): UnitRecord {
  if (b.updatedAt !== a.updatedAt) {
    return b.updatedAt > a.updatedAt ? b : a;
  }
  if (a.deletedAt !== null && b.deletedAt === null) return a;
  if (b.deletedAt !== null && a.deletedAt === null) return b;
  return b;
}

export function mergeUnits(
  lists: ReadonlyArray<ReadonlyArray<UnitRecord>>,
  mergedBooks?: ReadonlyArray<BookRecord>,
): UnitRecord[] {
  const map = new Map<string, UnitRecord>();
  for (const list of lists) {
    for (const unit of list) {
      const prev = map.get(unit.unitId);
      map.set(unit.unitId, prev ? pickNewerUnit(prev, unit) : unit);
    }
  }

  // Propagate parent book tombstone if book was deleted at or after unit's last update
  if (mergedBooks) {
    const bookMap = new Map(mergedBooks.map((b) => [b.bookId, b]));
    for (const [unitId, unit] of map.entries()) {
      const parent = bookMap.get(unit.bookId);
      if (
        parent &&
        parent.deletedAt !== null &&
        unit.deletedAt === null &&
        parent.deletedAt >= unit.updatedAt
      ) {
        map.set(unitId, {
          ...unit,
          deletedAt: parent.deletedAt,
          updatedAt: Math.max(unit.updatedAt, parent.deletedAt),
        });
      }
    }
  }

  return Array.from(map.values()).sort((a, b) => a.unitId.localeCompare(b.unitId));
}

export function mergeBookBundles(
  localBundle: RemoteBookBundle,
  remoteBundle: RemoteBookBundle | null,
): RemoteBookBundle {
  if (!remoteBundle) return localBundle;
  const mergedBook = pickNewerBook(localBundle.book, remoteBundle.book);
  const mergedUnits = mergeUnits([localBundle.units, remoteBundle.units], [mergedBook]);
  const maxUnitTs = mergedUnits.reduce((m, u) => Math.max(m, u.updatedAt), 0);
  return {
    schemaVersion: '3.0.0',
    book: mergedBook,
    units: mergedUnits,
    updatedAt: Math.max(localBundle.updatedAt, remoteBundle.updatedAt, mergedBook.updatedAt, maxUnitTs),
  };
}

/**
 * StudyLog: Strict UUID set-union merge (no answered event is ever dropped).
 */
export function mergeStudyLogs(lists: ReadonlyArray<ReadonlyArray<StudyLog>>): StudyLog[] {
  const map = new Map<string, StudyLog>();
  for (const list of lists) {
    for (const log of list) {
      if (!map.has(log.id)) {
        map.set(log.id, log);
      }
    }
  }
  return Array.from(map.values()).sort((a, b) => {
    if (a.answeredAt !== b.answeredAt) return a.answeredAt - b.answeredAt;
    return a.id.localeCompare(b.id);
  });
}

/**
 * ReviewCard (FSRS): Latest `lastReviewedAt` wins; tie-breaker: higher `reps` -> `totalAttempts` -> `stability`.
 */
export function pickNewerReviewCard(a: ReviewCard, b: ReviewCard): ReviewCard {
  const aTs = a.lastReviewedAt ?? -1;
  const bTs = b.lastReviewedAt ?? -1;
  if (aTs !== bTs) {
    return bTs > aTs ? b : a;
  }
  if (a.reps !== b.reps) {
    return b.reps > a.reps ? b : a;
  }
  if (a.totalAttempts !== b.totalAttempts) {
    return b.totalAttempts > a.totalAttempts ? b : a;
  }
  return b.stability > a.stability ? b : a;
}

export function mergeReviewCards(
  lists: ReadonlyArray<ReadonlyArray<ReviewCard>>,
): ReviewCard[] {
  const map = new Map<string, ReviewCard>();
  for (const list of lists) {
    for (const card of list) {
      const prev = map.get(card.questionId);
      map.set(card.questionId, prev ? pickNewerReviewCard(prev, card) : card);
    }
  }
  return Array.from(map.values()).sort((a, b) => a.questionId.localeCompare(b.questionId));
}

/**
 * CompletedLectures: Never reverts to uncompleted; keeps earliest valid completion timestamp.
 */
export function mergeCompletedLectures(
  lists: ReadonlyArray<ReadonlyArray<CompletedLectureRecord>>,
): CompletedLectureRecord[] {
  const map = new Map<string, CompletedLectureRecord>();
  for (const list of lists) {
    for (const rec of list) {
      const prev = map.get(rec.unitId);
      if (!prev) {
        map.set(rec.unitId, rec);
      } else {
        const earliest = Math.min(prev.completedAt, rec.completedAt);
        map.set(rec.unitId, {
          unitId: rec.unitId,
          bookId: prev.bookId || rec.bookId,
          completedAt: earliest,
        });
      }
    }
  }
  return Array.from(map.values()).sort((a, b) => a.unitId.localeCompare(b.unitId));
}

/**
 * BookScores: Set-union of `uniqueSolvedIds`, non-decreasing practice score protection,
 * higher tier retention, and latest assessment reconciliation.
 */
export function mergeTwoBookScores(a: BookScoreRecord, b: BookScoreRecord): BookScoreRecord {
  const uniqueSolvedIds = Array.from(
    new Set([...a.uniqueSolvedIds, ...b.uniqueSolvedIds]),
  ).sort();

  const newer = b.updatedAt >= a.updatedAt ? b : a;
  const older = b.updatedAt >= a.updatedAt ? a : b;

  // If the newer record completed more formal assessments, trust its IRT calibration;
  // otherwise keep the higher non-decreasing practice score.
  const newerDidAssessment = newer.assessmentCount > older.assessmentCount;
  const bestScore = newerDidAssessment ? newer.score : Math.max(a.score, b.score);
  const scoreSource =
    newerDidAssessment ? newer : a.score >= b.score ? a : b;

  const bestTierIdx = Math.max(getTierIndex(a.tier), getTierIndex(b.tier));
  const bestTier = TIER_DEFINITIONS[bestTierIdx]?.tier ?? newer.tier;

  return {
    bookId: a.bookId,
    score: bestScore,
    tier: bestTier,
    theta: scoreSource.theta,
    rd: Math.min(a.rd, b.rd),
    answeredCount: Math.max(a.answeredCount, b.answeredCount, uniqueSolvedIds.length),
    uniqueSolvedIds,
    highDiffAttempts: Math.max(a.highDiffAttempts, b.highDiffAttempts),
    highDiffCorrect: Math.max(a.highDiffCorrect, b.highDiffCorrect),
    assessmentCount: Math.max(a.assessmentCount, b.assessmentCount),
    updatedAt: Math.max(a.updatedAt, b.updatedAt),
  };
}

export function mergeBookScores(
  lists: ReadonlyArray<ReadonlyArray<BookScoreRecord>>,
): BookScoreRecord[] {
  const map = new Map<string, BookScoreRecord>();
  for (const list of lists) {
    for (const rec of list) {
      const prev = map.get(rec.bookId);
      map.set(rec.bookId, prev ? mergeTwoBookScores(prev, rec) : rec);
    }
  }
  return Array.from(map.values()).sort((a, b) => a.bookId.localeCompare(b.bookId));
}

/**
 * DailyStats: Reconciles device daily stats with the UUID-unioned StudyLogs and
 * CompletedLectures so offline activity from multiple devices on the same calendar day
 * combines accurately without double counting on repeat syncs.
 */
export function mergeDailyStats(
  statsLists: ReadonlyArray<ReadonlyArray<DailyStat>>,
  mergedLogs: ReadonlyArray<StudyLog>,
  mergedLectures: ReadonlyArray<CompletedLectureRecord>,
): DailyStat[] {
  const map = new Map<string, DailyStat>();

  for (const list of statsLists) {
    for (const stat of list) {
      const prev = map.get(stat.date);
      if (!prev) {
        map.set(stat.date, { ...stat });
      } else {
        map.set(stat.date, {
          date: stat.date,
          questionsAnswered: Math.max(prev.questionsAnswered, stat.questionsAnswered),
          correctCount: Math.max(prev.correctCount, stat.correctCount),
          lecturesCompleted: Math.max(prev.lecturesCompleted, stat.lecturesCompleted),
          xpEarned: Math.max(prev.xpEarned, stat.xpEarned),
          studyTimeMs: Math.max(prev.studyTimeMs, stat.studyTimeMs),
          freezeUsed: Boolean(prev.freezeUsed || stat.freezeUsed),
        });
      }
    }
  }

  // Aggregate exact counts from UUID-unioned StudyLogs per local date
  const logsByDate = new Map<
    string,
    { answered: number; correct: number; xp: number; timeMs: number }
  >();
  for (const log of mergedLogs) {
    const dateKey = formatLocalDateKey(new Date(log.answeredAt));
    const acc = logsByDate.get(dateKey) ?? { answered: 0, correct: 0, xp: 0, timeMs: 0 };
    acc.answered += 1;
    if (log.isCorrect) acc.correct += 1;
    acc.xp += calculateAnswerXp({ isCorrect: log.isCorrect, difficulty: log.difficulty });
    acc.timeMs += Math.max(0, log.durationMs);
    logsByDate.set(dateKey, acc);
  }

  for (const [dateKey, agg] of logsByDate.entries()) {
    const prev = map.get(dateKey);
    if (!prev) {
      map.set(dateKey, {
        date: dateKey,
        questionsAnswered: agg.answered,
        correctCount: agg.correct,
        lecturesCompleted: 0,
        xpEarned: agg.xp,
        studyTimeMs: agg.timeMs,
      });
    } else {
      map.set(dateKey, {
        ...prev,
        questionsAnswered: Math.max(prev.questionsAnswered, agg.answered),
        correctCount: Math.max(prev.correctCount, agg.correct),
        xpEarned: Math.max(prev.xpEarned, agg.xp),
        studyTimeMs: Math.max(prev.studyTimeMs, agg.timeMs),
      });
    }
  }

  // Aggregate CompletedLectures per local date
  const lecturesByDate = new Map<string, number>();
  for (const lec of mergedLectures) {
    const dateKey = formatLocalDateKey(new Date(lec.completedAt));
    lecturesByDate.set(dateKey, (lecturesByDate.get(dateKey) ?? 0) + 1);
  }
  for (const [dateKey, count] of lecturesByDate.entries()) {
    const prev = map.get(dateKey);
    if (!prev) {
      map.set(dateKey, {
        date: dateKey,
        questionsAnswered: 0,
        correctCount: 0,
        lecturesCompleted: count,
        xpEarned: count * 15,
        studyTimeMs: 0,
      });
    } else {
      map.set(dateKey, {
        ...prev,
        lecturesCompleted: Math.max(prev.lecturesCompleted, count),
      });
    }
  }

  return Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date));
}

function normalizeResetTimestamp(value: number | null | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

export function resolveEffectiveProgressResetAt(
  ...timestamps: ReadonlyArray<number | null | undefined>
): number | null {
  let maxTs = 0;
  for (const ts of timestamps) {
    const n = normalizeResetTimestamp(ts);
    if (n > maxTs) maxTs = n;
  }
  return maxTs > 0 ? maxTs : null;
}

function isCardAfterReset(card: ReviewCard, resetAt: number): boolean {
  const ts = card.lastReviewedAt ?? card.due;
  return typeof ts === 'number' && Number.isFinite(ts) && ts > resetAt;
}

function isBookScoreValidAfterReset(
  score: BookScoreRecord,
  sourceResetAt: number,
  effectiveResetAt: number,
): boolean {
  // Any progress source that has not observed `effectiveResetAt` yet may carry
  // pre-reset cumulative scores/solved IDs, so discard its bookScores completely.
  if (sourceResetAt < effectiveResetAt) {
    return false;
  }
  if (score.updatedAt > effectiveResetAt) {
    return true;
  }
  // Keep clean initial Unranked scores stamped at reset time
  return (
    score.updatedAt === effectiveResetAt &&
    score.score === 0 &&
    score.answeredCount === 0 &&
    score.tier === 'Unranked'
  );
}

export function mergeDeviceProgress(
  localProgress: RemoteDeviceProgress,
  remoteProgress: RemoteDeviceProgress | null,
): RemoteDeviceProgress {
  if (!remoteProgress) return localProgress;
  const localReset = normalizeResetTimestamp(localProgress.progressResetAt);
  const remoteReset = normalizeResetTimestamp(remoteProgress.progressResetAt);
  const effectiveReset = resolveEffectiveProgressResetAt(localReset, remoteReset);

  const rawLogs = [localProgress.studyLogs, remoteProgress.studyLogs];
  const rawCards = [localProgress.reviewCards, remoteProgress.reviewCards];
  const rawLectures = [localProgress.completedLectures, remoteProgress.completedLectures];

  const studyLogs = mergeStudyLogs(
    effectiveReset
      ? rawLogs.map((list) => list.filter((l) => l.answeredAt > effectiveReset))
      : rawLogs,
  );
  const reviewCards = mergeReviewCards(
    effectiveReset
      ? rawCards.map((list) => list.filter((c) => isCardAfterReset(c, effectiveReset)))
      : rawCards,
  );
  const completedLectures = mergeCompletedLectures(
    effectiveReset
      ? rawLectures.map((list) => list.filter((l) => l.completedAt > effectiveReset))
      : rawLectures,
  );
  const bookScores = mergeBookScores(
    effectiveReset
      ? [
          localProgress.bookScores.filter((s) =>
            isBookScoreValidAfterReset(s, localReset, effectiveReset),
          ),
          remoteProgress.bookScores.filter((s) =>
            isBookScoreValidAfterReset(s, remoteReset, effectiveReset),
          ),
        ]
      : [localProgress.bookScores, remoteProgress.bookScores],
  );
  const statsSources: DailyStat[][] = [];
  if (!effectiveReset || localReset >= effectiveReset) {
    statsSources.push(localProgress.dailyStats);
  }
  if (!effectiveReset || remoteReset >= effectiveReset) {
    statsSources.push(remoteProgress.dailyStats);
  }
  const dailyStats = mergeDailyStats(statsSources, studyLogs, completedLectures);

  return {
    schemaVersion: '3.0.0',
    deviceId: localProgress.deviceId,
    updatedAt: Math.max(localProgress.updatedAt, remoteProgress.updatedAt),
    progressResetAt: effectiveReset,
    reviewCards,
    studyLogs,
    dailyStats,
    completedLectures,
    bookScores,
  };
}

export function mergeManifests(
  localManifest: RemoteManifest,
  remoteManifest: RemoteManifest | null,
): RemoteManifest {
  if (!remoteManifest) return localManifest;
  const books: RemoteManifest['books'] = { ...remoteManifest.books };
  for (const [bookId, entry] of Object.entries(localManifest.books)) {
    const prev = books[bookId];
    if (!prev || entry.updatedAt > prev.updatedAt) {
      books[bookId] = entry;
    } else if (entry.updatedAt === prev.updatedAt && entry.deletedAt !== null) {
      books[bookId] = entry;
    }
  }

  const devices: RemoteManifest['devices'] = { ...remoteManifest.devices };
  for (const [deviceId, entry] of Object.entries(localManifest.devices)) {
    const prev = devices[deviceId];
    if (!prev || entry.lastSyncedAt >= prev.lastSyncedAt) {
      devices[deviceId] = entry;
    }
  }

  return {
    schemaVersion: '3.0.0',
    updatedAt: Math.max(localManifest.updatedAt, remoteManifest.updatedAt),
    progressResetAt: resolveEffectiveProgressResetAt(
      localManifest.progressResetAt,
      remoteManifest.progressResetAt,
    ),
    books,
    devices,
  };
}

export interface MergedSyncData {
  books: BookRecord[];
  units: UnitRecord[];
  reviewCards: ReviewCard[];
  studyLogs: StudyLog[];
  dailyStats: DailyStat[];
  completedLectures: CompletedLectureRecord[];
  bookScores: BookScoreRecord[];
  progressResetAt?: number | null;
}

export function mergeLocalWithRemoteSnapshot(
  local: MergedSyncData,
  remote: RemoteSnapshot,
): MergedSyncData {
  const remoteBooks = remote.bookBundles.map((b) => b.book);
  const remoteUnits = remote.bookBundles.flatMap((b) => b.units);

  const books = mergeBooks([local.books, remoteBooks]);
  const units = mergeUnits([local.units, remoteUnits], books);

  const localResetAt = normalizeResetTimestamp(local.progressResetAt);
  const effectiveResetAt = resolveEffectiveProgressResetAt(
    localResetAt,
    remote.manifest?.progressResetAt,
    ...remote.deviceProgressList.map((p) => p.progressResetAt),
  );

  const filterLogs = (logs: ReadonlyArray<StudyLog>): ReadonlyArray<StudyLog> =>
    effectiveResetAt ? logs.filter((l) => l.answeredAt > effectiveResetAt) : logs;
  const filterCards = (cards: ReadonlyArray<ReviewCard>): ReadonlyArray<ReviewCard> =>
    effectiveResetAt ? cards.filter((c) => isCardAfterReset(c, effectiveResetAt)) : cards;
  const filterLectures = (
    lecs: ReadonlyArray<CompletedLectureRecord>,
  ): ReadonlyArray<CompletedLectureRecord> =>
    effectiveResetAt ? lecs.filter((l) => l.completedAt > effectiveResetAt) : lecs;

  const studyLogs = mergeStudyLogs([
    filterLogs(local.studyLogs),
    ...remote.deviceProgressList.map((p) => filterLogs(p.studyLogs ?? [])),
  ]);
  const reviewCards = mergeReviewCards([
    filterCards(local.reviewCards),
    ...remote.deviceProgressList.map((p) => filterCards(p.reviewCards ?? [])),
  ]);
  const completedLectures = mergeCompletedLectures([
    filterLectures(local.completedLectures),
    ...remote.deviceProgressList.map((p) => filterLectures(p.completedLectures ?? [])),
  ]);

  const scoreLists: ReadonlyArray<BookScoreRecord>[] = [];
  const statsLists: ReadonlyArray<DailyStat>[] = [];

  if (!effectiveResetAt) {
    scoreLists.push(local.bookScores);
    statsLists.push(local.dailyStats);
    for (const p of remote.deviceProgressList) {
      scoreLists.push(p.bookScores ?? []);
      statsLists.push(p.dailyStats ?? []);
    }
  } else {
    scoreLists.push(
      local.bookScores.filter((s) =>
        isBookScoreValidAfterReset(s, localResetAt, effectiveResetAt),
      ),
    );
    if (localResetAt >= effectiveResetAt) {
      statsLists.push(local.dailyStats);
    }
    for (const p of remote.deviceProgressList) {
      const remoteResetAt = normalizeResetTimestamp(p.progressResetAt);
      scoreLists.push(
        (p.bookScores ?? []).filter((s) =>
          isBookScoreValidAfterReset(s, remoteResetAt, effectiveResetAt),
        ),
      );
      if (remoteResetAt >= effectiveResetAt) {
        statsLists.push(p.dailyStats ?? []);
      }
    }
  }

  const bookScores = mergeBookScores(scoreLists);
  const dailyStats = mergeDailyStats(statsLists, studyLogs, completedLectures);

  return {
    books,
    units,
    reviewCards,
    studyLogs,
    dailyStats,
    completedLectures,
    bookScores,
    progressResetAt: effectiveResetAt,
  };
}

// ============================================================================
// Sync Orchestrator (`syncNow`)
// ============================================================================

export interface SyncNowOptions {
  /** Override stored sync configuration (useful for tests or one-off sync) */
  config?: SyncRuntimeConfig;
  nowMs?: number;
}

export interface SyncNowResult {
  provider: SyncProviderType;
  deviceId: string;
  syncedAt: number;
  booksMerged: number;
  unitsMerged: number;
  booksPushed: number;
  conflictRetries: number;
  gistId?: string;
}

function buildBookBundles(
  books: ReadonlyArray<BookRecord>,
  units: ReadonlyArray<UnitRecord>,
): RemoteBookBundle[] {
  const unitsByBook = new Map<string, UnitRecord[]>();
  for (const u of units) {
    const arr = unitsByBook.get(u.bookId) ?? [];
    arr.push(u);
    unitsByBook.set(u.bookId, arr);
  }

  return books.map((book) => {
    const bookUnits = (unitsByBook.get(book.bookId) ?? []).sort((a, b) =>
      a.unitId.localeCompare(b.unitId),
    );
    const maxUnitTs = bookUnits.reduce((m, u) => Math.max(m, u.updatedAt), 0);
    return {
      schemaVersion: '3.0.0',
      book,
      units: bookUnits,
      updatedAt: Math.max(book.updatedAt, maxUnitTs),
    };
  });
}

function selectChangedBookBundles(
  mergedBundles: ReadonlyArray<RemoteBookBundle>,
  remoteBundles: ReadonlyArray<RemoteBookBundle>,
): RemoteBookBundle[] {
  const remoteMap = new Map(remoteBundles.map((b) => [b.book.bookId, b]));
  const changed: RemoteBookBundle[] = [];

  for (const bundle of mergedBundles) {
    const remote = remoteMap.get(bundle.book.bookId);
    if (!remote) {
      changed.push(bundle);
      continue;
    }
    if (canonicalizeJson(bundle) !== canonicalizeJson(remote)) {
      changed.push(bundle);
    }
  }
  return changed;
}

export async function syncNow(
  options: SyncNowOptions = {},
  dbInstance: StudyShelfDB = db,
): Promise<SyncNowResult> {
  const nowMs = options.nowMs ?? Date.now();
  const deviceId = await getOrCreateDeviceId(dbInstance, nowMs);

  let runtimeConfig: SyncRuntimeConfig;
  if (options.config) {
    runtimeConfig = options.config;
  } else {
    const stored = await getSyncConfig(dbInstance);
    const token = getStoredSyncToken();
    if (stored.provider === 'none' || !token) {
      throw new Error('クラウド同期が設定されていないか、GitHub トークンが未入力です。');
    }
    runtimeConfig = { ...stored, token };
  }

  if (runtimeConfig.provider === 'none') {
    throw new Error('同期プロバイダが選択されていません。');
  }
  if (!runtimeConfig.token || runtimeConfig.token.trim().length === 0) {
    throw new Error('GitHub アクセストークン（PAT）が設定されていません。');
  }

  const prevStatus = await getSyncStatus(dbInstance);
  await setSyncMetaValue<SyncStatusState>(
    'syncStatus',
    {
      status: 'syncing',
      lastSyncedAt: prevStatus.lastSyncedAt,
      lastError: null,
    },
    dbInstance,
    nowMs,
  );

  try {
    const localSnapshot = await exportAllDataset(dbInstance);
    const metaResetAt = await getSyncMetaValue<number>('progressResetAt', dbInstance);
    const localProgressResetAt = resolveEffectiveProgressResetAt(
      localSnapshot.settings.progressResetAt,
      metaResetAt,
    );
    const localSyncData: MergedSyncData = {
      ...localSnapshot,
      progressResetAt: localProgressResetAt,
    };

    const conflictHooks: SyncConflictHooks = {
      remergeBook: (localBundle, latestRemote) => mergeBookBundles(localBundle, latestRemote),
      remergeProgress: (localProg, latestRemote) => mergeDeviceProgress(localProg, latestRemote),
      remergeManifest: (localMan, latestRemote) => mergeManifests(localMan, latestRemote),
    };

    if (runtimeConfig.provider === 'github_repo') {
      if (!runtimeConfig.owner || !runtimeConfig.repo) {
        throw new Error('GitHub リポジトリ同期には owner と repo の指定が必要です。');
      }
      const provider = new GitHubRepoSyncProvider({
        owner: runtimeConfig.owner,
        repo: runtimeConfig.repo,
        branch: runtimeConfig.branch,
        token: runtimeConfig.token,
        apiBaseUrl: runtimeConfig.apiBaseUrl,
        fetchImpl: runtimeConfig.fetchImpl,
        maxConflictRetries: runtimeConfig.maxConflictRetries,
      });

      // 1. Pull remote split files
      const remote = await provider.pullAll(nowMs);

      // 2. Merge local + all remote devices & books (respecting progressResetAt)
      const merged = mergeLocalWithRemoteSnapshot(localSyncData, remote);
      const adoptedRemoteReset =
        normalizeResetTimestamp(merged.progressResetAt) >
        normalizeResetTimestamp(localProgressResetAt);
      const nextSettings = {
        ...localSnapshot.settings,
        ...(adoptedRemoteReset ? { streakFreezes: 0 } : {}),
        progressResetAt: merged.progressResetAt ?? null,
      };

      // 3. Persist merged state atomically to Dexie (local settings preserved)
      await replaceAllDataset(
        {
          schemaVersion: '3.0.0',
          books: merged.books,
          units: merged.units,
          reviewCards: merged.reviewCards,
          studyLogs: merged.studyLogs,
          dailyStats: merged.dailyStats,
          completedLectures: merged.completedLectures,
          bookScores: merged.bookScores,
          settings: nextSettings,
        },
        dbInstance,
        nowMs,
      );
      if (merged.progressResetAt) {
        await setSyncMetaValue('progressResetAt', merged.progressResetAt, dbInstance, nowMs);
      }

      // 4. Build split payloads (scrubbed of any secrets)
      const allBundles = buildBookBundles(merged.books, merged.units);
      const booksToPush = selectChangedBookBundles(allBundles, remote.bookBundles);

      const deviceProgress: RemoteDeviceProgress = scrubSecretFields({
        schemaVersion: '3.0.0',
        deviceId,
        updatedAt: nowMs,
        progressResetAt: merged.progressResetAt ?? null,
        reviewCards: merged.reviewCards,
        studyLogs: merged.studyLogs,
        dailyStats: merged.dailyStats,
        completedLectures: merged.completedLectures,
        bookScores: merged.bookScores,
      });

      const manifest: RemoteManifest = mergeManifests(
        {
          schemaVersion: '3.0.0',
          updatedAt: nowMs,
          progressResetAt: merged.progressResetAt ?? null,
          books: Object.fromEntries(
            merged.books.map((b) => [
              b.bookId,
              {
                bookId: b.bookId,
                title: b.title,
                updatedAt: b.updatedAt,
                deletedAt: b.deletedAt,
              },
            ]),
          ),
          devices: {
            [deviceId]: { deviceId, lastSyncedAt: nowMs },
          },
        },
        remote.manifest,
      );

      // 5. Push with 409 Conflict auto-retry
      const pushRes = await provider.pushMergedState({
        deviceId,
        booksToPush,
        bookShas: remote.bookShas,
        deviceProgress,
        progressSha: remote.progressShas[deviceId],
        manifest,
        manifestSha: remote.manifestSha,
        conflictHooks,
      });

      await setSyncMetaValue<SyncStatusState>(
        'syncStatus',
        { status: 'idle', lastSyncedAt: nowMs, lastError: null },
        dbInstance,
        nowMs,
      );

      return {
        provider: 'github_repo',
        deviceId,
        syncedAt: nowMs,
        booksMerged: merged.books.filter((b) => b.deletedAt === null).length,
        unitsMerged: merged.units.filter((u) => u.deletedAt === null).length,
        booksPushed: pushRes.booksPushed,
        conflictRetries: pushRes.conflictRetries,
      };
    }

    // Provider: github_gist
    const gistProvider = new GitHubGistSyncProvider({
      token: runtimeConfig.token,
      gistId: runtimeConfig.gistId,
      apiBaseUrl: runtimeConfig.apiBaseUrl,
      fetchImpl: runtimeConfig.fetchImpl,
      maxConflictRetries: runtimeConfig.maxConflictRetries,
    });

    const remote = await gistProvider.pullAll(nowMs);
    const merged = mergeLocalWithRemoteSnapshot(localSyncData, remote);
    const adoptedRemoteReset =
      normalizeResetTimestamp(merged.progressResetAt) >
      normalizeResetTimestamp(localProgressResetAt);
    const nextSettings = {
      ...localSnapshot.settings,
      ...(adoptedRemoteReset ? { streakFreezes: 0 } : {}),
      progressResetAt: merged.progressResetAt ?? null,
    };

    await replaceAllDataset(
      {
        schemaVersion: '3.0.0',
        books: merged.books,
        units: merged.units,
        reviewCards: merged.reviewCards,
        studyLogs: merged.studyLogs,
        dailyStats: merged.dailyStats,
        completedLectures: merged.completedLectures,
        bookScores: merged.bookScores,
        settings: nextSettings,
      },
      dbInstance,
      nowMs,
    );
    if (merged.progressResetAt) {
      await setSyncMetaValue('progressResetAt', merged.progressResetAt, dbInstance, nowMs);
    }

    const allBundles = buildBookBundles(merged.books, merged.units);
    const booksToPush = selectChangedBookBundles(allBundles, remote.bookBundles);

    const deviceProgress: RemoteDeviceProgress = scrubSecretFields({
      schemaVersion: '3.0.0',
      deviceId,
      updatedAt: nowMs,
      progressResetAt: merged.progressResetAt ?? null,
      reviewCards: merged.reviewCards,
      studyLogs: merged.studyLogs,
      dailyStats: merged.dailyStats,
      completedLectures: merged.completedLectures,
      bookScores: merged.bookScores,
    });

    const manifest: RemoteManifest = mergeManifests(
      {
        schemaVersion: '3.0.0',
        updatedAt: nowMs,
        progressResetAt: merged.progressResetAt ?? null,
        books: Object.fromEntries(
          merged.books.map((b) => [
            b.bookId,
            {
              bookId: b.bookId,
              title: b.title,
              updatedAt: b.updatedAt,
              deletedAt: b.deletedAt,
            },
          ]),
        ),
        devices: {
          [deviceId]: { deviceId, lastSyncedAt: nowMs },
        },
      },
      remote.manifest,
    );

    const pushRes = await gistProvider.pushMergedState({
      deviceId,
      booksToPush,
      deviceProgress,
      manifest,
      conflictHooks,
    });

    // Persist newly created Gist ID if using stored sync config
    if (pushRes.gistId && !options.config) {
      const currentStored = await getSyncConfig(dbInstance);
      if (currentStored.gistId !== pushRes.gistId) {
        await saveSyncConfig(
          { ...currentStored, provider: 'github_gist', gistId: pushRes.gistId },
          dbInstance,
          nowMs,
        );
      }
    }

    await setSyncMetaValue<SyncStatusState>(
      'syncStatus',
      { status: 'idle', lastSyncedAt: nowMs, lastError: null },
      dbInstance,
      nowMs,
    );

    return {
      provider: 'github_gist',
      deviceId,
      syncedAt: nowMs,
      booksMerged: merged.books.filter((b) => b.deletedAt === null).length,
      unitsMerged: merged.units.filter((u) => u.deletedAt === null).length,
      booksPushed: pushRes.booksPushed,
      conflictRetries: pushRes.conflictRetries,
      gistId: pushRes.gistId,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await setSyncMetaValue<SyncStatusState>(
      'syncStatus',
      {
        status: 'error',
        lastSyncedAt: prevStatus.lastSyncedAt,
        lastError: message,
      },
      dbInstance,
      nowMs,
    );
    throw err;
  }
}

// ============================================================================
// Auto-Sync Debounced Scheduler (Session Completion & Online Recovery)
// ============================================================================

export class AutoSyncScheduler {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inFlight: Promise<SyncNowResult | null> | null = null;
  private readonly dbInstance: StudyShelfDB;
  private readonly debounceMs: number;
  private onlineHandler: (() => void) | null = null;

  constructor(dbInstance: StudyShelfDB = db, debounceMs: number = 2500) {
    this.dbInstance = dbInstance;
    this.debounceMs = debounceMs;
  }

  startListening(): void {
    if (typeof window === 'undefined' || this.onlineHandler) return;
    this.onlineHandler = () => {
      this.scheduleSync();
    };
    window.addEventListener('online', this.onlineHandler);
  }

  stopListening(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (typeof window !== 'undefined' && this.onlineHandler) {
      window.removeEventListener('online', this.onlineHandler);
      this.onlineHandler = null;
    }
  }

  scheduleSync(): void {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return;
    }
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.triggerIfConfigured();
    }, this.debounceMs);
  }

  async triggerIfConfigured(): Promise<SyncNowResult | null> {
    if (this.inFlight) return this.inFlight;

    this.inFlight = (async () => {
      try {
        const config = await getSyncConfig(this.dbInstance);
        const token = getStoredSyncToken();
        if (config.provider === 'none' || !token) return null;
        if (config.autoSyncEnabled === false) return null;
        return await syncNow({}, this.dbInstance);
      } catch {
        return null;
      } finally {
        this.inFlight = null;
      }
    })();

    return this.inFlight;
  }
}

export const sharedAutoSyncScheduler = new AutoSyncScheduler(db);

export function scheduleAutoSync(): void {
  sharedAutoSyncScheduler.scheduleSync();
}
