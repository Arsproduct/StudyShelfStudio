import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  UnitV3Schema,
  computeDifficultyBand,
  computeSourceMetrics,
  type BackupV2,
  type DailyStat,
  type QuestionV3,
  type ReviewCard,
  type UnitV2,
  type UnitV3,
} from '../src/domain/schema';
import {
  prepareSafeMathHtml,
  protectMathTokens,
  restoreMathTokens,
  sanitizeHtml,
  sanitizeHtmlPreservingMath,
  sanitizeSvg,
} from '../src/domain/sanitize';
import { autoFixUnit, hasUnclosedKatex, lintUnit } from '../src/domain/questionLinter';
import { migrateBackupV2ToV3, migrateUnitV2ToV3 } from '../src/domain/v2Migration';
import {
  FSRS_RATING,
  FSRS_STATE,
  MS_PER_DAY,
  buildReviewQueue,
  collectActiveQuestionIds,
  computeRetrievability,
  createNewReviewCard,
  filterActiveReviewCards,
  formatIntervalLabel,
  getCardRetrievability,
  isCardDue,
  isCardUnresolved,
  reviewCard,
  scheduleAllRatings,
} from '../src/domain/fsrs';
import {
  buildReviewThemeSummaries,
  formatReviewThemesQuizTitle,
  formatSelectedThemesSummary,
  matchesSelectedThemes,
  reconcileSelectedThemes,
  shouldShowThemeSearch,
} from '../src/domain/reviewThemeFilter';
import {
  applyAssessmentResults,
  buildAssessmentCourses,
  computeFsrsRetentionRate,
  createInitialBookScore,
  evaluateBookRank,
  formatCleanQuizSubtitle,
  formatQuizHeaderTitle,
  getTierIndex,
  recordPracticeAnswer,
  resolveAssessmentCount,
  selectNextCatQuestion,
} from '../src/domain/ranking';
import {
  formatPageReference,
  needsPageRefNormalization,
  normalizePageRefValue,
} from '../src/domain/pageRef';
import {
  MAX_STREAK_FREEZES,
  calculateAnswerXp,
  computeUnitMastery,
  evaluateDailyRing,
  evaluateStreak,
  formatStudyDuration,
  getLevelFromXp,
} from '../src/domain/gamification';

// ============================================================================
// Shared Test Fixtures
// ============================================================================

function buildSampleV2Unit(): UnitV2 {
  return {
    schema_version: '2.0.0',
    book: {
      book_id: 'chem_01',
      title: '無機材料化学の基礎',
      short_title: '無機材料',
      theme_color: '#1D4ED8',
      structure_type: 'chapter_unit',
    },
    part: null,
    chapter: {
      chapter_id: 'ch-01',
      chapter_number: '1',
      title: '多孔質結晶の構造',
      order: 1,
    },
    unit: {
      unit_id: 'ch-01-u-01',
      unit_number: '1.1',
      title: '骨格組成と細孔径',
      subtitle: '基礎概念の確認',
      order: 1,
      page_range: '10-18',
      estimated_study_minutes: 15,
      generated_at: '2026-12-20',
      updatedAt: 1797713352230,
    },
    source_metrics: {
      source_pages: 9,
      estimated_char_count: 4200,
      key_concepts_count: 2,
      key_concepts: ['TO4四面体骨格', '細孔分類'],
      total_cards: 1,
      total_questions: 6,
      difficulty_summary: {
        min: 20,
        max: 85,
        avg: 51,
        bands: { basic: 2, standard: 2, advanced: 2 },
      },
      type_distribution: {
        single_choice: 1,
        multi_select: 1,
        true_false: 1,
        cloze_choice: 1,
        ordering: 1,
        matching: 1,
      },
    },
    lecture_cards: [
      {
        card_id: 'lc-01',
        order: 1,
        tag: '重要',
        title: '骨格構造の基本',
        body_html: '<p>結晶骨格は $\\text{TO}_{4/2}$ の3次元連結で形成される。</p>',
        key_points: ['頂点酸素を共有する', 'Si/Al比により酸性質が変わる'],
        comparison_table: {
          headers: ['種別', '細孔径'],
          rows: [
            ['小細孔', '0.4 nm'],
            ['大細孔', '0.74 nm'],
          ],
        },
        stimulus: {
          type: 'svg',
          caption: '骨格模式図',
          svg_html:
            '<svg viewBox="0 0 120 80" xmlns="http://www.w3.org/2000/svg"><circle cx="60" cy="40" r="24" fill="#EFF6FF" stroke="#1D4ED8"/></svg>',
        },
        memory_hook: '酸素は2つの四面体で共有＝4/2',
      },
    ],
    questions: [
      {
        question_id: 'q-sc',
        difficulty: 20,
        difficulty_band: 'basic',
        discrimination: 1.0,
        type: 'single_choice',
        concept_tag: 'TO4四面体骨格',
        prompt_html: '基本組成が $\\text{TO}_2$ と表される理由として最も適切なものを選べ。',
        stimulus: {
          type: 'svg',
          caption: '四面体連結図',
          svg_html: '<svg viewBox="0 0 100 60"><rect width="100" height="60" fill="#F8FAFC"/></svg>',
        },
        payload: {
          choices: [
            { id: 'A', text_html: '頂点酸素を隣接四面体で共有するため' },
            { id: 'B', text_html: '酸素原子の半分が脱離するため' },
            { id: 'C', text_html: '金属原子が2配位をとるため' },
            { id: 'D', text_html: '層間水として分離されるため' },
          ],
        },
        answer: 'A',
        explanation: {
          core: '各酸素原子は2つの四面体に共有されるため組成比は1:2となる。',
          distractor_analysis: 'B〜Dはいずれも共有結合ネットワークの構造原理に反する。',
          takeaway: '架橋配位数は1/2寄与で数えるのが原則。',
        },
        source_page: 'p.11',
      },
      {
        question_id: 'q-ms',
        difficulty: 55,
        difficulty_band: 'standard',
        discrimination: 1.1,
        type: 'multi_select',
        concept_tag: '細孔分類',
        prompt_html: 'ミクロ細孔に関する正しい記述を2つ選べ。',
        stimulus: {
          type: 'table',
          caption: '細孔区分',
          headers: ['区分', '直径'],
          rows: [['ミクロ', '2 nm以下']],
        },
        payload: {
          select_count: 2,
          choices: [
            { id: 'A', text_html: 'IUPACでは直径2 nm以下と定義される' },
            { id: 'B', text_html: '分子ふるい効果により形状選択性を示す' },
            { id: 'C', text_html: '直径50 nm以上の空隙のみを指す' },
            { id: 'D', text_html: 'すべて非晶質材料に限定される' },
          ],
        },
        answer: ['A', 'B'],
        explanation: {
          core: 'ミクロ細孔は直径2 nm以下の細孔であり、分子サイズ選別が可能。',
          distractor_analysis: '50 nm以上はマクロ細孔であり、非晶質限定でもない。',
          takeaway: 'ミクロ(<2nm)・メソ(2-50nm)・マクロ(>50nm)を区別する。',
        },
        source_page: 'p.12',
      },
      {
        question_id: 'q-tf',
        difficulty: 30,
        difficulty_band: 'basic',
        discrimination: 1.0,
        type: 'true_false',
        concept_tag: '細孔分類',
        prompt_html: '次の記述の正誤を判定せよ。',
        stimulus: null,
        payload: {
          statement_html: '10個のT原子で囲まれた環には架橋酸素も10個含まれる。',
          correction_html: '',
        },
        answer: true,
        explanation: {
          core: '環ではT原子と酸素原子が交互に並ぶため同数になる。',
          distractor_analysis: '1つのTに4酸素が配位することと環構成数を混同しやすい。',
          takeaway: 'n員環＝T原子n個＋酸素n個。',
        },
        source_page: 'p.13',
      },
      {
        question_id: 'q-cloze',
        difficulty: 50,
        difficulty_band: 'standard',
        discrimination: 1.05,
        type: 'cloze_choice',
        concept_tag: 'TO4四面体骨格',
        prompt_html: '空欄に適切な語句を入れよ。',
        stimulus: null,
        payload: {
          template_html: '骨格Siの一部をAlで置換すると[[1]]電荷が生じ、[[2]]が補償する。',
          blanks: [
            { index: 1, options: ['負', '正', '中性'] },
            { index: 2, options: ['陽イオン', '陰イオン', '希ガス'] },
          ],
        },
        answer: ['負', '陽イオン'],
        explanation: {
          core: 'Si(+4)をAl(+3)で置換すると-1の負電荷が生じ、対陽イオンが補償する。',
          distractor_analysis: '正電荷や陰イオンでは電気的中性を保てない。',
          takeaway: '低原子価置換は骨格負電荷を生む。',
        },
        source_page: 'p.14',
      },
      {
        question_id: 'q-ord',
        difficulty: 72,
        difficulty_band: 'advanced',
        discrimination: 1.2,
        type: 'ordering',
        concept_tag: 'TO4四面体骨格',
        prompt_html: 'イオン交換が起きる因果順に並べよ。',
        stimulus: null,
        payload: {
          instruction: '原因から結果の順に選択',
          items: [
            { id: '1', text_html: 'Siの一部がAlに置換される' },
            { id: '2', text_html: '骨格に負電荷が発生する' },
            { id: '3', text_html: '細孔内の対陽イオンが別イオンと交換する' },
          ],
        },
        answer: ['1', '2', '3'],
        explanation: {
          core: '同型置換→負電荷発生→静電的に保持された陽イオンの交換の順。',
          distractor_analysis: '負電荷なしでは静電的陽イオン保持が成立しない。',
          takeaway: '組成変化→電荷変化→機能発現の因果で整理する。',
        },
        source_page: 'p.15',
      },
      {
        question_id: 'q-match',
        difficulty: 85,
        difficulty_band: 'advanced',
        discrimination: 1.3,
        type: 'matching',
        concept_tag: '細孔分類',
        prompt_html: '骨格コードと細孔サイズを正しく対応付けよ。',
        stimulus: null,
        payload: {
          pairs: [
            { left_id: 'L1', left_html: 'LTA', right_id: 'R1', right_html: '8員環・小細孔' },
            { left_id: 'L2', left_html: 'MFI', right_id: 'R2', right_html: '10員環・中細孔' },
            { left_id: 'L3', left_html: 'FAU', right_id: 'R3', right_html: '12員環・大細孔' },
          ],
        },
        answer: { L1: 'R1', L2: 'R2', L3: 'R3' },
        explanation: {
          core: 'LTAは8員環、MFIは10員環、FAUは12員環の代表骨格である。',
          distractor_analysis: '員環数と骨格名の入れ替えに注意。',
          takeaway: '8-10-12員環の代表例をセットで記憶する。',
        },
        source_page: 'p.16',
      },
    ],
  };
}

function buildSampleV2Backup(): BackupV2 {
  const unit = buildSampleV2Unit();
  const baseTs = Date.UTC(2026, 11, 20, 8, 0, 0);
  return {
    backup_version: '2.0.0',
    exported_at: '2026-12-20T08:00:00.000Z',
    state: {
      storageVersion: '2.0.0',
      updatedAt: baseTs,
      books: {
        chem_01: {
          book_id: 'chem_01',
          title: '無機材料化学の基礎',
          short_title: '無機材料',
          theme_color: '#1D4ED8',
          structure_type: 'chapter_unit',
          createdAt: baseTs - 86_400_000,
          updatedAt: baseTs,
          units: { '0': unit },
        },
      },
      progress: {
        history: {
          'q-sc': {
            attempts: 3,
            correctCount: 3,
            streak: 3,
            lastResult: true,
            isUnsure: false,
            lastAnsweredAt: baseTs - 2 * MS_PER_DAY,
            nextReviewAt: baseTs + 5 * MS_PER_DAY,
          },
          'q-ord': {
            attempts: 2,
            correctCount: 1,
            streak: 0,
            lastResult: false,
            isUnsure: true,
            lastAnsweredAt: baseTs - MS_PER_DAY,
            nextReviewAt: baseTs - 10_000,
          },
        },
        abilities: {
          'book:chem_01': {
            theta: 72.5,
            rd: 10.2,
            answeredCount: 18,
            uniqueSolvedIds: ['q-sc', 'q-ms', 'q-tf', 'q-cloze'],
            highDiffAttempts: 4,
            highDiffCorrect: 3,
            lastUpdatedAt: baseTs,
          },
        },
        completedLectures: {
          'ch-01-u-01': baseTs - 3600_000,
        },
      },
    },
  };
}

// ============================================================================
// 1. FSRS v5 Mathematical Invariants & Rehab Priority Queue
// ============================================================================

describe('FSRS v5 Spaced Repetition Engine', () => {
  const t0 = Date.UTC(2026, 11, 20, 9, 0, 0);

  it('maintains retrievability bounds [0, 1] and R(t = S, S) === 0.90 exactly', () => {
    expect(computeRetrievability(0, 10)).toBeCloseTo(1.0, 6);
    expect(computeRetrievability(10, 10)).toBeCloseTo(0.9, 6);
    expect(computeRetrievability(5, 5)).toBeCloseTo(0.9, 6);
    expect(computeRetrievability(1000, 1)).toBeGreaterThan(0);
    expect(computeRetrievability(1000, 1)).toBeLessThan(1);
    expect(computeRetrievability(10, 0)).toBe(0);
    expect(computeRetrievability(-5, 10)).toBeCloseTo(1.0, 6);

    // Strictly decreasing as elapsed time increases
    let prev = 1.01;
    for (const day of [0, 1, 3, 7, 14, 30, 90, 365]) {
      const r = computeRetrievability(day, 10);
      expect(r).toBeLessThan(prev);
      expect(r).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThanOrEqual(1);
      prev = r;
    }
  });

  it('guarantees strict monotonicity across Again / Hard / Good / Easy for New, Review, and Same-Day cards', () => {
    // 1) New card
    const newCard = createNewReviewCard('q1', 'b1', 'u1', t0);
    const newPreview = scheduleAllRatings(newCard, t0);

    expect(newPreview[1].card.stability).toBeLessThan(newPreview[2].card.stability);
    expect(newPreview[2].card.stability).toBeLessThan(newPreview[3].card.stability);
    expect(newPreview[3].card.stability).toBeLessThan(newPreview[4].card.stability);

    expect(newPreview[1].card.difficulty).toBeGreaterThan(newPreview[2].card.difficulty);
    expect(newPreview[2].card.difficulty).toBeGreaterThan(newPreview[3].card.difficulty);
    expect(newPreview[3].card.difficulty).toBeGreaterThan(newPreview[4].card.difficulty);

    expect(newPreview[1].intervalDays).toBeLessThan(newPreview[2].intervalDays);
    expect(newPreview[2].intervalDays).toBeLessThan(newPreview[3].intervalDays);
    expect(newPreview[3].intervalDays).toBeLessThan(newPreview[4].intervalDays);

    // 2) Mature Review card (after 4 days)
    const afterGood = newPreview[3].card;
    const tReview = t0 + 4 * MS_PER_DAY;
    const revPreview = scheduleAllRatings(afterGood, tReview);

    expect(revPreview[1].card.stability).toBeLessThan(revPreview[2].card.stability);
    expect(revPreview[2].card.stability).toBeLessThan(revPreview[3].card.stability);
    expect(revPreview[3].card.stability).toBeLessThan(revPreview[4].card.stability);

    expect(revPreview[1].card.difficulty).toBeGreaterThan(revPreview[2].card.difficulty);
    expect(revPreview[2].card.difficulty).toBeGreaterThan(revPreview[3].card.difficulty);
    expect(revPreview[3].card.difficulty).toBeGreaterThan(revPreview[4].card.difficulty);

    expect(revPreview[1].intervalDays).toBeLessThan(revPreview[2].intervalDays);
    expect(revPreview[2].intervalDays).toBeLessThan(revPreview[3].intervalDays);
    expect(revPreview[3].intervalDays).toBeLessThan(revPreview[4].intervalDays);

    // Again must increment lapses and enter Relearning
    expect(revPreview[1].card.lapses).toBe(afterGood.lapses + 1);
    expect(revPreview[1].card.state).toBe(FSRS_STATE.Relearning);

    // 3) Same-day review (elapsedDays < 1)
    const tSameDay = t0 + 2 * 3600_000;
    const sameDayPreview = scheduleAllRatings(afterGood, tSameDay);
    expect(sameDayPreview[1].card.stability).toBeLessThan(sameDayPreview[2].card.stability);
    expect(sameDayPreview[2].card.stability).toBeLessThan(sameDayPreview[3].card.stability);
    expect(sameDayPreview[3].card.stability).toBeLessThan(sameDayPreview[4].card.stability);
    expect(sameDayPreview[1].intervalDays).toBeLessThan(sameDayPreview[2].intervalDays);
    expect(sameDayPreview[2].intervalDays).toBeLessThan(sameDayPreview[3].intervalDays);
    expect(sameDayPreview[3].intervalDays).toBeLessThan(sameDayPreview[4].intervalDays);
  });

  it('never produces NaN, negative values, or Infinity over 50 sequential mixed reviews', () => {
    let card = createNewReviewCard('q-sim', 'b1', 'u1', t0);
    let now = t0;
    const sequence = [
      FSRS_RATING.Good,
      FSRS_RATING.Good,
      FSRS_RATING.Hard,
      FSRS_RATING.Easy,
      FSRS_RATING.Again,
      FSRS_RATING.Good,
      FSRS_RATING.Good,
      FSRS_RATING.Easy,
      FSRS_RATING.Hard,
      FSRS_RATING.Again,
      FSRS_RATING.Good,
      FSRS_RATING.Easy,
      FSRS_RATING.Good,
      FSRS_RATING.Hard,
      FSRS_RATING.Good,
    ] as const;

    for (let step = 0; step < 50; step += 1) {
      const rating = sequence[step % sequence.length]!;
      const res = reviewCard(card, rating, now);
      card = res.card;

      expect(Number.isFinite(card.stability)).toBe(true);
      expect(card.stability).toBeGreaterThan(0);
      expect(Number.isFinite(card.difficulty)).toBe(true);
      expect(card.difficulty).toBeGreaterThanOrEqual(1);
      expect(card.difficulty).toBeLessThanOrEqual(10);
      expect(Number.isFinite(card.scheduledDays)).toBe(true);
      if (rating === FSRS_RATING.Again) {
        expect(card.scheduledDays).toBe(0);
      } else {
        expect(card.scheduledDays).toBeGreaterThanOrEqual(1);
      }
      expect(Number.isFinite(res.retrievability)).toBe(true);
      expect(res.retrievability).toBeGreaterThanOrEqual(0);
      expect(res.retrievability).toBeLessThanOrEqual(1);

      // Advance clock near scheduled due time
      now += Math.max(600_000, Math.round(card.scheduledDays * MS_PER_DAY * 1.05));
    }
  });

  it('orders rehabilitation priority queue correctly (R 0.70..0.89 first vs lowest_retention) and respects session limit', () => {
    const now = t0 + 30 * MS_PER_DAY;
    // Helper to synthesize a due ReviewCard with exact target R at `now`
    const makeCardWithR = (id: string, targetR: number, excluded = false): ReviewCard => {
      // R = (1 + (19/81) * elapsed / S)^(-0.5) => elapsed/S = (R^(-2) - 1) / (19/81)
      const stability = 10;
      const ratio = (Math.pow(targetR, -2) - 1) / (19 / 81);
      const elapsedDays = Math.max(0.01, ratio * stability);
      return {
        questionId: id,
        bookId: 'b1',
        unitId: 'u1',
        state: FSRS_STATE.Review,
        stability,
        difficulty: 5,
        elapsedDays,
        scheduledDays: stability,
        reps: 3,
        lapses: 0,
        due: now - MS_PER_DAY, // Due in past
        lastReviewedAt: now - Math.round(elapsedDays * MS_PER_DAY),
        masteredExcluded: excluded,
        totalAttempts: 3,
        totalCorrect: 3,
      };
    };

    const cards: ReviewCard[] = [
      makeCardWithR('deep-forgot-30', 0.3),
      makeCardWithR('deep-forgot-55', 0.55),
      makeCardWithR('rehab-82', 0.82),
      makeCardWithR('rehab-73', 0.73),
      makeCardWithR('newly-due-92', 0.92),
      makeCardWithR('excluded-75', 0.75, true),
    ];

    // Verify synthesized retrievability matches closely
    expect(getCardRetrievability(cards[2]!, now)).toBeCloseTo(0.82, 2);

    // Rehab mode: Bucket 1 (0.70..0.89 ascending) -> Bucket 2 (>0.89) -> Bucket 3 (<0.70 descending)
    const rehabQueue = buildReviewQueue(cards, now, { mode: 'rehab', limit: 10 });
    expect(rehabQueue.map((item) => item.card.questionId)).toEqual([
      'rehab-73',
      'rehab-82',
      'newly-due-92',
      'deep-forgot-55',
      'deep-forgot-30',
    ]);

    // Session limit works
    const capped = buildReviewQueue(cards, now, { mode: 'rehab', limit: 2 });
    expect(capped).toHaveLength(2);
    expect(capped.map((i) => i.card.questionId)).toEqual(['rehab-73', 'rehab-82']);

    // Lowest retention mode: strictly ascending R
    const lowestQueue = buildReviewQueue(cards, now, { mode: 'lowest_retention', limit: 10 });
    expect(lowestQueue.map((item) => item.card.questionId)).toEqual([
      'deep-forgot-30',
      'deep-forgot-55',
      'rehab-73',
      'rehab-82',
      'newly-due-92',
    ]);

    // Interval label formatting
    expect(formatIntervalLabel(0)).toBe('今すぐ');
    expect(formatIntervalLabel(10 / 1440)).toBe('10分');
    expect(formatIntervalLabel(0.5)).toBe('12時間');
    expect(formatIntervalLabel(3)).toBe('3日');
    expect(formatIntervalLabel(60)).toBe('2ヶ月');
  });

  it('marks wrong (Again) answers immediately due today with 0% retrievability, and resolves on first correct answer', () => {
    // 1) New card answered WRONG (Again)
    const fresh = createNewReviewCard('q-miss', 'b1', 'u1', t0);
    const missRes = reviewCard(fresh, FSRS_RATING.Again, t0);
    const missedCard = missRes.card;

    expect(missedCard.state).toBe(FSRS_STATE.Relearning);
    expect(missedCard.scheduledDays).toBe(0);
    expect(missedCard.due).toBe(t0);
    expect(missRes.intervalLabel).toBe('今すぐ');

    // Immediately after session ends (5 seconds later): due today AND 0% retrievability
    const tAfterSession = t0 + 5_000;
    expect(isCardUnresolved(missedCard)).toBe(true);
    expect(isCardDue(missedCard, tAfterSession)).toBe(true);
    expect(getCardRetrievability(missedCard, tAfterSession)).toBe(0);
    expect(computeFsrsRetentionRate([missedCard], 1, tAfterSession)).toBe(0);
    expect(
      buildReviewQueue([missedCard], tAfterSession, { limit: 10 }).map(
        (i) => i.card.questionId,
      ),
    ).toEqual(['q-miss']);

    // 2) Answer that failed card CORRECTLY (Good) 2 minutes later -> advances to tomorrow+, leaves "today", positive R
    const tRetry = t0 + 120_000;
    const goodRes = reviewCard(missedCard, FSRS_RATING.Good, tRetry);
    const resolvedCard = goodRes.card;

    expect(resolvedCard.state).toBe(FSRS_STATE.Review);
    expect(resolvedCard.scheduledDays).toBeGreaterThanOrEqual(1);
    expect(resolvedCard.due).toBeGreaterThanOrEqual(tRetry + MS_PER_DAY);
    expect(isCardUnresolved(resolvedCard)).toBe(false);
    expect(isCardDue(resolvedCard, tRetry + 10_000)).toBe(false);
    expect(buildReviewQueue([resolvedCard], tRetry + 10_000, { limit: 10 })).toHaveLength(0);
    expect(getCardRetrievability(resolvedCard, tRetry + 10_000)).toBeGreaterThan(0.95);
    expect(computeFsrsRetentionRate([resolvedCard], 1, tRetry + 10_000)).toBe(1);

    // 3) Answering Hard (still correct!) on a failed card also advances due to >= tomorrow and leaves "today"
    const hardRes = reviewCard(missedCard, FSRS_RATING.Hard, tRetry);
    expect(hardRes.card.state).toBe(FSRS_STATE.Review);
    expect(hardRes.card.scheduledDays).toBeGreaterThanOrEqual(1);
    expect(hardRes.card.due).toBeGreaterThanOrEqual(tRetry + MS_PER_DAY);
    expect(isCardDue(hardRes.card, tRetry + 12 * 3600_000)).toBe(false);
    expect(getCardRetrievability(hardRes.card, tRetry + 10_000)).toBeGreaterThan(0.9);

    // 4) Mature Review card that lapses (Again) immediately drops to 0% retrievability and becomes due today
    const tLater = tRetry + 5 * MS_PER_DAY;
    const lapsedCard = reviewCard(resolvedCard, FSRS_RATING.Again, tLater).card;
    expect(lapsedCard.state).toBe(FSRS_STATE.Relearning);
    expect(lapsedCard.due).toBe(tLater);
    expect(isCardDue(lapsedCard, tLater + 1_000)).toBe(true);
    expect(getCardRetrievability(lapsedCard, tLater + 1_000)).toBe(0);
    expect(computeFsrsRetentionRate([lapsedCard], 1, tLater + 1_000)).toBe(0);

    // 5) Backwards compatibility: legacy v3.2 IndexedDB/synced card with state=Learning & totalCorrect=0
    const legacyFailedCard: ReviewCard = {
      questionId: 'q-legacy-miss',
      bookId: 'b1',
      unitId: 'u1',
      state: FSRS_STATE.Learning,
      stability: 0.40255,
      difficulty: 7.1949,
      elapsedDays: 0,
      scheduledDays: 10 / 1440,
      reps: 1,
      lapses: 0,
      due: t0 + 600_000,
      lastReviewedAt: t0,
      masteredExcluded: false,
      totalAttempts: 1,
      totalCorrect: 0,
    };
    expect(isCardUnresolved(legacyFailedCard)).toBe(true);
    expect(getCardRetrievability(legacyFailedCard, tAfterSession)).toBe(0);
    expect(isCardDue(legacyFailedCard, tAfterSession)).toBe(true);
    expect(computeFsrsRetentionRate([legacyFailedCard], 1, tAfterSession)).toBe(0);

    // 6) Mixed batch regression: 3 correct + 4 wrong out of 7 must NEVER report 100% average retention
    const mixedCards: ReviewCard[] = Array.from({ length: 7 }, (_, i) => {
      const c = createNewReviewCard(`q-mix-${i}`, 'b1', 'u1', t0);
      return reviewCard(c, i < 3 ? FSRS_RATING.Good : FSRS_RATING.Again, t0).card;
    });
    const avgR =
      mixedCards.reduce((sum, c) => sum + getCardRetrievability(c, tAfterSession), 0) /
      mixedCards.length;
    expect(Math.round(avgR * 100)).toBe(43);
    expect(computeFsrsRetentionRate(mixedCards, 7, tAfterSession)).toBeCloseTo(3 / 7, 4);
  });
});

// ============================================================================
// 2. Two-Axis Design: Non-Decreasing Practice Score, 8-Stage Tiers, Streak Freeze
// ============================================================================

describe('Two-Axis Ranking & Gamification', () => {
  const now = Date.UTC(2026, 11, 27, 8, 0, 0);

  it('never decreases practice score or tier on wrong answers and awards positive effort XP', () => {
    let scoreRec = createInitialBookScore('b1', now);
    expect(scoreRec.tier).toBe('Unranked');
    expect(scoreRec.score).toBe(0);

    // Build up score with correct answers
    for (let i = 0; i < 8; i += 1) {
      scoreRec = recordPracticeAnswer(scoreRec, {
        questionId: `q-${i}`,
        difficulty: 60 + i * 3,
        isCorrect: true,
        nowMs: now + i * 1000,
      });
    }
    const peakScore = scoreRec.score;
    const peakTierIdx = getTierIndex(scoreRec.tier);
    expect(peakScore).toBeGreaterThan(300);
    expect(peakTierIdx).toBeGreaterThanOrEqual(getTierIndex('Silver'));

    // Now answer 15 consecutive questions WRONG in normal practice / review
    for (let i = 0; i < 15; i += 1) {
      const xp = calculateAnswerXp({ isCorrect: false, difficulty: 80 });
      expect(xp).toBeGreaterThan(0);

      scoreRec = recordPracticeAnswer(scoreRec, {
        questionId: `q-miss-${i}`,
        difficulty: 80,
        isCorrect: false,
        nowMs: now + 10_000 + i * 1000,
      });
      expect(scoreRec.score).toBe(peakScore);
      expect(getTierIndex(scoreRec.tier)).toBeGreaterThanOrEqual(peakTierIdx);
    }
  });

  it('accurately evaluates all 8 unified tiers and transparent 3-metric promotion checklist', () => {
    const totalQ = 20;
    const makeRetainedCards = (count: number): ReviewCard[] =>
      Array.from({ length: count }, (_, i) => ({
        questionId: `q-${i}`,
        bookId: 'b1',
        unitId: 'u1',
        state: FSRS_STATE.Review,
        stability: 30,
        difficulty: 4,
        elapsedDays: 1,
        scheduledDays: 30,
        reps: 4,
        lapses: 0,
        due: now + 29 * MS_PER_DAY,
        lastReviewedAt: now - MS_PER_DAY,
        totalAttempts: 4,
        totalCorrect: 4,
      }));

    // Stage 0: Unranked (must show 0/1 met, never fake "0% / 0%" met items)
    const unranked = evaluateBookRank(createInitialBookScore('b1', now), {
      totalBookQuestions: totalQ,
      reviewCards: [],
      nowMs: now,
    });
    expect(unranked.currentTier).toBe('Unranked');
    expect(unranked.nextTier).toBe('Bronze');
    expect(unranked.checklist).toHaveLength(1);
    expect(unranked.checklist.filter((c) => c.met)).toHaveLength(0);
    expect(unranked.checklist[0]!.progress).toBe(0);
    expect(unranked.checklist[0]!.displayTarget).not.toBe('0%');
    expect(unranked.checklist[0]!.displayCurrent).toBe('0問');
    expect(unranked.checklist[0]!.displayTarget).toBe('1問');

    // Stage 2: Silver (score>=250, coverage>=20%, retention>=15%)
    const silverEval = evaluateBookRank(
      {
        ...createInitialBookScore('b1', now),
        score: 300,
        answeredCount: 5,
        uniqueSolvedIds: ['q-0', 'q-1', 'q-2', 'q-3'], // 4/20 = 20%
      },
      { totalBookQuestions: totalQ, reviewCards: makeRetainedCards(4), nowMs: now },
    );
    expect(silverEval.currentTier).toBe('Silver');
    expect(silverEval.nextTier).toBe('Gold');
    expect(silverEval.checklist).toHaveLength(3);
    expect(silverEval.checklist[0]!.met).toBe(false); // score 300 < 400

    // Stage 7: Grandmaster (score>=930, coverage>=90%, retention>=85%, highDiff>=80%)
    const gmEval = evaluateBookRank(
      {
        ...createInitialBookScore('b1', now),
        score: 960,
        answeredCount: 50,
        uniqueSolvedIds: Array.from({ length: 19 }, (_, i) => `q-${i}`), // 95%
        highDiffAttempts: 10,
        highDiffCorrect: 9, // 90%
      },
      {
        totalBookQuestions: totalQ,
        reviewCards: makeRetainedCards(18), // 90%
        highDiffTotalInBook: 5,
        nowMs: now,
      },
    );
    expect(gmEval.currentTier).toBe('Grandmaster');
    expect(gmEval.nextTier).toBeNull();
    expect(gmEval.checklist.every((c) => c.met)).toBe(true);
  });

  it('selects optimal IRT-CAT questions and bounds assessment score shifts', () => {
    const unitV3 = migrateUnitV2ToV3(buildSampleV2Unit());
    const picked = selectNextCatQuestion(unitV3.questions, 52, new Set<string>());
    expect(picked).not.toBeNull();
    // Closest difficulty to theta=52 is q-cloze (50) or q-ms (55)
    expect(['q-cloze', 'q-ms']).toContain(picked!.question_id);

    const highRecord = {
      ...createInitialBookScore('b1', now),
      score: 700,
      theta: 70,
      answeredCount: 20,
      assessmentCount: 1,
    };
    const afterBadTest = applyAssessmentResults(
      highRecord,
      [
        { questionId: 'q1', difficulty: 30, isCorrect: false },
        { questionId: 'q2', difficulty: 35, isCorrect: false },
        { questionId: 'q3', difficulty: 40, isCorrect: false },
      ],
      undefined,
      now,
    );
    // Single-assessment drop is softly capped at 50pt
    expect(afterBadTest.score).toBeGreaterThanOrEqual(650);
    expect(afterBadTest.assessmentCount).toBe(2);
  });

  it('auto-grants streak freezes every 7 days (max 2) and auto-protects a 1-day gap', () => {
    const makeDay = (date: string, answered = 10): DailyStat => ({
      date,
      questionsAnswered: answered,
      correctCount: Math.floor(answered * 0.8),
      lecturesCompleted: 0,
      xpEarned: answered * 15,
      studyTimeMs: 300_000,
    });

    // 7 consecutive days: 2026-12-01..2026-12-07 -> earns 1 freeze
    const sevenDays = Array.from({ length: 7 }, (_, i) =>
      makeDay(`2026-12-${String(i + 1).padStart(2, '0')}`),
    );
    const eval7 = evaluateStreak(sevenDays, '2026-12-07');
    expect(eval7.currentStreak).toBe(7);
    expect(eval7.freezesAvailable).toBe(1);

    // Miss 2026-12-08 (1-day gap!), then study on 2026-12-09 -> auto-protected!
    const withOneGap = [...sevenDays, makeDay('2026-12-09')];
    const evalGap = evaluateStreak(withOneGap, '2026-12-09');
    expect(evalGap.currentStreak).toBe(8);
    expect(evalGap.freezesAvailable).toBe(0);
    expect(evalGap.freezesUsedDates).toEqual(['2026-12-08']);

    // 21 consecutive days -> freezes capped at MAX_STREAK_FREEZES (2)
    const twentyOneDays = Array.from({ length: 21 }, (_, i) =>
      makeDay(`2026-12-${String(i + 1).padStart(2, '0')}`),
    );
    const eval21 = evaluateStreak(twentyOneDays, '2026-12-21');
    expect(eval21.currentStreak).toBe(21);
    expect(eval21.freezesAvailable).toBe(MAX_STREAK_FREEZES);

    // 2-day gap breaks streak
    const twoDayGap = [...sevenDays, makeDay('2026-12-10')];
    const evalBreak = evaluateStreak(twoDayGap, '2026-12-10');
    expect(evalBreak.currentStreak).toBe(1);

    // Daily goal ring & XP level
    const ring = evaluateDailyRing(makeDay('2026-12-27', 10), 10, '2026-12-27');
    expect(ring.completed).toBe(true);
    expect(ring.progress).toBe(1);

    const lv1 = getLevelFromXp(0);
    const lvHigher = getLevelFromXp(450);
    expect(lvHigher.level).toBeGreaterThan(lv1.level);

    // Unit mastery crown
    const cardsMap = new Map<string, ReviewCard>([
      [
        'q1',
        {
          questionId: 'q1',
          bookId: 'b1',
          unitId: 'u1',
          state: FSRS_STATE.Review,
          stability: 20,
          difficulty: 4,
          elapsedDays: 1,
          scheduledDays: 20,
          reps: 3,
          lapses: 0,
          due: now + 19 * MS_PER_DAY,
          lastReviewedAt: now - MS_PER_DAY,
          totalAttempts: 3,
          totalCorrect: 3,
        },
      ],
    ]);
    const mastery = computeUnitMastery({
      questionIds: ['q1'],
      reviewCardsByQuestionId: cardsMap,
      lectureCompleted: true,
      nowMs: now,
    });
    expect(mastery.stage).toBe('mastered');
    expect(mastery.hasCrown).toBe(true);
  });
});

// ============================================================================
// 3. v2.0.0 Lossless Migration & v3.0.0 Extended Schema
// ============================================================================

describe('v2.0.0 Lossless Migration & v3.0.0 Schema', () => {
  it('migrates a v2.0.0 unit and full backup without dropping a single record', () => {
    const unitV2 = buildSampleV2Unit();
    const migratedUnit = migrateUnitV2ToV3(unitV2);
    expect(migratedUnit.schema_version).toBe('3.0.0');
    expect(migratedUnit.lecture_cards).toHaveLength(1);
    expect(migratedUnit.questions).toHaveLength(6);
    expect(migratedUnit.lecture_cards[0]!.stimulus?.type).toBe('svg');
    expect(migratedUnit.questions[0]!.stimulus?.type).toBe('svg');

    // Idempotency
    const reMigrated = migrateUnitV2ToV3(migratedUnit);
    expect(reMigrated).toEqual(migratedUnit);

    // Full backup migration
    const backupV2 = buildSampleV2Backup();
    const migrated = migrateBackupV2ToV3(backupV2);

    expect(migrated.stats.bookCount).toBe(1);
    expect(migrated.stats.unitCount).toBe(1);
    expect(migrated.stats.lectureCardCount).toBe(1);
    expect(migrated.stats.questionCount).toBe(6);
    expect(migrated.stats.svgCount).toBe(2);
    expect(migrated.stats.historyCount).toBe(2);
    expect(migrated.stats.completedLectureCount).toBe(1);
    expect(migrated.unmappedHistoryIds).toHaveLength(0);

    // Verify FSRS conversion
    const qScCard = migrated.reviewCards.find((c) => c.questionId === 'q-sc')!;
    expect(qScCard.state).toBe(FSRS_STATE.Review);
    expect(qScCard.stability).toBeGreaterThan(0);
    expect(qScCard.difficulty).toBeGreaterThanOrEqual(1);
    expect(qScCard.difficulty).toBeLessThanOrEqual(10);
    expect(qScCard.reps).toBe(3);

    const qOrdCard = migrated.reviewCards.find((c) => c.questionId === 'q-ord')!;
    expect(qOrdCard.state).toBe(FSRS_STATE.Relearning);
    expect(qOrdCard.lapses).toBe(1);

    // Verify theta -> 1000-pt score & unified tier
    const bookScore = migrated.bookScores.find((s) => s.bookId === 'chem_01')!;
    expect(bookScore.score).toBe(725);
    expect(bookScore.tier).toBe('Diamond');
    expect(bookScore.uniqueSolvedIds).toEqual(['q-sc', 'q-ms', 'q-tf', 'q-cloze']);
  });

  it('validates v3.0.0 extended contract (short_recall, xy_plot, bar, cloze_terms, micro_check)', () => {
    const base = migrateUnitV2ToV3(buildSampleV2Unit());
    const extended: UnitV3 = {
      ...base,
      lecture_cards: [
        {
          ...base.lecture_cards[0]!,
          cloze_terms: ['TO4四面体', 'Si/Al比'],
          micro_check: {
            question_html: 'Si/Al比が大きいほど親水性が高くなる？',
            options: ['正しい', '誤り（疎水性が高くなる）'],
            answer_index: 1,
            feedback_html: 'Alが少ないほど極性が下がり疎水性が増します。',
          },
          stimulus: {
            type: 'xy_plot',
            caption: '吸着等温線',
            variant: 'curve',
            xAxis: { label: '相対圧', unit: 'P/P0', min: 0, max: 1 },
            yAxis: { label: '吸着量', unit: 'cm3/g', min: 0, max: 200 },
            series: [
              {
                label: 'I型等温線',
                points: [
                  { x: 0, y: 0 },
                  { x: 0.05, y: 150 },
                  { x: 0.8, y: 165 },
                ],
              },
            ],
            refLines: [{ axis: 'y', value: 160, label: '飽和吸着量', style: 'dashed' }],
            annotations: [{ x: 0.1, y: 155, text: 'ミクロ細孔充填' }],
          },
        },
      ],
      questions: [
        ...base.questions,
        {
          question_id: 'q-recall',
          difficulty: 65,
          difficulty_band: 'standard',
          discrimination: 1.1,
          type: 'short_recall',
          concept_tag: 'Si/Al比',
          prompt_html: 'Si/Al比の上昇に伴う耐熱性と疎水性の変化を簡潔に述べよ。',
          stimulus: {
            type: 'bar',
            caption: 'Si/Al比と耐熱温度の比較',
            categories: ['LTA (1)', 'FAU (2.5)', 'MFI (30)'],
            series: [{ label: '耐熱温度 (°C)', values: [700, 800, 1100] }],
            showValues: true,
          },
          payload: {
            prompt_hint: 'Al-O結合とSi-O結合の強さから考える',
            model_answer_html: 'Si-O結合の割合が増えるため耐熱性・疎水性ともに向上する。',
            key_terms: ['耐熱性向上', '疎水性向上'],
          },
          answer: '耐熱性・疎水性ともに向上する',
          explanation: {
            core: 'Si-O結合はAl-O結合より強固で極性が低いため、高Si/Al比ほど耐熱・疎水性が高い。',
            distractor_analysis: '',
            takeaway: '高Si/Al＝高耐熱・高疎水・酸点数減少（酸強度は上昇）。',
          },
          source_page: 'p.17',
        },
      ],
    };
    extended.source_metrics = computeSourceMetrics(
      extended.lecture_cards,
      extended.questions,
      extended.source_metrics,
    );

    const parsed = UnitV3Schema.parse(extended);
    expect(parsed.questions).toHaveLength(7);
    expect(parsed.questions[6]!.type).toBe('short_recall');
    expect(parsed.questions[6]!.stimulus?.type).toBe('bar');
    expect(parsed.lecture_cards[0]!.stimulus?.type).toBe('xy_plot');
    expect(parsed.lecture_cards[0]!.micro_check?.answer_index).toBe(1);
  });

  it('migrates real reference/studyshelf-backup-2026-12-20.json losslessly when present', () => {
    const refPath = path.resolve(process.cwd(), 'reference/studyshelf-backup-2026-12-20.json');
    if (!fs.existsSync(refPath)) {
      return;
    }

    const raw = JSON.parse(fs.readFileSync(refPath, 'utf8'));
    const migrated = migrateBackupV2ToV3(raw);

    expect(migrated.stats.bookCount).toBe(1);
    expect(migrated.stats.unitCount).toBe(18);
    expect(migrated.stats.questionCount).toBe(257);
    expect(migrated.stats.historyCount).toBe(99);
    expect(migrated.stats.completedLectureCount).toBe(10);
    expect(migrated.stats.svgCount).toBeGreaterThan(0);
    expect(migrated.unmappedHistoryIds).toHaveLength(0);

    for (const card of migrated.reviewCards) {
      expect(Number.isFinite(card.stability)).toBe(true);
      expect(Number.isFinite(card.difficulty)).toBe(true);
      expect(Number.isFinite(card.due)).toBe(true);
    }
    const bookScore = migrated.bookScores[0]!;
    expect(bookScore.bookId).toBe('zeolite_01');
    expect(bookScore.score).toBe(877);
    expect(bookScore.tier).toBe('Master');
  });
});

// ============================================================================
// 4. Question Linter, Auto-Fix, Pure-TS Sanitizer & KaTeX Inequality Protection
// ============================================================================

describe('Question Linter, Auto-Fix, and Pure-TS Sanitizer', () => {
  it('detects bad questions and one-tap auto-fixes top-references, difficulty_band, and source_metrics', () => {
    const clean = migrateUnitV2ToV3(buildSampleV2Unit());
    const badQ1: QuestionV3 = {
      question_id: 'bad-1',
      difficulty: 82,
      difficulty_band: 'basic', // Mismatch! Should be 'advanced'
      discrimination: 1.0,
      type: 'single_choice',
      concept_tag: 'テスト',
      prompt_html:
        '上図および上表（図3.2参照・p.45）について、誤っているものではない記述を選べ。未閉鎖数式 $x + y かつ H<sub>2</sub>O と CO<sub>2</sub> と SO<sub>4</sub><sup>2-</sup>',
      stimulus: null,
      payload: {
        choices: [
          {
            id: 'A',
            text_html:
              'これが唯一の正解であり、他の選択肢に比べて極端に詳しい条件や背景理由まで丁寧に長文で書かれているため長さだけで見抜ける選択肢',
          },
          { id: 'B', text_html: '短い誤答1' },
          { id: 'C', text_html: '短い誤答2' },
          { id: 'D', text_html: '短い誤答3' },
        ],
      },
      answer: 'A',
      explanation: {
        core: '短い', // Missing/too short
        distractor_analysis: '', // Missing
        takeaway: '', // Missing
      },
    };

    const brokenUnit: UnitV3 = {
      ...clean,
      questions: [badQ1],
      // Deliberately broken source_metrics
      source_metrics: {
        ...clean.source_metrics,
        total_questions: 99,
      },
    };

    const report = lintUnit(brokenUnit);
    const ruleIds = new Set(report.issues.map((i) => i.ruleId));

    expect(ruleIds.has('top_reference_mismatch')).toBe(true);
    expect(ruleIds.has('difficulty_band_mismatch')).toBe(true);
    expect(ruleIds.has('source_metrics_mismatch')).toBe(true);
    expect(ruleIds.has('external_reference')).toBe(true);
    expect(ruleIds.has('choice_length_bias')).toBe(true);
    expect(ruleIds.has('double_negation')).toBe(true);
    expect(ruleIds.has('explanation_missing')).toBe(true);
    expect(ruleIds.has('unclosed_katex')).toBe(true);
    expect(ruleIds.has('raw_sub_sup_overuse')).toBe(true);
    expect(report.score).toBeLessThan(50);

    // One-tap auto-fix
    const fixRes = autoFixUnit(brokenUnit);
    expect(fixRes.fixedUnit.questions[0]!.prompt_html).toContain('下図');
    expect(fixRes.fixedUnit.questions[0]!.prompt_html).toContain('下表');
    expect(fixRes.fixedUnit.questions[0]!.prompt_html).not.toContain('上図');
    expect(fixRes.fixedUnit.questions[0]!.prompt_html).not.toContain('上表');
    expect(fixRes.fixedUnit.questions[0]!.difficulty_band).toBe(computeDifficultyBand(82));
    expect(fixRes.fixedUnit.source_metrics.total_questions).toBe(1);
    expect(fixRes.afterReport.score).toBeGreaterThan(fixRes.beforeReport.score);
    expect(
      fixRes.afterReport.issues.some(
        (i) =>
          i.ruleId === 'top_reference_mismatch' ||
          i.ruleId === 'difficulty_band_mismatch' ||
          i.ruleId === 'source_metrics_mismatch',
      ),
    ).toBe(false);

    // Unclosed KaTeX detector unit checks
    expect(hasUnclosedKatex('価格 \\$100 と $x < y$ は正常')).toBe(false);
    expect(hasUnclosedKatex('未閉鎖 $$a + b')).toBe(true);
    expect(hasUnclosedKatex('未閉鎖 $a + b')).toBe(true);
  });

  it('neutralizes 100% of XSS vectors while protecting mathematical inequalities inside KaTeX', () => {
    const xssPayloads = [
      '<script>alert(1)</script><p>safe</p>',
      '<img src=x onerror="alert(1)" /><b>bold</b>',
      '<div onload="evil()" onclick="hack()">text</div>',
      '<a href="javascript:alert(1)">click</a>',
      '<a href="java&#x73;cript:alert(1)">obfuscated</a>',
      '<iframe src="https://evil.example"></iframe><span>ok</span>',
      '<p>math $<script>alert(1)</script> x < y$</p>',
    ];

    for (const payload of xssPayloads) {
      const cleaned = sanitizeHtmlPreservingMath(payload);
      expect(cleaned.toLowerCase()).not.toContain('<script');
      expect(cleaned.toLowerCase()).not.toContain('onerror=');
      expect(cleaned.toLowerCase()).not.toContain('onload=');
      expect(cleaned.toLowerCase()).not.toContain('onclick=');
      expect(cleaned.toLowerCase()).not.toContain('javascript:');
      expect(cleaned.toLowerCase()).not.toContain('<iframe');
      expect(cleaned.toLowerCase()).not.toContain('<img');
    }

    // Mathematical inequalities inside $...$ and $$...$$ survive intact!
    const mathInput =
      '<p><mark>重要</mark>: 条件 $x < y > z$ と $$0 < \\alpha < \\beta \\le 1$$ を満たす。<script>steal()</script></p>';
    const { sanitizedHtml, tokens } = prepareSafeMathHtml(mathInput);
    expect(tokens).toHaveLength(2);
    expect(tokens[0]!.expression).toBe('x < y > z');
    expect(tokens[1]!.expression).toBe('0 < \\alpha < \\beta \\le 1');
    expect(sanitizedHtml).toContain('<mark>重要</mark>');
    expect(sanitizedHtml).not.toContain('steal');

    const restored = restoreMathTokens(sanitizedHtml, tokens);
    expect(restored).toContain('$x < y > z$');
    expect(restored).toContain('$$0 < \\alpha < \\beta \\le 1$$');
    expect(restored).not.toContain('<script');

    // Escaped dollar sign is preserved
    const protectedEsc = protectMathTokens('価格は \\$100 で $a < b$ です');
    expect(protectedEsc.tokens).toHaveLength(1);
    expect(protectedEsc.tokens[0]!.expression).toBe('a < b');

    // Safe href gets rel="noopener noreferrer", unsafe href is stripped
    expect(sanitizeHtml('<a href="https://example.com">link</a>')).toBe(
      '<a href="https://example.com" rel="noopener noreferrer">link</a>',
    );
    expect(sanitizeHtml('<a href="javascript:void(0)">bad</a>')).toBe('<a>bad</a>');

    // SVG sanitizer removes scripts/handlers/foreignObject while keeping valid geometry
    const dirtySvg =
      '<svg viewBox="0 0 100 100" onload="alert(1)"><script>evil()</script><foreignObject><div>x</div></foreignObject><circle cx="50" cy="50" r="20" fill="#1D4ED8" onclick="hack()"/></svg>';
    const cleanSvg = sanitizeSvg(dirtySvg);
    expect(cleanSvg).toContain('<svg viewBox="0 0 100 100">');
    expect(cleanSvg).toContain('<circle cx="50" cy="50" r="20" fill="#1D4ED8" />');
    expect(cleanSvg.toLowerCase()).not.toContain('script');
    expect(cleanSvg.toLowerCase()).not.toContain('onload');
    expect(cleanSvg.toLowerCase()).not.toContain('onclick');
    expect(cleanSvg.toLowerCase()).not.toContain('foreignobject');
  });
});

// ============================================================================
// 5. Redesign Step A: Page Ref, Dynamic CAT Courses, Ghost Card Filter & Absolute Difficulty
// ============================================================================

describe('Step A: pageRef, buildAssessmentCourses, formatQuizHeaderTitle, ghost card filtering & absolute difficulty', () => {
  it('normalizes and formats all page reference variants without double "p.p." prefixes', () => {
    const cases: Array<{
      raw: string | number | null | undefined;
      normalized: string;
      formatted: string | null;
      needsFix: boolean;
    }> = [
      { raw: 'p.1-6', normalized: '1-6', formatted: 'p.1-6', needsFix: true },
      { raw: 'pp. 1-6', normalized: '1-6', formatted: 'p.1-6', needsFix: true },
      { raw: 'P.12', normalized: '12', formatted: 'p.12', needsFix: true },
      { raw: 'p.p.12-20', normalized: '12-20', formatted: 'p.12-20', needsFix: true },
      { raw: 'p. p. 12-20', normalized: '12-20', formatted: 'p.12-20', needsFix: true },
      { raw: 'p.12-p.20', normalized: '12-20', formatted: 'p.12-20', needsFix: true },
      { raw: 'P.1〜P.6', normalized: '1-6', formatted: 'p.1-6', needsFix: true },
      { raw: '１２〜２０ページ', normalized: '12-20', formatted: 'p.12-20', needsFix: true },
      { raw: '12頁', normalized: '12', formatted: 'p.12', needsFix: true },
      { raw: '12-20', normalized: '12-20', formatted: 'p.12-20', needsFix: false },
      { raw: '付録A', normalized: '付録A', formatted: '付録A', needsFix: false },
      { raw: 'iii-v', normalized: 'iii-v', formatted: 'p.iii-v', needsFix: false },
      { raw: 15, normalized: '15', formatted: 'p.15', needsFix: false },
      { raw: '', normalized: '', formatted: null, needsFix: false },
      { raw: '   ', normalized: '', formatted: null, needsFix: false },
      { raw: null, normalized: '', formatted: null, needsFix: false },
      { raw: undefined, normalized: '', formatted: null, needsFix: false },
    ];

    for (const c of cases) {
      expect(normalizePageRefValue(c.raw)).toBe(c.normalized);
      const formatted = formatPageReference(c.raw);
      expect(formatted).toBe(c.formatted);
      if (formatted) {
        expect(formatted).not.toMatch(/p\.\s*p/i);
      }
      expect(needsPageRefNormalization(c.raw)).toBe(c.needsFix);
    }
  });

  it('builds dynamically optimized assessment courses across all question count boundaries', () => {
    const boundaries = [0, 1, 5, 9, 10, 11, 12, 19, 20, 25, 29, 30, 50];

    for (const n of boundaries) {
      const plan = buildAssessmentCourses(n);
      expect(plan.totalQuestions).toBe(n);

      // No label may ever contain "最大"
      for (const course of plan.courses) {
        expect(course.label).not.toContain('最大');
        expect(course.count).toBeGreaterThanOrEqual(1);
        expect(course.count).toBeLessThanOrEqual(n);
        expect(course.count).toBeLessThanOrEqual(30);
      }

      // No duplicate course counts
      const uniqueCounts = new Set(plan.courses.map((c) => c.count));
      expect(uniqueCounts.size).toBe(plan.courses.length);

      if (n === 0) {
        expect(plan.canStart).toBe(false);
        expect(plan.showSelector).toBe(false);
        expect(plan.courses).toHaveLength(0);
        expect(plan.defaultCount).toBe(0);
        expect(resolveAssessmentCount(0, 10)).toBe(0);
      } else {
        expect(plan.canStart).toBe(true);
        expect(plan.courses.some((c) => c.count === plan.defaultCount)).toBe(true);
        expect(resolveAssessmentCount(n, 999)).toBe(plan.defaultCount);
      }
    }

    // Spot-check key boundary shapes
    expect(buildAssessmentCourses(5).showSelector).toBe(false);
    expect(buildAssessmentCourses(5).isSmallPool).toBe(true);
    expect(buildAssessmentCourses(5).courses.map((c) => c.label)).toEqual(['全5問']);

    expect(buildAssessmentCourses(10).showSelector).toBe(false);
    expect(buildAssessmentCourses(10).isSmallPool).toBe(false);
    expect(buildAssessmentCourses(10).courses.map((c) => c.label)).toEqual(['全10問']);

    expect(buildAssessmentCourses(12).showSelector).toBe(true);
    expect(buildAssessmentCourses(12).courses.map((c) => c.label)).toEqual(['10問', '全12問']);

    expect(buildAssessmentCourses(20).courses.map((c) => c.label)).toEqual(['10問', '全20問']);
    expect(buildAssessmentCourses(25).courses.map((c) => c.label)).toEqual(['10問', '20問', '全25問']);
    expect(buildAssessmentCourses(30).courses.map((c) => c.label)).toEqual(['10問', '20問', '30問']);
    expect(buildAssessmentCourses(50).courses.map((c) => c.label)).toEqual(['10問', '20問', '30問']);
    expect(resolveAssessmentCount(25, 25)).toBe(25);
    expect(resolveAssessmentCount(12, 20)).toBe(10);
  });

  it('prevents bookShortTitle duplication in formatQuizHeaderTitle', () => {
    expect(formatQuizHeaderTitle('反応速度論', '実力判定（10問）')).toBe(
      '反応速度論 · 実力判定（10問）',
    );
    expect(formatQuizHeaderTitle('反応速度論', '反応速度論 実力判定（10問）')).toBe(
      '反応速度論 実力判定（10問）',
    );
    expect(formatQuizHeaderTitle('反応速度論', '単問復習 · 反応速度論')).toBe(
      '単問復習 · 反応速度論',
    );
    expect(formatQuizHeaderTitle('反応速度論', '弱点集中：反応速度論 弱点')).toBe(
      '弱点集中：反応速度論 弱点',
    );
    expect(formatQuizHeaderTitle('反応速度論', '反応速度論')).toBe('反応速度論');
    expect(formatQuizHeaderTitle('', '今日の復習')).toBe('今日の復習');
    expect(formatQuizHeaderTitle('反応速度論', '')).toBe('反応速度論');
  });

  it('strips redundant mode prefixes in formatCleanQuizSubtitle so QuizScreen header never truncates', () => {
    expect(formatCleanQuizSubtitle('弱点集中演習', '弱点集中: Si/Al比と物性')).toBe(
      'Si/Al比と物性',
    );
    expect(formatCleanQuizSubtitle('弱点集中演習', '弱点集中：活性化エネルギー')).toBe(
      '活性化エネルギー',
    );
    expect(
      formatCleanQuizSubtitle('弱点集中演習', '弱点集中', '化学反応速度論と平衡の基礎'),
    ).toBe('化学反応速度論と平衡の基礎');
    expect(
      formatCleanQuizSubtitle('実力判定テスト', '実力判定（10問）', '化学反応速度論と平衡の基礎'),
    ).toBe('実力判定（10問）');
    expect(formatCleanQuizSubtitle('単元演習', '反応速度式と活性化エネルギー')).toBe(
      '反応速度式と活性化エネルギー',
    );
  });

  it('filters out ghost review cards belonging to soft-deleted books or units', () => {
    const now = Date.UTC(2026, 11, 27, 9, 0, 0);
    const baseUnit = migrateUnitV2ToV3(buildSampleV2Unit());

    const activeUnitData = structuredClone(baseUnit);
    activeUnitData.book.book_id = 'book_active';
    activeUnitData.unit.unit_id = 'u_active';
    activeUnitData.questions = [
      { ...activeUnitData.questions[0]!, question_id: 'q_active_1' },
    ];

    const deletedBookUnitData = structuredClone(baseUnit);
    deletedBookUnitData.book.book_id = 'book_deleted';
    deletedBookUnitData.unit.unit_id = 'u_deleted_book';
    deletedBookUnitData.questions = [
      { ...deletedBookUnitData.questions[0]!, question_id: 'q_ghost_book' },
    ];

    const deletedUnitData = structuredClone(baseUnit);
    deletedUnitData.book.book_id = 'book_active';
    deletedUnitData.unit.unit_id = 'u_deleted';
    deletedUnitData.questions = [
      { ...deletedUnitData.questions[0]!, question_id: 'q_ghost_unit' },
    ];

    const books = [
      { bookId: 'book_active', deletedAt: null },
      { bookId: 'book_deleted', deletedAt: now - 1000 }, // soft-deleted!
    ];
    const units = [
      { bookId: 'book_active', deletedAt: null, data: activeUnitData },
      { bookId: 'book_deleted', deletedAt: null, data: deletedBookUnitData },
      { bookId: 'book_active', deletedAt: now - 500, data: deletedUnitData }, // soft-deleted!
    ];

    const activeQIds = collectActiveQuestionIds(books, units);
    expect(Array.from(activeQIds)).toEqual(['q_active_1']);

    const makeDueCard = (qid: string, bookId: string, unitId: string): ReviewCard => ({
      questionId: qid,
      bookId,
      unitId,
      state: FSRS_STATE.Review,
      stability: 5,
      difficulty: 5,
      elapsedDays: 6,
      scheduledDays: 5,
      reps: 2,
      lapses: 0,
      due: now - MS_PER_DAY,
      lastReviewedAt: now - 6 * MS_PER_DAY,
      totalAttempts: 2,
      totalCorrect: 2,
    });

    const allCards = [
      makeDueCard('q_active_1', 'book_active', 'u_active'),
      makeDueCard('q_ghost_book', 'book_deleted', 'u_deleted_book'),
      makeDueCard('q_ghost_unit', 'book_active', 'u_deleted'),
    ];

    const activeCards = filterActiveReviewCards(allCards, activeQIds);
    expect(activeCards.map((c) => c.questionId)).toEqual(['q_active_1']);

    // When all books are soft-deleted, review queue becomes strictly 0
    const allDeletedQIds = collectActiveQuestionIds(
      books.map((b) => ({ ...b, deletedAt: now })),
      units,
    );
    const filteredAfterDeleteAll = filterActiveReviewCards(allCards, allDeletedQIds);
    expect(buildReviewQueue(filteredAfterDeleteAll, now, { limit: 10 })).toHaveLength(0);
  });

  it('permits skewed absolute difficulty distributions (intro Lv.15..55 & advanced Lv.45..95) at 100/100 PASS', () => {
    const base = migrateUnitV2ToV3(buildSampleV2Unit());

    const makeSkewedUnit = (unitId: string, difficulties: number[]): UnitV3 => {
      const questions: QuestionV3[] = difficulties.map((diff, idx) => ({
        question_id: `${unitId}-q${String(idx + 1).padStart(2, '0')}`,
        difficulty: diff,
        difficulty_band: computeDifficultyBand(diff),
        discrimination: 1.05,
        type: 'true_false',
        concept_tag: idx % 2 === 0 ? '基本骨格' : '細孔構造',
        prompt_html: `設問${idx + 1}の記述の正誤を判定せよ。`,
        stimulus: null,
        payload: {
          statement_html: `結晶構造に関する命題${idx + 1}は成り立つ。`,
          correction_html: idx % 2 === 0 ? '' : `命題${idx + 1}の正しい条件に訂正した内容。`,
        },
        answer: idx % 2 === 0,
        explanation: {
          core: `構造化学の原理に基づき命題${idx + 1}が成立する理由を明確に示せる。`,
          distractor_analysis: '類似概念との取り違えによる誤判断に注意する必要がある。',
          takeaway: '定義と適用条件を対応させて判断する。',
        },
        source_page: String(10 + idx),
      }));

      const u: UnitV3 = {
        ...structuredClone(base),
        unit: {
          ...base.unit,
          unit_id: unitId,
          page_range: '10-20',
        },
        questions,
        source_metrics: computeSourceMetrics(base.lecture_cards, questions, {
          source_pages: 10,
          estimated_char_count: 3500,
          key_concepts: ['基本骨格', '細孔構造'],
        }),
      };
      return u;
    };

    // Intro chapter: Lv.15..55 only (advanced === 0)
    const introUnit = makeSkewedUnit('intro-u01', [15, 22, 28, 35, 38, 42, 48, 55]);
    expect(introUnit.source_metrics.difficulty_summary.bands.advanced).toBe(0);
    const introReport = lintUnit(introUnit);
    expect(introReport.errorCount).toBe(0);
    expect(introReport.warningCount).toBe(0);
    expect(introReport.score).toBe(100);

    // Advanced chapter: Lv.45..95 only (basic === 0)
    const advUnit = makeSkewedUnit('adv-u05', [45, 55, 65, 72, 78, 84, 90, 95]);
    expect(advUnit.source_metrics.difficulty_summary.bands.basic).toBe(0);
    const advReport = lintUnit(advUnit);
    expect(advReport.errorCount).toBe(0);
    expect(advReport.warningCount).toBe(0);
    expect(advReport.score).toBe(100);

    // Sub-minute duration formatter quick check
    expect(formatStudyDuration(25_000)).toBe('25秒');
    expect(formatStudyDuration(25_000)).not.toBe('0分');
  });
});

// ============================================================================
// 6. Review Theme Multi-Select, Weakness Sorting & Book-Switch Reconciliation
// ============================================================================

describe('Review Theme Filter & Weakness Sorting (v3.4)', () => {
  it('sorts themes strictly by lowest retention -> lowest accuracy tie-break -> unattempted last', () => {
    const summaries = buildReviewThemeSummaries([
      // Theme A: unattempted (2 questions) -> must be placed after all attempted themes
      { conceptTag: '未演習テーマA', hasHistory: false, retrievability: 0, totalAttempts: 0, totalCorrect: 0 },
      { conceptTag: '未演習テーマA', hasHistory: false, retrievability: 0, totalAttempts: 0, totalCorrect: 0 },
      // Theme B: high retention (90%)
      { conceptTag: '定着テーマB', hasHistory: true, retrievability: 0.9, totalAttempts: 4, totalCorrect: 4 },
      // Theme C: retention 50%, accuracy 80%
      { conceptTag: '同率テーマC', hasHistory: true, retrievability: 0.5, totalAttempts: 5, totalCorrect: 4 },
      // Theme D: retention 50%, accuracy 40% -> must rank BEFORE Theme C!
      { conceptTag: '同率テーマD', hasHistory: true, retrievability: 0.5, totalAttempts: 5, totalCorrect: 2 },
      // Theme E: retention 0%, accuracy 0% -> weakest, must be first!
      { conceptTag: '最弱テーマE', hasHistory: true, retrievability: 0, totalAttempts: 2, totalCorrect: 0 },
      // Theme F: unattempted (1 question) -> after Theme A (2 questions)
      { conceptTag: '未演習テーマF', hasHistory: false, retrievability: 0, totalAttempts: 0, totalCorrect: 0 },
    ]);

    expect(summaries.map((s) => s.tag)).toEqual([
      '最弱テーマE',
      '同率テーマD',
      '同率テーマC',
      '定着テーマB',
      '未演習テーマA',
      '未演習テーマF',
    ]);
    expect(summaries[0]).toMatchObject({
      tag: '最弱テーマE',
      totalQuestions: 1,
      avgRetentionPct: 0,
      accuracyPct: 0,
    });
    expect(summaries[4]).toMatchObject({
      tag: '未演習テーマA',
      totalQuestions: 2,
      avgRetentionPct: null,
      accuracyPct: null,
    });
  });

  it('filters multi-theme selections using OR union semantics and empty = all', () => {
    expect(matchesSelectedThemes('反応速度式', [])).toBe(true);
    expect(matchesSelectedThemes('反応速度式', ['反応速度式', '平衡定数'])).toBe(true);
    expect(matchesSelectedThemes('平衡定数', ['反応速度式', '平衡定数'])).toBe(true);
    expect(matchesSelectedThemes('触媒作用', ['反応速度式', '平衡定数'])).toBe(false);
  });

  it('reconciles selected themes cleanly when switching books', () => {
    const bookBThemes = [{ tag: '平衡定数' }, { tag: '酸塩基平衡' }];
    // Drops non-existent '反応速度式' while preserving valid '平衡定数'
    expect(
      reconcileSelectedThemes(['反応速度式', '平衡定数', '平衡定数'], bookBThemes),
    ).toEqual(['平衡定数']);

    // Resets to empty ([], meaning all themes) when none exist in the new book
    expect(reconcileSelectedThemes(['反応速度式', '触媒作用'], bookBThemes)).toEqual([]);
  });

  it('formats closed trigger summary, compact quiz titles, and >= 9 search bar boundary', () => {
    expect(formatSelectedThemesSummary([], 12)).toBe('すべてのテーマ (12)');
    expect(formatSelectedThemesSummary(['反応速度式'], 12)).toBe('反応速度式');
    expect(formatSelectedThemesSummary(['反応速度式', '平衡定数', '触媒作用'], 12)).toBe(
      '3テーマ選択中',
    );

    expect(formatReviewThemesQuizTitle([], '今日の復習', 5)).toBe('今日の復習（5問）');
    expect(formatReviewThemesQuizTitle(['反応速度式'], '今日の復習', 3)).toBe('反応速度式（3問）');
    expect(
      formatReviewThemesQuizTitle(['反応速度式', '平衡定数', '触媒作用'], '今日の復習', 8),
    ).toBe('テーマ復習 (3テーマ)');

    expect(shouldShowThemeSearch(0)).toBe(false);
    expect(shouldShowThemeSearch(8)).toBe(false);
    expect(shouldShowThemeSearch(9)).toBe(true);
    expect(shouldShowThemeSearch(40)).toBe(true);
  });
});

// ============================================================================
// 7. Enhanced Bad-Question Linter Rules (6-Format Policy & Test-Wiseness Gates)
// ============================================================================

describe('Enhanced Bad-Question Linter Rules (9 Anti-Test-Wiseness & 6-Format Gates)', () => {
  function buildClean6FormatUnit(): UnitV3 {
    const u = migrateUnitV2ToV3(buildSampleV2Unit());
    u.unit.page_range = '10-16';
    u.questions.forEach((q, idx) => {
      q.source_page = String(11 + idx);
    });
    // Ensure true_false has balanced pair if needed
    u.source_metrics = computeSourceMetrics(u.lecture_cards, u.questions, u.source_metrics);
    return u;
  }

  it('passes cleanly (0 warnings, 100/100) on valid 6-format unit with legitimate chemical negations and 2x2 symmetric matrix', () => {
    const unit = buildClean6FormatUnit();
    // Replace q-sc with a clean 2x2 symmetric matrix & legitimate chemical property ("電荷を持たない" / "Alを含まない")
    unit.questions[0] = {
      question_id: 'q-clean-2x2',
      difficulty: 48,
      difficulty_band: 'standard',
      discrimination: 1.15,
      type: 'single_choice',
      concept_tag: 'TO4四面体骨格',
      prompt_html: 'AlPO と SAPO の骨格電荷および主構成元素の組み合わせとして適切なものを選べ。',
      stimulus: null,
      payload: {
        choices: [
          { id: 'A', text_html: 'AlPO は電荷を持たない、SAPO は負電荷を持つ' },
          { id: 'B', text_html: 'AlPO は電荷を持たない、SAPO は正電荷を持つ' },
          { id: 'C', text_html: 'AlPO は負電荷を持つ、SAPO は負電荷を持つ' },
          { id: 'D', text_html: 'AlPO は負電荷を持つ、SAPO は正電荷を持つ' },
        ],
      },
      answer: 'A',
      explanation: {
        core: 'AlPO は Al(+3) と P(+5) の交互配列で中性であり、P の一部を Si(+4) で置換した SAPO は負電荷を持つ。',
        distractor_analysis: 'B〜D は AlPO または SAPO の骨格電荷を取り違えている。',
        takeaway: '置換前後の酸化数差から骨格電荷を判断する。',
      },
      source_page: '11',
    };
    // Add a second true_false with answer=false using concrete substitution (no meta-negation) and chemical property "Alを含まない"
    unit.questions.push({
      question_id: 'q-tf-clean-false',
      difficulty: 34,
      difficulty_band: 'basic',
      discrimination: 1.05,
      type: 'true_false',
      concept_tag: '細孔分類',
      prompt_html: '次の記述の正誤を判定せよ。',
      stimulus: null,
      payload: {
        statement_html:
          '骨格にAlを含まない純シリカライトは、Al(+3) 置換サイトを多く含む低シリカゼオライトより高いイオン交換容量を示す。',
        correction_html:
          'Alを含まない純シリカライトは電気的に中性であり、イオン交換容量は低シリカゼオライトの方が高い。',
      },
      answer: false,
      explanation: {
        core: '純シリカライトは骨格電荷が中性であるため、イオン交換容量は Al 置換量の多い低シリカゼオライトより小さい。',
        distractor_analysis: 'Al 含有量とイオン交換容量の大小関係を逆に取り違えやすい。',
        takeaway: 'イオン交換容量は骨格中の Al 置換量（負電荷密度）に比例する。',
      },
      source_page: '13',
    });
    unit.source_metrics = computeSourceMetrics(unit.lecture_cards, unit.questions, unit.source_metrics);

    const report = lintUnit(unit);
    expect(report.issues).toEqual([]);
    expect(report.errorCount).toBe(0);
    expect(report.warningCount).toBe(0);
    expect(report.score).toBe(100);
  });

  it('1) detects disallowed_short_recall as warning while remaining schema-valid for legacy compatibility', () => {
    const unit = buildClean6FormatUnit();
    unit.questions.push({
      question_id: 'q-legacy-sr',
      difficulty: 60,
      difficulty_band: 'standard',
      discrimination: 1.1,
      type: 'short_recall',
      concept_tag: 'TO4四面体骨格',
      prompt_html: '骨格負電荷が生じる理由を述べよ。',
      stimulus: null,
      payload: {
        model_answer_html: 'Si(+4)の一部がAl(+3)に置換されるため負電荷が生じる。',
        key_terms: ['同形置換', '負電荷'],
      },
      answer: 'Si(+4)のAl(+3)置換による負電荷発生',
      explanation: {
        core: '4価のSiを3価のAlで置換すると電荷不足により-1の負電荷が生じる。',
        distractor_analysis: '',
        takeaway: '置換前後の酸化数差で電荷を算出する。',
      },
      source_page: '17',
    });
    unit.source_metrics = computeSourceMetrics(unit.lecture_cards, unit.questions, unit.source_metrics);

    // Must still parse cleanly for backward compatibility
    expect(() => UnitV3Schema.parse(unit)).not.toThrow();

    const report = lintUnit(unit);
    expect(report.errorCount).toBe(0);
    expect(report.issues.some((i) => i.ruleId === 'disallowed_short_recall')).toBe(true);
    expect(report.score).toBeLessThan(100);
  });

  it('2) detects meta_negation_distractor in choice distractors & true_false statements without false-positiving on chemical properties', () => {
    const unit = buildClean6FormatUnit();
    // Bad single_choice with meta-negation distractor ("報告されていない", "難しい")
    unit.questions[0] = {
      question_id: 'q-meta-sc',
      difficulty: 42,
      difficulty_band: 'standard',
      discrimination: 1.1,
      type: 'single_choice',
      concept_tag: 'TO4四面体骨格',
      prompt_html: 'ゼオライト結晶化の経路について適切な記述を選べ。',
      stimulus: null,
      payload: {
        choices: [
          { id: 'A', text_html: '非晶質前駆体の内部および表面から結晶核が生じる経路が確認されている。' },
          { id: 'B', text_html: '液相を介した前駆体表面からの核生成は報告されていない。' },
          { id: 'C', text_html: '新規骨格を非水熱条件で設計することは極めて難しい。' },
          { id: 'D', text_html: '低温の溶液中で前駆体粒子が緩やかに凝集して成長する。' },
        ],
      },
      answer: 'A',
      explanation: {
        core: '二段階核生成では前駆体の内部および表面からの核生成が観察されている。',
        distractor_analysis: 'B・C・D は実測知見と異なる。',
        takeaway: '内部核生成と表面核生成の両経路を押さえる。',
      },
      source_page: '11',
    };
    // Bad true_false with meta-negation / absolute tell ("必須であり", "知られていない")
    unit.questions[2] = {
      question_id: 'q-meta-tf',
      difficulty: 28,
      difficulty_band: 'basic',
      discrimination: 1.0,
      type: 'true_false',
      concept_tag: '細孔分類',
      prompt_html: '次の記述の正誤を判定せよ。',
      stimulus: null,
      payload: {
        statement_html: '結晶化にはヒドロゲル経由が必須であり、均一液相からの直接析出は知られていない。',
        correction_html: '条件によっては均一液相から直接析出する場合もある。',
      },
      answer: false,
      explanation: {
        core: '条件によっては均一な液相から直接析出する場合もある。',
        distractor_analysis: '必須と断定する点が誤り。',
        takeaway: '主経路と例外経路を整理する。',
      },
      source_page: '13',
    };
    unit.source_metrics = computeSourceMetrics(unit.lecture_cards, unit.questions, unit.source_metrics);

    const report = lintUnit(unit);
    const metaIssues = report.issues.filter((i) => i.ruleId === 'meta_negation_distractor');
    expect(metaIssues.map((i) => i.questionId)).toEqual(['q-meta-sc', 'q-meta-tf']);
  });

  it('3) detects negation_asymmetry when affirmative answer contrasts with negated distractors', () => {
    const unit = buildClean6FormatUnit();
    unit.questions[0] = {
      question_id: 'q-neg-asym',
      difficulty: 45,
      difficulty_band: 'standard',
      discrimination: 1.1,
      type: 'single_choice',
      concept_tag: 'TO4四面体骨格',
      prompt_html: '二段階核生成の進行機構として適切なものを選べ。',
      stimulus: null,
      payload: {
        choices: [
          { id: 'A', text_html: '非晶質前駆体を経由して内部から結晶核が形成される。' },
          { id: 'B', text_html: '非晶質前駆体を経由せず単一障壁を直接越えて結晶化する。' },
          { id: 'C', text_html: 'ケイ酸塩オリゴマーは核生成過程には一切関与しない。' },
          { id: 'D', text_html: '高温高圧条件下では前駆体凝集そのものが起こらない。' },
        ],
      },
      answer: 'A',
      explanation: {
        core: '二段階核生成は非晶質前駆体を経由する。',
        distractor_analysis: 'B〜D はいずれも二段階機構に反する。',
        takeaway: '中間前駆体の存在が鍵。',
      },
      source_page: '11',
    };
    unit.source_metrics = computeSourceMetrics(unit.lecture_cards, unit.questions, unit.source_metrics);

    const report = lintUnit(unit);
    expect(
      report.issues.some((i) => i.ruleId === 'negation_asymmetry' && i.questionId === 'q-neg-asym'),
    ).toBe(true);
  });

  it('4) detects hedge_asymmetry when correct choices hedge while distractors assert strongly', () => {
    const unit = buildClean6FormatUnit();
    unit.questions[1] = {
      question_id: 'q-hedge-asym',
      difficulty: 46,
      difficulty_band: 'standard',
      discrimination: 1.15,
      type: 'multi_select',
      concept_tag: '細孔分類',
      prompt_html: '高シリカゼオライトの性質として正しいものを2つ選べ。',
      stimulus: null,
      payload: {
        select_count: 2,
        choices: [
          { id: 'A', text_html: '高シリカ組成では一般に耐熱性および耐水熱性が高くなる。' },
          { id: 'B', text_html: '疎水性が高まるため有機反応の触媒として用いられることが多い。' },
          { id: 'C', text_html: 'Si/Al比が高いほど酸量と疎水性を同時に最大化できる。' },
          { id: 'D', text_html: 'すべての合成条件で常に同一の細孔径が固定的に生成する。' },
        ],
      },
      answer: ['A', 'B'],
      explanation: {
        core: '高シリカ化すると耐熱性・耐水熱性・疎水性が高まる。',
        distractor_analysis: 'C はトレードオフに反し、D は条件依存性に反する。',
        takeaway: '酸量と疎水性はトレードオフ関係にある。',
      },
      source_page: '12',
    };
    unit.source_metrics = computeSourceMetrics(unit.lecture_cards, unit.questions, unit.source_metrics);

    const report = lintUnit(unit);
    expect(
      report.issues.some((i) => i.ruleId === 'hedge_asymmetry' && i.questionId === 'q-hedge-asym'),
    ).toBe(true);
  });

  it('5) detects choice_convergence_bias on both slot-based and sentence-based 3-vs-1 majority voting hacks', () => {
    const unit = buildClean6FormatUnit();
    // Sentence-based 3-vs-1 convergence (A holds all three 3/4 majorities: ミセル, 規則配列, 非晶質)
    unit.questions[0] = {
      question_id: 'q-conv-sent',
      difficulty: 42,
      difficulty_band: 'standard',
      discrimination: 1.1,
      type: 'single_choice',
      concept_tag: '細孔分類',
      prompt_html: 'メソポーラスシリカの構造特徴として適切なものを選べ。',
      stimulus: null,
      payload: {
        choices: [
          { id: 'A', text_html: '界面活性剤のミセルを鋳型に規則配列メソ孔を形成し、壁は非晶質シリカからなる。' },
          { id: 'B', text_html: '界面活性剤のミセルを鋳型に規則配列メソ孔を形成し、壁は結晶性シリカからなる。' },
          { id: 'C', text_html: '界面活性剤の単分子を鋳型に規則配列メソ孔を形成し、壁は非晶質シリカからなる。' },
          { id: 'D', text_html: '界面活性剤のミセルを鋳型に不規則メソ孔を形成し、壁は非晶質シリカからなる。' },
        ],
      },
      answer: 'A',
      explanation: {
        core: 'ミセル鋳型・規則配列メソ孔・非晶質シリカ壁の3点が特徴である。',
        distractor_analysis: 'B・C・D はそれぞれ1軸ずつ誤り。',
        takeaway: '細孔の規則性と壁の非晶質性を区別する。',
      },
      source_page: '11',
    };
    // Slot-based 3-vs-1 convergence
    unit.questions.push({
      question_id: 'q-conv-slot',
      difficulty: 44,
      difficulty_band: 'standard',
      discrimination: 1.1,
      type: 'single_choice',
      concept_tag: '細孔分類',
      prompt_html: '合成条件の正しい組み合わせを選べ。',
      stimulus: null,
      payload: {
        choices: [
          { id: 'A', text_html: '(1) 高温、(2) 高圧、(3) 鉱化剤あり' },
          { id: 'B', text_html: '(1) 低温、(2) 高圧、(3) 鉱化剤あり' },
          { id: 'C', text_html: '(1) 高温、(2) 常圧、(3) 鉱化剤あり' },
          { id: 'D', text_html: '(1) 高温、(2) 高圧、(3) 鉱化剤なし' },
        ],
      },
      answer: 'A',
      explanation: {
        core: '水熱合成では高温・高圧・鉱化剤の3条件を用いる。',
        distractor_analysis: 'B〜D は1条件ずつ欠けている。',
        takeaway: '水熱合成の基本条件を押さえる。',
      },
      source_page: '12',
    });
    unit.source_metrics = computeSourceMetrics(unit.lecture_cards, unit.questions, unit.source_metrics);

    const report = lintUnit(unit);
    const convIds = report.issues
      .filter((i) => i.ruleId === 'choice_convergence_bias')
      .map((i) => i.questionId);
    expect(convIds).toEqual(['q-conv-sent', 'q-conv-slot']);
  });

  it('6) detects correct_choice_length_bias at 1.45x + 20-char diff threshold without flagging balanced choices', () => {
    const unit = buildClean6FormatUnit();
    // Distractor avg = 30 chars; correct = 54 chars (ratio 1.80 >= 1.45, diff 24 >= 20)
    unit.questions[0] = {
      question_id: 'q-len-145',
      difficulty: 40,
      difficulty_band: 'standard',
      discrimination: 1.1,
      type: 'single_choice',
      concept_tag: 'TO4四面体骨格',
      prompt_html: 'OSDA を用いると高シリカゼオライトが得られる理由を選べ。',
      stimulus: null,
      payload: {
        choices: [
          {
            id: 'A',
            text_html:
              '有機カチオンは嵩高く電荷密度が低いため、細孔内に収容できる正電荷量が抑えられ骨格のAl置換量が少なくなるから。',
          },
          { id: 'B', text_html: '焼成時の発熱によって骨格中のAl原子がすべて気化して抜けるから。' },
          { id: 'C', text_html: 'アルミナ源が原料溶液中で不溶性の塩を作って沈殿し分離されるから。' },
          { id: 'D', text_html: '細孔内の水分子がシリカ種だけを優先的に溶解して再析出させるから。' },
        ],
      },
      answer: 'A',
      explanation: {
        core: 'OSDA は嵩高く低電荷密度であるため、補償する骨格負電荷（Al量）が少なくなる。',
        distractor_analysis: 'B〜D は反応機構の取り違えである。',
        takeaway: '対カチオンの嵩高さと電荷密度が Si/Al 比を制約する。',
      },
      source_page: '11',
    };
    unit.source_metrics = computeSourceMetrics(unit.lecture_cards, unit.questions, unit.source_metrics);

    const report = lintUnit(unit);
    expect(
      report.issues.some(
        (i) => i.ruleId === 'correct_choice_length_bias' && i.questionId === 'q-len-145',
      ),
    ).toBe(true);
  });

  it('7) detects true_false_polarity_bias when 2+ true_false questions are all true or all false', () => {
    const unitAllFalse = buildClean6FormatUnit();
    unitAllFalse.questions[2] = {
      ...unitAllFalse.questions[2]!,
      question_id: 'q-tf-1',
      type: 'true_false',
      payload: {
        statement_html: '10員環骨格の代表例である MFI は直径 0.74 nm の大細孔を持つ。',
        correction_html: 'MFI は 0.53-0.56 nm の中細孔であり、0.74 nm の大細孔は 12員環の FAU である。',
      },
      answer: false,
    };
    unitAllFalse.questions.push({
      ...unitAllFalse.questions[2]!,
      question_id: 'q-tf-2',
      payload: {
        statement_html: 'LTA は 12員環開口部を持つ大細孔ゼオライトに分類される。',
        correction_html: 'LTA は 8員環開口部を持つ小細孔ゼオライトである。',
      },
      answer: false,
    });
    unitAllFalse.source_metrics = computeSourceMetrics(
      unitAllFalse.lecture_cards,
      unitAllFalse.questions,
      unitAllFalse.source_metrics,
    );

    expect(
      lintUnit(unitAllFalse).issues.some((i) => i.ruleId === 'true_false_polarity_bias'),
    ).toBe(true);
  });

  it('8) detects ordering_linguistic_cue when items expose order via connective/temporal words', () => {
    const unit = buildClean6FormatUnit();
    unit.questions[4] = {
      question_id: 'q-ord-cue',
      difficulty: 45,
      difficulty_band: 'standard',
      discrimination: 1.15,
      type: 'ordering',
      concept_tag: 'TO4四面体骨格',
      prompt_html: '二段階核生成の過程を早い順に並べよ。',
      stimulus: null,
      payload: {
        instruction: '反応の初期から後期へ並べよ',
        items: [
          { id: '1', text_html: 'まず塩基性溶液中にオリゴマー種が存在する' },
          { id: '2', text_html: 'その後、非晶質ヒドロゲル前駆体が凝集する' },
          { id: '3', text_html: '最終的に10員環ユニットが形成され結晶成長へ至る' },
        ],
      },
      answer: ['1', '2', '3'],
      explanation: {
        core: 'オリゴマー→非晶質前駆体→大員環・結晶成長の順に進行する。',
        distractor_analysis: '段階の前後関係を取り違えないこと。',
        takeaway: '各段階を独立した観測現象として整理する。',
      },
      source_page: '15',
    };
    unit.source_metrics = computeSourceMetrics(unit.lecture_cards, unit.questions, unit.source_metrics);

    const report = lintUnit(unit);
    expect(
      report.issues.some((i) => i.ruleId === 'ordering_linguistic_cue' && i.questionId === 'q-ord-cue'),
    ).toBe(true);
  });

  it('9) detects card_verbatim_overlap on standard+ questions (>=40) while allowing basic definitions (<40)', () => {
    const unit = buildClean6FormatUnit();
    unit.lecture_cards[0]!.body_html =
      '<p>高シリカ組成になるほど疎水性が高まり、炭化水素の変換を含む有機反応の触媒として特に適しているほか、耐熱性および耐水熱性も高くなる。</p>';

    // Standard question (difficulty=45) copying 28+ consecutive chars from card body -> MUST detect
    unit.questions[0] = {
      question_id: 'q-verbatim-std',
      difficulty: 45,
      difficulty_band: 'standard',
      discrimination: 1.1,
      type: 'single_choice',
      concept_tag: 'TO4四面体骨格',
      prompt_html: '高シリカゼオライトの触媒応用に関する適切な記述を選べ。',
      stimulus: null,
      payload: {
        choices: [
          {
            id: 'A',
            text_html: '高シリカ組成になるほど疎水性が高まり、炭化水素の変換を含む有機反応の触媒として特に適している。',
          },
          {
            id: 'B',
            text_html: '低シリカ組成になるほど疎水性が高まり、極性溶媒中のイオン交換反応よりも高温改質に向く。',
          },
          {
            id: 'C',
            text_html: '中シリカ組成でのみ耐熱性が最大化し、高シリカ領域では水熱条件で急速に骨格が崩壊する。',
          },
          {
            id: 'D',
            text_html: '高シリカ組成では親水性が支配的となり、水分子の選択的吸着乾燥剤として最も広く使われる。',
          },
        ],
      },
      answer: 'A',
      explanation: {
        core: '高シリカ化により疎水性・耐熱性が高まるため、炭化水素変換触媒に適する。',
        distractor_analysis: 'B〜D は組成と物性の関係を誤っている。',
        takeaway: '高Si/Al＝高疎水・高耐熱・有機触媒向け。',
      },
      source_page: '11',
    };
    unit.source_metrics = computeSourceMetrics(unit.lecture_cards, unit.questions, unit.source_metrics);

    const stdReport = lintUnit(unit);
    expect(
      stdReport.issues.some(
        (i) => i.ruleId === 'card_verbatim_overlap' && i.questionId === 'q-verbatim-std',
      ),
    ).toBe(true);

    // Same text at basic level (difficulty=30 < 40) -> NOT flagged as card_verbatim_overlap
    unit.questions[0]!.difficulty = 30;
    unit.questions[0]!.difficulty_band = 'basic';
    unit.source_metrics = computeSourceMetrics(unit.lecture_cards, unit.questions, unit.source_metrics);
    const basicReport = lintUnit(unit);
    expect(
      basicReport.issues.some(
        (i) => i.ruleId === 'card_verbatim_overlap' && i.questionId === 'q-verbatim-std',
      ),
    ).toBe(false);
  });
});
