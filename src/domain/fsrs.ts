// FSRS v5 (19-parameter spaced repetition scheduler) + Anti-Anki-Hell Rehab Priority Queue
// Pure TypeScript — zero DOM / React dependencies.

import type { BookRecord, FsrsRating, FsrsState, ReviewCard, UnitRecord } from './schema';

export const MS_PER_DAY = 86_400_000;
export const MS_PER_MINUTE = 60_000;

export const FSRS_STATE = {
  New: 0 as FsrsState,
  Learning: 1 as FsrsState,
  Review: 2 as FsrsState,
  Relearning: 3 as FsrsState,
} as const;

export const FSRS_RATING = {
  Again: 1 as FsrsRating,
  Hard: 2 as FsrsRating,
  Good: 3 as FsrsRating,
  Easy: 4 as FsrsRating,
} as const;

/**
 * Official FSRS v5 default 19 parameters.
 * w[0..3]: Initial stability for Again, Hard, Good, Easy
 * w[4..7]: Difficulty initialization & mean reversion
 * w[8..10]: Recall stability growth
 * w[11..14]: Post-lapse stability
 * w[15..16]: Hard penalty & Easy bonus
 * w[17..18]: Short-term (same-day) stability update
 */
export const FSRS_V5_DEFAULT_WEIGHTS: readonly number[] = [
  0.40255, 1.18385, 3.173, 15.69105,
  7.1949, 0.5345, 1.4604, 0.0046,
  1.54575, 0.1192, 1.01925,
  1.9395, 0.11, 0.29605, 2.2698,
  0.2315, 2.9898,
  0.51655, 0.6621,
];

export const FSRS_DECAY = -0.5;
export const FSRS_FACTOR = 19 / 81; // Ensures R(t = S, S) === 0.90 exactly

export interface FsrsParameters {
  weights: readonly number[];
  targetRetention: number; // default 0.90
  maximumIntervalDays: number; // default 36500
}

export const DEFAULT_FSRS_PARAMS: FsrsParameters = {
  weights: FSRS_V5_DEFAULT_WEIGHTS,
  targetRetention: 0.9,
  maximumIntervalDays: 36500,
};

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function safeWeight(weights: readonly number[], index: number): number {
  return weights[index] ?? FSRS_V5_DEFAULT_WEIGHTS[index] ?? 1;
}

// ============================================================================
// Core FSRS v5 Mathematical Primitives
// ============================================================================

/**
 * Predicts memory retrievability R(t, S) in [0, 1].
 * R(t, S) = (1 + FACTOR * t / S)^DECAY
 */
export function computeRetrievability(elapsedDays: number, stability: number): number {
  if (!Number.isFinite(stability) || stability <= 0) return 0;
  const t = Number.isFinite(elapsedDays) ? Math.max(0, elapsedDays) : 0;
  const r = Math.pow(1 + (FSRS_FACTOR * t) / stability, FSRS_DECAY);
  return clamp(r, 0, 1);
}

/**
 * Returns true when a card's latest attempt is unresolved (Relearning / failed)
 * or it has been attempted without ever being answered correctly.
 * Also safely catches legacy v3.2 IndexedDB / synced cards that entered Learning
 * on a first-attempt miss (`totalAttempts > 0 && totalCorrect === 0`).
 */
export function isCardUnresolved(card: ReviewCard): boolean {
  if (card.masteredExcluded) return false;
  if (card.state === FSRS_STATE.New && card.reps === 0) return false;
  if (card.state === FSRS_STATE.Relearning) return true;
  if (card.totalAttempts > 0 && card.totalCorrect === 0) return true;
  return false;
}

/**
 * Computes card's current retrievability at `nowMs`.
 * Unresolved (Relearning) or never-answered-correctly cards ALWAYS have 0% retrievability.
 */
export function getCardRetrievability(card: ReviewCard, nowMs: number): number {
  if (
    card.state === FSRS_STATE.New ||
    card.stability <= 0 ||
    card.lastReviewedAt === null ||
    isCardUnresolved(card)
  ) {
    return 0;
  }
  const elapsedDays = Math.max(0, (nowMs - card.lastReviewedAt) / MS_PER_DAY);
  return computeRetrievability(elapsedDays, card.stability);
}

/**
 * Single source of truth for whether a studied card belongs in Today's Review ("今日").
 * - Mastered-excluded or never-studied cards are never due.
 * - Unresolved misses (Relearning / never answered correctly) are ALWAYS immediately due today.
 * - Once answered correctly, `due` advances to tomorrow+, so same-day cards stay out of "今日"
 *   until `due` arrives (or a previous-day card's retrievability drops below `targetRetention`).
 */
export function isCardDue(
  card: ReviewCard,
  nowMs: number,
  targetRetention: number = DEFAULT_FSRS_PARAMS.targetRetention,
): boolean {
  if (card.masteredExcluded) return false;
  if (card.state === FSRS_STATE.New && card.reps === 0) return false;
  if (isCardUnresolved(card)) return true;
  if (card.due <= nowMs) return true;

  const r = getCardRetrievability(card, nowMs);
  if (r < targetRetention) {
    const elapsedSinceReview =
      card.lastReviewedAt === null ? MS_PER_DAY : nowMs - card.lastReviewedAt;
    if (elapsedSinceReview >= MS_PER_DAY) {
      return true;
    }
  }
  return false;
}

/**
 * Initial stability S_0(G) for the first review of a New card.
 */
export function initStability(rating: FsrsRating, weights: readonly number[] = FSRS_V5_DEFAULT_WEIGHTS): number {
  return Math.max(0.1, safeWeight(weights, rating - 1));
}

/**
 * Initial difficulty D_0(G) in [1, 10] for FSRS v5:
 * D_0(G) = w[4] - exp(w[5] * (G - 1)) + 1
 */
export function initDifficulty(rating: FsrsRating, weights: readonly number[] = FSRS_V5_DEFAULT_WEIGHTS): number {
  const w4 = safeWeight(weights, 4);
  const w5 = safeWeight(weights, 5);
  const d0 = w4 - Math.exp(w5 * (rating - 1)) + 1;
  return clamp(d0, 1, 10);
}

/**
 * Next difficulty D'(D, G) in [1, 10] with FSRS v5 linear damping & mean reversion to D_0(4).
 */
export function nextDifficulty(
  currentD: number,
  rating: FsrsRating,
  weights: readonly number[] = FSRS_V5_DEFAULT_WEIGHTS,
): number {
  const d = clamp(currentD, 1, 10);
  const w6 = safeWeight(weights, 6);
  const w7 = safeWeight(weights, 7);
  const deltaD = -w6 * (rating - 3);
  const dampedD = d + (deltaD * (10 - d)) / 9;
  const meanTarget = initDifficulty(FSRS_RATING.Easy, weights);
  const nextD = w7 * meanTarget + (1 - w7) * dampedD;
  return clamp(nextD, 1, 10);
}

/**
 * Same-day (short-term) stability update for FSRS v5:
 * S'(S, G) = S * exp(w[17] * (G - 3 + w[18]))
 */
export function nextShortTermStability(
  stability: number,
  rating: FsrsRating,
  weights: readonly number[] = FSRS_V5_DEFAULT_WEIGHTS,
): number {
  const s = Math.max(0.1, Number.isFinite(stability) ? stability : 0.1);
  const w17 = safeWeight(weights, 17);
  const w18 = safeWeight(weights, 18);
  const nextS = s * Math.exp(w17 * (rating - 3 + w18));
  return Math.max(0.1, Math.min(36500, nextS));
}

/**
 * Recall stability S'_r(D, S, R, G) for Hard / Good / Easy.
 */
export function nextRecallStability(
  difficulty: number,
  stability: number,
  retrievability: number,
  rating: FsrsRating,
  weights: readonly number[] = FSRS_V5_DEFAULT_WEIGHTS,
): number {
  const d = clamp(difficulty, 1, 10);
  const s = Math.max(0.1, Number.isFinite(stability) ? stability : 0.1);
  const r = clamp(retrievability, 0, 1);

  const w8 = safeWeight(weights, 8);
  const w9 = safeWeight(weights, 9);
  const w10 = safeWeight(weights, 10);
  const hardPenalty = rating === FSRS_RATING.Hard ? safeWeight(weights, 15) : 1;
  const easyBonus = rating === FSRS_RATING.Easy ? safeWeight(weights, 16) : 1;

  const gain =
    Math.exp(w8) *
    (11 - d) *
    Math.pow(s, -w9) *
    (Math.exp(w10 * (1 - r)) - 1) *
    hardPenalty *
    easyBonus;

  const nextS = s * (1 + Math.max(0, gain));
  return Math.max(0.1, Math.min(36500, nextS));
}

/**
 * Post-lapse (Forget) stability S'_f(D, S, R) for Again.
 */
export function nextForgetStability(
  difficulty: number,
  stability: number,
  retrievability: number,
  weights: readonly number[] = FSRS_V5_DEFAULT_WEIGHTS,
): number {
  const d = clamp(difficulty, 1, 10);
  const s = Math.max(0.1, Number.isFinite(stability) ? stability : 0.1);
  const r = clamp(retrievability, 0, 1);

  const w11 = safeWeight(weights, 11);
  const w12 = safeWeight(weights, 12);
  const w13 = safeWeight(weights, 13);
  const w14 = safeWeight(weights, 14);

  const raw =
    w11 *
    Math.pow(d, -w12) *
    (Math.pow(s + 1, w13) - 1) *
    Math.exp(w14 * (1 - r));

  // Post-lapse stability never exceeds pre-lapse stability
  return Math.max(0.1, Math.min(s, raw));
}

/**
 * Computes optimal review interval in days for a given stability and target retention.
 * I(r, S) = (S / FACTOR) * (r^(1 / DECAY) - 1)
 */
export function computeNextIntervalDays(
  stability: number,
  targetRetention: number = DEFAULT_FSRS_PARAMS.targetRetention,
  maximumIntervalDays: number = DEFAULT_FSRS_PARAMS.maximumIntervalDays,
): number {
  const s = Math.max(0.1, Number.isFinite(stability) ? stability : 0.1);
  const r = clamp(targetRetention, 0.7, 0.99);
  const rawDays = (s / FSRS_FACTOR) * (Math.pow(r, 1 / FSRS_DECAY) - 1);
  return clamp(rawDays, 0.005, maximumIntervalDays);
}

// ============================================================================
// Card Factory & Scheduling
// ============================================================================

export function createNewReviewCard(
  questionId: string,
  bookId: string,
  unitId: string,
  nowMs: number = Date.now(),
): ReviewCard {
  return {
    questionId,
    bookId,
    unitId,
    state: FSRS_STATE.New,
    stability: 0,
    difficulty: 0,
    elapsedDays: 0,
    scheduledDays: 0,
    reps: 0,
    lapses: 0,
    due: nowMs,
    lastReviewedAt: null,
    masteredExcluded: false,
    totalAttempts: 0,
    totalCorrect: 0,
  };
}

export interface ScheduledOption {
  rating: FsrsRating;
  card: ReviewCard;
  retrievability: number;
  intervalDays: number;
  intervalLabel: string;
}

export type SchedulePreview = Record<FsrsRating, ScheduledOption>;

/**
 * Formats an interval in days into a concise Japanese label for the bottom sheet buttons.
 */
export function formatIntervalLabel(days: number): string {
  if (!Number.isFinite(days) || days <= 0) return '今すぐ';
  const minutes = Math.round(days * 1440);
  if (minutes < 60) {
    return `${Math.max(1, minutes)}分`;
  }
  const hours = Math.round(days * 24);
  if (hours < 24) {
    return `${hours}時間`;
  }
  const roundedDays = Math.round(days);
  if (roundedDays < 30) {
    return `${roundedDays}日`;
  }
  if (roundedDays < 365) {
    const months = Math.round((roundedDays / 30) * 10) / 10;
    return `${Number.isInteger(months) ? months : months.toFixed(1)}ヶ月`;
  }
  const years = Math.round((roundedDays / 365) * 10) / 10;
  return `${Number.isInteger(years) ? years : years.toFixed(1)}年`;
}

/**
 * Computes all 4 rating transitions (Again / Hard / Good / Easy) simultaneously,
 * guaranteeing strict interval monotonicity: Again < Hard < Good < Easy.
 */
export function scheduleAllRatings(
  card: ReviewCard,
  nowMs: number,
  params: Partial<FsrsParameters> = {},
): SchedulePreview {
  const weights = params.weights ?? DEFAULT_FSRS_PARAMS.weights;
  const targetRetention = clamp(
    params.targetRetention ?? DEFAULT_FSRS_PARAMS.targetRetention,
    0.7,
    0.99,
  );
  const maxInterval = params.maximumIntervalDays ?? DEFAULT_FSRS_PARAMS.maximumIntervalDays;

  const isNew = card.state === FSRS_STATE.New || card.lastReviewedAt === null || card.stability <= 0;
  const elapsedDays = isNew ? 0 : Math.max(0, (nowMs - card.lastReviewedAt!) / MS_PER_DAY);
  const currentR = isNew ? 0 : computeRetrievability(elapsedDays, card.stability);

  // Step 1: Compute next stability & difficulty for each rating
  const nextStates: Record<
    FsrsRating,
    { state: FsrsState; stability: number; difficulty: number; lapses: number }
  > = {} as Record<
    FsrsRating,
    { state: FsrsState; stability: number; difficulty: number; lapses: number }
  >;

  for (const rating of [1, 2, 3, 4] as const) {
    if (isNew) {
      const s0 = initStability(rating, weights);
      const d0 = initDifficulty(rating, weights);
      const nextState =
        rating === FSRS_RATING.Again
          ? FSRS_STATE.Relearning
          : rating === FSRS_RATING.Hard
            ? FSRS_STATE.Learning
            : FSRS_STATE.Review;
      nextStates[rating] = {
        state: nextState,
        stability: s0,
        difficulty: d0,
        lapses: card.lapses,
      };
    } else if (elapsedDays < 1) {
      // Short-term (same-day) update
      const nextS = nextShortTermStability(card.stability, rating, weights);
      const nextD = nextDifficulty(card.difficulty, rating, weights);
      const isAgain = rating === FSRS_RATING.Again;
      nextStates[rating] = {
        state: isAgain ? FSRS_STATE.Relearning : FSRS_STATE.Review,
        stability: nextS,
        difficulty: nextD,
        lapses: card.lapses + (isAgain && card.state === FSRS_STATE.Review ? 1 : 0),
      };
    } else {
      // Standard FSRS v5 review update (elapsedDays >= 1)
      const nextD = nextDifficulty(card.difficulty, rating, weights);
      if (rating === FSRS_RATING.Again) {
        const nextS = nextForgetStability(card.difficulty, card.stability, currentR, weights);
        nextStates[rating] = {
          state: FSRS_STATE.Relearning,
          stability: nextS,
          difficulty: nextD,
          lapses: card.lapses + 1,
        };
      } else {
        const nextS = nextRecallStability(
          card.difficulty,
          card.stability,
          currentR,
          rating,
          weights,
        );
        nextStates[rating] = {
          state: FSRS_STATE.Review,
          stability: nextS,
          difficulty: nextD,
          lapses: card.lapses,
        };
      }
    }
  }

  // Step 2: Compute intervals and enforce strict monotonicity Again < Hard < Good < Easy
  // Again (wrong) is due immediately today (0d); any correct answer (Hard/Good/Easy) advances to tomorrow+ (>= 1d).
  const againDays = 0;

  const rawHard = computeNextIntervalDays(nextStates[2].stability, targetRetention, maxInterval);
  const rawGood = computeNextIntervalDays(nextStates[3].stability, targetRetention, maxInterval);
  const rawEasy = computeNextIntervalDays(nextStates[4].stability, targetRetention, maxInterval);

  const hardDays = Math.min(maxInterval, Math.max(1, Math.round(rawHard)));

  const goodDays = Math.min(maxInterval, Math.max(hardDays + 1, Math.round(rawGood)));

  const easyDays = Math.min(maxInterval, Math.max(goodDays + 1, Math.round(rawEasy)));

  const intervals: Record<FsrsRating, number> = {
    1: againDays,
    2: hardDays,
    3: goodDays,
    4: easyDays,
  };

  // Step 3: Build immutable next cards
  const preview = {} as SchedulePreview;
  for (const rating of [1, 2, 3, 4] as const) {
    const st = nextStates[rating];
    const scheduledDays = intervals[rating];
    const isCorrect = rating !== FSRS_RATING.Again;
    const due = nowMs + Math.round(scheduledDays * MS_PER_DAY);
    const updatedCard: ReviewCard = {
      ...card,
      state: st.state,
      stability: Number(st.stability.toFixed(6)),
      difficulty: Number(st.difficulty.toFixed(6)),
      elapsedDays: Number(elapsedDays.toFixed(4)),
      scheduledDays,
      reps: card.reps + 1,
      lapses: st.lapses,
      due,
      lastReviewedAt: nowMs,
      totalAttempts: card.totalAttempts + 1,
      totalCorrect: card.totalCorrect + (isCorrect ? 1 : 0),
    };

    preview[rating] = {
      rating,
      card: updatedCard,
      retrievability: isNew ? 1 : currentR,
      intervalDays: scheduledDays,
      intervalLabel: formatIntervalLabel(scheduledDays),
    };
  }

  return preview;
}

/**
 * Schedules a single rating transition on a ReviewCard.
 */
export function reviewCard(
  card: ReviewCard,
  rating: FsrsRating,
  nowMs: number,
  params: Partial<FsrsParameters> = {},
): ScheduledOption {
  return scheduleAllRatings(card, nowMs, params)[rating];
}

// ============================================================================
// Anti-Anki-Hell Rehabilitation Priority Queue
// ============================================================================

export type ReviewQueueMode = 'rehab' | 'lowest_retention';

export interface ReviewQueueOptions {
  mode?: ReviewQueueMode;
  limit?: number;
  targetRetention?: number;
  bookId?: string;
  includeNotDue?: boolean;
}

export interface QueuedReviewItem {
  card: ReviewCard;
  retrievability: number;
  isDue: boolean;
  overdueDays: number;
  priorityBucket: 1 | 2 | 3; // 1: Rehab sweet-spot (0.70..0.89), 2: Newly due (>0.89), 3: Deeply overdue (<0.70)
}

/**
 * Builds a capped smart review queue.
 * - `rehab` mode (default): prevents Anki-hell burnout when backlog accumulates by
 *   prioritizing cards in the savable zone (R in [0.70, 0.89]) first, then newly due
 *   cards (R > 0.89), and finally deeply forgotten cards (R < 0.70, highest R first).
 * - `lowest_retention` mode: sorts strictly by lowest retrievability first.
 */
export function buildReviewQueue(
  cards: ReadonlyArray<ReviewCard>,
  nowMs: number,
  options: ReviewQueueOptions = {},
): QueuedReviewItem[] {
  const mode = options.mode ?? 'rehab';
  const limit = Math.max(1, Math.floor(options.limit ?? 10));
  const targetRetention = options.targetRetention ?? DEFAULT_FSRS_PARAMS.targetRetention;
  const includeNotDue = options.includeNotDue ?? false;

  const candidates: QueuedReviewItem[] = [];

  for (const card of cards) {
    if (card.masteredExcluded) continue;
    if (options.bookId && card.bookId !== options.bookId) continue;
    if (card.state === FSRS_STATE.New && card.reps === 0) continue;

    const r = getCardRetrievability(card, nowMs);
    const isDue = isCardDue(card, nowMs, targetRetention);
    if (!includeNotDue && !isDue) continue;

    const overdueDays = Math.max(0, (nowMs - card.due) / MS_PER_DAY);
    let priorityBucket: 1 | 2 | 3;
    if (r >= 0.7 && r <= 0.89) {
      priorityBucket = 1;
    } else if (r > 0.89) {
      priorityBucket = 2;
    } else {
      priorityBucket = 3;
    }

    candidates.push({
      card,
      retrievability: r,
      isDue,
      overdueDays,
      priorityBucket,
    });
  }

  if (mode === 'lowest_retention') {
    candidates.sort((a, b) => {
      if (a.retrievability !== b.retrievability) {
        return a.retrievability - b.retrievability;
      }
      return a.card.due - b.card.due;
    });
  } else {
    // Rehab mode: Bucket 1 (0.70..0.89, lowest R first) -> Bucket 2 (>0.89, earliest due) -> Bucket 3 (<0.70, highest R first)
    candidates.sort((a, b) => {
      if (a.priorityBucket !== b.priorityBucket) {
        return a.priorityBucket - b.priorityBucket;
      }
      if (a.priorityBucket === 1) {
        if (a.retrievability !== b.retrievability) {
          return a.retrievability - b.retrievability;
        }
        return a.card.due - b.card.due;
      }
      if (a.priorityBucket === 2) {
        return a.card.due - b.card.due;
      }
      // Bucket 3 (<0.70): rehabilitate closest-to-0.70 cards first
      if (a.retrievability !== b.retrievability) {
        return b.retrievability - a.retrievability;
      }
      return b.card.due - a.card.due;
    });
  }

  return candidates.slice(0, limit);
}

// ============================================================================
// Active-Book / Active-Unit Review Card Filtering (Ghost Card Prevention)
// ============================================================================

export interface ActiveReviewCardScope {
  activeQuestionIds?: ReadonlySet<string>;
  activeBookIds?: ReadonlySet<string>;
  activeUnitIds?: ReadonlySet<string>;
}

/**
 * Collects the set of active `question_id`s belonging exclusively to non-deleted books
 * (`book.deletedAt == null`) and non-deleted units (`unit.deletedAt == null`).
 */
export function collectActiveQuestionIds(
  books: ReadonlyArray<Pick<BookRecord, 'bookId' | 'deletedAt'>>,
  units: ReadonlyArray<Pick<UnitRecord, 'bookId' | 'deletedAt' | 'data'>>,
): Set<string> {
  const activeBookIds = new Set<string>();
  for (const book of books) {
    if (book.deletedAt == null) {
      activeBookIds.add(book.bookId);
    }
  }

  const activeQuestionIds = new Set<string>();
  for (const unit of units) {
    if (unit.deletedAt != null) continue;
    if (!activeBookIds.has(unit.bookId)) continue;
    for (const q of unit.data.questions) {
      activeQuestionIds.add(q.question_id);
    }
  }
  return activeQuestionIds;
}

/**
 * Filters out ghost review cards whose parent book, unit, or question has been soft-deleted
 * or removed. Accepts either a Set of active `questionId`s or a structured scope object.
 */
export function filterActiveReviewCards(
  cards: ReadonlyArray<ReviewCard>,
  activeScope: ReadonlySet<string> | ActiveReviewCardScope,
): ReviewCard[] {
  if (activeScope instanceof Set) {
    return cards.filter((card) => activeScope.has(card.questionId));
  }

  const scope = activeScope as ActiveReviewCardScope;
  return cards.filter((card) => {
    if (scope.activeBookIds && !scope.activeBookIds.has(card.bookId)) return false;
    if (scope.activeUnitIds && !scope.activeUnitIds.has(card.unitId)) return false;
    if (scope.activeQuestionIds && !scope.activeQuestionIds.has(card.questionId)) return false;
    return true;
  });
}
