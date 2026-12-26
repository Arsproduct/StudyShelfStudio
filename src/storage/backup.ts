import { z } from 'zod';
import {
  DEFAULT_APP_SETTINGS,
  UnitV2Schema,
  UnitV3Schema,
  type AppSettings,
} from '../domain/schema';
import {
  migrateBackupV2ToV3,
  migrateUnitV2ToV3,
} from '../domain/v2Migration';
import {
  canonicalizeJson,
  computeSha256Hex,
  createLocalSnapshot,
  db,
  type SnapshotPayload,
  type StudyShelfDB,
} from './db';
import {
  exportAllDataset,
  getAppSettings,
  replaceAllDataset,
  updateAppSettings,
  upsertUnit,
} from './repository';

// ============================================================================
// Backup v3.0.0 Format & Secret Scrubbing Guard
// ============================================================================

export const BACKUP_REMINDER_DAYS = 7;

const FORBIDDEN_SECRET_KEYS = new Set([
  'token',
  'pat',
  'githubtoken',
  'githubpat',
  'gisttoken',
  'accesstoken',
  'refreshtoken',
  'secret',
  'password',
  'passphrase',
  'authorization',
  'apikey',
  'privatekey',
]);

/**
 * Recursively strips any forbidden credential/secret keys before export or sync.
 * Guarantees that GitHub PATs or tokens can NEVER leak into backups or remote payloads.
 */
export function scrubSecretFields<T>(input: T): T {
  if (input === null || typeof input !== 'object') {
    return input;
  }
  if (Array.isArray(input)) {
    return input.map((item) => scrubSecretFields(item)) as unknown as T;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (FORBIDDEN_SECRET_KEYS.has(k.toLowerCase())) {
      continue;
    }
    out[k] = scrubSecretFields(v);
  }
  return out as T;
}

export interface BackupV3File {
  backup_version: '3.0.0';
  app: 'StudyShelf Studio';
  exported_at: string;
  checksum_sha256: string;
  payload: SnapshotPayload;
}

const BackupV3EnvelopeSchema = z.object({
  backup_version: z.literal('3.0.0'),
  app: z.string().optional(),
  exported_at: z.string(),
  checksum_sha256: z.string().regex(/^[a-f0-9]{64}$/i, 'Invalid SHA-256 checksum format'),
  payload: z.object({
    schemaVersion: z.literal('3.0.0'),
    books: z.array(z.any()),
    units: z.array(z.any()),
    reviewCards: z.array(z.any()),
    studyLogs: z.array(z.any()),
    dailyStats: z.array(z.any()),
    completedLectures: z.array(z.any()),
    bookScores: z.array(z.any()),
    settings: z.any(),
  }),
});

export interface ExportBackupResult {
  backup: BackupV3File;
  json: string;
  filename: string;
}

export async function exportFullBackup(
  dbInstance: StudyShelfDB = db,
  nowMs: number = Date.now(),
): Promise<ExportBackupResult> {
  // Record export timestamp in settings before reading snapshot payload
  await updateAppSettings({ lastExportedAt: nowMs }, dbInstance, nowMs);

  const rawPayload = await exportAllDataset(dbInstance);
  const cleanPayload = scrubSecretFields(rawPayload);
  const checksumSha256 = await computeSha256Hex(canonicalizeJson(cleanPayload));

  const exportedAtIso = new Date(nowMs).toISOString();
  const backup: BackupV3File = {
    backup_version: '3.0.0',
    app: 'StudyShelf Studio',
    exported_at: exportedAtIso,
    checksum_sha256: checksumSha256,
    payload: cleanPayload,
  };

  const dateTag = exportedAtIso.slice(0, 10);
  return {
    backup,
    json: JSON.stringify(backup, null, 2),
    filename: `studyshelf-backup-${dateTag}.studyshelf.json`,
  };
}

// ============================================================================
// SHA-256 Verification
// ============================================================================

export interface BackupVerificationResult {
  valid: boolean;
  backup?: BackupV3File;
  expectedChecksum?: string;
  actualChecksum?: string;
  error?: string;
}

export async function verifyBackupV3(raw: unknown): Promise<BackupVerificationResult> {
  const parsed = BackupV3EnvelopeSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      valid: false,
      error: `v3.0.0 バックアップ形式が不正です: ${parsed.error.issues[0]?.message ?? 'schema error'}`,
    };
  }

  const envelope = parsed.data as unknown as BackupV3File;
  const actualChecksum = await computeSha256Hex(canonicalizeJson(envelope.payload));
  if (actualChecksum.toLowerCase() !== envelope.checksum_sha256.toLowerCase()) {
    return {
      valid: false,
      expectedChecksum: envelope.checksum_sha256,
      actualChecksum,
      error:
        'バックアップファイルの SHA-256 チェックサムが一致しません。ファイルが破損または改ざんされています。',
    };
  }

  return {
    valid: true,
    backup: envelope,
    expectedChecksum: envelope.checksum_sha256,
    actualChecksum,
  };
}

// ============================================================================
// Universal Lossless Import (v3.0.0 Backup / v2.0.0 Backup / Single Unit v2/v3)
// ============================================================================

export type ImportedFormat = 'backup_v3' | 'backup_v2' | 'unit_v3' | 'unit_v2';

export interface ImportBackupOptions {
  /** 'replace' clears existing user data (for full backups); 'merge' adds/overwrites by key */
  mode?: 'replace' | 'merge';
  createPreImportSnapshot?: boolean;
  nowMs?: number;
}

export interface ImportBackupResult {
  format: ImportedFormat;
  bookCount: number;
  unitCount: number;
  reviewCardCount: number;
  studyLogCount: number;
  completedLectureCount: number;
  bookScoreCount: number;
}

function parseJsonInput(rawOrString: unknown): unknown {
  if (typeof rawOrString === 'string') {
    const trimmed = rawOrString.replace(/^\uFEFF/, '').trim();
    return JSON.parse(trimmed);
  }
  return rawOrString;
}

export async function importBackupJson(
  rawOrString: unknown,
  options: ImportBackupOptions = {},
  dbInstance: StudyShelfDB = db,
): Promise<ImportBackupResult> {
  const nowMs = options.nowMs ?? Date.now();
  const mode = options.mode ?? 'replace';
  const parsed = parseJsonInput(rawOrString);

  if (parsed === null || typeof parsed !== 'object') {
    throw new Error('JSONオブジェクト形式ではありません。');
  }

  const obj = parsed as Record<string, unknown>;

  // 1) StudyShelf v3.0.0 Full Backup (SHA-256 verified)
  if (obj.backup_version === '3.0.0') {
    const verification = await verifyBackupV3(parsed);
    if (!verification.valid || !verification.backup) {
      throw new Error(verification.error ?? 'SHA-256 検証に失敗しました。');
    }

    if (options.createPreImportSnapshot) {
      const existingBooks = await dbInstance.books.count();
      if (existingBooks > 0) {
        await createLocalSnapshot('pre_import', dbInstance, nowMs);
      }
    }

    const cleanPayload = scrubSecretFields(verification.backup.payload);
    if (mode === 'replace') {
      await replaceAllDataset(cleanPayload, dbInstance, nowMs);
    } else {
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
          if (cleanPayload.books.length > 0) await dbInstance.books.bulkPut(cleanPayload.books);
          if (cleanPayload.units.length > 0) await dbInstance.units.bulkPut(cleanPayload.units);
          if (cleanPayload.reviewCards.length > 0) {
            await dbInstance.reviewCards.bulkPut(cleanPayload.reviewCards);
          }
          if (cleanPayload.studyLogs.length > 0) {
            await dbInstance.studyLogs.bulkPut(cleanPayload.studyLogs);
          }
          if (cleanPayload.dailyStats.length > 0) {
            await dbInstance.dailyStats.bulkPut(cleanPayload.dailyStats);
          }
          if (cleanPayload.completedLectures.length > 0) {
            await dbInstance.completedLectures.bulkPut(cleanPayload.completedLectures);
          }
          if (cleanPayload.bookScores.length > 0) {
            await dbInstance.bookScores.bulkPut(cleanPayload.bookScores);
          }
          await dbInstance.settings.put({
            key: 'app',
            value: { ...DEFAULT_APP_SETTINGS, ...cleanPayload.settings },
            updatedAt: nowMs,
          });
        },
      );
    }

    return {
      format: 'backup_v3',
      bookCount: cleanPayload.books.filter((b) => b.deletedAt === null).length,
      unitCount: cleanPayload.units.filter((u) => u.deletedAt === null).length,
      reviewCardCount: cleanPayload.reviewCards.length,
      studyLogCount: cleanPayload.studyLogs.length,
      completedLectureCount: cleanPayload.completedLectures.length,
      bookScoreCount: cleanPayload.bookScores.length,
    };
  }

  // 2) StudyShelf v2.0.0 Full Backup (Lossless Migration via domain/v2Migration.ts)
  if (obj.backup_version === '2.0.0') {
    const migrated = migrateBackupV2ToV3(parsed, nowMs);

    if (options.createPreImportSnapshot) {
      const existingBooks = await dbInstance.books.count();
      if (existingBooks > 0) {
        await createLocalSnapshot('pre_import', dbInstance, nowMs);
      }
    }

    const currentSettings = await getAppSettings(dbInstance);
    if (mode === 'replace') {
      await replaceAllDataset(
        {
          schemaVersion: '3.0.0',
          books: migrated.books,
          units: migrated.units,
          reviewCards: migrated.reviewCards,
          studyLogs: [],
          dailyStats: [],
          completedLectures: migrated.completedLectures,
          bookScores: migrated.bookScores,
          settings: currentSettings,
        },
        dbInstance,
        nowMs,
      );
    } else {
      await dbInstance.transaction(
        'rw',
        [
          dbInstance.books,
          dbInstance.units,
          dbInstance.reviewCards,
          dbInstance.completedLectures,
          dbInstance.bookScores,
        ],
        async () => {
          if (migrated.books.length > 0) await dbInstance.books.bulkPut(migrated.books);
          if (migrated.units.length > 0) await dbInstance.units.bulkPut(migrated.units);
          if (migrated.reviewCards.length > 0) {
            await dbInstance.reviewCards.bulkPut(migrated.reviewCards);
          }
          if (migrated.completedLectures.length > 0) {
            await dbInstance.completedLectures.bulkPut(migrated.completedLectures);
          }
          if (migrated.bookScores.length > 0) {
            await dbInstance.bookScores.bulkPut(migrated.bookScores);
          }
        },
      );
    }

    return {
      format: 'backup_v2',
      bookCount: migrated.books.length,
      unitCount: migrated.units.length,
      reviewCardCount: migrated.reviewCards.length,
      studyLogCount: 0,
      completedLectureCount: migrated.completedLectures.length,
      bookScoreCount: migrated.bookScores.length,
    };
  }

  // 3) Single Unit JSON (v3.0.0 or v2.0.0)
  if (obj.schema_version === '3.0.0' || obj.schema_version === '2.0.0') {
    const isV2 = obj.schema_version === '2.0.0';
    if (isV2) {
      UnitV2Schema.parse(parsed);
    } else {
      UnitV3Schema.parse(parsed);
    }
    const unitV3 = migrateUnitV2ToV3(parsed);
    await upsertUnit(unitV3, { nowMs }, dbInstance);

    return {
      format: isV2 ? 'unit_v2' : 'unit_v3',
      bookCount: 1,
      unitCount: 1,
      reviewCardCount: 0,
      studyLogCount: 0,
      completedLectureCount: 0,
      bookScoreCount: 1,
    };
  }

  throw new Error(
    '対応していないJSON形式です。StudyShelf v3.0.0 / v2.0.0 のバックアップまたは単元JSONを指定してください。',
  );
}

// ============================================================================
// Backup Reminder (SPEC 4.3: 7 days without cloud sync)
// ============================================================================

export function shouldShowBackupReminder(
  settings: AppSettings,
  hasCloudSyncConfigured: boolean,
  nowMs: number = Date.now(),
): boolean {
  if (hasCloudSyncConfigured) return false;
  if (settings.lastExportedAt === null) return true;
  const elapsedMs = nowMs - settings.lastExportedAt;
  return elapsedMs > BACKUP_REMINDER_DAYS * 24 * 60 * 60 * 1000;
}
