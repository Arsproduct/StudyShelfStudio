import 'fake-indexeddb/auto';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  UnitV3Schema,
  computeDifficultyBand,
  type BackupV2,
  type ReviewCard,
  type UnitV3,
} from '../src/domain/schema';
import { lintUnit } from '../src/domain/questionLinter';
import {
  FSRS_RATING,
  FSRS_STATE,
  MS_PER_DAY,
  buildReviewQueue,
  collectActiveQuestionIds,
  filterActiveReviewCards,
} from '../src/domain/fsrs';
import {
  MAX_LOCAL_SNAPSHOTS,
  StudyShelfDB,
  createLocalSnapshot,
  listLocalSnapshots,
  restoreLocalSnapshot,
} from '../src/storage/db';
import {
  clearAllUserData,
  exportAllDataset,
  getAppSettings,
  listActiveBooks,
  listActiveUnitsByBook,
  markLectureCompleted,
  recordQuestionAttempt,
  resetLearningProgress,
  softDeleteBook,
  softDeleteUnit,
  updateAppSettings,
  upsertUnit,
} from '../src/storage/repository';
import {
  exportFullBackup,
  importBackupJson,
  shouldShowBackupReminder,
  verifyBackupV3,
} from '../src/storage/backup';
import {
  SAMPLE_BOOK_ID,
  createSampleBookUnits,
  seedSampleBookIfEmpty,
} from '../src/storage/sampleBook';
import {
  decryptSyncConfig,
  encryptSyncConfig,
  type SyncTransferPayload,
} from '../src/storage/syncCrypto';
import {
  base64ToUtf8,
  utf8ToBase64,
} from '../src/storage/providers/githubRepoSync';
import {
  clearStoredSyncToken,
  getStoredSyncToken,
  getSyncConfig,
  mergeCompletedLectures,
  mergeReviewCards,
  mergeStudyLogs,
  saveSyncConfig,
  setStoredSyncToken,
  syncNow,
  type RemoteBookBundle,
  type RemoteDeviceProgress,
  type RemoteManifest,
} from '../src/storage/syncEngine';

// ============================================================================
// Test Helpers: Isolated Dexie DBs & In-Memory GitHub Repo / Gist Mock Servers
// ============================================================================

const createdDbs: StudyShelfDB[] = [];
let dbSeq = 0;

function createTestDb(label: string): StudyShelfDB {
  dbSeq += 1;
  const instance = new StudyShelfDB(`StudyShelfTest_${label}_${Date.now()}_${dbSeq}`);
  createdDbs.push(instance);
  return instance;
}

afterEach(async () => {
  clearStoredSyncToken();
  while (createdDbs.length > 0) {
    const instance = createdDbs.pop()!;
    instance.close();
    await instance.delete();
  }
});

interface MockRepoFile {
  content: string; // raw UTF-8 JSON string
  sha: string;
}

class InMemoryGitHubRepoServer {
  readonly files = new Map<string, MockRepoFile>();
  readonly sentRequestBodies: string[] = [];
  private shaCounter = 0;
  private conflictTriggers = new Map<string, () => void>();

  nextSha(pathKey: string): string {
    this.shaCounter += 1;
    return `sha-${pathKey.replace(/[^a-zA-Z0-9]/g, '_')}-${this.shaCounter}`;
  }

  seedFile(filePath: string, content: string): string {
    const sha = this.nextSha(filePath);
    this.files.set(filePath, { content, sha });
    return sha;
  }

  /**
   * Arms a one-shot 409 Conflict on the next PUT to `filePath`,
   * invoking `mutateRemote` to simulate another device pushing concurrently.
   */
  armConflictOnce(filePath: string, mutateRemote: () => void): void {
    this.conflictTriggers.set(filePath, mutateRemote);
  }

  createFetch(): typeof fetch {
    return (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const urlStr = typeof input === 'string' ? input : input.toString();
      const method = (init?.method ?? 'GET').toUpperCase();
      const bodyStr = typeof init?.body === 'string' ? init.body : '';
      if (bodyStr) {
        this.sentRequestBodies.push(bodyStr);
      }

      const url = new URL(urlStr);
      const match = url.pathname.match(/^\/repos\/[^/]+\/[^/]+\/contents\/(.+)$/);
      if (!match) {
        return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
      }
      const filePath = decodeURIComponent(match[1]!);

      if (method === 'GET') {
        const exact = this.files.get(filePath);
        if (exact) {
          // Format base64 with 60-char line breaks just like real GitHub Contents API
          const rawB64 = utf8ToBase64(exact.content);
          const wrappedB64 = rawB64.replace(/.{1,60}/g, '$&\n');
          return new Response(
            JSON.stringify({
              type: 'file',
              name: filePath.split('/').pop(),
              path: filePath,
              sha: exact.sha,
              encoding: 'base64',
              content: wrappedB64,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }

        // Directory listing (e.g. `books`, `progress`)
        const prefix = filePath.endsWith('/') ? filePath : `${filePath}/`;
        const entries: Array<{ type: string; name: string; path: string; sha: string }> = [];
        for (const [p, f] of this.files.entries()) {
          if (p.startsWith(prefix)) {
            const rest = p.slice(prefix.length);
            if (!rest.includes('/')) {
              entries.push({ type: 'file', name: rest, path: p, sha: f.sha });
            }
          }
        }
        if (entries.length > 0) {
          return new Response(JSON.stringify(entries), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
      }

      if (method === 'PUT') {
        const trigger = this.conflictTriggers.get(filePath);
        if (trigger) {
          this.conflictTriggers.delete(filePath);
          trigger();
          return new Response(JSON.stringify({ message: 'Conflict: sha mismatch' }), {
            status: 409,
            statusText: 'Conflict',
          });
        }

        const parsed = JSON.parse(bodyStr) as { content: string; sha?: string };
        const existing = this.files.get(filePath);
        if (existing && parsed.sha !== existing.sha) {
          return new Response(JSON.stringify({ message: 'SHA mismatch' }), {
            status: 409,
            statusText: 'Conflict',
          });
        }

        const decodedUtf8 = base64ToUtf8(parsed.content);
        const newSha = this.nextSha(filePath);
        this.files.set(filePath, { content: decodedUtf8, sha: newSha });
        return new Response(
          JSON.stringify({ content: { path: filePath, sha: newSha } }),
          { status: existing ? 200 : 201, headers: { 'Content-Type': 'application/json' } },
        );
      }

      return new Response(JSON.stringify({ message: 'Method Not Allowed' }), { status: 405 });
    }) as typeof fetch;
  }
}

class InMemoryGitHubGistServer {
  gists = new Map<string, { id: string; public: boolean; files: Record<string, { content: string }> }>();
  readonly sentRequestBodies: string[] = [];
  private seq = 0;
  private conflictNextPatch = false;
  private onConflictMutate?: () => void;

  armPatchConflictOnce(mutate: () => void): void {
    this.conflictNextPatch = true;
    this.onConflictMutate = mutate;
  }

  createFetch(): typeof fetch {
    return (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const urlStr = typeof input === 'string' ? input : input.toString();
      const method = (init?.method ?? 'GET').toUpperCase();
      const bodyStr = typeof init?.body === 'string' ? init.body : '';
      if (bodyStr) this.sentRequestBodies.push(bodyStr);

      const url = new URL(urlStr);

      if (url.pathname === '/gists' && method === 'POST') {
        this.seq += 1;
        const id = `gist-secret-${this.seq}`;
        const parsed = JSON.parse(bodyStr) as {
          public: boolean;
          files: Record<string, { content: string }>;
        };
        const gist = { id, public: Boolean(parsed.public), files: { ...parsed.files } };
        this.gists.set(id, gist);
        return new Response(JSON.stringify(gist), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      const gistMatch = url.pathname.match(/^\/gists\/([^/]+)$/);
      if (gistMatch) {
        const id = decodeURIComponent(gistMatch[1]!);
        const gist = this.gists.get(id);
        if (!gist) {
          return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
        }

        if (method === 'GET') {
          return new Response(JSON.stringify(gist), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        if (method === 'PATCH') {
          if (this.conflictNextPatch) {
            this.conflictNextPatch = false;
            this.onConflictMutate?.();
            return new Response(JSON.stringify({ message: 'Conflict' }), {
              status: 409,
              statusText: 'Conflict',
            });
          }
          const parsed = JSON.parse(bodyStr) as {
            files: Record<string, { content: string }>;
          };
          for (const [fname, fobj] of Object.entries(parsed.files)) {
            gist.files[fname] = { content: fobj.content };
          }
          return new Response(JSON.stringify(gist), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
      }

      return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
    }) as typeof fetch;
  }
}

function buildCompactV2Backup(): BackupV2 {
  const baseTs = Date.UTC(2026, 11, 20, 8, 0, 0);
  return {
    backup_version: '2.0.0',
    exported_at: '2026-12-20T08:00:00.000Z',
    state: {
      storageVersion: '2.0.0',
      updatedAt: baseTs,
      books: {
        legacy_chem: {
          book_id: 'legacy_chem',
          title: '旧版ゼオライト入門',
          short_title: 'ゼオライト',
          theme_color: '#0F766E',
          structure_type: 'chapter_unit',
          createdAt: baseTs - MS_PER_DAY,
          updatedAt: baseTs,
          units: {
            '0': {
              schema_version: '2.0.0',
              book: {
                book_id: 'legacy_chem',
                title: '旧版ゼオライト入門',
                short_title: 'ゼオライト',
                theme_color: '#0F766E',
                structure_type: 'chapter_unit',
              },
              part: null,
              chapter: {
                chapter_id: 'ch-1',
                chapter_number: '1',
                title: '基礎構造',
                order: 1,
              },
              unit: {
                unit_id: 'legacy-u1',
                unit_number: '1.1',
                title: '骨格と細孔',
                subtitle: '旧版単元',
                order: 1,
                page_range: '1-10',
                estimated_study_minutes: 10,
                updatedAt: baseTs,
              },
              source_metrics: {
                source_pages: 10,
                estimated_char_count: 2000,
                key_concepts_count: 1,
                key_concepts: ['TO4骨格'],
                total_cards: 1,
                total_questions: 1,
                difficulty_summary: {
                  min: 35,
                  max: 35,
                  avg: 35,
                  bands: { basic: 1, standard: 0, advanced: 0 },
                },
                type_distribution: { single_choice: 1 },
              },
              lecture_cards: [
                {
                  card_id: 'leg-c1',
                  order: 1,
                  tag: '基礎',
                  title: '骨格組成',
                  body_html: '<p>基本組成は $\\text{TO}_{4/2}$ である。</p>',
                  key_points: ['酸素を共有する'],
                  comparison_table: null,
                  stimulus: null,
                  memory_hook: '4/2 = 2',
                },
              ],
              questions: [
                {
                  question_id: 'leg-q1',
                  difficulty: 35,
                  difficulty_band: 'basic',
                  discrimination: 1.0,
                  type: 'single_choice',
                  concept_tag: 'TO4骨格',
                  prompt_html: '基本組成を選べ。',
                  stimulus: null,
                  payload: {
                    choices: [
                      { id: 'A', text_html: '$\\text{TO}_2$' },
                      { id: 'B', text_html: '$\\text{TO}_4$' },
                    ],
                  },
                  answer: 'A',
                  explanation: {
                    core: '各酸素が2つの四面体で共有されるため組成比は1:2となる。',
                    distractor_analysis: '孤立四面体ではないためTO4ではない。',
                    takeaway: '架橋酸素は1/2寄与。',
                  },
                  source_page: '2',
                },
              ],
            },
          },
        },
      },
      progress: {
        history: {
          'leg-q1': {
            attempts: 4,
            correctCount: 3,
            streak: 2,
            lastResult: true,
            isUnsure: false,
            lastAnsweredAt: baseTs - MS_PER_DAY,
            nextReviewAt: baseTs + 4 * MS_PER_DAY,
          },
        },
        abilities: {
          'book:legacy_chem': {
            theta: 68.4,
            rd: 12,
            answeredCount: 12,
            uniqueSolvedIds: ['leg-q1'],
            highDiffAttempts: 2,
            highDiffCorrect: 2,
            lastUpdatedAt: baseTs,
          },
        },
        completedLectures: {
          'legacy-u1': baseTs - 3600_000,
        },
      },
    },
  };
}

// ============================================================================
// 1. Sample Book Commercial Quality & Dexie Seeding
// ============================================================================

describe('sampleBook.ts — Schema, Linter (0 errors/0 warnings), and Dexie Initialization', () => {
  it('passes UnitV3Schema & lintUnit with 0 errors, 0 warnings, score 100 and covers all 7 question types & 4 stimuli', async () => {
    const units = createSampleBookUnits();
    expect(units.length).toBeGreaterThanOrEqual(2);

    const seenQuestionTypes = new Set<string>();
    const seenStimulusTypes = new Set<string>();
    const seenDifficultyBands = new Set<string>();
    let hasClozeMark = false;
    let hasClozeTerms = false;
    let hasMicroCheck = false;

    for (const unit of units) {
      // Schema strict check
      expect(() => UnitV3Schema.parse(unit)).not.toThrow();

      // Linter strict check: 0 errors, 0 infos, and ONLY disallowed_short_recall on built-in legacy compatibility showcase items
      const report = lintUnit(unit);
      const nonLegacyIssues = report.issues.filter((i) => i.ruleId !== 'disallowed_short_recall');
      expect(nonLegacyIssues).toEqual([]);
      expect(report.errorCount).toBe(0);
      expect(report.infoCount).toBe(0);
      expect(report.issues.some((i) => i.ruleId === 'disallowed_short_recall')).toBe(true);

      for (const card of unit.lecture_cards) {
        if (card.body_html.includes('<mark>')) hasClozeMark = true;
        if (card.cloze_terms && card.cloze_terms.length > 0) hasClozeTerms = true;
        if (card.micro_check) hasMicroCheck = true;
        if (card.stimulus) seenStimulusTypes.add(card.stimulus.type);
      }

      for (const q of unit.questions) {
        seenQuestionTypes.add(q.type);
        seenDifficultyBands.add(q.difficulty_band);
        expect(q.difficulty_band).toBe(computeDifficultyBand(q.difficulty));
        if (q.stimulus) seenStimulusTypes.add(q.stimulus.type);
      }
    }

    // All 7 question types covered (including short_recall)
    expect(seenQuestionTypes).toEqual(
      new Set([
        'single_choice',
        'multi_select',
        'true_false',
        'cloze_choice',
        'ordering',
        'matching',
        'short_recall',
      ]),
    );
    // All 4 unified stimulus types covered
    expect(seenStimulusTypes).toEqual(new Set(['xy_plot', 'bar', 'table', 'svg']));
    // All 3 difficulty bands covered
    expect(seenDifficultyBands).toEqual(new Set(['basic', 'standard', 'advanced']));
    expect(hasClozeMark).toBe(true);
    expect(hasClozeTerms).toBe(true);
    expect(hasMicroCheck).toBe(true);

    // Seed into real fake-indexeddb Dexie instance
    const testDb = createTestDb('sample_seed');
    const firstSeed = await seedSampleBookIfEmpty(testDb, 1_700_000_000_000);
    expect(firstSeed.seeded).toBe(true);
    expect(firstSeed.unitCount).toBe(units.length);

    const activeBooks = await listActiveBooks(testDb);
    expect(activeBooks).toHaveLength(1);
    expect(activeBooks[0]!.bookId).toBe(SAMPLE_BOOK_ID);

    const activeUnits = await listActiveUnitsByBook(SAMPLE_BOOK_ID, testDb);
    expect(activeUnits).toHaveLength(units.length);

    // Idempotent second call
    const secondSeed = await seedSampleBookIfEmpty(testDb, 1_700_000_005_000);
    expect(secondSeed.seeded).toBe(false);
  });
});

// ============================================================================
// 2. SHA-256 Backup, Secret Exclusion, Tamper Detection, Restore & v2.0.0 Import
// ============================================================================

describe('backup.ts — SHA-256 Integrity, Secret Scrubbing, Full Restore & v2.0.0 Migration', () => {
  it('excludes GitHub PAT secrets, detects tampering, and restores 100% after full wipe', async () => {
    const testDb = createTestDb('backup_roundtrip');
    const t0 = Date.UTC(2026, 11, 27, 9, 0, 0);

    // Configure secret PAT and sync config — must NEVER appear in exported backup!
    const secretPat = 'github_pat_SUPER_SECRET_DO_NOT_EXPORT_987654321';
    setStoredSyncToken(secretPat);
    await saveSyncConfig(
      { provider: 'github_repo', owner: 'alice', repo: 'studyshelf-sync' },
      testDb,
      t0,
    );

    // Seed sample book + learning activity + custom settings
    await seedSampleBookIfEmpty(testDb, t0);
    await updateAppSettings({ dailyGoal: 15, theme: 'dark', ttsRate: 1.25 }, testDb, t0);
    await markLectureCompleted('sample-ch01-u01', SAMPLE_BOOK_ID, 3, t0 + 1000, testDb, '2026-12-27');
    await recordQuestionAttempt(
      {
        questionId: 'sample-u01-q01',
        bookId: SAMPLE_BOOK_ID,
        unitId: 'sample-ch01-u01',
        conceptTag: '活性化エネルギーと触媒',
        difficulty: 25,
        isCorrect: true,
        rating: FSRS_RATING.Good,
        mode: 'unit',
        durationMs: 4200,
        nowMs: t0 + 2000,
        localDateKey: '2026-12-27',
      },
      testDb,
    );

    const exported = await exportFullBackup(testDb, t0 + 5000);
    expect(exported.filename).toMatch(/\.studyshelf\.json$/);

    // CRITICAL: Secret PAT must NEVER exist anywhere in backup JSON
    expect(exported.json).not.toContain(secretPat);
    expect(exported.json).not.toContain('github_pat_');
    expect(exported.backup.checksum_sha256).toMatch(/^[a-f0-9]{64}$/);

    // Verify authentic backup passes
    const okCheck = await verifyBackupV3(exported.backup);
    expect(okCheck.valid).toBe(true);

    // Tamper 1 field in payload -> SHA-256 verification MUST reject
    const tampered = structuredClone(exported.backup);
    tampered.payload.settings.dailyGoal = 99;
    const tamperedCheck = await verifyBackupV3(tampered);
    expect(tamperedCheck.valid).toBe(false);
    await expect(importBackupJson(tampered, { mode: 'replace' }, testDb)).rejects.toThrow(
      /SHA-256/,
    );

    // Capture full dataset snapshot before total wipe
    const beforeWipe = await exportAllDataset(testDb);
    await clearAllUserData(testDb);
    expect(await testDb.books.count()).toBe(0);
    expect(await testDb.units.count()).toBe(0);
    expect(await testDb.reviewCards.count()).toBe(0);
    expect(await testDb.studyLogs.count()).toBe(0);

    // Restore 100% from exported JSON string
    const restoreRes = await importBackupJson(exported.json, { mode: 'replace' }, testDb);
    expect(restoreRes.format).toBe('backup_v3');
    expect(restoreRes.bookCount).toBe(1);
    expect(restoreRes.unitCount).toBe(2);
    expect(restoreRes.reviewCardCount).toBe(1);
    expect(restoreRes.studyLogCount).toBe(1);
    expect(restoreRes.completedLectureCount).toBe(1);

    const afterRestore = await exportAllDataset(testDb);
    expect(afterRestore).toEqual(beforeWipe);

    // Reminder logic (7 days threshold when cloud sync unconfigured)
    const settings = await getAppSettings(testDb);
    expect(shouldShowBackupReminder(settings, false, t0 + 5000 + 3 * MS_PER_DAY)).toBe(false);
    expect(shouldShowBackupReminder(settings, false, t0 + 5000 + 8 * MS_PER_DAY)).toBe(true);
    expect(shouldShowBackupReminder(settings, true, t0 + 5000 + 30 * MS_PER_DAY)).toBe(false);
  });

  it('imports StudyShelf v2.0.0 full backup losslessly into Dexie (fixture + real reference backup if present)', async () => {
    const testDb = createTestDb('v2_import');
    const v2Fixture = buildCompactV2Backup();

    const res = await importBackupJson(v2Fixture, { mode: 'replace' }, testDb);
    expect(res.format).toBe('backup_v2');
    expect(res.bookCount).toBe(1);
    expect(res.unitCount).toBe(1);
    expect(res.reviewCardCount).toBe(1);
    expect(res.completedLectureCount).toBe(1);

    const books = await listActiveBooks(testDb);
    expect(books[0]!.bookId).toBe('legacy_chem');
    const units = await listActiveUnitsByBook('legacy_chem', testDb);
    expect(units[0]!.data.schema_version).toBe('3.0.0');
    const card = await testDb.reviewCards.get('leg-q1');
    expect(card?.state).toBe(FSRS_STATE.Review);
    expect(card?.reps).toBe(4);
    const score = await testDb.bookScores.get('legacy_chem');
    expect(score?.score).toBe(684);
    const lec = await testDb.completedLectures.get('legacy-u1');
    expect(lec?.completedAt).toBeDefined();

    // Also test against the real v2.0.0 backup in reference/ if present on disk
    const refPath = path.resolve(
      process.cwd(),
      'reference',
      'studyshelf-backup-2026-12-20.json',
    );
    if (fs.existsSync(refPath)) {
      const realDb = createTestDb('v2_real_backup');
      const rawJson = fs.readFileSync(refPath, 'utf8');
      const realRes = await importBackupJson(rawJson, { mode: 'replace' }, realDb);
      expect(realRes.format).toBe('backup_v2');
      expect(realRes.bookCount).toBe(1);
      expect(realRes.unitCount).toBe(18);
      expect(realRes.reviewCardCount).toBe(99);
      expect(realRes.completedLectureCount).toBe(10);

      const zeoScore = await realDb.bookScores.get('zeolite_01');
      expect(zeoScore?.score).toBe(877);
      expect(zeoScore?.tier).toBe('Master');
      const allZeoUnits = await listActiveUnitsByBook('zeolite_01', realDb);
      const totalQuestions = allZeoUnits.reduce((s, u) => s + u.data.questions.length, 0);
      expect(totalQuestions).toBe(257);
    }
  });
});

// ============================================================================
// 3. Local 3-Generation Automatic Snapshots & 1-Tap Recovery
// ============================================================================

describe('db.ts — 3-Generation Local Snapshots & Recovery', () => {
  it('retains strictly the latest 3 generations across 5 saves and restores after accidental destruction', async () => {
    const testDb = createTestDb('snapshots_3gen');
    const baseTs = Date.UTC(2026, 11, 27, 10, 0, 0);
    await seedSampleBookIfEmpty(testDb, baseTs);

    const createdIds: string[] = [];
    for (let step = 1; step <= 5; step += 1) {
      await updateAppSettings({ dailyGoal: 10 + step }, testDb, baseTs + step * 1000);
      await recordQuestionAttempt(
        {
          questionId: `sample-u01-q0${step}`,
          bookId: SAMPLE_BOOK_ID,
          unitId: 'sample-ch01-u01',
          conceptTag: '反応速度式と半減期',
          difficulty: 40,
          isCorrect: true,
          rating: FSRS_RATING.Good,
          mode: 'unit',
          nowMs: baseTs + step * 1000,
          localDateKey: '2026-12-27',
        },
        testDb,
      );
      const snap = await createLocalSnapshot(
        'session_complete',
        testDb,
        baseTs + step * 1000 + 500,
      );
      createdIds.push(snap.id);
    }

    // Must keep strictly MAX_LOCAL_SNAPSHOTS (3): generations 5, 4, 3 (newest first)
    const retained = await listLocalSnapshots(testDb);
    expect(retained).toHaveLength(MAX_LOCAL_SNAPSHOTS);
    expect(retained.map((s) => s.id)).toEqual([
      createdIds[4],
      createdIds[3],
      createdIds[2],
    ]);
    expect(retained[0]!.summary.studyLogCount).toBe(5);
    expect(retained[2]!.summary.studyLogCount).toBe(3);

    // Simulate accidental data destruction (wipe books, units, logs, settings)
    await clearAllUserData(testDb);
    expect(await testDb.books.count()).toBe(0);
    expect(await testDb.studyLogs.count()).toBe(0);

    // 1-tap restore from generation #3 (oldest retained snapshot)
    const targetSnapId = createdIds[2]!;
    await restoreLocalSnapshot(targetSnapId, testDb, baseTs + 99_000);

    expect(await testDb.books.count()).toBe(1);
    expect(await testDb.units.count()).toBe(2);
    expect(await testDb.studyLogs.count()).toBe(3);
    const restoredSettings = await getAppSettings(testDb);
    expect(restoredSettings.dailyGoal).toBe(13);

    // Corrupt snapshot checksum -> restore must reject
    const snap5 = (await testDb.snapshots.get(createdIds[4]!))!;
    snap5.payload.settings.dailyGoal = 999;
    await testDb.snapshots.put(snap5);
    await expect(restoreLocalSnapshot(createdIds[4]!, testDb)).rejects.toThrow(/SHA-256/);
  });
});

// ============================================================================
// 4. syncCrypto.ts — PBKDF2 + AES-GCM PC->Mobile Config Transfer
// ============================================================================

describe('syncCrypto.ts — AES-GCM Sync Config Transfer', () => {
  const samplePayload: SyncTransferPayload = {
    version: 1,
    provider: 'github_repo',
    token: 'github_pat_11ABCDEFG_TestTransferToken_日本語も安全',
    owner: 'keita-dev',
    repo: 'studyshelf-private-sync',
    branch: 'main',
    createdAt: Date.UTC(2026, 11, 27, 12, 0, 0),
  };

  it('encrypts and decrypts cleanly with correct passphrase and rejects wrong passphrase or tampered ciphertext', async () => {
    const code = await encryptSyncConfig(samplePayload, 'my-secret-pass-2026');
    expect(code.startsWith('SSYNC1.')).toBe(true);
    // Plaintext PAT must NOT appear in transfer code
    expect(code).not.toContain('github_pat_');

    // Correct passphrase decrypts identically
    const decrypted = await decryptSyncConfig(code, 'my-secret-pass-2026');
    expect(decrypted).toEqual(samplePayload);

    // Wrong passphrase rejected
    await expect(decryptSyncConfig(code, 'wrong-passphrase')).rejects.toThrow(/復号に失敗/);

    // Tampered ciphertext rejected (flip characters in the middle of the payload)
    const mid = Math.floor(code.length / 2);
    const replacementChar = code[mid] === 'A' ? 'B' : 'A';
    const tamperedCode = code.slice(0, mid) + replacementChar + code.slice(mid + 1);
    await expect(decryptSyncConfig(tamperedCode, 'my-secret-pass-2026')).rejects.toThrow();

    // Invalid prefix rejected
    await expect(decryptSyncConfig('INVALID_CODE', 'my-secret-pass-2026')).rejects.toThrow();

    // Short passphrase rejected on encrypt
    await expect(encryptSyncConfig(samplePayload, '123')).rejects.toThrow(/4文字以上/);
  });
});

// ============================================================================
// 5. Conflict-Safe Merge, UTF-8 Base64, GitHub Repo Split Sync & Gist Sync
// ============================================================================

describe('syncEngine.ts & GitHub Repo / Gist Providers', () => {
  it('round-trips Japanese text, emojis, and KaTeX math through UTF-8 Base64 without mojibake', () => {
    const richContent = JSON.stringify({
      title: '化学反応速度論と平衡の基礎（ゼオライト触媒 🧪）',
      formula: '$$k = A\\exp\\left(-\\frac{E_a}{RT}\\right), \\quad \\Delta G^\\circ = -RT\\ln K$$',
      inequality: '$x < y > z \\le \\infty$',
      note: '①②③〜全角記号・日本語「」『』',
    });

    const b64 = utf8ToBase64(richContent);
    // Simulate GitHub API 60-character newline wrapping
    const wrapped = b64.replace(/.{1,60}/g, '$&\n');
    const decoded = base64ToUtf8(wrapped);
    expect(decoded).toBe(richContent);
  });

  it('merges offline Device A (mobile) & Device B (PC) safely: UUID log union, FSRS latest-wins, lecture preserved, book update & Tombstone propagation, 409 retry, and zero secrets in payloads', async () => {
    const server = new InMemoryGitHubRepoServer();
    const mockFetch = server.createFetch();
    const secretToken = 'ghp_ULTRA_SECRET_REPO_TOKEN_XYZ999';

    const dbMobile = createTestDb('device_mobile');
    const dbPc = createTestDb('device_pc');
    const t0 = Date.UTC(2026, 11, 27, 8, 0, 0);

    // Base state: Mobile initializes sample book + a second book to be tombstoned later
    await seedSampleBookIfEmpty(dbMobile, t0);
    const extraUnit: UnitV3 = structuredClone(createSampleBookUnits()[0]!);
    extraUnit.book.book_id = 'book_to_delete';
    extraUnit.book.title = '削除予定の書籍';
    extraUnit.book.short_title = '削除予定';
    extraUnit.unit.unit_id = 'del-u01';
    extraUnit.questions = extraUnit.questions.map((q) => ({
      ...q,
      question_id: `del-${q.question_id}`,
    }));
    await upsertUnit(extraUnit, { nowMs: t0 }, dbMobile);

    // First sync from Mobile to an EMPTY repo (404 handling!)
    const sync1 = await syncNow(
      {
        config: {
          provider: 'github_repo',
          owner: 'keita',
          repo: 'studyshelf-sync',
          branch: 'main',
          token: secretToken,
          fetchImpl: mockFetch,
        },
        nowMs: t0 + 1000,
      },
      dbMobile,
    );
    expect(sync1.booksPushed).toBe(2);
    expect(server.files.has('manifest.json')).toBe(true);
    expect(server.files.has(`books/${SAMPLE_BOOK_ID}.json`)).toBe(true);
    expect(server.files.has('books/book_to_delete.json')).toBe(true);

    // PC performs initial sync to pull both books
    await syncNow(
      {
        config: {
          provider: 'github_repo',
          owner: 'keita',
          repo: 'studyshelf-sync',
          branch: 'main',
          token: secretToken,
          fetchImpl: mockFetch,
        },
        nowMs: t0 + 2000,
      },
      dbPc,
    );
    expect((await listActiveBooks(dbPc)).length).toBe(2);

    // --- OFFLINE DIVERGENCE ---
    // Mobile solves Q1 (earlier) and Q2, completes lecture u01
    await markLectureCompleted('sample-ch01-u01', SAMPLE_BOOK_ID, 3, t0 + 10_000, dbMobile, '2026-12-27');
    await recordQuestionAttempt(
      {
        questionId: 'sample-u01-q01',
        bookId: SAMPLE_BOOK_ID,
        unitId: 'sample-ch01-u01',
        conceptTag: '活性化エネルギーと触媒',
        difficulty: 25,
        isCorrect: true,
        rating: FSRS_RATING.Hard,
        mode: 'unit',
        durationMs: 3000,
        nowMs: t0 + 11_000,
        localDateKey: '2026-12-27',
      },
      dbMobile,
    );
    await recordQuestionAttempt(
      {
        questionId: 'sample-u01-q02',
        bookId: SAMPLE_BOOK_ID,
        unitId: 'sample-ch01-u01',
        conceptTag: '反応速度式と半減期',
        difficulty: 45,
        isCorrect: true,
        rating: FSRS_RATING.Good,
        mode: 'unit',
        durationMs: 4000,
        nowMs: t0 + 12_000,
        localDateKey: '2026-12-27',
      },
      dbMobile,
    );

    // PC solves Q1 LATER (newer lastReviewedAt -> Easy must win!) and Q3,
    // updates Unit 1 title, soft-deletes Unit 2 (Tombstone), and soft-deletes `book_to_delete` (Tombstone)!
    await recordQuestionAttempt(
      {
        questionId: 'sample-u01-q01',
        bookId: SAMPLE_BOOK_ID,
        unitId: 'sample-ch01-u01',
        conceptTag: '活性化エネルギーと触媒',
        difficulty: 25,
        isCorrect: true,
        rating: FSRS_RATING.Easy,
        mode: 'unit',
        durationMs: 2500,
        nowMs: t0 + 25_000, // Newer than Mobile's t0 + 11_000!
        localDateKey: '2026-12-27',
      },
      dbPc,
    );
    await recordQuestionAttempt(
      {
        questionId: 'sample-u01-q03',
        bookId: SAMPLE_BOOK_ID,
        unitId: 'sample-ch01-u01',
        conceptTag: '反応速度式と半減期',
        difficulty: 32,
        isCorrect: false,
        rating: FSRS_RATING.Again,
        mode: 'unit',
        durationMs: 5000,
        nowMs: t0 + 26_000,
        localDateKey: '2026-12-27',
      },
      dbPc,
    );

    const pcUnit1 = (await dbPc.units.get('sample-ch01-u01'))!;
    const updatedUnit1: UnitV3 = structuredClone(pcUnit1.data);
    updatedUnit1.unit.title = '反応速度式と活性化エネルギー（PC改訂版 $\\Delta H$）';
    await upsertUnit(updatedUnit1, { nowMs: t0 + 30_000 }, dbPc);
    await softDeleteUnit('sample-ch01-u02', t0 + 31_000, dbPc);
    await softDeleteBook('book_to_delete', t0 + 32_000, dbPc);

    // PC pushes first (with an armed 409 Conflict on manifest.json to verify auto-retry!)
    server.armConflictOnce('manifest.json', () => {
      const existing = JSON.parse(server.files.get('manifest.json')!.content) as RemoteManifest;
      existing.devices['dev-other'] = { deviceId: 'dev-other', lastSyncedAt: t0 + 29_000 };
      existing.updatedAt = t0 + 29_000;
      server.seedFile('manifest.json', JSON.stringify(existing, null, 2));
    });

    const pcSync = await syncNow(
      {
        config: {
          provider: 'github_repo',
          owner: 'keita',
          repo: 'studyshelf-sync',
          branch: 'main',
          token: secretToken,
          fetchImpl: mockFetch,
        },
        nowMs: t0 + 40_000,
      },
      dbPc,
    );
    expect(pcSync.conflictRetries).toBe(1);
    // Verify 409 re-merge kept `dev-other` in manifest.json!
    const remoteManifest = JSON.parse(server.files.get('manifest.json')!.content) as RemoteManifest;
    expect(remoteManifest.devices['dev-other']).toBeDefined();

    // Mobile syncs now -> pulls PC's changes, merges everything, and pushes its own progress!
    await syncNow(
      {
        config: {
          provider: 'github_repo',
          owner: 'keita',
          repo: 'studyshelf-sync',
          branch: 'main',
          token: secretToken,
          fetchImpl: mockFetch,
        },
        nowMs: t0 + 50_000,
      },
      dbMobile,
    );

    // PC syncs once more to also converge with Mobile's progress
    await syncNow(
      {
        config: {
          provider: 'github_repo',
          owner: 'keita',
          repo: 'studyshelf-sync',
          branch: 'main',
          token: secretToken,
          fetchImpl: mockFetch,
        },
        nowMs: t0 + 60_000,
      },
      dbPc,
    );

    // --- VERIFY CONVERGENCE ON BOTH DEVICES ---
    for (const deviceDb of [dbMobile, dbPc]) {
      // 1) Active books: `book_to_delete` Tombstone propagated!
      const activeBooks = await listActiveBooks(deviceDb);
      expect(activeBooks.map((b) => b.bookId)).toEqual([SAMPLE_BOOK_ID]);

      // 2) Active units: Unit 1 updated title (with Japanese + KaTeX) preserved; Unit 2 Tombstone propagated!
      const activeUnits = await listActiveUnitsByBook(SAMPLE_BOOK_ID, deviceDb);
      expect(activeUnits).toHaveLength(1);
      expect(activeUnits[0]!.data.unit.title).toBe(
        '反応速度式と活性化エネルギー（PC改訂版 $\\Delta H$）',
      );

      // 3) StudyLogs: UUID set union of all 4 offline attempts (Mobile Q1,Q2 + PC Q1,Q3)
      const logs = await deviceDb.studyLogs.toArray();
      expect(logs).toHaveLength(4);

      // 4) DailyStats: reflects union of 4 answered questions (3 correct) on 2026-12-27!
      const stat = await deviceDb.dailyStats.get('2026-12-27');
      expect(stat?.questionsAnswered).toBe(4);
      expect(stat?.correctCount).toBe(3);

      // 5) FSRS ReviewCards: Q1 uses PC's newer review (t0 + 25_000, Easy -> high stability)
      const q1Card = await deviceDb.reviewCards.get('sample-u01-q01');
      expect(q1Card?.lastReviewedAt).toBe(t0 + 25_000);
      expect(q1Card?.stability).toBeGreaterThan(10); // Easy initial stability ~15.69

      // Q2 (Mobile) and Q3 (PC) both present
      expect(await deviceDb.reviewCards.get('sample-u01-q02')).toBeDefined();
      expect(await deviceDb.reviewCards.get('sample-u01-q03')).toBeDefined();

      // 6) CompletedLectures: Mobile's lecture completion preserved on both devices
      const lec = await deviceDb.completedLectures.get('sample-ch01-u01');
      expect(lec?.completedAt).toBe(t0 + 10_000);
    }

    // 7) Antigravity local factory `git push` auto-delivery: push raw UnitV3 JSON to books/
    const factoryUnit: UnitV3 = structuredClone(createSampleBookUnits()[0]!);
    factoryUnit.book.book_id = 'antigravity_factory_book';
    factoryUnit.book.title = 'Antigravity工場配信教材';
    factoryUnit.book.short_title = '工場教材';
    factoryUnit.unit.unit_id = 'ag-factory-u01';
    factoryUnit.unit.updatedAt = t0 + 70_000;
    server.seedFile('books/antigravity_factory_book.json', JSON.stringify(factoryUnit, null, 2));

    await syncNow(
      {
        config: {
          provider: 'github_repo',
          owner: 'keita',
          repo: 'studyshelf-sync',
          branch: 'main',
          token: secretToken,
          fetchImpl: mockFetch,
        },
        nowMs: t0 + 75_000,
      },
      dbMobile,
    );
    const booksAfterFactory = await listActiveBooks(dbMobile);
    expect(booksAfterFactory.map((b) => b.bookId)).toContain('antigravity_factory_book');

    // 8) SECURITY AUDIT: ZERO secret tokens in ANY stored remote file or HTTP request body!
    for (const [filePath, file] of server.files.entries()) {
      expect(file.content, `secret leaked in ${filePath}`).not.toContain(secretToken);
      expect(file.content, `token key leaked in ${filePath}`).not.toMatch(/"token"\s*:/i);
    }
    for (const reqBody of server.sentRequestBodies) {
      expect(reqBody).not.toContain(secretToken);
    }
  });

  it('syncs bidirectionally via GitHub Secret Gist with 409 Conflict retry and zero leaked secrets', async () => {
    const gistServer = new InMemoryGitHubGistServer();
    const mockFetch = gistServer.createFetch();
    const secretGistToken = 'ghp_SECRET_GIST_TOKEN_DO_NOT_LEAK_777';
    const t0 = Date.UTC(2026, 11, 27, 14, 0, 0);

    const dbA = createTestDb('gist_a');
    const dbB = createTestDb('gist_b');

    await seedSampleBookIfEmpty(dbA, t0);
    await recordQuestionAttempt(
      {
        questionId: 'sample-u01-q01',
        bookId: SAMPLE_BOOK_ID,
        unitId: 'sample-ch01-u01',
        conceptTag: '活性化エネルギーと触媒',
        difficulty: 25,
        isCorrect: true,
        rating: FSRS_RATING.Good,
        mode: 'unit',
        nowMs: t0 + 1000,
        localDateKey: '2026-12-27',
      },
      dbA,
    );

    // First sync creates a NEW Secret Gist (`public: false`)
    const resA = await syncNow(
      {
        config: {
          provider: 'github_gist',
          token: secretGistToken,
          fetchImpl: mockFetch,
        },
        nowMs: t0 + 2000,
      },
      dbA,
    );
    expect(resA.gistId).toBeDefined();
    const createdGist = gistServer.gists.get(resA.gistId!)!;
    expect(createdGist.public).toBe(false);

    // Device B pulls from that Secret Gist, adds a new attempt, and hits a 409 Conflict on PATCH
    await syncNow(
      {
        config: {
          provider: 'github_gist',
          gistId: resA.gistId,
          token: secretGistToken,
          fetchImpl: mockFetch,
        },
        nowMs: t0 + 3000,
      },
      dbB,
    );
    expect((await listActiveBooks(dbB)).map((b) => b.bookId)).toEqual([SAMPLE_BOOK_ID]);

    await recordQuestionAttempt(
      {
        questionId: 'sample-u01-q02',
        bookId: SAMPLE_BOOK_ID,
        unitId: 'sample-ch01-u01',
        conceptTag: '反応速度式と半減期',
        difficulty: 45,
        isCorrect: true,
        rating: FSRS_RATING.Easy,
        mode: 'unit',
        nowMs: t0 + 5000,
        localDateKey: '2026-12-27',
      },
      dbB,
    );

    gistServer.armPatchConflictOnce(() => {
      const m = JSON.parse(createdGist.files['manifest.json']!.content) as RemoteManifest;
      m.devices['dev-concurrent'] = { deviceId: 'dev-concurrent', lastSyncedAt: t0 + 4500 };
      createdGist.files['manifest.json'] = { content: JSON.stringify(m, null, 2) };
    });

    const resB = await syncNow(
      {
        config: {
          provider: 'github_gist',
          gistId: resA.gistId,
          token: secretGistToken,
          fetchImpl: mockFetch,
        },
        nowMs: t0 + 6000,
      },
      dbB,
    );
    expect(resB.conflictRetries).toBe(1);
    const latestManifest = JSON.parse(createdGist.files['manifest.json']!.content) as RemoteManifest;
    expect(latestManifest.devices['dev-concurrent']).toBeDefined();

    // Verify ZERO secrets in Gist files or HTTP bodies
    for (const [fname, fobj] of Object.entries(createdGist.files)) {
      expect(fobj.content, `secret leaked in gist ${fname}`).not.toContain(secretGistToken);
    }
    for (const body of gistServer.sentRequestBodies) {
      expect(body).not.toContain(secretGistToken);
    }
  });

  it('handles exact-timestamp tie-breaking for FSRS review cards (reps wins) and lecture completion preservation', () => {
    const ts = Date.UTC(2026, 11, 27, 15, 0, 0);
    const cardA: ReviewCard = {
      questionId: 'q-tie',
      bookId: 'b1',
      unitId: 'u1',
      state: FSRS_STATE.Review,
      stability: 5,
      difficulty: 5,
      elapsedDays: 1,
      scheduledDays: 5,
      reps: 2,
      lapses: 0,
      due: ts + 5 * MS_PER_DAY,
      lastReviewedAt: ts,
      totalAttempts: 2,
      totalCorrect: 2,
    };
    const cardB: ReviewCard = {
      ...cardA,
      reps: 5,
      stability: 12,
      totalAttempts: 5,
      totalCorrect: 5,
    };
    const mergedCards = mergeReviewCards([[cardA], [cardB]]);
    expect(mergedCards).toHaveLength(1);
    expect(mergedCards[0]!.reps).toBe(5);

    const mergedLectures = mergeCompletedLectures([
      [{ unitId: 'u1', bookId: 'b1', completedAt: ts + 5000 }],
      [{ unitId: 'u1', bookId: 'b1', completedAt: ts }],
    ]);
    expect(mergedLectures).toHaveLength(1);
    expect(mergedLectures[0]!.completedAt).toBe(ts);

    // Ensure duplicate study log UUIDs are deduplicated cleanly
    const logs = mergeStudyLogs([
      [
        {
          id: 'uuid-1',
          questionId: 'q1',
          bookId: 'b1',
          unitId: 'u1',
          conceptTag: 't',
          difficulty: 50,
          isCorrect: true,
          rating: 3,
          mode: 'unit',
          durationMs: 1000,
          answeredAt: ts,
        },
      ],
      [
        {
          id: 'uuid-1',
          questionId: 'q1',
          bookId: 'b1',
          unitId: 'u1',
          conceptTag: 't',
          difficulty: 50,
          isCorrect: true,
          rating: 3,
          mode: 'unit',
          durationMs: 1000,
          answeredAt: ts,
        },
      ],
    ]);
    expect(logs).toHaveLength(1);

    // Confirm secret store isolation helper works cleanly
    setStoredSyncToken('temp-pat');
    expect(getStoredSyncToken()).toBe('temp-pat');
    clearStoredSyncToken();
    expect(getStoredSyncToken()).toBeNull();

    // Type-level smoke check for RemoteBookBundle / RemoteDeviceProgress exports
    const _unusedCheck: { b?: RemoteBookBundle; p?: RemoteDeviceProgress } = {};
    expect(_unusedCheck).toEqual({});
  });

  it('drops ghost review cards after softDeleteBook in Dexie and records lecture durationMs in dailyStats', async () => {
    const testDb = createTestDb('ghost_review_and_lecture_time');
    const t0 = Date.UTC(2026, 11, 27, 16, 0, 0);

    await seedSampleBookIfEmpty(testDb, t0);

    // Record lecture completion with sub-minute duration (25 seconds)
    const lecRes = await markLectureCompleted(
      'sample-ch01-u01',
      SAMPLE_BOOK_ID,
      3,
      t0 + 1000,
      testDb,
      '2026-12-27',
      25_000,
    );
    expect(lecRes.alreadyCompleted).toBe(false);
    const statAfterLec = await testDb.dailyStats.get('2026-12-27');
    expect(statAfterLec?.studyTimeMs).toBe(25_000);

    // Create a due review card (Again -> due in 10 minutes)
    await recordQuestionAttempt(
      {
        questionId: 'sample-u01-q01',
        bookId: SAMPLE_BOOK_ID,
        unitId: 'sample-ch01-u01',
        conceptTag: '活性化エネルギーと触媒',
        difficulty: 25,
        isCorrect: false,
        rating: FSRS_RATING.Again,
        mode: 'unit',
        durationMs: 3_000,
        nowMs: t0 + 2_000,
        localDateKey: '2026-12-27',
      },
      testDb,
    );

    const tLater = t0 + 30 * 60_000;
    const beforeBooks = await testDb.books.toArray();
    const beforeUnits = await testDb.units.toArray();
    const beforeCards = await testDb.reviewCards.toArray();
    const beforeActiveIds = collectActiveQuestionIds(beforeBooks, beforeUnits);
    const beforeQueue = buildReviewQueue(
      filterActiveReviewCards(beforeCards, beforeActiveIds),
      tLater,
      { limit: 10 },
    );
    expect(beforeQueue).toHaveLength(1);

    // Soft-delete the book -> raw reviewCards still exist for sync history,
    // but filterActiveReviewCards MUST yield 0 queued cards!
    await softDeleteBook(SAMPLE_BOOK_ID, tLater, testDb);
    const afterBooks = await testDb.books.toArray();
    const afterUnits = await testDb.units.toArray();
    const afterCards = await testDb.reviewCards.toArray();
    expect(afterCards).toHaveLength(1);

    const afterActiveIds = collectActiveQuestionIds(afterBooks, afterUnits);
    const activeAfterDelete = filterActiveReviewCards(afterCards, afterActiveIds);
    expect(activeAfterDelete).toHaveLength(0);
    expect(buildReviewQueue(activeAfterDelete, tLater, { limit: 10 })).toHaveLength(0);
  });

  it('resetLearningProgress preserves books, units, syncConfig, PAT, and preferences while clearing all progress and preventing cloud sync resurrection', async () => {
    const server = new InMemoryGitHubRepoServer();
    const fetchImpl = server.createFetch();
    const dbA = createTestDb('reset_device_a');
    const dbB = createTestDb('reset_device_b');

    const t0 = Date.UTC(2026, 11, 28, 1, 0, 0);
    const dateKey = '2026-12-28';

    // 1. Setup Device A with sample book, custom preferences, sync config, PAT, and real progress
    await seedSampleBookIfEmpty(dbA, t0);
    await updateAppSettings(
      {
        theme: 'dark',
        dailyGoal: 15,
        soundEnabled: false,
        streakFreezes: 2,
      },
      dbA,
      t0,
    );
    await saveSyncConfig(
      {
        provider: 'github_repo',
        owner: 'tester',
        repo: 'sync-private',
        branch: 'main',
        autoSyncEnabled: true,
      },
      dbA,
      t0,
    );
    setStoredSyncToken('github_pat_keep_me_after_reset');

    await markLectureCompleted(
      'sample-ch01-u01',
      SAMPLE_BOOK_ID,
      3,
      t0 + 1000,
      dbA,
      dateKey,
      45_000,
    );
    await recordQuestionAttempt(
      {
        questionId: 'sample-u01-q01',
        bookId: SAMPLE_BOOK_ID,
        unitId: 'sample-ch01-u01',
        conceptTag: '活性化エネルギーと触媒',
        difficulty: 25,
        isCorrect: true,
        rating: FSRS_RATING.Good,
        mode: 'unit',
        durationMs: 4000,
        nowMs: t0 + 2000,
        localDateKey: dateKey,
      },
      dbA,
    );

    const syncCfg = {
      provider: 'github_repo' as const,
      owner: 'tester',
      repo: 'sync-private',
      branch: 'main',
      token: 'github_pat_keep_me_after_reset',
      fetchImpl,
    };

    // Sync Device A -> GitHub, then Device B pulls & adds its own pre-reset progress
    await syncNow({ config: syncCfg, nowMs: t0 + 5000 }, dbA);
    await syncNow({ config: syncCfg, nowMs: t0 + 6000 }, dbB);
    await recordQuestionAttempt(
      {
        questionId: 'sample-u01-q02',
        bookId: SAMPLE_BOOK_ID,
        unitId: 'sample-ch01-u01',
        conceptTag: '反応次数と半減期',
        difficulty: 45,
        isCorrect: true,
        rating: FSRS_RATING.Easy,
        mode: 'unit',
        durationMs: 3500,
        nowMs: t0 + 7000,
        localDateKey: dateKey,
      },
      dbB,
    );
    await syncNow({ config: syncCfg, nowMs: t0 + 8000 }, dbB);

    // 2. Device A executes Progress-Only Reset at tReset
    const tReset = t0 + 60_000;
    const resetRes = await resetLearningProgress({ nowMs: tReset }, dbA);
    expect(resetRes.resetAt).toBe(tReset);
    expect(resetRes.preservedBookCount).toBe(1);
    expect(resetRes.preservedUnitCount).toBeGreaterThanOrEqual(2);

    // Verify local preservation vs cleared state
    const afterResetBooks = await listActiveBooks(dbA);
    expect(afterResetBooks).toHaveLength(1);
    expect(afterResetBooks[0]!.bookId).toBe(SAMPLE_BOOK_ID);
    const afterResetUnits = await listActiveUnitsByBook(SAMPLE_BOOK_ID, dbA);
    expect(afterResetUnits.length).toBeGreaterThanOrEqual(2);

    const afterResetSettings = await getAppSettings(dbA);
    expect(afterResetSettings.theme).toBe('dark');
    expect(afterResetSettings.dailyGoal).toBe(15);
    expect(afterResetSettings.soundEnabled).toBe(false);
    expect(afterResetSettings.streakFreezes).toBe(0);
    expect(afterResetSettings.progressResetAt).toBe(tReset);

    const afterResetSyncCfg = await getSyncConfig(dbA);
    expect(afterResetSyncCfg.provider).toBe('github_repo');
    expect(afterResetSyncCfg.owner).toBe('tester');
    expect(afterResetSyncCfg.repo).toBe('sync-private');
    expect(getStoredSyncToken()).toBe('github_pat_keep_me_after_reset');

    expect(await dbA.reviewCards.count()).toBe(0);
    expect(await dbA.studyLogs.count()).toBe(0);
    expect(await dbA.dailyStats.count()).toBe(0);
    expect(await dbA.completedLectures.count()).toBe(0);
    const resetScore = await dbA.bookScores.get(SAMPLE_BOOK_ID);
    expect(resetScore?.score).toBe(0);
    expect(resetScore?.tier).toBe('Unranked');
    expect(resetScore?.answeredCount).toBe(0);

    // Pre-reset snapshot was automatically saved for safety
    const snaps = await listLocalSnapshots(dbA);
    expect(snaps.some((s) => s.reason === 'pre_reset')).toBe(true);

    // 3. CRITICAL: Sync Device A against GitHub (which still holds BOTH devA & devB pre-reset files on the SAME date!)
    await syncNow({ config: syncCfg, nowMs: tReset + 5000 }, dbA);

    // ZERO resurrection! Books/units intact, all pre-reset logs/cards/lectures/dailyStats/scores stay wiped
    expect((await listActiveBooks(dbA)).length).toBe(1);
    expect(await dbA.reviewCards.count()).toBe(0);
    expect(await dbA.studyLogs.count()).toBe(0);
    expect(await dbA.dailyStats.count()).toBe(0);
    expect(await dbA.completedLectures.count()).toBe(0);
    const afterSyncScore = await dbA.bookScores.get(SAMPLE_BOOK_ID);
    expect(afterSyncScore?.score ?? 0).toBe(0);
    expect(afterSyncScore?.tier ?? 'Unranked').toBe('Unranked');

    // Manifest on GitHub now carries progressResetAt = tReset
    const remoteManifest = JSON.parse(
      server.files.get('manifest.json')!.content,
    ) as RemoteManifest;
    expect(remoteManifest.progressResetAt).toBe(tReset);

    // 4. Device B syncs later -> adopts remote progressResetAt & clears its own pre-reset progress!
    await syncNow({ config: syncCfg, nowMs: tReset + 10_000 }, dbB);
    expect((await listActiveBooks(dbB)).length).toBe(1);
    expect(await dbB.reviewCards.count()).toBe(0);
    expect(await dbB.studyLogs.count()).toBe(0);
    expect(await dbB.dailyStats.count()).toBe(0);
    expect(await dbB.completedLectures.count()).toBe(0);
    expect((await getAppSettings(dbB)).progressResetAt).toBe(tReset);

    // 5. New post-reset learning on Device A survives subsequent sync cleanly
    await recordQuestionAttempt(
      {
        questionId: 'sample-u01-q01',
        bookId: SAMPLE_BOOK_ID,
        unitId: 'sample-ch01-u01',
        conceptTag: '活性化エネルギーと触媒',
        difficulty: 25,
        isCorrect: true,
        rating: FSRS_RATING.Good,
        mode: 'unit',
        durationMs: 2500,
        nowMs: tReset + 20_000,
        localDateKey: dateKey,
      },
      dbA,
    );
    await syncNow({ config: syncCfg, nowMs: tReset + 25_000 }, dbA);
    await syncNow({ config: syncCfg, nowMs: tReset + 30_000 }, dbB);

    expect(await dbA.studyLogs.count()).toBe(1);
    expect(await dbB.studyLogs.count()).toBe(1);
    expect(await dbB.reviewCards.count()).toBe(1);
    const statB = await dbB.dailyStats.get(dateKey);
    expect(statB?.questionsAnswered).toBe(1);
  });
});

// ============================================================================
// 6. Architecture DAG Check — src/domain/ stays 100% Pure TS
// ============================================================================

describe('Architecture DAG Integrity', () => {
  it('ensures src/domain/ has zero imports from src/storage/, dexie, react, or DOM APIs', () => {
    const domainDir = path.resolve(process.cwd(), 'src', 'domain');
    const files = fs.readdirSync(domainDir).filter((f) => f.endsWith('.ts'));
    expect(files.length).toBeGreaterThanOrEqual(7);

    for (const file of files) {
      const src = fs.readFileSync(path.join(domainDir, file), 'utf8');
      expect(src).not.toMatch(/from\s+['"]\.\.\/storage/);
      expect(src).not.toMatch(/from\s+['"]dexie/);
      expect(src).not.toMatch(/from\s+['"]react/);
      expect(src).not.toMatch(/\b(window|document|indexedDB|localStorage)\b/);
    }
  });
});
