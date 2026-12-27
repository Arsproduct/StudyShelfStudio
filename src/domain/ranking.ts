// Unified 8-Stage Tier System, Non-Decreasing Practice Score (0..1000),
// Transparent 3-Metric Promotion Checklist, and IRT-CAT Assessment Engine.
// Pure TypeScript — zero DOM / React dependencies.

import type { BookScoreRecord, QuestionV3, ReviewCard, TierName } from './schema';
import { FSRS_STATE, getCardRetrievability } from './fsrs';

export interface TierDefinition {
  tier: TierName;
  index: number;
  minScore: number;
  maxScore: number;
  minCoverage: number; // 0..1
  minRetention: number; // 0..1 (FSRS retained ratio among total questions)
  minHighDiffAccuracy: number; // 0..1 (used for Diamond+ clarity, optional for lower tiers)
  labelJa: string;
}

export const TIER_DEFINITIONS: readonly TierDefinition[] = [
  {
    tier: 'Unranked',
    index: 0,
    minScore: 0,
    maxScore: 0,
    minCoverage: 0,
    minRetention: 0,
    minHighDiffAccuracy: 0,
    labelJa: '未判定',
  },
  {
    tier: 'Bronze',
    index: 1,
    minScore: 0,
    maxScore: 249,
    minCoverage: 0,
    minRetention: 0,
    minHighDiffAccuracy: 0,
    labelJa: 'ブロンズ',
  },
  {
    tier: 'Silver',
    index: 2,
    minScore: 250,
    maxScore: 399,
    minCoverage: 0.2,
    minRetention: 0.15,
    minHighDiffAccuracy: 0,
    labelJa: 'シルバー',
  },
  {
    tier: 'Gold',
    index: 3,
    minScore: 400,
    maxScore: 549,
    minCoverage: 0.35,
    minRetention: 0.3,
    minHighDiffAccuracy: 0,
    labelJa: 'ゴールド',
  },
  {
    tier: 'Platinum',
    index: 4,
    minScore: 550,
    maxScore: 699,
    minCoverage: 0.5,
    minRetention: 0.45,
    minHighDiffAccuracy: 0,
    labelJa: 'プラチナ',
  },
  {
    tier: 'Diamond',
    index: 5,
    minScore: 700,
    maxScore: 829,
    minCoverage: 0.65,
    minRetention: 0.6,
    minHighDiffAccuracy: 0.55,
    labelJa: 'ダイヤモンド',
  },
  {
    tier: 'Master',
    index: 6,
    minScore: 830,
    maxScore: 929,
    minCoverage: 0.8,
    minRetention: 0.75,
    minHighDiffAccuracy: 0.7,
    labelJa: 'マスター',
  },
  {
    tier: 'Grandmaster',
    index: 7,
    minScore: 930,
    maxScore: 1000,
    minCoverage: 0.9,
    minRetention: 0.85,
    minHighDiffAccuracy: 0.8,
    labelJa: 'グランドマスター',
  },
] as const;

export const HIGH_DIFFICULTY_THRESHOLD = 71;

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.min(max, Math.max(min, v));
}

export function getTierIndex(tier: TierName): number {
  const found = TIER_DEFINITIONS.find((d) => d.tier === tier);
  return found ? found.index : 0;
}

export function getTierDefinition(tier: TierName): TierDefinition {
  return TIER_DEFINITIONS[getTierIndex(tier)] ?? TIER_DEFINITIONS[0]!;
}

/**
 * Pure score-to-tier mapping (used for initial display & v2 migration).
 */
export function getScoreOnlyTier(score: number, answeredCount: number): TierName {
  if (answeredCount <= 0) return 'Unranked';
  const s = clamp(Math.round(score), 0, 1000);
  for (let i = TIER_DEFINITIONS.length - 1; i >= 1; i -= 1) {
    const def = TIER_DEFINITIONS[i]!;
    if (s >= def.minScore) return def.tier;
  }
  return 'Bronze';
}

export function createInitialBookScore(bookId: string, nowMs: number = Date.now()): BookScoreRecord {
  return {
    bookId,
    score: 0,
    tier: 'Unranked',
    theta: 35,
    rd: 25,
    answeredCount: 0,
    uniqueSolvedIds: [],
    highDiffAttempts: 0,
    highDiffCorrect: 0,
    assessmentCount: 0,
    updatedAt: nowMs,
  };
}

// ============================================================================
// Transparent 3-Metric Promotion Checklist
// ============================================================================

export interface PromotionCriterion {
  key: 'score' | 'coverage' | 'retention_mastery';
  label: string;
  currentValue: number;
  targetValue: number;
  displayCurrent: string;
  displayTarget: string;
  progress: number; // 0..1
  met: boolean;
}

export interface BookRankEvaluation {
  currentTier: TierName;
  nextTier: TierName | null;
  score: number;
  coverageRate: number;
  fsrsRetentionRate: number;
  highDiffAccuracy: number;
  checklist: PromotionCriterion[]; // 1 item for Unranked; 3 transparent metrics for Bronze+
}

export interface BookRankContext {
  totalBookQuestions: number;
  reviewCards?: ReadonlyArray<ReviewCard>;
  nowMs?: number;
  highDiffTotalInBook?: number;
}

export function computeFsrsRetentionRate(
  reviewCards: ReadonlyArray<ReviewCard>,
  totalBookQuestions: number,
  nowMs: number,
): number {
  if (totalBookQuestions <= 0) return 0;
  let retained = 0;
  for (const card of reviewCards) {
    if (card.masteredExcluded) {
      retained += 1;
      continue;
    }
    if (card.state === FSRS_STATE.Review) {
      const r = getCardRetrievability(card, nowMs);
      if (r >= 0.8) {
        retained += 1;
      }
    }
  }
  return clamp(retained / totalBookQuestions, 0, 1);
}

function buildCriteriaForTarget(
  target: TierDefinition,
  score: number,
  coverageRate: number,
  fsrsRetentionRate: number,
  highDiffAccuracy: number,
  hasHighDiffQuestions: boolean,
  hasAttempts: boolean = true,
): PromotionCriterion[] {
  const scoreMet = hasAttempts && score >= target.minScore;
  const coverageMet = hasAttempts && coverageRate >= target.minCoverage;

  // Criterion 3: FSRS定着率 (and for Diamond+, blended/paired with 高難度正答率 when high-diff questions exist)
  const useHighDiff = target.minHighDiffAccuracy > 0 && hasHighDiffQuestions;
  const thirdTarget = useHighDiff
    ? Math.max(target.minRetention, target.minHighDiffAccuracy)
    : target.minRetention;
  const thirdCurrent = useHighDiff
    ? Math.min(fsrsRetentionRate, highDiffAccuracy)
    : fsrsRetentionRate;
  const thirdMet =
    hasAttempts &&
    (useHighDiff
      ? fsrsRetentionRate >= target.minRetention && highDiffAccuracy >= target.minHighDiffAccuracy
      : fsrsRetentionRate >= target.minRetention);

  const pct = (v: number) => `${Math.round(v * 100)}%`;

  const zeroSafeProgress = (current: number, targetVal: number): number => {
    if (!hasAttempts) return 0;
    if (targetVal <= 0) return 1;
    return clamp(current / targetVal, 0, 1);
  };

  return [
    {
      key: 'score',
      label: '実力スコア',
      currentValue: score,
      targetValue: target.minScore,
      displayCurrent: `${score} pt`,
      displayTarget: `${target.minScore} pt`,
      progress: zeroSafeProgress(score, target.minScore),
      met: scoreMet,
    },
    {
      key: 'coverage',
      label: '問題網羅率',
      currentValue: coverageRate,
      targetValue: target.minCoverage,
      displayCurrent: pct(coverageRate),
      displayTarget: pct(target.minCoverage),
      progress: zeroSafeProgress(coverageRate, target.minCoverage),
      met: coverageMet,
    },
    {
      key: 'retention_mastery',
      label: useHighDiff ? '記憶の定着率＆高難度正答率' : '記憶の定着率',
      currentValue: thirdCurrent,
      targetValue: thirdTarget,
      displayCurrent: useHighDiff
        ? `定着 ${pct(fsrsRetentionRate)} / 高難度 ${pct(highDiffAccuracy)}`
        : pct(fsrsRetentionRate),
      displayTarget: useHighDiff
        ? `定着 ${pct(target.minRetention)} / 高難度 ${pct(target.minHighDiffAccuracy)}`
        : pct(target.minRetention),
      progress: !hasAttempts
        ? 0
        : useHighDiff
          ? clamp(
              Math.min(
                target.minRetention > 0 ? fsrsRetentionRate / target.minRetention : 1,
                target.minHighDiffAccuracy > 0 ? highDiffAccuracy / target.minHighDiffAccuracy : 1,
              ),
              0,
              1,
            )
          : zeroSafeProgress(fsrsRetentionRate, target.minRetention),
      met: thirdMet,
    },
  ];
}

/**
 * Evaluates a book's unified tier and builds the promotion checklist
 * toward the next tier (1 item for Unranked, 3 transparent metrics for Bronze+).
 */
export function evaluateBookRank(
  record: BookScoreRecord,
  context: BookRankContext,
): BookRankEvaluation {
  const nowMs = context.nowMs ?? Date.now();
  const totalQ = Math.max(0, context.totalBookQuestions);
  const coverageRate =
    totalQ > 0 ? clamp(record.uniqueSolvedIds.length / totalQ, 0, 1) : 0;
  const fsrsRetentionRate = context.reviewCards
    ? computeFsrsRetentionRate(context.reviewCards, totalQ, nowMs)
    : 0;
  const highDiffAccuracy =
    record.highDiffAttempts > 0
      ? clamp(record.highDiffCorrect / record.highDiffAttempts, 0, 1)
      : 0;
  const hasHighDiff = (context.highDiffTotalInBook ?? 0) > 0 || record.highDiffAttempts > 0;

  if (record.answeredCount <= 0) {
    return {
      currentTier: 'Unranked',
      nextTier: 'Bronze',
      score: record.score,
      coverageRate: 0,
      fsrsRetentionRate: 0,
      highDiffAccuracy: 0,
      checklist: [
        {
          key: 'score',
          label: '最初の1問を解答',
          currentValue: 0,
          targetValue: 1,
          displayCurrent: '0問',
          displayTarget: '1問',
          progress: 0,
          met: false,
        },
      ],
    };
  }

  // Determine highest tier whose criteria are all met (starting from Bronze)
  let achievedIndex = 1;
  for (let i = 2; i < TIER_DEFINITIONS.length; i += 1) {
    const def = TIER_DEFINITIONS[i]!;
    const criteria = buildCriteriaForTarget(
      def,
      record.score,
      coverageRate,
      fsrsRetentionRate,
      highDiffAccuracy,
      hasHighDiff,
    );
    if (criteria.every((c) => c.met)) {
      achievedIndex = i;
    } else {
      break;
    }
  }

  // Honor existing non-decreasing floor if already promoted (e.g. from v2 migration or prior promotion)
  const existingIndex = getTierIndex(record.tier);
  const finalIndex = Math.max(achievedIndex, existingIndex >= 1 ? existingIndex : 1);
  const currentTier = TIER_DEFINITIONS[finalIndex]!.tier;
  const nextDef =
    finalIndex + 1 < TIER_DEFINITIONS.length ? TIER_DEFINITIONS[finalIndex + 1]! : null;

  const targetForChecklist = nextDef ?? TIER_DEFINITIONS[TIER_DEFINITIONS.length - 1]!;
  const checklist = buildCriteriaForTarget(
    targetForChecklist,
    record.score,
    coverageRate,
    fsrsRetentionRate,
    highDiffAccuracy,
    hasHighDiff,
  );

  return {
    currentTier,
    nextTier: nextDef ? nextDef.tier : null,
    score: record.score,
    coverageRate,
    fsrsRetentionRate,
    highDiffAccuracy,
    checklist,
  };
}

// ============================================================================
// 2PL IRT Primitives & CAT Engine
// ============================================================================

/**
 * 2-Parameter Logistic IRT model on the 0..100 theta/difficulty scale.
 */
export function irtProbability(
  theta: number,
  difficulty: number,
  discrimination: number = 1.0,
): number {
  const a = clamp(discrimination, 0.4, 2.5);
  const exponent = clamp(-a * ((theta - difficulty) / 15), -30, 30);
  return 1 / (1 + Math.exp(exponent));
}

/**
 * Fisher Information I(theta) = a^2 * p * (1 - p).
 */
export function irtFisherInformation(
  theta: number,
  difficulty: number,
  discrimination: number = 1.0,
): number {
  const a = clamp(discrimination, 0.4, 2.5);
  const p = irtProbability(theta, difficulty, a);
  return a * a * p * (1 - p);
}

/**
 * Selects the next most informative unanswered question for IRT-CAT Assessment.
 */
export function selectNextCatQuestion(
  questions: ReadonlyArray<QuestionV3>,
  currentTheta: number,
  answeredQuestionIds: ReadonlySet<string>,
  recentConceptTags: ReadonlyArray<string> = [],
): QuestionV3 | null {
  let best: QuestionV3 | null = null;
  let bestScore = -Infinity;
  const recentSet = new Set(recentConceptTags.slice(-2));

  for (const q of questions) {
    if (answeredQuestionIds.has(q.question_id)) continue;
    const info = irtFisherInformation(currentTheta, q.difficulty, q.discrimination);
    // Slight diversity bonus when concept_tag differs from the last 2 questions
    const diversityFactor = recentSet.has(q.concept_tag) ? 0.92 : 1.0;
    const score = info * diversityFactor;
    if (score > bestScore) {
      bestScore = score;
      best = q;
    }
  }

  return best;
}

// ============================================================================
// Score Updates (Practice = Strictly Non-Decreasing; Assessment = Adaptive IRT)
// ============================================================================

export interface AnswerScoreInput {
  questionId: string;
  difficulty: number;
  discrimination?: number;
  isCorrect: boolean;
  nowMs?: number;
}

/**
 * Records a normal unit practice or FSRS review answer.
 * HARD INVARIANT: `score` and `tier` NEVER decrease on wrong answers!
 */
export function recordPracticeAnswer(
  prev: BookScoreRecord,
  input: AnswerScoreInput,
  context?: BookRankContext,
): BookScoreRecord {
  const nowMs = input.nowMs ?? Date.now();
  const isHighDiff = input.difficulty >= HIGH_DIFFICULTY_THRESHOLD;
  const a = clamp(input.discrimination ?? 1.0, 0.5, 2.0);

  const uniqueSolvedSet = new Set(prev.uniqueSolvedIds);
  if (input.isCorrect) {
    uniqueSolvedSet.add(input.questionId);
  }

  let nextTheta = prev.theta;
  let nextScore = prev.score;
  let nextRd = prev.rd;

  if (input.isCorrect) {
    // First-ever correct answer bootstraps from a fair baseline based on question difficulty
    const baseTheta = prev.answeredCount === 0 ? Math.max(prev.theta, input.difficulty * 0.5) : prev.theta;
    const expectedP = irtProbability(baseTheta, input.difficulty, a);
    const stepGain = (1 - expectedP) * a * Math.max(3.0, prev.rd * 0.35);
    const difficultyFloorBonus = input.difficulty >= 70 ? 1.5 : 0.8;

    nextTheta = clamp(Math.max(prev.theta, baseTheta + stepGain + difficultyFloorBonus), 0, 100);
    const candidateScore = Math.round(nextTheta * 10);
    // Guaranteed non-decreasing & strictly rewarding on correct answers (up to 1000)
    nextScore = clamp(Math.max(prev.score, candidateScore, Math.min(1000, prev.score + 4)), 0, 1000);
    nextRd = clamp(prev.rd * 0.96, 6, 30);
  } else {
    // HARD INVARIANT: NEVER reduce theta, score, or tier in normal practice/review!
    nextTheta = prev.theta;
    nextScore = prev.score;
    nextRd = prev.rd;
  }

  const nextRecord: BookScoreRecord = {
    ...prev,
    theta: Number(nextTheta.toFixed(4)),
    score: nextScore,
    rd: Number(nextRd.toFixed(4)),
    answeredCount: prev.answeredCount + 1,
    uniqueSolvedIds: Array.from(uniqueSolvedSet),
    highDiffAttempts: prev.highDiffAttempts + (isHighDiff ? 1 : 0),
    highDiffCorrect: prev.highDiffCorrect + (isHighDiff && input.isCorrect ? 1 : 0),
    updatedAt: nowMs,
  };

  if (context) {
    const evaluated = evaluateBookRank(nextRecord, { ...context, nowMs });
    // Ensure tier never drops
    const finalTierIndex = Math.max(getTierIndex(prev.tier), getTierIndex(evaluated.currentTier));
    nextRecord.tier = TIER_DEFINITIONS[finalTierIndex]!.tier;
  } else {
    const scoreTier = getScoreOnlyTier(nextRecord.score, nextRecord.answeredCount);
    const finalTierIndex = Math.max(getTierIndex(prev.tier), getTierIndex(scoreTier));
    nextRecord.tier = TIER_DEFINITIONS[finalTierIndex]!.tier;
  }

  return nextRecord;
}

export interface AssessmentItemResult {
  questionId: string;
  difficulty: number;
  discrimination?: number;
  isCorrect: boolean;
}

/**
 * Evaluates a completed IRT-CAT Assessment session.
 * Updates theta/score accurately while preventing brutal single-session crashes.
 */
export function applyAssessmentResults(
  prev: BookScoreRecord,
  results: ReadonlyArray<AssessmentItemResult>,
  context?: BookRankContext,
  nowMs: number = Date.now(),
): BookScoreRecord {
  if (results.length === 0) return prev;

  let theta = prev.answeredCount === 0 ? 50 : prev.theta;
  let rd = Math.max(12, prev.rd);
  const uniqueSolvedSet = new Set(prev.uniqueSolvedIds);
  let highDiffAttempts = prev.highDiffAttempts;
  let highDiffCorrect = prev.highDiffCorrect;

  for (const r of results) {
    const a = clamp(r.discrimination ?? 1.0, 0.5, 2.0);
    const p = irtProbability(theta, r.difficulty, a);
    const residual = (r.isCorrect ? 1 : 0) - p;
    const step = residual * a * Math.max(4.5, rd * 0.45);
    theta = clamp(theta + step, 0, 100);
    rd = clamp(rd * 0.93, 6, 30);

    if (r.isCorrect) {
      uniqueSolvedSet.add(r.questionId);
    }
    if (r.difficulty >= HIGH_DIFFICULTY_THRESHOLD) {
      highDiffAttempts += 1;
      if (r.isCorrect) highDiffCorrect += 1;
    }
  }

  const rawScore = Math.round(theta * 10);
  // Protect against extreme single-test crash: max drop in a single assessment is capped at 50pt
  const flooredScore =
    prev.assessmentCount > 0 || prev.score > 0
      ? Math.max(prev.score - 50, rawScore)
      : rawScore;
  const nextScore = clamp(flooredScore, 0, 1000);
  const nextTheta = clamp(nextScore / 10, 0, 100);

  const nextRecord: BookScoreRecord = {
    ...prev,
    theta: Number(nextTheta.toFixed(4)),
    score: nextScore,
    rd: Number(rd.toFixed(4)),
    answeredCount: prev.answeredCount + results.length,
    uniqueSolvedIds: Array.from(uniqueSolvedSet),
    highDiffAttempts,
    highDiffCorrect,
    assessmentCount: prev.assessmentCount + 1,
    updatedAt: nowMs,
  };

  if (context) {
    const evaluated = evaluateBookRank(nextRecord, { ...context, nowMs });
    nextRecord.tier = evaluated.currentTier;
  } else {
    nextRecord.tier = getScoreOnlyTier(nextRecord.score, nextRecord.answeredCount);
  }

  return nextRecord;
}

// ============================================================================
// Dynamic IRT-CAT Assessment Courses & Quiz Header Title Formatter
// ============================================================================

export const MAX_ASSESSMENT_QUESTIONS = 30;

export interface AssessmentCourse {
  count: number;
  label: string;
  isFullBook: boolean;
}

export interface AssessmentCoursesPlan {
  totalQuestions: number;
  canStart: boolean;
  showSelector: boolean;
  courses: AssessmentCourse[];
  defaultCount: number;
  isSmallPool: boolean;
}

/**
 * Builds dynamically optimized IRT-CAT assessment courses capped at 30 questions,
 * never producing redundant courses or "(最大N)" labels.
 */
export function buildAssessmentCourses(totalQuestions: number): AssessmentCoursesPlan {
  const n = Number.isFinite(totalQuestions) ? Math.max(0, Math.floor(totalQuestions)) : 0;

  if (n <= 0) {
    return {
      totalQuestions: 0,
      canStart: false,
      showSelector: false,
      courses: [],
      defaultCount: 0,
      isSmallPool: false,
    };
  }

  if (n <= 10) {
    return {
      totalQuestions: n,
      canStart: true,
      showSelector: false,
      courses: [{ count: n, label: `全${n}問`, isFullBook: true }],
      defaultCount: n,
      isSmallPool: n < 10,
    };
  }

  if (n <= 20) {
    return {
      totalQuestions: n,
      canStart: true,
      showSelector: true,
      courses: [
        { count: 10, label: '10問', isFullBook: false },
        { count: n, label: `全${n}問`, isFullBook: true },
      ],
      defaultCount: 10,
      isSmallPool: false,
    };
  }

  if (n < MAX_ASSESSMENT_QUESTIONS) {
    return {
      totalQuestions: n,
      canStart: true,
      showSelector: true,
      courses: [
        { count: 10, label: '10問', isFullBook: false },
        { count: 20, label: '20問', isFullBook: false },
        { count: n, label: `全${n}問`, isFullBook: true },
      ],
      defaultCount: 10,
      isSmallPool: false,
    };
  }

  return {
    totalQuestions: n,
    canStart: true,
    showSelector: true,
    courses: [
      { count: 10, label: '10問', isFullBook: false },
      { count: 20, label: '20問', isFullBook: false },
      { count: MAX_ASSESSMENT_QUESTIONS, label: `${MAX_ASSESSMENT_QUESTIONS}問`, isFullBook: n === MAX_ASSESSMENT_QUESTIONS },
    ],
    defaultCount: 10,
    isSmallPool: false,
  };
}

/**
 * Resolves a preferred assessment question count against the valid courses for a book.
 */
export function resolveAssessmentCount(totalQuestions: number, preferredCount?: number): number {
  const plan = buildAssessmentCourses(totalQuestions);
  if (!plan.canStart) return 0;
  if (
    preferredCount !== undefined &&
    plan.courses.some((course) => course.count === preferredCount)
  ) {
    return preferredCount;
  }
  return plan.defaultCount;
}

/**
 * Formats the QuizScreen header title without duplicating `bookShortTitle`.
 */
export function formatQuizHeaderTitle(
  bookShortTitle: string | null | undefined,
  headerTitle: string | null | undefined,
): string {
  const short = (bookShortTitle ?? '').trim();
  const title = (headerTitle ?? '').trim();

  if (!short) return title;
  if (!title) return short;
  if (title.includes(short)) return title;

  return `${short} · ${title}`;
}

/**
 * Formats a concise QuizScreen subtitle by stripping prefixes already shown in the
 * upper mode eyebrow (e.g. "弱点集中: ", "実力判定テスト") so unit/theme titles fit cleanly.
 */
export function formatCleanQuizSubtitle(
  modeLabel: string,
  rawTitle: string | null | undefined,
  fallbackTitle?: string | null,
): string {
  let cleaned = (rawTitle ?? '').trim();
  const mode = modeLabel.trim();

  // Strip redundant mode prefixes like "弱点集中: ", "弱点集中：", "弱点集中演習: "
  cleaned = cleaned
    .replace(/^弱点集中(?:演習)?\s*[:：·・]\s*/u, '')
    .replace(/^実力判定(?:テスト)?\s*[:：·・]\s*/u, '')
    .replace(/^単元演習\s*[:：·・]\s*/u, '')
    .trim();

  if (!cleaned || cleaned === mode || cleaned === '弱点集中') {
    const fb = (fallbackTitle ?? '').trim();
    if (fb) return fb;
  }

  return cleaned || (fallbackTitle ?? '').trim() || mode;
}
