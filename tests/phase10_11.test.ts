import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { StudyShelfDB } from '../src/storage/db';
import { createSampleBookUnits } from '../src/storage/sampleBook';
import { updateBookMetadata, upsertUnitsBulk } from '../src/storage/repository';
import {
  AutoSyncScheduler,
  clearStoredSyncToken,
  saveSyncConfig,
  setStoredSyncToken,
} from '../src/storage/syncEngine';
import { encryptSyncConfig } from '../src/storage/syncCrypto';
import {
  generateQrMatrix,
  qrMatrixToSvgPath,
} from '../src/ui/components/qrGenerator';

function isFinderPatternPresent(
  modules: boolean[][],
  topLeftX: number,
  topLeftY: number,
): boolean {
  // 7x7 finder pattern: outer ring dark, 5x5 ring light, 3x3 center dark
  for (let dy = 0; dy < 7; dy += 1) {
    for (let dx = 0; dx < 7; dx += 1) {
      const dist = Math.max(Math.abs(dx - 3), Math.abs(dy - 3));
      const expected = dist !== 2;
      if (modules[topLeftY + dy]?.[topLeftX + dx] !== expected) {
        return false;
      }
    }
  }
  return true;
}

describe('Phase 10–11 Utilities: Offline QR, Book Metadata Edit, AutoSync Toggle', () => {
  it('generates a valid ISO/IEC 18004 QR matrix & SVG path for short strings', () => {
    const matrix = generateQrMatrix('StudyShelf Studio');
    expect(matrix.version).toBe(1);
    expect(matrix.size).toBe(21);
    expect(isFinderPatternPresent(matrix.modules, 0, 0)).toBe(true);
    expect(isFinderPatternPresent(matrix.modules, matrix.size - 7, 0)).toBe(true);
    expect(isFinderPatternPresent(matrix.modules, 0, matrix.size - 7)).toBe(true);

    const svg = qrMatrixToSvgPath(matrix, 4);
    expect(svg.viewBoxSize).toBe(29);
    expect(svg.pathData.startsWith('M')).toBe(true);
    expect(svg.pathData.length).toBeGreaterThan(50);
  });

  it('encodes real AES-256-GCM SSYNC1.* transfer codes into offline SVG QR codes', async () => {
    const code = await encryptSyncConfig(
      {
        version: 1,
        provider: 'github_repo',
        token: 'github_pat_11EXAMPLE_TEST_TOKEN_0123456789abcdefghijklmnopqrstuvwxyz',
        owner: 'studyshelf-user',
        repo: 'studyshelf-private-sync',
        branch: 'main',
        createdAt: 1766700000000,
      },
      'my-secret-pass-2026',
    );

    expect(code.startsWith('SSYNC1.')).toBe(true);
    expect(code.length).toBeGreaterThan(200);

    const matrix = generateQrMatrix(code);
    expect(matrix.version).toBeGreaterThanOrEqual(8);
    expect(matrix.version).toBeLessThanOrEqual(20);
    expect(matrix.size).toBe(matrix.version * 4 + 17);
    expect(isFinderPatternPresent(matrix.modules, 0, 0)).toBe(true);
    expect(isFinderPatternPresent(matrix.modules, matrix.size - 7, 0)).toBe(true);
    expect(isFinderPatternPresent(matrix.modules, 0, matrix.size - 7)).toBe(true);

    const svg = qrMatrixToSvgPath(matrix, 4);
    expect(svg.viewBoxSize).toBe(matrix.size + 8);
    expect(svg.pathData.length).toBeGreaterThan(400);
  });

  it('rejects payloads exceeding Version 20 Level L capacity cleanly', () => {
    const oversized = 'A'.repeat(900);
    expect(() => generateQrMatrix(oversized)).toThrow(/最大容量/);
  });

  it('updateBookMetadata updates BookRecord and embedded unit metadata atomically', async () => {
    const testDb = new StudyShelfDB(`phase11_book_meta_${Date.now()}`);
    try {
      const sampleUnits = createSampleBookUnits();
      await upsertUnitsBulk(sampleUnits, { nowMs: 1_000 }, testDb);
      const bookId = sampleUnits[0]!.book.book_id;

      const updated = await updateBookMetadata(
        bookId,
        {
          title: '改訂・触媒反応工学マスター',
          shortTitle: '触媒工学改訂',
          themeColor: '#7C3AED',
        },
        2_500,
        testDb,
      );

      expect(updated.title).toBe('改訂・触媒反応工学マスター');
      expect(updated.shortTitle).toBe('触媒工学改訂');
      expect(updated.themeColor).toBe('#7C3AED');
      expect(updated.updatedAt).toBe(2_500);

      const unitsAfter = await testDb.units.where('bookId').equals(bookId).toArray();
      expect(unitsAfter.length).toBe(sampleUnits.length);
      for (const u of unitsAfter) {
        expect(u.data.book.title).toBe('改訂・触媒反応工学マスター');
        expect(u.data.book.short_title).toBe('触媒工学改訂');
        expect(u.data.book.theme_color).toBe('#7C3AED');
        expect(u.updatedAt).toBe(2_500);
      }
    } finally {
      await testDb.delete();
    }
  });

  it('AutoSyncScheduler respects autoSyncEnabled=false and does not trigger sync', async () => {
    const testDb = new StudyShelfDB(`phase11_autosync_${Date.now()}`);
    try {
      setStoredSyncToken('ghp_dummy_token_for_autosync_off_test');
      await saveSyncConfig(
        {
          provider: 'github_repo',
          owner: 'someone',
          repo: 'private-sync',
          branch: 'main',
          autoSyncEnabled: false,
        },
        testDb,
      );

      const scheduler = new AutoSyncScheduler(testDb, 10);
      const res = await scheduler.triggerIfConfigured();
      expect(res).toBeNull();
    } finally {
      clearStoredSyncToken();
      await testDb.delete();
    }
  });
});
