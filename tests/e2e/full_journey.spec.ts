import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

// ============================================================================
// Phase 13 (Quality Gate 4 — Layer 5):
// Full-Journey E2E + Offline PWA + Lossless v2.0.0 Migration + SHA-256 Restore
// Runs against production `dist/` served by `vite preview`.
// ============================================================================

const DUMMY_GITHUB_PAT = 'github_pat_E2E_SUPER_SECRET_NEVER_EXPORT_9876543210';

// ----------------------------------------------------------------------------
// Reproducible Self-Contained StudyShelf v2.0.0 Fixtures
// (Exact schema verified against reference v2.0.0 backups in Pre-Flight 1A)
// ----------------------------------------------------------------------------

function buildV2SingleUnitFixture() {
  return {
    schema_version: '2.0.0',
    book: {
      book_id: 'v2_unit_book',
      title: 'v2移行テスト：錯体化学入門',
      short_title: '錯体化学v2',
      theme_color: '#059669',
      structure_type: 'chapter_unit',
    },
    part: null,
    chapter: {
      chapter_id: 'v2u-ch01',
      chapter_number: '1',
      title: '配位結合と結晶場理論',
      order: 1,
    },
    unit: {
      unit_id: 'v2u-ch01-u01',
      unit_number: '1.1',
      title: '八面体錯体のd軌道分裂',
      subtitle: 'v2.0.0単元JSONからの無損失移行検証',
      order: 1,
      page_range: '1-8',
      estimated_study_minutes: 6,
      generated_at: '2026-12-20',
      updatedAt: 1797713352230,
    },
    source_metrics: {
      source_pages: 8,
      estimated_char_count: 2400,
      key_concepts_count: 1,
      key_concepts: ['結晶場分裂エネルギー'],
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
        card_id: 'v2u-lc-01',
        order: 1,
        tag: '結晶場',
        title: '八面体場での $t_{2g}$ と $e_g$ 分裂',
        body_html:
          '<p>八面体配位子場では5つの $d$ 軌道が低エネルギーの $t_{2g}$ と高エネルギーの $e_g$ に分裂し、その差を $\\Delta_o$ と表す。</p>',
        key_points: ['$t_{2g}$ は3重縮退、$e_g$ は2重縮退である'],
        comparison_table: null,
        stimulus: {
          type: 'svg',
          caption: '八面体錯体の軌道分裂模式図',
          svg_html:
            '<svg viewBox="0 0 220 90" xmlns="http://www.w3.org/2000/svg"><rect x="4" y="4" width="212" height="82" rx="8" fill="#ECFDF5" stroke="#059669"/><line x1="40" y1="28" x2="100" y2="28" stroke="#059669" stroke-width="3"/><text x="115" y="32" font-size="12" fill="#065F46">e_g (+0.6 Δo)</text><line x1="40" y1="64" x2="100" y2="64" stroke="#1D4ED8" stroke-width="3"/><text x="115" y="68" font-size="12" fill="#1E3A8A">t_2g (-0.4 Δo)</text></svg>',
        },
        memory_hook: '軸上の $e_g$ が配位子と反発して上がる',
      },
    ],
    questions: [
      {
        question_id: 'v2u-q-01',
        difficulty: 35,
        difficulty_band: 'basic',
        discrimination: 1.0,
        type: 'single_choice',
        concept_tag: '結晶場分裂エネルギー',
        prompt_html:
          '下図の八面体錯体において、配位子との静電反発が大きく高エネルギー側に分裂する軌道組を選べ。',
        stimulus: {
          type: 'svg',
          caption: '八面体結晶場エネルギー準位図',
          svg_html:
            '<svg viewBox="0 0 180 70" xmlns="http://www.w3.org/2000/svg"><rect x="2" y="2" width="176" height="66" rx="6" fill="#F8FAFC" stroke="#94A3B8"/><text x="90" y="24" text-anchor="middle" font-size="12" fill="#0F172A">高エネルギー軌道群</text><text x="90" y="52" text-anchor="middle" font-size="12" fill="#334155">低エネルギー軌道群</text></svg>',
        },
        payload: {
          choices: [
            { id: 'A', text_html: '$e_g$ 軌道（$d_{z^2}, d_{x^2-y^2}$）' },
            { id: 'B', text_html: '$t_{2g}$ 軌道（$d_{xy}, d_{yz}, d_{zx}$）' },
            { id: 'C', text_html: '$s$ 軌道のみ' },
            { id: 'D', text_html: '$p_z$ 軌道のみ' },
          ],
        },
        answer: 'A',
        explanation: {
          core: '八面体錯体では配位子が座標軸上に接近するため、軸方向にローブをもつ $e_g$ 軌道のエネルギーが上昇する。',
          distractor_analysis: '$t_{2g}$ 軌道は軸の間を向くため反発が小さく安定化する。',
          takeaway: '八面体は「軸上 $e_g$ が上、軸間 $t_{2g}$ が下」と覚える。',
        },
        source_page: '4',
      },
    ],
  };
}

function buildV2BackupFixture(nowMs: number) {
  const twoDaysAgo = nowMs - 2 * 86_400_000;
  const oneDayAgo = nowMs - 1 * 86_400_000;

  return {
    backup_version: '2.0.0',
    exported_at: new Date(twoDaysAgo).toISOString(),
    state: {
      storageVersion: '2.0.0',
      updatedAt: twoDaysAgo,
      books: {
        v2_zeolite_book: {
          book_id: 'v2_zeolite_book',
          title: 'v2バックアップ資産：多孔質ゼオライト科学',
          short_title: 'ゼオライトv2',
          theme_color: '#7C3AED',
          structure_type: 'chapter_unit',
          createdAt: twoDaysAgo,
          updatedAt: twoDaysAgo,
          units: {
            '0': {
              schema_version: '2.0.0',
              book: {
                book_id: 'v2_zeolite_book',
                title: 'v2バックアップ資産：多孔質ゼオライト科学',
                short_title: 'ゼオライトv2',
                theme_color: '#7C3AED',
                structure_type: 'chapter_unit',
              },
              part: null,
              chapter: {
                chapter_id: 'v2z-ch01',
                chapter_number: '1',
                title: '骨格構造と分子ふるい',
                order: 1,
              },
              unit: {
                unit_id: 'v2z-ch01-u01',
                unit_number: '1.1',
                title: 'TO4四面体骨格と酸性質',
                subtitle: 'v2.0.0バックアップからの完全復元テスト',
                order: 1,
                page_range: '10-18',
                estimated_study_minutes: 10,
                generated_at: '2026-12-18',
                updatedAt: twoDaysAgo,
              },
              source_metrics: {
                source_pages: 9,
                estimated_char_count: 3500,
                key_concepts_count: 2,
                key_concepts: ['TO4四面体骨格', 'ブレンステッド酸点'],
                total_cards: 1,
                total_questions: 2,
                difficulty_summary: {
                  min: 30,
                  max: 60,
                  avg: 45,
                  bands: { basic: 1, standard: 1, advanced: 0 },
                },
                type_distribution: { single_choice: 1, true_false: 1 },
              },
              lecture_cards: [
                {
                  card_id: 'v2z-lc-01',
                  order: 1,
                  tag: '骨格構造',
                  title: 'アルミノシリケート骨格',
                  body_html:
                    '<p>ゼオライトは $\\text{SiO}_4$ と $\\text{AlO}_4^-$ 四面体が頂点酸素を共有した $\\text{TO}_{4/2}$ 骨格を形成する。</p>',
                  key_points: ['Al置換により負電荷が生じ、プロトンが補償して酸点となる'],
                  comparison_table: null,
                  stimulus: {
                    type: 'svg',
                    caption: 'ゼオライト細孔模式図',
                    svg_html:
                      '<svg viewBox="0 0 160 80" xmlns="http://www.w3.org/2000/svg"><rect x="4" y="4" width="152" height="72" rx="10" fill="#F5F3FF" stroke="#7C3AED"/><circle cx="80" cy="40" r="22" fill="#FFFFFF" stroke="#7C3AED" stroke-width="2.5"/><text x="80" y="44" text-anchor="middle" font-size="11" fill="#5B21B6">細孔径</text></svg>',
                  },
                  memory_hook: 'Si(4+) を Al(3+) に換えると -1 電荷が生まれる',
                },
              ],
              questions: [
                {
                  question_id: 'v2z-q-01',
                  difficulty: 30,
                  difficulty_band: 'basic',
                  discrimination: 1.05,
                  type: 'single_choice',
                  concept_tag: 'TO4四面体骨格',
                  prompt_html:
                    '下図に示すゼオライト骨格で、$\\text{Si}^{4+}$ の一部が $\\text{Al}^{3+}$ に同形置換されると生じる現象を選べ。',
                  stimulus: {
                    type: 'svg',
                    caption: '同形置換と電荷補償',
                    svg_html:
                      '<svg viewBox="0 0 200 70" xmlns="http://www.w3.org/2000/svg"><rect x="2" y="2" width="196" height="66" rx="8" fill="#F5F3FF" stroke="#7C3AED"/><text x="100" y="40" text-anchor="middle" font-size="12" fill="#4C1D95">Si4+ -&gt; Al3+ (+H+)</text></svg>',
                  },
                  payload: {
                    choices: [
                      { id: 'A', text_html: '骨格に負電荷が生じ、$\\text{H}^+$ 等が補償してブレンステッド酸点となる' },
                      { id: 'B', text_html: '骨格が正電荷を帯び、陰イオン交換能のみを示す' },
                      { id: 'C', text_html: 'すべての細孔が閉塞して非晶質ガラス化する' },
                      { id: 'D', text_html: '酸素原子がすべて単結合となって崩壊する' },
                    ],
                  },
                  answer: 'A',
                  explanation: {
                    core: '4価の $\\text{Si}^{4+}$ を3価の $\\text{Al}^{3+}$ で置換すると骨格に $-1$ の負電荷が生じ、補償カチオンが $\\text{H}^+$ のとき強いブレンステッド酸点を発現する。',
                    distractor_analysis: 'Bは電荷符号が逆、C・Dは結晶性多孔体の構造安定性に反する。',
                    takeaway: 'Al置換数＝骨格負電荷＝イオン交換容量・酸点数の上限と整理する。',
                  },
                  source_page: '12',
                },
                {
                  question_id: 'v2z-q-02',
                  difficulty: 60,
                  difficulty_band: 'standard',
                  discrimination: 1.15,
                  type: 'true_false',
                  concept_tag: 'ブレンステッド酸点',
                  prompt_html: '次の記述の正誤を判定せよ。',
                  stimulus: null,
                  payload: {
                    statement_html:
                      'ゼオライトの $\\text{Si}/\\text{Al}$ 比が小さいほど、骨格中のアルミニウム密度が高く親水性が増す。',
                    correction_html: '',
                  },
                  answer: true,
                  explanation: {
                    core: '$\\text{Si}/\\text{Al}$ 比が小さいほど極性の強い $\\text{AlO}_4^-$ サイトと補償カチオンが多いため、水分子を強く吸着し親水性が高くなる。',
                    distractor_analysis: '高シリカゼオライト（$\\text{Si}/\\text{Al}$ 大）は疎水性を示す点と混同しやすい。',
                    takeaway: '低Si/Al＝親水性・酸点多、高Si/Al＝疎水性・耐熱性高。',
                  },
                  source_page: '15',
                },
              ],
            },
          },
        },
      },
      progress: {
        history: {
          // Past due -> immediately surfaces in FSRS Smart Review Hub (used for Offline PWA Review!)
          'v2z-q-01': {
            attempts: 3,
            correctCount: 2,
            streak: 1,
            lastResult: true,
            isUnsure: false,
            nextReviewAt: oneDayAgo,
            lastAnsweredAt: twoDaysAgo,
          },
          'v2z-q-02': {
            attempts: 2,
            correctCount: 2,
            streak: 2,
            lastResult: true,
            isUnsure: false,
            nextReviewAt: nowMs + 10 * 86_400_000,
            lastAnsweredAt: oneDayAgo,
          },
        },
        abilities: {
          'book:v2_zeolite_book': {
            theta: 72,
            rd: 12,
            answeredCount: 5,
            uniqueSolvedIds: ['v2z-q-01', 'v2z-q-02'],
          },
        },
        completedLectures: {
          'v2z-ch01-u01': twoDaysAgo,
        },
      },
    },
  };
}

// ----------------------------------------------------------------------------
// Helper: Read Dexie DB Snapshot directly from browser for exact assertions
// ----------------------------------------------------------------------------

interface DbSnapshot {
  books: Array<{ bookId: string; title: string; deletedAt: number | null }>;
  units: Array<{
    unitId: string;
    bookId: string;
    deletedAt: number | null;
    questionCount: number;
    hasSvgStimulus: boolean;
  }>;
  reviewCards: Array<{
    questionId: string;
    bookId: string;
    reps: number;
    lapses: number;
    state: number;
    due: number;
  }>;
  studyLogs: Array<{
    id: string;
    questionId: string;
    bookId: string;
    isCorrect: boolean;
    rating: number;
  }>;
  completedLectures: Array<{ unitId: string; bookId: string; completedAt: number }>;
  bookScores: Array<{ bookId: string; score: number; tier: string; answeredCount: number }>;
  dailyStats: Array<{
    date: string;
    questionsAnswered: number;
    correctCount: number;
    lecturesCompleted: number;
    xpEarned: number;
  }>;
}

async function readDbSnapshot(page: Page): Promise<DbSnapshot> {
  return page.evaluate(async () => {
    const openReq = indexedDB.open('StudyShelfStudioDB');
    const db: IDBDatabase = await new Promise((resolve, reject) => {
      openReq.onsuccess = () => resolve(openReq.result);
      openReq.onerror = () => reject(openReq.error);
    });

    const storeNames = [
      'books',
      'units',
      'reviewCards',
      'studyLogs',
      'completedLectures',
      'bookScores',
      'dailyStats',
    ];
    const tx = db.transaction(storeNames, 'readonly');
    const getAll = (name: string) =>
      new Promise<Array<Record<string, unknown>>>((resolve, reject) => {
        const req = tx.objectStore(name).getAll();
        req.onsuccess = () => resolve(req.result as Array<Record<string, unknown>>);
        req.onerror = () => reject(req.error);
      });

    const [books, units, reviewCards, studyLogs, completedLectures, bookScores, dailyStats] =
      await Promise.all(storeNames.map(getAll));

    db.close();

    return {
      books: books!.map((b) => ({
        bookId: String(b.bookId),
        title: String(b.title),
        deletedAt: (b.deletedAt as number | null) ?? null,
      })),
      units: units!.map((u) => {
        const data = u.data as {
          lecture_cards?: Array<{ stimulus?: { type?: string } | null }>;
          questions?: Array<{ stimulus?: { type?: string } | null }>;
        };
        const hasSvg =
          (data.lecture_cards ?? []).some((c) => c.stimulus?.type === 'svg') ||
          (data.questions ?? []).some((q) => q.stimulus?.type === 'svg');
        return {
          unitId: String(u.unitId),
          bookId: String(u.bookId),
          deletedAt: (u.deletedAt as number | null) ?? null,
          questionCount: (data.questions ?? []).length,
          hasSvgStimulus: hasSvg,
        };
      }),
      reviewCards: reviewCards!.map((c) => ({
        questionId: String(c.questionId),
        bookId: String(c.bookId),
        reps: Number(c.reps ?? 0),
        lapses: Number(c.lapses ?? 0),
        state: Number(c.state ?? 0),
        due: Number(c.due ?? 0),
      })),
      studyLogs: studyLogs!.map((l) => ({
        id: String(l.id),
        questionId: String(l.questionId),
        bookId: String(l.bookId),
        isCorrect: Boolean(l.isCorrect),
        rating: Number(l.rating ?? 0),
      })),
      completedLectures: completedLectures!.map((l) => ({
        unitId: String(l.unitId),
        bookId: String(l.bookId),
        completedAt: Number(l.completedAt ?? 0),
      })),
      bookScores: bookScores!.map((s) => ({
        bookId: String(s.bookId),
        score: Number(s.score ?? 0),
        tier: String(s.tier ?? 'Unranked'),
        answeredCount: Number(s.answeredCount ?? 0),
      })),
      dailyStats: dailyStats!.map((d) => ({
        date: String(d.date),
        questionsAnswered: Number(d.questionsAnswered ?? 0),
        correctCount: Number(d.correctCount ?? 0),
        lecturesCompleted: Number(d.lecturesCompleted ?? 0),
        xpEarned: Number(d.xpEarned ?? 0),
      })),
    };
  });
}

async function navTab(page: Page, tabLabel: 'ホーム' | '本棚' | '復習' | '分析'): Promise<void> {
  await page
    .locator('nav[aria-label="ボトムナビゲーション"] button')
    .filter({ hasText: tabLabel })
    .first()
    .click();
  await page.waitForTimeout(250);
}

// ============================================================================
// Main Layer 5 End-to-End Test Suite
// ============================================================================

test.describe('Phase 13 Layer 5: Full User Journey, Offline PWA & Disaster Recovery', () => {
  test.setTimeout(180_000);

  test('End-to-End: v2.0.0 migration -> Active Lecture -> All 7 Formats -> Reload -> Offline PWA -> SHA-256 Backup & Full Restore', async ({
    browser,
  }) => {
    // Mark browser launch succeeded for runner fallback detection
    if (process.env.PW_JOURNEY_SENTINEL) {
      fs.mkdirSync(path.dirname(process.env.PW_JOURNEY_SENTINEL), { recursive: true });
      fs.writeFileSync(process.env.PW_JOURNEY_SENTINEL, 'started', 'utf8');
    }

    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      acceptDownloads: true,
      serviceWorkers: 'allow',
    });
    const page = await context.newPage();

    // Strict runtime error collectors (must remain ZERO across the entire journey)
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    await page.addInitScript(() => {
      const win = window as unknown as { __e2eUnhandledRejections?: string[] };
      win.__e2eUnhandledRejections = [];
      window.addEventListener('unhandledrejection', (ev) => {
        win.__e2eUnhandledRejections?.push(
          ev.reason instanceof Error ? ev.reason.message : String(ev.reason),
        );
      });
    });

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    const collectUnhandledRejections = async (): Promise<string[]> =>
      page.evaluate(() => {
        const win = window as unknown as { __e2eUnhandledRejections?: string[] };
        return [...(win.__e2eUnhandledRejections ?? [])];
      });

    // ------------------------------------------------------------------------
    // Boot App
    // ------------------------------------------------------------------------
    await page.goto('/', { waitUntil: 'networkidle' });
    await expect(page.getByText('今日のミッション')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('反応速度式と活性化エネルギー')).toBeVisible({ timeout: 15_000 });

    // ========================================================================
    // (a) v2.0.0 Lossless Migration (Single Unit JSON + Full Backup JSON via UI)
    // ========================================================================

    // (a-1) Import v2.0.0 single unit JSON through Unified Material Import UI ("教材を追加")
    await navTab(page, '分析');
    await page.locator('main').getByRole('button', { name: /教材を追加/ }).click();
    await expect(page.getByRole('heading', { name: '教材を追加' })).toBeVisible();

    const v2UnitJson = JSON.stringify(buildV2SingleUnitFixture(), null, 2);
    await page.locator('#workflow-paste-area').fill(v2UnitJson);
    await page.getByRole('button', { name: '確認して取り込む' }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('v2.0.0 → v3.0.0 自動移行済')).toBeVisible();
    await expect(dialog.getByRole('heading', { name: '八面体錯体のd軌道分裂' })).toBeVisible();
    await dialog.getByRole('button', { name: 'この内容で本棚へ取り込む' }).click();
    await expect(dialog).toBeHidden({ timeout: 10_000 });

    // (a-2) Import v2.0.0 full backup JSON through Settings -> 同期・データ -> Backup Restore file upload
    await navTab(page, '分析');
    await page.getByRole('button', { name: /設定・同期/ }).click();
    await expect(page.getByRole('heading', { name: '設定', exact: true })).toBeVisible();
    await page.getByRole('tab', { name: '同期・データ' }).click();

    const v2BackupJson = JSON.stringify(buildV2BackupFixture(Date.now()), null, 2);
    const settingsFileInput = page.locator('input[type="file"]');
    await settingsFileInput.setInputFiles({
      name: 'studyshelf-v2-legacy-backup.json',
      mimeType: 'application/json',
      buffer: Buffer.from(v2BackupJson, 'utf8'),
    });

    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByText('StudyShelf v2.0.0 バックアップ（無損失移行）')).toBeVisible();
    // Choose merge mode so sample_kinetics_01 (with all 7 formats) + v2_unit_book + v2_zeolite_book coexist
    await page.getByRole('button', { name: /既存データへ追加・統合/ }).click();
    await page.getByRole('button', { name: 'バックアップを統合取込' }).click();
    await expect(page.getByRole('dialog')).toBeHidden({ timeout: 10_000 });

    // Verify lossless v2.0.0 migration in Dexie
    const afterV2Snap = await readDbSnapshot(page);
    expect(afterV2Snap.books.map((b) => b.bookId)).toEqual(
      expect.arrayContaining(['sample_kinetics_01', 'v2_unit_book', 'v2_zeolite_book']),
    );
    const v2UnitRec = afterV2Snap.units.find((u) => u.unitId === 'v2u-ch01-u01');
    expect(v2UnitRec).toBeDefined();
    expect(v2UnitRec?.questionCount).toBe(1);
    expect(v2UnitRec?.hasSvgStimulus).toBe(true);

    const v2BackupUnitRec = afterV2Snap.units.find((u) => u.unitId === 'v2z-ch01-u01');
    expect(v2BackupUnitRec).toBeDefined();
    expect(v2BackupUnitRec?.questionCount).toBe(2);
    expect(v2BackupUnitRec?.hasSvgStimulus).toBe(true);

    // Migrated history -> FSRS reviewCards, abilities -> bookScores, completedLectures
    expect(afterV2Snap.reviewCards.some((c) => c.questionId === 'v2z-q-01')).toBe(true);
    expect(afterV2Snap.reviewCards.some((c) => c.questionId === 'v2z-q-02')).toBe(true);
    expect(afterV2Snap.completedLectures.some((l) => l.unitId === 'v2z-ch01-u01')).toBe(true);
    const v2Score = afterV2Snap.bookScores.find((s) => s.bookId === 'v2_zeolite_book');
    expect(v2Score).toBeDefined();
    expect(v2Score!.score).toBeGreaterThan(0);

    // Verify migrated v2 backup book renders in Library & shows "講義済" + SVG stimulus
    await navTab(page, '本棚');
    await expect(page.getByText('v2バックアップ資産：多孔質ゼオライト科学')).toBeVisible();
    await expect(page.getByText('v2移行テスト：錯体化学入門')).toBeVisible();

    const zeoliteCard = page
      .locator('article')
      .filter({ hasText: 'v2バックアップ資産：多孔質ゼオライト科学' })
      .first();
    await zeoliteCard.getByRole('button', { name: '開く', exact: true }).click();
    await expect(page.getByText('TO4四面体骨格と酸性質')).toBeVisible();
    await expect(page.getByText('講義完了')).toBeVisible();

    // Verify SVG renders inside migrated v2 unit lecture
    await page.getByRole('button', { name: /講義\s*\(1枚\)/ }).first().click();
    await expect(page.getByText('アルミノシリケート骨格')).toBeVisible();
    await expect(page.locator('svg[role="img"], figure svg').first()).toBeVisible();
    await page.getByRole('button', { name: '講義を終了して戻る' }).click();

    // ========================================================================
    // (b) Active Lecture Completion (Individual Cloze Tap + Micro-Check + 講義済)
    // ========================================================================
    await navTab(page, '本棚');
    const sampleBookCard = page
      .locator('article')
      .filter({ hasText: '化学反応速度論と平衡の基礎' })
      .first();
    await sampleBookCard.getByRole('button', { name: '開く', exact: true }).click();
    await expect(page.getByText('反応速度式と活性化エネルギー')).toBeVisible();

    // Unit 1.1 should NOT have "講義完了" yet
    const unit1Card = page
      .locator('article')
      .filter({ hasText: '反応速度式と活性化エネルギー' })
      .first();
    await expect(unit1Card.getByText('講義完了')).toHaveCount(0);

    await unit1Card.getByRole('button', { name: /講義\s*\(3枚\)/ }).click();
    await expect(page.getByText('反応速度式と反応次数の決定')).toBeVisible();

    // Toggle Cloze Mask ("暗記シート") ON and verify individual tap reveal
    await page.getByRole('button', { name: /暗記シート/ }).click();
    const maskedMarks = page.locator('mark[data-cloze-masked="true"]');
    const initialMaskedCount = await maskedMarks.count();
    expect(initialMaskedCount).toBeGreaterThanOrEqual(2);

    // Individually tap the first masked term and verify it reveals in place
    const firstMark = maskedMarks.first();
    await firstMark.click();
    await expect(page.locator('mark[data-cloze-revealed="true"]').first()).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(await page.locator('mark[data-cloze-masked="true"]').count()).toBe(
      initialMaskedCount - 1,
    );

    // Answer in-card micro_check on Card 1
    await page.getByRole('button', { name: /変化しない（一定のままである）/ }).click();
    await expect(page.getByText('正解！しっかり理解できています。')).toBeVisible();

    // Advance to Card 2 -> verify xy_plot & answer micro_check
    await page.getByRole('button', { name: '次のカードへ' }).click();
    await expect(page.getByText('アレニウスの式と触媒のエネルギー経路')).toBeVisible();
    await expect(page.locator('svg[role="img"]').first()).toBeVisible();
    await page.getByRole('button', { name: /正反応と同じ大きさだけ低下する/ }).click();
    await expect(page.getByText('正解！しっかり理解できています。')).toBeVisible();

    // Advance to Card 3 -> answer micro_check -> complete lecture back to roadmap
    await page.getByRole('button', { name: '次のカードへ' }).click();
    await expect(page.getByText('有効衝突と立体因子・律速段階')).toBeVisible();
    await page.getByRole('button', { name: /遅い第1段階（律速段階）/ }).click();
    await expect(page.getByText('正解！しっかり理解できています。')).toBeVisible();

    // Click "講義だけ完了" (aria-label: 講義を完了して教材画面へ戻る) to verify "講義完了" badge on roadmap
    await page.getByRole('button', { name: '講義を完了して教材画面へ戻る' }).click();
    await expect(page.getByText('学習ロードマップ')).toBeVisible({ timeout: 10_000 });
    await expect(
      page
        .locator('article')
        .filter({ hasText: '反応速度式と活性化エネルギー' })
        .first()
        .getByText('講義完了'),
    ).toBeVisible();

    // ========================================================================
    // (c) All 7 Question Formats Quiz + Bottom Sheet + FSRS + Non-Decreasing Score
    // ========================================================================
    const beforeQuizSnap = await readDbSnapshot(page);
    const sampleScoreBefore =
      beforeQuizSnap.bookScores.find((s) => s.bookId === 'sample_kinetics_01')?.score ?? 0;
    const totalXpBefore = beforeQuizSnap.dailyStats.reduce((s, d) => s + d.xpEarned, 0);

    await page
      .locator('article')
      .filter({ hasText: '反応速度式と活性化エネルギー' })
      .first()
      .getByRole('button', { name: /演習\s*\(7問\)/ })
      .click();

    const sheet = page.locator('section[aria-label="解説ボトムシート"]');
    const rateAndAdvance = async (buttonPattern: RegExp) => {
      await expect(sheet).toHaveCount(1);
      await expect(sheet).toBeVisible();
      await sheet.getByRole('button', { name: buttonPattern }).click();
      await expect(sheet).toHaveCount(0);
    };

    // Q1: single_choice -> Answer correctly -> Seamless sheet -> Good (できた)
    await expect(page.getByText('1 / 7')).toBeVisible({ timeout: 10_000 });
    await page
      .locator('[role="radiogroup"] button')
      .filter({ hasText: '活性化エネルギーが低下し' })
      .first()
      .click();
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole('button', { name: /迷った/ })).toBeVisible();
    await expect(sheet.getByRole('button', { name: /できた/ })).toBeVisible();
    await expect(sheet.getByRole('button', { name: /楽勝/ })).toBeVisible();
    await rateAndAdvance(/できた/);

    // Q2: multi_select -> Select both correct choices (A & B) -> Submit -> Hard (迷った)
    await expect(page.getByText('2 / 7')).toBeVisible();
    await page.locator('[role="group"] button').filter({ hasText: '半減期' }).first().click();
    await page.locator('[role="group"] button').filter({ hasText: '時間' }).first().click();
    await page.getByRole('button', { name: '解答を確定する' }).click();
    await rateAndAdvance(/迷った/);

    // Record score right before deliberate WRONG answer on Q3 to prove non-decreasing invariant!
    await expect(page.getByText('3 / 7')).toBeVisible();
    const scoreBeforeWrong =
      (await readDbSnapshot(page)).bookScores.find((s) => s.bookId === 'sample_kinetics_01')
        ?.score ?? 0;

    // Q3: true_false -> Answer WRONG intentionally (○ when answer is false) -> Again (次へ進む, NO すぐに再復習)
    await page.locator('main button').filter({ hasText: '○' }).first().click();
    await expect(sheet.getByRole('button', { name: '次へ進む', exact: true })).toBeVisible();
    await expect(sheet.getByText(/すぐに再復習|後に再復習/)).toHaveCount(0);
    await rateAndAdvance(/^次へ進む$/);

    // Verify normal practice WRONG answer NEVER decreases ability score!
    await expect(page.getByText('4 / 7')).toBeVisible();
    const scoreAfterWrong =
      (await readDbSnapshot(page)).bookScores.find((s) => s.bookId === 'sample_kinetics_01')
        ?.score ?? 0;
    expect(scoreAfterWrong).toBeGreaterThanOrEqual(scoreBeforeWrong);

    // Q4: cloze_choice -> Fill Blank 1 ($-E_a / R$) & Blank 2 (触媒Y) -> Submit -> Good (できた)
    await page
      .locator('div.rounded-2xl.bg-elevated .grid button')
      .first()
      .click();
    await page.locator('main button').filter({ hasText: '触媒Y' }).first().click();
    await page.getByRole('button', { name: '解答を確定する' }).click();
    await rateAndAdvance(/できた/);

    // Q5: ordering -> Tap the 3 items in exact causal order (1 -> 2 -> 3) -> Submit -> Good (できた)
    await expect(page.getByText('5 / 7')).toBeVisible();
    await page
      .locator('main button')
      .filter({ hasText: 'ボルツマン分布が高エネルギー側へ広がる' })
      .first()
      .click();
    await page
      .locator('main button')
      .filter({ hasText: '運動エネルギーをもつ分子の割合が指数関数的に増える' })
      .first()
      .click();
    await page
      .locator('main button')
      .filter({ hasText: '単位時間あたりの有効衝突回数が増え' })
      .first()
      .click();
    await page.getByRole('button', { name: '解答を確定する' }).click();
    await rateAndAdvance(/できた/);

    // Q6: matching -> Match exact 3 pairs (0次->[A], 1次->ln[A], 2次->1/[A]) -> Submit -> Easy (楽勝)
    await expect(page.getByText('6 / 7')).toBeVisible();
    const rightCol = page.locator('main div.grid.grid-cols-2 > div').nth(1);
    const leftCol = page.locator('main div.grid.grid-cols-2 > div').nth(0);

    // Pair 1: 0次反応 -> 縦軸 [A] (does NOT contain ln or 1/)
    await leftCol.locator('button').filter({ hasText: '0次反応' }).click();
    const rightButtons = rightCol.locator('button');
    const rightCount = await rightButtons.count();
    expect(rightCount).toBe(3);
    for (let i = 0; i < rightCount; i += 1) {
      const txt = await rightButtons.nth(i).innerText();
      if (!txt.includes('ln') && !txt.includes('1/')) {
        await rightButtons.nth(i).click();
        break;
      }
    }
    // Pair 2: 1次反応 -> ln[A]
    await leftCol.locator('button').filter({ hasText: '1次反応' }).click();
    await rightCol.locator('button').filter({ hasText: 'ln' }).first().click();
    // Pair 3: 2次反応 -> 1/[A]
    await leftCol.locator('button').filter({ hasText: '2次反応' }).click();
    await rightCol.locator('button').filter({ hasText: '1/' }).first().click();

    await page.getByRole('button', { name: '解答を確定する' }).click();
    await rateAndAdvance(/楽勝/);

    // Q7: short_recall -> Reveal model answer -> Self-grade "合っていた" -> Easy (楽勝)
    await expect(page.getByText('7 / 7')).toBeVisible();
    await page.getByRole('button', { name: '模範解答を表示' }).click();
    await expect(page.getByText('必須キーワード')).toBeVisible();
    await page.getByRole('button', { name: /合っていた/ }).click();
    await rateAndAdvance(/楽勝/);

    // Verify Result Screen (6 / 7 correct, XP gained, non-decreasing score, streak, NO removed badge)
    await expect(page.getByText('今回の演習ふりかえり')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('6 / 7 問正解')).toBeVisible();
    await expect(page.getByText('通常演習・復習ではスコア絶対不減')).toHaveCount(0);

    const afterQuizSnap = await readDbSnapshot(page);
    const sampleScoreAfter =
      afterQuizSnap.bookScores.find((s) => s.bookId === 'sample_kinetics_01')?.score ?? 0;
    const totalXpAfter = afterQuizSnap.dailyStats.reduce((s, d) => s + d.xpEarned, 0);

    expect(sampleScoreAfter).toBeGreaterThanOrEqual(sampleScoreBefore);
    expect(totalXpAfter).toBeGreaterThan(totalXpBefore);
    expect(afterQuizSnap.studyLogs.length).toBe(7);
    // All 7 questions of Unit 1.1 have FSRS reviewCards recorded
    for (let qNum = 1; qNum <= 7; qNum += 1) {
      const qid = `sample-u01-q0${qNum}`;
      expect(afterQuizSnap.reviewCards.some((c) => c.questionId === qid)).toBe(true);
    }

    // Navigate back Home and confirm streak, no Flame icon, and immediate Today's Review for missed Q3
    await page.getByRole('button', { name: 'ホームへ' }).click();
    await expect(page.getByText('今日のミッション')).toBeVisible();
    await expect(page.getByText('継続日数')).toBeVisible();
    await expect(page.getByText('継続中')).toBeVisible();
    await expect(page.getByTestId('mission-streak-col').locator('svg')).toHaveCount(0);
    await expect(page.getByText('今日の復習はありません')).toHaveCount(0);
    await expect(page.getByText(/復習待ちが/)).toBeVisible();

    // Verify ReviewHub has NO redundant "直近ミス" tab and shows missed Q3 with 0% retrievability
    await navTab(page, '復習');
    await expect(page.getByRole('tab', { name: /直近ミス/ })).toHaveCount(0);
    await expect(page.getByText('今日の復習はありません')).toHaveCount(0);
    await expect(page.getByText('定着率 0%').first()).toBeVisible();

    // Verify Analytics is strictly view-only (zero weakness quiz buttons or tap hint)
    // AND tapping a theme row seamlessly hands off to ReviewHub without an empty screen
    await navTab(page, '分析');
    await expect(page.getByText('テーマ別の弱点')).toBeVisible();
    await expect(page.getByText(/弱点集中演習/)).toHaveCount(0);
    await expect(page.getByText('タップして苦手なテーマだけ演習できます')).toHaveCount(0);

    const analyticsFirstTheme = page.getByTestId('theme-weakness-row').first();
    const tappedThemeName = (
      await analyticsFirstTheme.locator('div').first().innerText()
    ).trim();
    await analyticsFirstTheme.click();
    await expect(page.getByRole('heading', { name: '復習', exact: true })).toBeVisible();
    await expect(page.getByTestId('review-theme-trigger')).toContainText(tappedThemeName);
    await expect(page.locator('main article.card-editorial').first()).toBeVisible();

    // Open ReviewHub multi-select theme sheet:
    // Across all 3 books there are 9 themes (>= 9 -> search bar visible!).
    await page.getByTestId('review-theme-trigger').click();
    const journeyThemeSheet = page.getByTestId('review-theme-sheet');
    await expect(journeyThemeSheet).toBeVisible();
    await expect(page.getByTestId('review-theme-search')).toBeVisible();
    await journeyThemeSheet.getByRole('button', { name: 'すべて解除' }).click();
    await journeyThemeSheet.getByTestId('review-theme-option').nth(0).click();
    await journeyThemeSheet.getByTestId('review-theme-option').nth(1).click();
    await journeyThemeSheet.getByRole('button', { name: '適用' }).click();
    await expect(journeyThemeSheet).toBeHidden();
    await expect(page.getByTestId('review-theme-trigger')).toContainText('2テーマ選択中');

    // Switch book to sample_kinetics_01 (6 themes <= 8 -> search bar hidden & invalid themes reconciled)
    await page.getByLabel('教材フィルタ').selectOption('sample_kinetics_01');
    await page.getByTestId('review-theme-trigger').click();
    await expect(journeyThemeSheet).toBeVisible();
    await expect(page.getByTestId('review-theme-search')).toHaveCount(0);
    if (await journeyThemeSheet.getByRole('button', { name: 'すべて解除' }).isEnabled()) {
      await journeyThemeSheet.getByRole('button', { name: 'すべて解除' }).click();
    }
    await journeyThemeSheet.getByRole('button', { name: '適用' }).click();
    await expect(page.getByTestId('review-theme-trigger')).toContainText('すべてのテーマ (6)');
    await page.getByLabel('教材フィルタ').selectOption('all');
    await expect(page.getByTestId('review-theme-trigger')).toContainText('すべてのテーマ (9)');
    await navTab(page, 'ホーム');

    // ========================================================================
    // (d) Reload Persistence
    // ========================================================================
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByText('今日のミッション')).toBeVisible({ timeout: 15_000 });

    const afterReloadSnap = await readDbSnapshot(page);
    expect(afterReloadSnap.books.length).toBe(3);
    expect(afterReloadSnap.completedLectures.some((l) => l.unitId === 'sample-ch01-u01')).toBe(
      true,
    );
    expect(afterReloadSnap.completedLectures.some((l) => l.unitId === 'v2z-ch01-u01')).toBe(true);
    expect(afterReloadSnap.studyLogs.length).toBe(7);
    expect(afterReloadSnap.reviewCards.length).toBe(9); // 7 sample + 2 migrated v2 backup cards

    // ========================================================================
    // (e) Full Offline PWA Mode (SW Ready -> Offline Reload -> KaTeX + Review Quiz)
    // ========================================================================
    const swStatus = await page.evaluate(async () => {
      if (!('serviceWorker' in navigator)) {
        return { supported: false, ready: false, controlled: false, cacheCount: 0 };
      }
      const reg = await navigator.serviceWorker.ready;
      const cacheNames = await caches.keys();
      return {
        supported: true,
        ready: Boolean(reg.active),
        controlled: Boolean(navigator.serviceWorker.controller),
        cacheCount: cacheNames.length,
      };
    });
    expect(swStatus.supported).toBe(true);
    expect(swStatus.ready).toBe(true);
    expect(swStatus.cacheCount).toBeGreaterThan(0);

    // Ensure the page is actively controlled by the Service Worker before going offline
    if (!swStatus.controlled) {
      await page.reload({ waitUntil: 'networkidle' });
      const controlledAfterReload = await page.evaluate(
        () => Boolean(navigator.serviceWorker.controller),
      );
      expect(controlledAfterReload).toBe(true);
    }

    // Cut network completely!
    await context.setOffline(true);

    // Reload the app while completely OFFLINE
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByText('今日のミッション')).toBeVisible({ timeout: 15_000 });
    expect(await page.evaluate(() => navigator.onLine)).toBe(false);

    // Navigate to Review Hub while OFFLINE and complete a due FSRS review session with KaTeX math
    await navTab(page, '復習');
    await expect(page.getByRole('heading', { name: '復習', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /復習を始める（\d+問）/ })).toBeVisible();
    await page.getByRole('button', { name: /復習を始める（\d+問）/ }).click();

    // Wait for QuizScreen to mount cleanly offline, then verify KaTeX math rendered with 0 .katex-error
    await expect(page.getByRole('button', { name: '演習を終了' })).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('main .katex').first()).toBeVisible({ timeout: 10_000 });
    expect(await page.locator('.katex-error').count()).toBe(0);

    // Answer the due v2-migrated review card(s) offline until ResultScreen appears
    for (let step = 0; step < 5; step += 1) {
      const onResult = await page.getByText('今回の演習ふりかえり').isVisible();
      if (onResult) break;

      // Single choice (v2z-q-01) or true/false (sample-u01-q03)
      const radioChoices = page.locator('[role="radiogroup"] button');
      const tfBtn = page.locator('main button').filter({ hasText: '×' }).first();
      await expect(radioChoices.first().or(tfBtn)).toBeVisible({ timeout: 10_000 });
      if ((await radioChoices.count()) > 0) {
        await radioChoices.first().click();
      } else {
        await tfBtn.click();
      }

      await expect(sheet).toHaveCount(1, { timeout: 10_000 });
      await expect(sheet).toBeVisible({ timeout: 10_000 });
      expect(await page.locator('.katex-error').count()).toBe(0);
      const nextBtn = sheet
        .locator('button')
        .filter({ hasText: /できた|次へ進む/ })
        .first();
      await nextBtn.click();
      await expect(sheet).toHaveCount(0, { timeout: 10_000 });
    }

    await expect(page.getByText('今回の演習ふりかえり')).toBeVisible({ timeout: 10_000 });
    expect(await page.locator('.katex-error').count()).toBe(0);

    // Bring network back online
    await context.setOffline(false);
    await page.getByRole('button', { name: 'ホームへ' }).click();
    await expect(page.getByText('今日のミッション')).toBeVisible();

    // ========================================================================
    // (f) SHA-256 Backup Export (Zero PAT Leakage) -> Wipe DB -> Full Restore
    // ========================================================================
    await navTab(page, '分析');
    await page.getByRole('button', { name: /設定・同期/ }).click();
    await expect(page.getByRole('heading', { name: '設定', exact: true })).toBeVisible();
    await page.getByRole('tab', { name: '同期・データ' }).click();

    // Save a dummy GitHub PAT in Settings (disable auto-sync so dummy repo is never fetched)
    await page.getByRole('button', { name: /GitHub 非公開リポジトリ/ }).click();
    await page.locator('#sync-pat-input').fill(DUMMY_GITHUB_PAT);
    await page.getByPlaceholder('your-github-id').fill('e2e-dummy-owner');
    await page.getByPlaceholder('studyshelf-sync-data').fill('e2e-dummy-sync-repo');
    const autoSyncCheckbox = page.locator('input[type="checkbox"]').first();
    if (await autoSyncCheckbox.isChecked()) {
      await autoSyncCheckbox.uncheck();
    }
    await page.getByRole('button', { name: '設定を保存' }).click();
    await expect(page.getByRole('button', { name: 'トークン削除' })).toBeVisible();

    // Verify PAT is stored in browser localStorage
    const storedPat = await page.evaluate(() => localStorage.getItem('studyshelf_github_pat_v3'));
    expect(storedPat).toBe(DUMMY_GITHUB_PAT);

    // Capture pre-backup Dexie snapshot for 100% restoration comparison
    const preWipeSnap = await readDbSnapshot(page);
    expect(preWipeSnap.books.length).toBe(3);
    expect(preWipeSnap.studyLogs.length).toBeGreaterThanOrEqual(8); // 7 unit quiz + >=1 offline review

    // Export full SHA-256 backup (.studyshelf.json) via Settings UI
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: /完全バックアップを書き出す/ }).click(),
    ]);
    const suggestedName = download.suggestedFilename();
    expect(suggestedName.endsWith('.studyshelf.json')).toBe(true);

    const downloadPath = await download.path();
    expect(downloadPath).toBeTruthy();
    const exportedRaw = fs.readFileSync(downloadPath!, 'utf8');

    // CRITICAL SECURITY ASSERTION: PAT MUST NEVER appear anywhere in exported backup!
    expect(exportedRaw).not.toContain(DUMMY_GITHUB_PAT);
    expect(exportedRaw).not.toContain('github_pat_');

    const exportedJson = JSON.parse(exportedRaw) as {
      backup_version: string;
      checksum_sha256: string;
    };
    expect(exportedJson.backup_version).toBe('3.0.0');
    expect(exportedJson.checksum_sha256).toMatch(/^[a-f0-9]{64}$/i);

    // Completely wipe IndexedDB + localStorage and reload
    await page.evaluate(async () => {
      localStorage.clear();
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.deleteDatabase('StudyShelfStudioDB');
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
        req.onblocked = () => resolve();
      });
    });
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByText('今日のミッション')).toBeVisible({ timeout: 15_000 });

    // Confirm wipe occurred (only freshly re-seeded sample book, zero logs/migrated books)
    const wipedSnap = await readDbSnapshot(page);
    expect(wipedSnap.books.map((b) => b.bookId)).toEqual(['sample_kinetics_01']);
    expect(wipedSnap.studyLogs.length).toBe(0);
    expect(wipedSnap.completedLectures.length).toBe(0);
    expect(wipedSnap.reviewCards.length).toBe(0);

    // Restore from the exported .studyshelf.json file through Settings -> 同期・データ UI
    await navTab(page, '分析');
    await page.getByRole('button', { name: /設定・同期/ }).click();
    await expect(page.getByRole('heading', { name: '設定', exact: true })).toBeVisible();
    await page.getByRole('tab', { name: '同期・データ' }).click();

    await page.locator('input[type="file"]').setInputFiles({
      name: suggestedName,
      mimeType: 'application/json',
      buffer: Buffer.from(exportedRaw, 'utf8'),
    });

    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByText('StudyShelf v3.0.0 完全バックアップ')).toBeVisible();
    await expect(page.getByText('データ整合性チェック済み')).toBeVisible();
    await page.getByRole('button', { name: 'バックアップを完全復元' }).click();
    await expect(page.getByRole('dialog')).toBeHidden({ timeout: 10_000 });

    // Reload and verify 100% lossless restoration of books, units, history, FSRS cards, and scores
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByText('今日のミッション')).toBeVisible({ timeout: 15_000 });

    const restoredSnap = await readDbSnapshot(page);
    expect(restoredSnap.books.map((b) => b.bookId).sort()).toEqual(
      preWipeSnap.books.map((b) => b.bookId).sort(),
    );
    expect(restoredSnap.units.map((u) => u.unitId).sort()).toEqual(
      preWipeSnap.units.map((u) => u.unitId).sort(),
    );
    expect(restoredSnap.studyLogs.length).toBe(preWipeSnap.studyLogs.length);
    expect(restoredSnap.reviewCards.length).toBe(preWipeSnap.reviewCards.length);
    expect(restoredSnap.completedLectures.length).toBe(preWipeSnap.completedLectures.length);
    expect(restoredSnap.bookScores.length).toBe(preWipeSnap.bookScores.length);

    for (const prevScore of preWipeSnap.bookScores) {
      const restoredScore = restoredSnap.bookScores.find((s) => s.bookId === prevScore.bookId);
      expect(restoredScore).toEqual(prevScore);
    }

    // Verify restored books & completed lecture badge in UI
    await navTab(page, '本棚');
    await expect(page.getByText('化学反応速度論と平衡の基礎')).toBeVisible();
    await expect(page.getByText('v2移行テスト：錯体化学入門')).toBeVisible();
    await expect(page.getByText('v2バックアップ資産：多孔質ゼオライト科学')).toBeVisible();

    // ========================================================================
    // (g) Plan 5.2 Gate 8: ReviewHub single-question "解く" -> ResultScreen
    //     + Soft-deleted book ghost review-card zero check
    // ========================================================================
    await navTab(page, '復習');
    await expect(page.getByRole('heading', { name: '復習', exact: true })).toBeVisible();
    await page.getByRole('tab', { name: /すべて/ }).click();
    await page.getByRole('button', { name: '解く', exact: true }).first().click();
    await expect(page.getByText('1 / 1')).toBeVisible({ timeout: 10_000 });
    const singleRadio = page.locator('[role="radiogroup"] button').first();
    const singleTf = page.locator('main button').filter({ hasText: '○' }).first();
    if ((await singleRadio.count()) > 0) {
      await singleRadio.click();
    } else {
      await singleTf.click();
    }
    await expect(sheet).toBeVisible({ timeout: 10_000 });
    await sheet
      .locator('button')
      .filter({ hasText: /できた|次へ進む/ })
      .first()
      .click();
    await expect(page.getByText('今回の演習ふりかえり')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('button', { name: '復習一覧へ' })).toBeVisible();
    await page.getByRole('button', { name: '復習一覧へ' }).click();

    // Soft-delete v2_zeolite_book via Settings -> 教材管理 and ensure zero ghost cards remain
    await navTab(page, '分析');
    await page.getByRole('button', { name: /設定・同期/ }).click();
    await expect(page.getByText(/アプリバージョン: v3\.4/)).toBeVisible();
    await page.getByRole('tab', { name: '教材管理' }).click();
    const zeoliteRow = page
      .locator('div.rounded-xl')
      .filter({ hasText: 'v2バックアップ資産：多孔質ゼオライト科学' })
      .first();
    await zeoliteRow.getByRole('button', { name: '削除' }).click();
    await zeoliteRow.getByRole('button', { name: '削除確定' }).click();
    await expect(page.getByText('v2バックアップ資産：多孔質ゼオライト科学')).toHaveCount(0);

    await navTab(page, '復習');
    await page.getByRole('tab', { name: /すべて/ }).click();
    await expect(page.locator('main')).not.toContainText('v2バックアップ資産：多孔質ゼオライト科学');

    // ========================================================================
    // (h) Progress-Only Reset (Preserves Books, Units, Sync Config & PAT)
    // ========================================================================
    await navTab(page, '分析');
    await page.getByRole('button', { name: /設定・同期/ }).click();
    await page.getByRole('tab', { name: '同期・データ' }).click();
    await page.getByRole('button', { name: '学習記録のみリセット' }).click();
    const resetDialog = page.getByRole('dialog', { name: '学習記録リセットの確認' });
    await expect(resetDialog).toBeVisible();
    await resetDialog.locator('input[type="checkbox"]').check();
    await resetDialog.getByRole('button', { name: 'リセットを実行する' }).click();
    await expect(resetDialog).toBeHidden({ timeout: 10_000 });

    const afterProgressResetSnap = await readDbSnapshot(page);
    expect(afterProgressResetSnap.books.filter((b) => b.deletedAt === null).length).toBe(2);
    expect(afterProgressResetSnap.studyLogs.length).toBe(0);
    expect(afterProgressResetSnap.reviewCards.length).toBe(0);
    expect(afterProgressResetSnap.completedLectures.length).toBe(0);
    expect(afterProgressResetSnap.dailyStats.length).toBe(0);
    for (const sc of afterProgressResetSnap.bookScores) {
      expect(sc.score).toBe(0);
      expect(sc.tier).toBe('Unranked');
    }

    // ------------------------------------------------------------------------
    // Final Zero Runtime Error Assertions
    // ------------------------------------------------------------------------
    const unhandledRejections = await collectUnhandledRejections();
    expect(consoleErrors, `Unexpected console.error: ${consoleErrors.join('; ')}`).toEqual([]);
    expect(pageErrors, `Unexpected pageerror: ${pageErrors.join('; ')}`).toEqual([]);
    expect(
      unhandledRejections,
      `Unexpected unhandledrejection: ${unhandledRejections.join('; ')}`,
    ).toEqual([]);

    await context.close();
  });
});
