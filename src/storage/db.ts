import Dexie, { type Table } from 'dexie';
import type {
  AppSettings,
  BookRecord,
  BookScoreRecord,
  CompletedLectureRecord,
  DailyStat,
  ReviewCard,
  StudyLog,
  UnitRecord,
} from '../domain/schema';

// ============================================================================
// Storage & Snapshot Record Types
// ============================================================================

export const MAX_LOCAL_SNAPSHOTS = 3;

export interface SnapshotPayload {
  schemaVersion: '3.0.0';
  books: BookRecord[];
  units: UnitRecord[];
  reviewCards: ReviewCard[];
  studyLogs: StudyLog[];
  dailyStats: DailyStat[];
  completedLectures: CompletedLectureRecord[];
  bookScores: BookScoreRecord[];
  settings: AppSettings;
}

export type SnapshotReason =
  | 'session_complete'
  | 'daily_auto'
  | 'manual'
  | 'pre_import'
  | 'pre_restore'
  | 'pre_reset';

export interface LocalSnapshotRecord {
  id: string;
  createdAt: number;
  reason: SnapshotReason;
  summary: {
    bookCount: number;
    unitCount: number;
    reviewCardCount: number;
    studyLogCount: number;
  };
  checksumSha256: string;
  payload: SnapshotPayload;
}

export interface SyncMetaRecord {
  key: string;
  value: unknown;
  updatedAt: number;
}

export interface SettingsRecord {
  key: 'app';
  value: AppSettings;
  updatedAt: number;
}

export interface StoragePersistenceStatus {
  supported: boolean;
  persisted: boolean;
  usageBytes: number | null;
  quotaBytes: number | null;
  usagePercent: number | null;
  checkedAt: number;
}

// ============================================================================
// Canonical JSON & SHA-256 Utilities (Shared by Snapshots & Backup)
// ============================================================================

export function canonicalizeJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return '[' + value.map((item) => canonicalizeJson(item)).join(',') + ']';
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return (
    '{' +
    keys.map((k) => `${JSON.stringify(k)}:${canonicalizeJson(obj[k])}`).join(',') +
    '}'
  );
}

export async function computeSha256Hex(text: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto API (crypto.subtle) is unavailable in this environment.');
  }
  const bytes = new TextEncoder().encode(text);
  const digest = await subtle.digest('SHA-256', bytes);
  const hashArray = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < hashArray.length; i += 1) {
    hex += hashArray[i]!.toString(16).padStart(2, '0');
  }
  return hex;
}

export function generateUuid(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// ============================================================================
// Dexie Database Definition (Single Source of Truth for Persistent Data)
// ============================================================================

export class StudyShelfDB extends Dexie {
  books!: Table<BookRecord, string>;
  units!: Table<UnitRecord, string>;
  reviewCards!: Table<ReviewCard, string>;
  studyLogs!: Table<StudyLog, string>;
  dailyStats!: Table<DailyStat, string>;
  completedLectures!: Table<CompletedLectureRecord, string>;
  bookScores!: Table<BookScoreRecord, string>;
  snapshots!: Table<LocalSnapshotRecord, string>;
  syncMeta!: Table<SyncMetaRecord, string>;
  settings!: Table<SettingsRecord, 'app'>;

  constructor(databaseName: string = 'StudyShelfStudioDB') {
    super(databaseName);

    this.version(1).stores({
      books: 'bookId, updatedAt, deletedAt',
      units: 'unitId, bookId, updatedAt, deletedAt, [bookId+deletedAt]',
      reviewCards: 'questionId, bookId, unitId, due, state, lastReviewedAt',
      studyLogs: 'id, questionId, bookId, unitId, conceptTag, answeredAt',
      dailyStats: 'date',
      completedLectures: 'unitId, bookId, completedAt',
      bookScores: 'bookId, updatedAt',
      snapshots: 'id, createdAt',
      syncMeta: 'key, updatedAt',
      settings: 'key',
    });
  }
}

export const db = new StudyShelfDB();

// ============================================================================
// navigator.storage.persist() & Storage Quota Monitoring
// ============================================================================

export async function getStorageStatus(nowMs: number = Date.now()): Promise<StoragePersistenceStatus> {
  const storage =
    typeof navigator !== 'undefined' && navigator.storage ? navigator.storage : null;

  if (!storage) {
    return {
      supported: false,
      persisted: false,
      usageBytes: null,
      quotaBytes: null,
      usagePercent: null,
      checkedAt: nowMs,
    };
  }

  let persisted = false;
  try {
    if (typeof storage.persisted === 'function') {
      persisted = await storage.persisted();
    }
  } catch {
    persisted = false;
  }

  let usageBytes: number | null = null;
  let quotaBytes: number | null = null;
  let usagePercent: number | null = null;
  try {
    if (typeof storage.estimate === 'function') {
      const est = await storage.estimate();
      usageBytes = typeof est.usage === 'number' ? est.usage : null;
      quotaBytes = typeof est.quota === 'number' ? est.quota : null;
      if (usageBytes !== null && quotaBytes !== null && quotaBytes > 0) {
        usagePercent = Number(((usageBytes / quotaBytes) * 100).toFixed(2));
      }
    }
  } catch {
    // Ignore estimate errors in restricted contexts
  }

  return {
    supported: true,
    persisted,
    usageBytes,
    quotaBytes,
    usagePercent,
    checkedAt: nowMs,
  };
}

export async function requestStoragePersistence(
  nowMs: number = Date.now(),
): Promise<StoragePersistenceStatus> {
  const storage =
    typeof navigator !== 'undefined' && navigator.storage ? navigator.storage : null;

  if (!storage) {
    return getStorageStatus(nowMs);
  }

  try {
    const already =
      typeof storage.persisted === 'function' ? await storage.persisted() : false;
    if (!already && typeof storage.persist === 'function') {
      await storage.persist();
    }
  } catch {
    // Browser may reject persist() in non-secure or private contexts
  }

  return getStorageStatus(nowMs);
}

// ============================================================================
// Local 3-Generation Automatic Snapshots (Integrity-Checked)
// ============================================================================

export async function readSnapshotPayload(
  dbInstance: StudyShelfDB = db,
  fallbackSettings?: AppSettings,
): Promise<SnapshotPayload> {
  const [
    books,
    units,
    reviewCards,
    studyLogs,
    dailyStats,
    completedLectures,
    bookScores,
    settingsRec,
  ] = await dbInstance.transaction(
    'r',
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
      return Promise.all([
        dbInstance.books.toArray(),
        dbInstance.units.toArray(),
        dbInstance.reviewCards.toArray(),
        dbInstance.studyLogs.toArray(),
        dbInstance.dailyStats.toArray(),
        dbInstance.completedLectures.toArray(),
        dbInstance.bookScores.toArray(),
        dbInstance.settings.get('app'),
      ]);
    },
  );

  const settings: AppSettings = settingsRec?.value ?? fallbackSettings ?? {
    theme: 'system',
    dailyGoal: 10,
    reviewSessionLimit: 10,
    reviewQueueMode: 'rehab',
    targetRetention: 0.9,
    soundEnabled: true,
    soundVolume: 0.6,
    hapticsEnabled: true,
    ttsRate: 1.0,
    ttsAutoAdvance: true,
    streakFreezes: 0,
    lastExportedAt: null,
    progressResetAt: null,
  };

  return {
    schemaVersion: '3.0.0',
    books,
    units,
    reviewCards,
    studyLogs,
    dailyStats,
    completedLectures,
    bookScores,
    settings,
  };
}

export async function createLocalSnapshot(
  reason: SnapshotReason = 'manual',
  dbInstance: StudyShelfDB = db,
  nowMs: number = Date.now(),
): Promise<LocalSnapshotRecord> {
  const payload = await readSnapshotPayload(dbInstance);
  const checksumSha256 = await computeSha256Hex(canonicalizeJson(payload));

  const record: LocalSnapshotRecord = {
    id: `snap-${nowMs}-${generateUuid().slice(0, 8)}`,
    createdAt: nowMs,
    reason,
    summary: {
      bookCount: payload.books.filter((b) => b.deletedAt === null).length,
      unitCount: payload.units.filter((u) => u.deletedAt === null).length,
      reviewCardCount: payload.reviewCards.length,
      studyLogCount: payload.studyLogs.length,
    },
    checksumSha256,
    payload,
  };

  await dbInstance.transaction('rw', dbInstance.snapshots, async () => {
    await dbInstance.snapshots.put(record);
    const allSorted = await dbInstance.snapshots.orderBy('createdAt').reverse().toArray();
    if (allSorted.length > MAX_LOCAL_SNAPSHOTS) {
      const toDelete = allSorted.slice(MAX_LOCAL_SNAPSHOTS).map((s) => s.id);
      await dbInstance.snapshots.bulkDelete(toDelete);
    }
  });

  return record;
}

export async function createDailyAutoSnapshotIfDue(
  dbInstance: StudyShelfDB = db,
  nowMs: number = Date.now(),
  minIntervalMs: number = 24 * 60 * 60 * 1000,
): Promise<LocalSnapshotRecord | null> {
  const latest = await dbInstance.snapshots.orderBy('createdAt').reverse().first();
  if (latest && nowMs - latest.createdAt < minIntervalMs) {
    return null;
  }
  return createLocalSnapshot('daily_auto', dbInstance, nowMs);
}

export async function listLocalSnapshots(
  dbInstance: StudyShelfDB = db,
): Promise<LocalSnapshotRecord[]> {
  return dbInstance.snapshots.orderBy('createdAt').reverse().toArray();
}

export async function restoreLocalSnapshot(
  snapshotId: string,
  dbInstance: StudyShelfDB = db,
  nowMs: number = Date.now(),
): Promise<LocalSnapshotRecord> {
  const snap = await dbInstance.snapshots.get(snapshotId);
  if (!snap) {
    throw new Error(`指定されたスナップショットが見つかりません: ${snapshotId}`);
  }

  // Verify SHA-256 integrity before touching user data
  const actualHash = await computeSha256Hex(canonicalizeJson(snap.payload));
  if (actualHash !== snap.checksumSha256) {
    throw new Error('スナップショットの整合性検証（SHA-256）に失敗しました。データが破損しています。');
  }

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

      if (snap.payload.books.length > 0) {
        await dbInstance.books.bulkPut(snap.payload.books);
      }
      if (snap.payload.units.length > 0) {
        await dbInstance.units.bulkPut(snap.payload.units);
      }
      if (snap.payload.reviewCards.length > 0) {
        await dbInstance.reviewCards.bulkPut(snap.payload.reviewCards);
      }
      if (snap.payload.studyLogs.length > 0) {
        await dbInstance.studyLogs.bulkPut(snap.payload.studyLogs);
      }
      if (snap.payload.dailyStats.length > 0) {
        await dbInstance.dailyStats.bulkPut(snap.payload.dailyStats);
      }
      if (snap.payload.completedLectures.length > 0) {
        await dbInstance.completedLectures.bulkPut(snap.payload.completedLectures);
      }
      if (snap.payload.bookScores.length > 0) {
        await dbInstance.bookScores.bulkPut(snap.payload.bookScores);
      }
      await dbInstance.settings.put({
        key: 'app',
        value: snap.payload.settings,
        updatedAt: nowMs,
      });
    },
  );

  return snap;
}
