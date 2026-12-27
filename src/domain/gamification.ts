// Effort Axis Gamification Engine (Never Decreases!)
// Daily Goal Ring, Streak + Auto-Freeze (every 7 days, max 2), XP/Level, Unit Mastery Crown.
// Pure TypeScript — zero DOM / React dependencies.

import type { DailyStat, ReviewCard } from './schema';
import { FSRS_STATE, getCardRetrievability } from './fsrs';

export const MIN_DAILY_GOAL = 5;
export const MAX_DAILY_GOAL = 30;
export const DEFAULT_DAILY_GOAL = 10;

export const MAX_STREAK_FREEZES = 2;
export const STREAK_DAYS_PER_FREEZE = 7;

// ============================================================================
// Date Helpers (Pure YYYY-MM-DD calendar arithmetic, timezone-safe)
// ============================================================================

export function formatLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseDateKeyToUtcDayNumber(dateKey: string): number {
  const parts = dateKey.split('-').map(Number);
  const y = parts[0] ?? 1970;
  const m = parts[1] ?? 1;
  const d = parts[2] ?? 1;
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

export function utcDayNumberToDateKey(dayNum: number): string {
  const dt = new Date(dayNum * 86_400_000);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function clampDailyGoal(goal: number): number {
  if (!Number.isFinite(goal)) return DEFAULT_DAILY_GOAL;
  return Math.min(MAX_DAILY_GOAL, Math.max(MIN_DAILY_GOAL, Math.round(goal)));
}

// ============================================================================
// Daily Goal Ring
// ============================================================================

export interface DailyRingStatus {
  date: string;
  answered: number;
  goal: number;
  progress: number; // 0..1
  completed: boolean;
  remaining: number;
}

export function evaluateDailyRing(
  todayStat: DailyStat | null | undefined,
  dailyGoal: number,
  todayDate: string,
): DailyRingStatus {
  const goal = clampDailyGoal(dailyGoal);
  const answered = Math.max(0, todayStat?.questionsAnswered ?? 0);
  const progress = Math.min(1, answered / goal);
  return {
    date: todayDate,
    answered,
    goal,
    progress,
    completed: answered >= goal,
    remaining: Math.max(0, goal - answered),
  };
}

// ============================================================================
// Streak & Auto-Freeze (7-Day Grant, Max 2, 1-Day Gap Auto-Protection)
// ============================================================================

export interface StreakEvaluation {
  currentStreak: number;
  longestStreak: number;
  freezesAvailable: number; // 0..2
  freezesEarnedTotal: number;
  freezesUsedDates: string[];
  isActiveToday: boolean;
  streakAtRisk: boolean;
}

function isStatActive(stat: DailyStat): boolean {
  return stat.questionsAnswered > 0 || stat.lecturesCompleted > 0;
}

/**
 * Chronologically evaluates streak length, auto-granted freezes (every 7 consecutive
 * active days, capped at 2), and automatic 1-day gap protection.
 */
export function evaluateStreak(
  dailyStats: ReadonlyArray<DailyStat>,
  todayDate: string,
  initialFreezes: number = 0,
): StreakEvaluation {
  const todayDay = parseDateKeyToUtcDayNumber(todayDate);

  // Deduplicate active days <= today
  const activeDaySet = new Set<number>();
  for (const stat of dailyStats) {
    if (!isStatActive(stat)) continue;
    const dayNum = parseDateKeyToUtcDayNumber(stat.date);
    if (dayNum <= todayDay) {
      activeDaySet.add(dayNum);
    }
  }

  const sortedActiveDays = Array.from(activeDaySet).sort((a, b) => a - b);
  let freezes = Math.min(MAX_STREAK_FREEZES, Math.max(0, Math.floor(initialFreezes)));

  if (sortedActiveDays.length === 0) {
    return {
      currentStreak: 0,
      longestStreak: 0,
      freezesAvailable: freezes,
      freezesEarnedTotal: 0,
      freezesUsedDates: [],
      isActiveToday: false,
      streakAtRisk: false,
    };
  }

  let runningStreak = 0;
  let longestStreak = 0;
  let freezesEarnedTotal = 0;
  const freezesUsedDates: string[] = [];

  let prevDay: number | null = null;

  for (const day of sortedActiveDays) {
    if (prevDay === null) {
      runningStreak = 1;
    } else {
      const gap = day - prevDay - 1; // 0 = consecutive day, 1 = missed 1 day
      if (gap === 0) {
        runningStreak += 1;
      } else if (gap === 1 && freezes > 0) {
        // Auto-consume 1 freeze to protect the single missed day
        freezes -= 1;
        freezesUsedDates.push(utcDayNumberToDateKey(prevDay + 1));
        runningStreak += 1;
      } else {
        runningStreak = 1;
      }
    }

    // Grant +1 freeze on every 7th consecutive active day (capped at MAX_STREAK_FREEZES)
    if (runningStreak > 0 && runningStreak % STREAK_DAYS_PER_FREEZE === 0) {
      if (freezes < MAX_STREAK_FREEZES) {
        freezes += 1;
        freezesEarnedTotal += 1;
      }
    }

    if (runningStreak > longestStreak) {
      longestStreak = runningStreak;
    }
    prevDay = day;
  }

  const lastActiveDay = sortedActiveDays[sortedActiveDays.length - 1]!;
  const isActiveToday = lastActiveDay === todayDay;
  const daysSinceLastActive = todayDay - lastActiveDay;

  let currentStreak = runningStreak;
  let streakAtRisk = false;

  if (daysSinceLastActive === 0) {
    // Studied today
    currentStreak = runningStreak;
    streakAtRisk = false;
  } else if (daysSinceLastActive === 1) {
    // Studied yesterday; still alive today, at risk until today's session
    currentStreak = runningStreak;
    streakAtRisk = true;
  } else if (daysSinceLastActive === 2 && freezes > 0) {
    // Missed yesterday (1 day gap), auto-protected by a freeze so studying today continues the streak!
    freezes -= 1;
    freezesUsedDates.push(utcDayNumberToDateKey(todayDay - 1));
    currentStreak = runningStreak;
    streakAtRisk = true;
  } else {
    // Gap too wide to protect
    currentStreak = 0;
    streakAtRisk = false;
  }

  return {
    currentStreak,
    longestStreak,
    freezesAvailable: freezes,
    freezesEarnedTotal,
    freezesUsedDates,
    isActiveToday,
    streakAtRisk,
  };
}

// ============================================================================
// XP & Level Progression (Strictly Non-Decreasing)
// ============================================================================

export interface AnswerXpInput {
  isCorrect: boolean;
  difficulty: number;
  comboCount?: number;
}

/**
 * Calculates non-negative XP earned for a single answered question.
 * Even wrong answers earn effort XP (+5) so learners are never punished for trying.
 */
export function calculateAnswerXp(input: AnswerXpInput): number {
  const difficultyBonus = input.difficulty >= 71 ? 8 : input.difficulty >= 40 ? 4 : 0;
  if (!input.isCorrect) {
    return 5;
  }
  const combo = Math.max(0, Math.floor(input.comboCount ?? 0));
  const comboBonus = Math.min(10, combo >= 3 ? Math.floor(combo / 3) * 2 : 0);
  return 15 + difficultyBonus + comboBonus;
}

export function calculateLectureXp(cardCount: number): number {
  return Math.max(15, Math.min(50, 15 + Math.max(0, cardCount) * 2));
}

export function calculatePerfectSessionBonusXp(questionCount: number): number {
  if (questionCount < 3) return 0;
  return Math.min(50, 15 + questionCount * 2);
}

export interface LevelProgress {
  level: number;
  totalXp: number;
  currentLevelXp: number;
  requiredForNextLevel: number;
  progress: number; // 0..1
}

export function getXpRequiredForLevel(level: number): number {
  const lv = Math.max(1, Math.floor(level));
  return 100 + (lv - 1) * 50;
}

export function getLevelFromXp(totalXp: number): LevelProgress {
  let remaining = Math.max(0, Math.floor(Number.isFinite(totalXp) ? totalXp : 0));
  let level = 1;

  while (remaining >= getXpRequiredForLevel(level)) {
    remaining -= getXpRequiredForLevel(level);
    level += 1;
  }

  const required = getXpRequiredForLevel(level);
  return {
    level,
    totalXp: Math.max(0, Math.floor(Number.isFinite(totalXp) ? totalXp : 0)),
    currentLevelXp: remaining,
    requiredForNextLevel: required,
    progress: required > 0 ? Math.min(1, remaining / required) : 1,
  };
}

// ============================================================================
// Unit Mastery Crown Badge (4 Stages)
// ============================================================================

export type UnitMasteryStage = 'not_started' | 'in_progress' | 'cleared' | 'mastered';

export interface UnitMasteryStatus {
  stage: UnitMasteryStage;
  lectureCompleted: boolean;
  totalQuestions: number;
  attemptedQuestions: number;
  accuracyRate: number; // 0..1
  fsrsRetainedQuestions: number;
  hasCrown: boolean;
}

export function computeUnitMastery(params: {
  questionIds: ReadonlyArray<string>;
  reviewCardsByQuestionId: ReadonlyMap<string, ReviewCard>;
  lectureCompleted: boolean;
  nowMs?: number;
}): UnitMasteryStatus {
  const nowMs = params.nowMs ?? Date.now();
  const totalQuestions = params.questionIds.length;

  let attemptedQuestions = 0;
  let totalAttempts = 0;
  let totalCorrect = 0;
  let fsrsRetainedQuestions = 0;

  for (const qid of params.questionIds) {
    const card = params.reviewCardsByQuestionId.get(qid);
    if (!card || (card.totalAttempts === 0 && card.reps === 0)) {
      continue;
    }
    attemptedQuestions += 1;
    totalAttempts += Math.max(card.totalAttempts, card.reps);
    totalCorrect += card.totalCorrect;

    if (
      card.masteredExcluded ||
      (card.state === FSRS_STATE.Review && getCardRetrievability(card, nowMs) >= 0.85)
    ) {
      fsrsRetainedQuestions += 1;
    }
  }

  const accuracyRate = totalAttempts > 0 ? totalCorrect / totalAttempts : 0;

  let stage: UnitMasteryStage;
  if (!params.lectureCompleted && attemptedQuestions === 0) {
    stage = 'not_started';
  } else if (
    totalQuestions > 0 &&
    attemptedQuestions === totalQuestions &&
    fsrsRetainedQuestions === totalQuestions
  ) {
    stage = 'mastered';
  } else if (
    totalQuestions > 0 &&
    attemptedQuestions === totalQuestions &&
    accuracyRate >= 0.8
  ) {
    stage = 'cleared';
  } else {
    stage = 'in_progress';
  }

  return {
    stage,
    lectureCompleted: params.lectureCompleted,
    totalQuestions,
    attemptedQuestions,
    accuracyRate,
    fsrsRetainedQuestions,
    hasCrown: stage === 'mastered',
  };
}

// ============================================================================
// KPI Number & Study Duration Formatting (Multi-Digit Safe + Sub-Minute Support)
// ============================================================================

/**
 * Formats non-negative integer KPI counts with comma grouping (e.g. 12345 -> "12,345").
 */
export function formatKpiCount(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0';
  return Math.floor(value).toLocaleString('en-US');
}

export interface StudyDurationPart {
  value: string;
  unit: '秒' | '分' | '時間';
}

/**
 * Splits accumulated study time (in milliseconds) into structured numeric + Japanese unit parts
 * so UI components can style digits and units cleanly without ever wrapping at 360px width.
 * - <= 0 ms: "0分"
 * - 1 ms .. < 60 s: "<N>秒" (never misreports active sub-minute study as "0分")
 * - 1 min .. < 60 min: "<M>分"
 * - 1 h .. < 100 h: "<H>時間<M>分" (or "<H>時間" when exact hour)
 * - >= 100 h: "<H>時間" (omits minutes and adds comma grouping for >= 1,000 h)
 */
export function formatStudyDurationParts(durationMs: number): StudyDurationPart[] {
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    return [{ value: '0', unit: '分' }];
  }

  if (durationMs < 60_000) {
    const seconds = Math.max(1, Math.round(durationMs / 1000));
    if (seconds >= 60) return [{ value: '1', unit: '分' }];
    return [{ value: String(seconds), unit: '秒' }];
  }

  const totalMinutes = Math.round(durationMs / 60_000);
  if (totalMinutes < 60) {
    return [{ value: String(totalMinutes), unit: '分' }];
  }

  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours >= 100) {
    return [{ value: hours.toLocaleString('en-US'), unit: '時間' }];
  }

  return minutes > 0
    ? [
        { value: String(hours), unit: '時間' },
        { value: String(minutes), unit: '分' },
      ]
    : [{ value: String(hours), unit: '時間' }];
}

/**
 * Formats accumulated study time (in milliseconds) into a clear Japanese duration string.
 * - <= 0 ms: "0分"
 * - 1 ms .. < 60 s: "<N>秒" (never misreports active sub-minute study as "0分")
 * - 1 min .. < 60 min: "<M>分"
 * - 1 h .. < 100 h: "<H>時間<M>分" (or "<H>時間" when exact hour)
 * - >= 100 h: "<H>時間" (omits minutes so 360px KPI cards never wrap or overflow)
 */
export function formatStudyDuration(durationMs: number): string {
  return formatStudyDurationParts(durationMs)
    .map((part) => `${part.value}${part.unit}`)
    .join('');
}
