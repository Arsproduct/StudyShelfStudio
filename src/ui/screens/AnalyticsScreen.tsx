// Analytics & Tools Hub Screen
// - Quick 1-Tap Access to Material Workflow Studio & Sync/Backup/Settings
// - GitHub Grass-Style Learning Calendar Heatmap (Light/Dark + Interactive Day Tooltip + 390px overflow-safe)
// - Concept Tag Weakness Chart & Book-Level Weakness Chart -> Direct 1-Tap Weakness Quiz Launch

import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { motion } from 'motion/react';
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  FileJson2,
  Flame,
  HelpCircle,
  Play,
  Search,
  Settings,
  Snowflake,
  Target,
  TrendingUp,
  Trophy,
} from 'lucide-react';
import { db } from '../../storage/db';
import {
  DEFAULT_APP_SETTINGS,
  type DailyStat,
  type ReviewCard,
} from '../../domain/schema';
import { FSRS_STATE, getCardRetrievability } from '../../domain/fsrs';
import {
  evaluateStreak,
  formatKpiCount,
  formatLocalDateKey,
  formatStudyDurationParts,
  getLevelFromXp,
  parseDateKeyToUtcDayNumber,
  utcDayNumberToDateKey,
} from '../../domain/gamification';
import { useAppStore } from '../../store/useAppStore';
import { SyncStatusBadge } from '../components/SyncStatusBadge';
import { TierBadge } from '../components/TierBadge';
import { playTapSound } from '../../platform/sound';
import { hapticTap } from '../../platform/haptics';

interface HeatmapCell {
  dateKey: string;
  monthLabel: string | null;
  dayOfWeek: number; // 0 (Sun) .. 6 (Sat)
  answered: number;
  correct: number;
  lectures: number;
  xp: number;
  freezeUsed: boolean;
  level: 0 | 1 | 2 | 3 | 4;
  isToday: boolean;
  isFuture: boolean;
}

interface ConceptWeaknessItem {
  tag: string;
  questionIds: string[];
  totalQuestions: number;
  attemptedCount: number;
  accuracyPct: number | null;
  avgRetentionPct: number | null;
  weaknessScore: number; // lower = weaker
  primaryBookId?: string;
}

interface BookAnalyticsItem {
  bookId: string;
  title: string;
  themeColor: string;
  score: number;
  tier: import('../../domain/schema').TierName;
  totalQuestions: number;
  attemptedCount: number;
  accuracyPct: number | null;
  avgRetentionPct: number | null;
  weakestQuestionIds: string[];
}

const HEATMAP_WEEKS = 16; // 112 days (~4 months)
const WEEKDAY_LABELS = ['日', '月', '火', '水', '木', '金', '土'] as const;

function getHeatLevel(answered: number, goal: number): 0 | 1 | 2 | 3 | 4 {
  if (answered <= 0) return 0;
  const ratio = answered / Math.max(1, goal);
  if (ratio < 0.4) return 1;
  if (ratio < 0.9) return 2;
  if (ratio < 1.6) return 3;
  return 4;
}

const HEAT_CELL_CLASSES: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: 'bg-slate-200/80 dark:bg-slate-800/90 border-slate-300/60 dark:border-slate-700/80',
  1: 'bg-emerald-200 dark:bg-emerald-950 border-emerald-300/80 dark:border-emerald-800',
  2: 'bg-emerald-400 dark:bg-emerald-800 border-emerald-500/70 dark:border-emerald-700',
  3: 'bg-emerald-500 dark:bg-emerald-600 border-emerald-600/80 dark:border-emerald-500',
  4: 'bg-emerald-700 dark:bg-emerald-400 border-emerald-800/80 dark:border-emerald-300',
};

function formatJapaneseDate(dateKey: string): string {
  const parts = dateKey.split('-').map(Number);
  if (parts.length !== 3) return dateKey;
  const d = new Date(parts[0]!, parts[1]! - 1, parts[2]!);
  return `${parts[0]}年${parts[1]}月${parts[2]}日(${WEEKDAY_LABELS[d.getDay()] ?? ''})`;
}

export function AnalyticsScreen() {
  const openWorkflow = useAppStore((s) => s.openWorkflow);
  const openSettings = useAppStore((s) => s.openSettings);
  const openGuide = useAppStore((s) => s.openGuide);
  const openBook = useAppStore((s) => s.openBook);
  const startWeaknessQuiz = useAppStore((s) => s.startWeaknessQuiz);

  const [selectedDateKey, setSelectedDateKey] = useState<string>(() =>
    formatLocalDateKey(new Date()),
  );
  const [weaknessBookFilter, setWeaknessBookFilter] = useState<string>('all');
  const [themeTab, setThemeTab] = useState<'attempted' | 'unattempted'>('attempted');
  const [themeSearch, setThemeSearch] = useState<string>('');
  const [showAllThemes, setShowAllThemes] = useState<boolean>(false);

  const liveData = useLiveQuery(async () => {
    const [books, units, reviewCards, studyLogs, dailyStats, bookScores, settingsRec] =
      await Promise.all([
        db.books.toArray(),
        db.units.toArray(),
        db.reviewCards.toArray(),
        db.studyLogs.toArray(),
        db.dailyStats.toArray(),
        db.bookScores.toArray(),
        db.settings.get('app'),
      ]);

    const activeBooks = books
      .filter((b) => b.deletedAt == null)
      .sort((a, b) => b.updatedAt - a.updatedAt);
    const activeBookIdSet = new Set(activeBooks.map((b) => b.bookId));

    return {
      books: activeBooks,
      units: units.filter((u) => u.deletedAt == null && activeBookIdSet.has(u.bookId)),
      reviewCards,
      studyLogs,
      dailyStats,
      bookScores,
      settings: settingsRec?.value
        ? { ...DEFAULT_APP_SETTINGS, ...settingsRec.value }
        : DEFAULT_APP_SETTINGS,
    };
  }, []);

  // Auto-fallback to 'all' if selected book is deleted or only 0-1 active books remain
  useEffect(() => {
    if (!liveData || weaknessBookFilter === 'all') return;
    const stillValid =
      liveData.books.length > 1 &&
      liveData.books.some((b) => b.bookId === weaknessBookFilter);
    if (!stillValid) {
      setWeaknessBookFilter('all');
      setShowAllThemes(false);
    }
  }, [liveData, weaknessBookFilter]);

  const analytics = useMemo(() => {
    if (!liveData) return null;
    const { books, units, reviewCards, studyLogs, dailyStats, bookScores, settings } =
      liveData;

    const effectiveWeaknessBookFilter =
      weaknessBookFilter !== 'all' &&
      books.length > 1 &&
      books.some((b) => b.bookId === weaknessBookFilter)
        ? weaknessBookFilter
        : 'all';

    const nowMs = Date.now();
    const todayDate = new Date(nowMs);
    const todayKey = formatLocalDateKey(todayDate);
    const todayDayNum = parseDateKeyToUtcDayNumber(todayKey);
    const todayDow = todayDate.getDay(); // 0..6

    const statMap = new Map<string, DailyStat>(dailyStats.map((s) => [s.date, s]));
    const cardMap = new Map<string, ReviewCard>(reviewCards.map((c) => [c.questionId, c]));
    const scoreMap = new Map(bookScores.map((s) => [s.bookId, s]));

    // 1. Overall KPIs
    const totalAnswered = dailyStats.reduce((s, d) => s + d.questionsAnswered, 0);
    const totalCorrect = dailyStats.reduce((s, d) => s + d.correctCount, 0);
    const overallAccuracyPct =
      totalAnswered > 0 ? Math.round((totalCorrect / totalAnswered) * 100) : null;
    const totalXp = dailyStats.reduce((s, d) => s + d.xpEarned, 0);
    const levelInfo = getLevelFromXp(totalXp);
    const totalStudyMs = dailyStats.reduce((s, d) => s + d.studyTimeMs, 0);
    const streakInfo = evaluateStreak(
      dailyStats,
      todayKey,
      settings.streakFreezes,
    );

    // 2. Build 16-week GitHub Grass Heatmap (columns = weeks, rows = Sun..Sat)
    const endDayNum = todayDayNum + (6 - todayDow); // Saturday of current week
    const totalDays = HEATMAP_WEEKS * 7;
    const startDayNum = endDayNum - totalDays + 1;

    const weeks: HeatmapCell[][] = [];
    const cellByDate = new Map<string, HeatmapCell>();
    let lastMonthSeen = -1;

    for (let w = 0; w < HEATMAP_WEEKS; w += 1) {
      const col: HeatmapCell[] = [];
      for (let dow = 0; dow < 7; dow += 1) {
        const dayNum = startDayNum + w * 7 + dow;
        const dateKey = utcDayNumberToDateKey(dayNum);
        const stat = statMap.get(dateKey);
        const monthNum = Number(dateKey.slice(5, 7));
        const isFirstRowOfNewMonth = dow === 0 && monthNum !== lastMonthSeen;
        if (isFirstRowOfNewMonth) {
          lastMonthSeen = monthNum;
        }
        const answered = stat?.questionsAnswered ?? 0;
        const cell: HeatmapCell = {
          dateKey,
          monthLabel: isFirstRowOfNewMonth ? `${monthNum}月` : null,
          dayOfWeek: dow,
          answered,
          correct: stat?.correctCount ?? 0,
          lectures: stat?.lecturesCompleted ?? 0,
          xp: stat?.xpEarned ?? 0,
          freezeUsed: Boolean(stat?.freezeUsed),
          level: dayNum > todayDayNum ? 0 : getHeatLevel(answered, settings.dailyGoal),
          isToday: dateKey === todayKey,
          isFuture: dayNum > todayDayNum,
        };
        col.push(cell);
        cellByDate.set(dateKey, cell);
      }
      weeks.push(col);
    }

    // Prevent label collision at the left edge when week 0 is only the tail of a month
    // and week 1 immediately starts the next month (1-column pitch < 2-digit month label width).
    if (weeks[0]?.[0]?.monthLabel && weeks[1]?.[0]?.monthLabel) {
      weeks[0][0].monthLabel = null;
    }

    const activeDaysLast112 = Array.from(cellByDate.values()).filter(
      (c) => !c.isFuture && (c.answered > 0 || c.lectures > 0),
    ).length;

    // 3. Per-question accuracy aggregation from studyLogs + ReviewCard
    const logStatsByQuestion = new Map<
      string,
      { attempts: number; correct: number }
    >();
    for (const log of studyLogs) {
      const acc = logStatsByQuestion.get(log.questionId) ?? { attempts: 0, correct: 0 };
      acc.attempts += 1;
      if (log.isCorrect) acc.correct += 1;
      logStatsByQuestion.set(log.questionId, acc);
    }

    // 4. Concept Tag Weakness Analysis
    const conceptMap = new Map<
      string,
      {
        questionIds: string[];
        attempted: number;
        attemptsSum: number;
        correctSum: number;
        retentionSum: number;
        retentionCount: number;
        bookIds: Set<string>;
      }
    >();

    for (const u of units) {
      if (
        effectiveWeaknessBookFilter !== 'all' &&
        u.bookId !== effectiveWeaknessBookFilter
      ) {
        continue;
      }
      for (const q of u.data.questions) {
        const tag = q.concept_tag.trim() || '未分類';
        const acc = conceptMap.get(tag) ?? {
          questionIds: [],
          attempted: 0,
          attemptsSum: 0,
          correctSum: 0,
          retentionSum: 0,
          retentionCount: 0,
          bookIds: new Set<string>(),
        };
        acc.questionIds.push(q.question_id);
        acc.bookIds.add(u.bookId);

        const card = cardMap.get(q.question_id);
        const logStat = logStatsByQuestion.get(q.question_id);
        const attempts = Math.max(card?.totalAttempts ?? 0, logStat?.attempts ?? 0);
        const correct = Math.max(card?.totalCorrect ?? 0, logStat?.correct ?? 0);

        if (attempts > 0) {
          acc.attempted += 1;
          acc.attemptsSum += attempts;
          acc.correctSum += Math.min(attempts, correct);
        }
        if (card && !(card.state === FSRS_STATE.New && card.reps === 0)) {
          acc.retentionSum += getCardRetrievability(card, nowMs);
          acc.retentionCount += 1;
        }
        conceptMap.set(tag, acc);
      }
    }

    const conceptWeaknesses: ConceptWeaknessItem[] = Array.from(conceptMap.entries())
      .map(([tag, acc]) => {
        const accuracyPct =
          acc.attemptsSum > 0
            ? Math.round((acc.correctSum / acc.attemptsSum) * 100)
            : null;
        const avgRetentionPct =
          acc.retentionCount > 0
            ? Math.round((acc.retentionSum / acc.retentionCount) * 100)
            : null;

        // Composite weakness score: lower means more urgent to practice
        const weaknessScore =
          accuracyPct !== null && avgRetentionPct !== null
            ? Math.round(accuracyPct * 0.55 + avgRetentionPct * 0.45)
            : accuracyPct !== null
              ? accuracyPct
              : avgRetentionPct !== null
                ? avgRetentionPct
                : 101; // Unattempted goes after attempted weak items

        return {
          tag,
          questionIds: acc.questionIds,
          totalQuestions: acc.questionIds.length,
          attemptedCount: acc.attempted,
          accuracyPct,
          avgRetentionPct,
          weaknessScore,
          primaryBookId: acc.bookIds.size === 1 ? Array.from(acc.bookIds)[0] : undefined,
        };
      })
      .sort((a, b) => {
        if (a.weaknessScore !== b.weaknessScore) {
          return a.weaknessScore - b.weaknessScore;
        }
        return b.totalQuestions - a.totalQuestions;
      });

    // 5. Book-Level Analytics & Weakest Questions per Book
    const bookAnalytics: BookAnalyticsItem[] = books.map((book) => {
      const bookUnits = units.filter((u) => u.bookId === book.bookId);
      const scoredQuestions: Array<{ id: string; score: number }> = [];
      let attemptedCount = 0;
      let attemptsSum = 0;
      let correctSum = 0;
      let retentionSum = 0;
      let retentionCount = 0;

      for (const u of bookUnits) {
        for (const q of u.data.questions) {
          const card = cardMap.get(q.question_id);
          const logStat = logStatsByQuestion.get(q.question_id);
          const attempts = Math.max(card?.totalAttempts ?? 0, logStat?.attempts ?? 0);
          const correct = Math.max(card?.totalCorrect ?? 0, logStat?.correct ?? 0);

          let qWeakScore = 80; // Unattempted fallback
          if (attempts > 0) {
            attemptedCount += 1;
            attemptsSum += attempts;
            correctSum += Math.min(attempts, correct);
            const accRate = Math.min(1, correct / attempts);
            const r =
              card && !(card.state === FSRS_STATE.New && card.reps === 0)
                ? getCardRetrievability(card, nowMs)
                : accRate;
            qWeakScore = accRate * 55 + r * 45;
          }
          if (card && !(card.state === FSRS_STATE.New && card.reps === 0)) {
            retentionSum += getCardRetrievability(card, nowMs);
            retentionCount += 1;
          }
          scoredQuestions.push({ id: q.question_id, score: qWeakScore });
        }
      }

      scoredQuestions.sort((a, b) => a.score - b.score);
      const scoreRec = scoreMap.get(book.bookId);

      return {
        bookId: book.bookId,
        title: book.title,
        themeColor: book.themeColor,
        score: scoreRec?.score ?? 0,
        tier: scoreRec?.tier ?? 'Unranked',
        totalQuestions: scoredQuestions.length,
        attemptedCount,
        accuracyPct:
          attemptsSum > 0 ? Math.round((correctSum / attemptsSum) * 100) : null,
        avgRetentionPct:
          retentionCount > 0
            ? Math.round((retentionSum / retentionCount) * 100)
            : null,
        weakestQuestionIds: scoredQuestions.slice(0, 10).map((q) => q.id),
      };
    });

    return {
      todayKey,
      books,
      effectiveWeaknessBookFilter,
      totalAnswered,
      overallAccuracyPct,
      totalXp,
      levelInfo,
      totalStudyMs,
      streakInfo,
      weeks,
      cellByDate,
      activeDaysLast112,
      conceptWeaknesses,
      bookAnalytics,
    };
  }, [liveData, weaknessBookFilter]);

  if (!analytics) {
    return (
      <div className="px-4 pt-5 pb-nav-safe sm:px-6 max-w-5xl mx-auto space-y-4">
        <div className="h-10 w-44 rounded-xl bg-surface border border-border animate-pulse" />
        <div className="h-24 rounded-2xl bg-surface border border-border animate-pulse" />
        <div className="h-44 rounded-2xl bg-surface border border-border animate-pulse" />
      </div>
    );
  }

  const activeCell =
    analytics.cellByDate.get(selectedDateKey) ??
    analytics.cellByDate.get(analytics.todayKey) ??
    null;

  const attemptedThemes = analytics.conceptWeaknesses.filter((i) => i.attemptedCount > 0);
  const unattemptedThemes = analytics.conceptWeaknesses.filter((i) => i.attemptedCount === 0);
  const activeThemePool =
    themeTab === 'attempted'
      ? attemptedThemes.length > 0
        ? attemptedThemes
        : unattemptedThemes
      : unattemptedThemes;
  const effectiveThemeTab =
    themeTab === 'attempted' && attemptedThemes.length === 0 && unattemptedThemes.length > 0
      ? 'unattempted'
      : themeTab;
  const normalizedQuery = themeSearch.trim().toLowerCase();
  const filteredThemes = normalizedQuery
    ? activeThemePool.filter((item) => item.tag.toLowerCase().includes(normalizedQuery))
    : activeThemePool;
  const displayedThemes = showAllThemes ? filteredThemes : filteredThemes.slice(0, 5);
  const studyDurationParts = formatStudyDurationParts(analytics.totalStudyMs);

  return (
    <div className="px-4 pt-4 pb-nav-safe sm:px-6 sm:pt-6 max-w-5xl mx-auto space-y-4 sm:space-y-5">
      {/* Header (Unified across top-level tabs; Guide lives in tool shortcuts below) */}
      <header className="min-h-[44px] flex items-center justify-between gap-3">
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-ink leading-tight">
          分析・ツール
        </h1>
        <div className="md:hidden shrink-0">
          <SyncStatusBadge compact />
        </div>
      </header>

      {/* Studio Quick Access: Compact 3-col bar on mobile, spacious cards on sm+ */}
      <section aria-label="ツールショートカット" className="grid grid-cols-3 gap-2 sm:gap-3">
        <button
          type="button"
          onClick={() => {
            playTapSound();
            hapticTap();
            openWorkflow('import');
          }}
          className="card-editorial rounded-2xl p-2.5 sm:p-4 text-center sm:text-left hover:border-brand/50 transition-colors flex flex-col sm:flex-row items-center gap-1.5 sm:gap-3 min-h-[68px]"
        >
          <div className="h-9 w-9 sm:h-11 sm:w-11 rounded-xl bg-brand-soft text-brand flex items-center justify-center shrink-0">
            <FileJson2 className="h-4.5 w-4.5 sm:h-5 sm:w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 sm:flex-1">
            <div className="text-[11px] sm:text-sm font-bold text-ink whitespace-nowrap">
              教材を追加
            </div>
            <p className="hidden sm:block text-xs text-ink-muted mt-0.5 truncate">
              ファイル読込・貼り付け
            </p>
          </div>
          <ChevronRight className="hidden sm:block h-5 w-5 text-ink-subtle shrink-0" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => {
            playTapSound();
            hapticTap();
            openSettings('learning');
          }}
          className="card-editorial rounded-2xl p-2.5 sm:p-4 text-center sm:text-left hover:border-brand/50 transition-colors flex flex-col sm:flex-row items-center gap-1.5 sm:gap-3 min-h-[68px]"
        >
          <div className="h-9 w-9 sm:h-11 sm:w-11 rounded-xl bg-elevated text-ink border border-border flex items-center justify-center shrink-0">
            <Settings className="h-4.5 w-4.5 sm:h-5 sm:w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 sm:flex-1">
            <div className="text-[11px] sm:text-sm font-bold text-ink whitespace-nowrap">
              設定・同期
            </div>
            <p className="hidden sm:block text-xs text-ink-muted mt-0.5 truncate">
              表示・スマホ同期・復元
            </p>
          </div>
          <ChevronRight className="hidden sm:block h-5 w-5 text-ink-subtle shrink-0" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => {
            playTapSound();
            hapticTap();
            openGuide('materials');
          }}
          className="card-editorial rounded-2xl p-2.5 sm:p-4 text-center sm:text-left hover:border-brand/50 transition-colors flex flex-col sm:flex-row items-center gap-1.5 sm:gap-3 min-h-[68px]"
        >
          <div className="h-9 w-9 sm:h-11 sm:w-11 rounded-xl bg-success-soft text-success flex items-center justify-center shrink-0">
            <HelpCircle className="h-4.5 w-4.5 sm:h-5 sm:w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 sm:flex-1">
            <div className="text-[11px] sm:text-sm font-bold text-ink whitespace-nowrap">
              使い方ガイド
            </div>
            <p className="hidden sm:block text-xs text-ink-muted mt-0.5 truncate">
              作り方・Q&amp;A
            </p>
          </div>
          <ChevronRight className="hidden sm:block h-5 w-5 text-ink-subtle shrink-0" aria-hidden="true" />
        </button>
      </section>

      {/* Overall KPI Strip */}
      <section
        data-testid="kpi-strip"
        className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 items-stretch"
      >
        <div
          data-testid="kpi-card"
          className="card-editorial rounded-2xl p-3 sm:p-3.5 flex flex-col justify-between gap-1 min-w-0"
        >
          <div
            data-testid="kpi-label"
            className="flex items-center gap-1.5 text-[11px] font-semibold text-ink-muted leading-4 whitespace-nowrap overflow-hidden"
          >
            <Target className="h-3.5 w-3.5 text-brand shrink-0" aria-hidden="true" />
            <span className="truncate">累計解答 / 正答率</span>
          </div>
          <div
            data-testid="kpi-value"
            className="flex items-baseline flex-nowrap whitespace-nowrap overflow-hidden text-[clamp(1.0625rem,4.4vw,1.25rem)] font-extrabold text-ink tabular-nums leading-7 tracking-tight"
          >
            <span>{formatKpiCount(analytics.totalAnswered)}</span>
            <span className="text-[11px] sm:text-xs font-bold text-ink-muted ml-0.5">問</span>
          </div>
          <div
            data-testid="kpi-sub"
            className="text-[11px] font-semibold text-success tabular-nums leading-4 whitespace-nowrap overflow-hidden"
          >
            {analytics.overallAccuracyPct !== null
              ? `正答率 ${analytics.overallAccuracyPct}%`
              : '演習待ち'}
          </div>
        </div>

        <div
          data-testid="kpi-card"
          className="card-editorial rounded-2xl p-3 sm:p-3.5 flex flex-col justify-between gap-1 min-w-0"
        >
          <div
            data-testid="kpi-label"
            className="flex items-center gap-1.5 text-[11px] font-semibold text-ink-muted leading-4 whitespace-nowrap overflow-hidden"
          >
            <Flame className="h-3.5 w-3.5 text-warning shrink-0" aria-hidden="true" />
            <span className="truncate">連続学習</span>
          </div>
          <div
            data-testid="kpi-value"
            className="flex items-baseline flex-nowrap whitespace-nowrap overflow-hidden text-[clamp(1.0625rem,4.4vw,1.25rem)] font-extrabold text-ink tabular-nums leading-7 tracking-tight"
          >
            <span>{formatKpiCount(analytics.streakInfo.currentStreak)}</span>
            <span className="text-[11px] sm:text-xs font-bold text-ink-muted ml-0.5">日</span>
          </div>
          <div
            data-testid="kpi-sub"
            className="text-[11px] font-semibold text-ink-muted tabular-nums leading-4 whitespace-nowrap overflow-hidden"
          >
            最長 {formatKpiCount(analytics.streakInfo.longestStreak)}日
          </div>
        </div>

        <div
          data-testid="kpi-card"
          className="card-editorial rounded-2xl p-3 sm:p-3.5 flex flex-col justify-between gap-1 min-w-0"
        >
          <div
            data-testid="kpi-label"
            className="flex items-center gap-1.5 text-[11px] font-semibold text-ink-muted leading-4 whitespace-nowrap overflow-hidden"
          >
            <Trophy className="h-3.5 w-3.5 text-amber-500 shrink-0" aria-hidden="true" />
            <span className="truncate">レベル / XP</span>
          </div>
          <div
            data-testid="kpi-value"
            className="flex items-baseline flex-nowrap whitespace-nowrap overflow-hidden text-[clamp(1.0625rem,4.4vw,1.25rem)] font-extrabold text-ink tabular-nums leading-7 tracking-tight"
          >
            <span className="text-xs sm:text-sm font-bold text-ink-muted mr-0.5">Lv.</span>
            <span>{formatKpiCount(analytics.levelInfo.level)}</span>
          </div>
          <div
            data-testid="kpi-sub"
            className="text-[11px] font-semibold text-ink-muted tabular-nums leading-4 whitespace-nowrap overflow-hidden"
          >
            {formatKpiCount(analytics.totalXp)} XP
          </div>
        </div>

        <div
          data-testid="kpi-card"
          className="card-editorial rounded-2xl p-3 sm:p-3.5 flex flex-col justify-between gap-1 min-w-0"
        >
          <div
            data-testid="kpi-label"
            className="flex items-center gap-1.5 text-[11px] font-semibold text-ink-muted leading-4 whitespace-nowrap overflow-hidden"
          >
            <Clock className="h-3.5 w-3.5 text-brand shrink-0" aria-hidden="true" />
            <span className="truncate">累計学習時間</span>
          </div>
          <div
            data-testid="kpi-value"
            className="flex items-baseline flex-nowrap whitespace-nowrap overflow-hidden text-[clamp(1.0625rem,4.4vw,1.25rem)] font-extrabold text-ink tabular-nums leading-7 tracking-tight"
          >
            {studyDurationParts.map((part, idx) => (
              <span key={`${part.unit}-${idx}`} className="inline-flex items-baseline">
                <span>{part.value}</span>
                <span
                  className={`text-[11px] sm:text-xs font-bold text-ink-muted ${
                    idx < studyDurationParts.length - 1 ? 'mx-0.5' : 'ml-0.5'
                  }`}
                >
                  {part.unit}
                </span>
              </span>
            ))}
          </div>
          <div
            data-testid="kpi-sub"
            className="text-[11px] font-semibold text-ink-muted tabular-nums leading-4 whitespace-nowrap overflow-hidden"
          >
            直近16週 {analytics.activeDaysLast112}日活動
          </div>
        </div>
      </section>

      {/* GitHub Grass-Style Learning Calendar Heatmap */}
      <motion.section
        data-testid="heatmap-card"
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        className="card-editorial rounded-2xl p-4 sm:p-5 space-y-3.5"
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <CalendarDays className="h-4 w-4 text-success shrink-0" aria-hidden="true" />
            <h2 className="text-sm sm:text-base font-bold text-ink">
              学習カレンダー（直近16週間）
            </h2>
          </div>

          {/* Intensity Legend */}
          <div className="flex items-center gap-1.5 text-[10px] font-medium text-ink-muted">
            <span>少</span>
            {([0, 1, 2, 3, 4] as const).map((lv) => (
              <span
                key={lv}
                className={`h-3 w-3 rounded-[3px] border ${HEAT_CELL_CLASSES[lv]}`}
                aria-hidden="true"
              />
            ))}
            <span>多</span>
          </div>
        </div>

        {/* Responsive 2-column layout on desktop so right half has zero dead space */}
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_280px] gap-4 items-start">
          {/* Fixed-Track Equal-Pitch 16-Week Grid (Fits cleanly at 360px/390px/412px/1280px with zero clipping) */}
          <div
            data-testid="heatmap-scroll-container"
            className="w-full overflow-x-auto scroll-thin pb-1"
          >
            <div
              data-testid="heatmap-grid"
              className="flex w-max mx-auto lg:mx-0 items-start gap-1.5 sm:gap-2 p-0.5"
            >
              {/* Weekday Labels (aligned 1:1 with header spacer + 7 rows across all breakpoints) */}
              <div className="flex flex-col gap-[3px] min-[390px]:gap-1 sm:gap-[5px] xl:gap-1.5 w-3 shrink-0 text-[10px] font-semibold text-ink-subtle select-none">
                <div className="h-4" aria-hidden="true" />
                {WEEKDAY_LABELS.map((w, idx) => (
                  <span
                    key={w}
                    className="h-3.5 sm:h-4 xl:h-[18px] leading-[14px] sm:leading-[16px] xl:leading-[18px] text-right"
                    style={{ opacity: idx % 2 === 1 ? 1 : 0.45 }}
                  >
                    {w}
                  </span>
                ))}
              </div>

              {/* 16 Equal-Width Week Columns (Month labels decoupled from column track width) */}
              <div
                data-testid="heatmap-weeks"
                className="grid grid-cols-[repeat(16,14px)] sm:grid-cols-[repeat(16,16px)] xl:grid-cols-[repeat(16,18px)] gap-x-[3px] min-[390px]:gap-x-1 sm:gap-x-[5px] xl:gap-x-1.5"
              >
                {analytics.weeks.map((week, wIdx) => {
                  const headerLabel = week.find((c) => c.monthLabel)?.monthLabel ?? '';
                  const isLastCol = wIdx === analytics.weeks.length - 1;
                  return (
                    <div
                      key={wIdx}
                      data-testid="heatmap-week-col"
                      data-week-index={wIdx}
                      data-month-label={headerLabel}
                      className="flex flex-col gap-[3px] min-[390px]:gap-1 sm:gap-[5px] xl:gap-1.5 w-3.5 sm:w-4 xl:w-[18px] min-w-0"
                    >
                      <div className="relative h-4 w-full overflow-visible">
                        {headerLabel && (
                          <span
                            data-testid="heatmap-month-label"
                            className={`absolute top-0 ${
                              isLastCol ? 'right-0 text-right' : 'left-0 text-left'
                            } text-[10px] font-semibold text-ink-muted whitespace-nowrap leading-4 pointer-events-none select-none`}
                          >
                            {headerLabel}
                          </span>
                        )}
                      </div>
                      {week.map((cell) => {
                        const isSelected = cell.dateKey === selectedDateKey;
                        return (
                          <button
                            key={cell.dateKey}
                            type="button"
                            disabled={cell.isFuture}
                            onClick={() => {
                              playTapSound();
                              setSelectedDateKey(cell.dateKey);
                            }}
                            title={`${cell.dateKey}: ${cell.answered}問解答 / ${cell.xp} XP`}
                            aria-label={`${cell.dateKey} 解答${cell.answered}問`}
                            className={`h-3.5 w-3.5 sm:h-4 sm:w-4 xl:h-[18px] xl:w-[18px] rounded-[3px] border transition-transform ${
                              cell.isFuture
                                ? 'opacity-20 bg-elevated border-border cursor-default'
                                : `${HEAT_CELL_CLASSES[cell.level]} hover:scale-125`
                            } ${
                              isSelected
                                ? 'ring-2 ring-brand ring-offset-1 ring-offset-surface'
                                : cell.isToday
                                  ? 'ring-1 ring-ink/50'
                                  : ''
                            }`}
                          />
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Selected Day Detail Panel */}
          {activeCell && (
            <div className="rounded-xl bg-elevated border border-border p-3.5 space-y-2 text-xs">
              <div className="font-bold text-ink flex items-center gap-2 flex-wrap">
                <span className="whitespace-nowrap">{formatJapaneseDate(activeCell.dateKey)}</span>
                {activeCell.isToday && (
                  <span className="px-1.5 py-0.5 rounded-md bg-brand-soft text-brand text-[10px] font-bold">
                    今日
                  </span>
                )}
                {activeCell.freezeUsed && (
                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300 text-[10px] font-bold">
                    <Snowflake className="h-3 w-3" aria-hidden="true" />
                    継続保護
                  </span>
                )}
              </div>
              <div className="flex items-center lg:flex-col lg:items-start gap-3 lg:gap-1.5 text-ink-muted tabular-nums flex-wrap">
                <span>
                  解答 <strong className="text-ink">{activeCell.answered}</strong>問
                  {activeCell.answered > 0
                    ? `（正答率 ${Math.round((activeCell.correct / activeCell.answered) * 100)}%）`
                    : ''}
                </span>
                {activeCell.lectures > 0 && (
                  <span>
                    講義 <strong className="text-ink">{activeCell.lectures}</strong>単元
                  </span>
                )}
                <span className="font-bold text-brand">+{activeCell.xp} XP</span>
              </div>
            </div>
          )}
        </div>
      </motion.section>

      {/* Theme-Based Weakness Chart (Top 5 Default + Attempted/Unattempted Tabs + Search) */}
      <section
        data-testid="theme-weakness-card"
        className="card-editorial rounded-2xl p-4 sm:p-5 space-y-2.5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-ink flex items-center gap-1.5">
              <TrendingUp className="h-4 w-4 text-danger shrink-0" aria-hidden="true" />
              <span className="truncate">テーマ別の弱点</span>
            </h2>
            <p className="text-[11px] sm:text-xs text-ink-muted mt-0.5 text-pretty">
              タップして苦手なテーマだけ演習できます
            </p>
          </div>

          {analytics.books.length > 1 && (
            <label
              data-testid="weakness-book-filter-wrap"
              className="flex items-center gap-2 min-h-[44px] px-3 rounded-xl bg-elevated border border-border focus-within:border-brand text-xs w-full sm:w-auto sm:min-w-[220px] sm:max-w-[320px] transition-colors shrink-0"
            >
              <BookOpen className="h-4 w-4 text-ink-muted shrink-0" aria-hidden="true" />
              <span className="text-ink-muted font-semibold shrink-0">教材</span>
              <select
                data-testid="weakness-book-filter"
                aria-label="弱点チャートの教材絞り込み"
                value={analytics.effectiveWeaknessBookFilter}
                onChange={(e) => {
                  playTapSound();
                  setWeaknessBookFilter(e.target.value);
                  setShowAllThemes(false);
                }}
                className="flex-1 min-w-0 bg-transparent text-ink font-semibold focus:outline-none py-2 truncate"
              >
                <option value="all" className="bg-surface text-ink">
                  すべての教材
                </option>
                {analytics.books.map((b) => (
                  <option key={b.bookId} value={b.bookId} className="bg-surface text-ink">
                    {b.title}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        {analytics.conceptWeaknesses.length === 0 ? (
          <p className="text-xs text-ink-muted py-4 text-center">
            登録済みの問題がまだありません。教材を追加して演習を始めましょう。
          </p>
        ) : (
          <div className="space-y-2">
            {/* Attempted / Unattempted Tabs + Inline Search (when > 8 themes) */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <div
                role="tablist"
                aria-label="テーマ表示切替"
                className="grid grid-cols-2 gap-1 p-0.5 rounded-xl bg-elevated border border-border w-full sm:w-auto sm:min-w-[240px]"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={effectiveThemeTab === 'attempted'}
                  onClick={() => {
                    playTapSound();
                    setThemeTab('attempted');
                    setShowAllThemes(false);
                  }}
                  className={`min-h-[44px] px-3 rounded-lg text-xs font-bold transition-colors tabular-nums whitespace-nowrap ${
                    effectiveThemeTab === 'attempted'
                      ? 'bg-surface dark:bg-slate-700 text-brand dark:text-white border border-border dark:border-slate-500/70 shadow-xs'
                      : 'text-ink-muted hover:text-ink border border-transparent'
                  }`}
                >
                  要強化（{attemptedThemes.length}）
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={effectiveThemeTab === 'unattempted'}
                  onClick={() => {
                    playTapSound();
                    setThemeTab('unattempted');
                    setShowAllThemes(false);
                  }}
                  className={`min-h-[44px] px-3 rounded-lg text-xs font-bold transition-colors tabular-nums whitespace-nowrap ${
                    effectiveThemeTab === 'unattempted'
                      ? 'bg-surface dark:bg-slate-700 text-brand dark:text-white border border-border dark:border-slate-500/70 shadow-xs'
                      : 'text-ink-muted hover:text-ink border border-transparent'
                  }`}
                >
                  未演習（{unattemptedThemes.length}）
                </button>
              </div>

              {(activeThemePool.length > 8 || themeSearch.length > 0) && (
                <label className="flex items-center gap-2 min-h-[44px] px-3 rounded-xl bg-elevated border border-border focus-within:border-brand flex-1 transition-colors">
                  <Search className="h-4 w-4 text-ink-subtle shrink-0" aria-hidden="true" />
                  <input
                    type="search"
                    value={themeSearch}
                    onChange={(e) => {
                      setThemeSearch(e.target.value);
                      setShowAllThemes(false);
                    }}
                    placeholder="テーマを検索..."
                    aria-label="テーマを検索"
                    className="flex-1 min-w-0 bg-transparent text-xs text-ink placeholder:text-ink-subtle focus:outline-none"
                  />
                </label>
              )}
            </div>

            {displayedThemes.length === 0 ? (
              <p className="text-xs text-ink-muted py-4 text-center">
                該当するテーマがありません。
              </p>
            ) : (
              <div className="space-y-1.5">
                {displayedThemes.map((item) => {
                  const metricPct =
                    item.accuracyPct ?? item.avgRetentionPct ?? null;
                  const isWeak = metricPct !== null && metricPct < 70;
                  const isMid = metricPct !== null && metricPct >= 70 && metricPct < 85;
                  const barColor =
                    metricPct === null
                      ? 'bg-border-strong'
                      : isWeak
                        ? 'bg-danger'
                        : isMid
                          ? 'bg-warning'
                          : 'bg-success';

                  return (
                    <button
                      key={item.tag}
                      type="button"
                      onClick={() => {
                        playTapSound();
                        hapticTap();
                        startWeaknessQuiz(
                          item.tag,
                          item.questionIds.slice(0, 15),
                          analytics.effectiveWeaknessBookFilter !== 'all'
                            ? analytics.effectiveWeaknessBookFilter
                            : item.primaryBookId,
                        );
                      }}
                      className="w-full min-h-[48px] px-3 py-1.5 rounded-xl bg-elevated/70 hover:bg-elevated border border-border hover:border-brand/40 text-left transition-colors space-y-1"
                    >
                      {/* Row 1: Full-width Theme Name (2 lines max, zero truncation) */}
                      <div className="text-xs sm:text-sm font-bold text-ink line-clamp-2 leading-tight">
                        {item.tag}
                      </div>

                      {/* Row 2: Metrics + Action */}
                      <div className="flex items-center justify-between gap-2 text-[11px] sm:text-xs tabular-nums">
                        <div className="flex items-center gap-2 text-ink-muted flex-wrap">
                          <span>{item.totalQuestions}問</span>
                          <span
                            className={`font-bold ${
                              metricPct === null
                                ? 'text-ink-subtle'
                                : isWeak
                                  ? 'text-danger'
                                  : isMid
                                    ? 'text-warning'
                                    : 'text-success'
                            }`}
                          >
                            {item.accuracyPct !== null
                              ? `正答 ${item.accuracyPct}%`
                              : '未演習'}
                          </span>
                          {item.avgRetentionPct !== null && (
                            <span className="text-[11px] text-ink-muted">
                              定着率 {item.avgRetentionPct}%
                            </span>
                          )}
                        </div>
                        <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-brand shrink-0">
                          <Play className="h-3 w-3 fill-current" aria-hidden="true" />
                          演習
                        </span>
                      </div>

                      {/* Progress Bar */}
                      <div className="h-1 rounded-full bg-surface overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-[width] duration-300 ${barColor}`}
                          style={{
                            width: `${metricPct !== null ? Math.max(5, metricPct) : 0}%`,
                          }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {filteredThemes.length > 5 && (
              <button
                type="button"
                onClick={() => {
                  playTapSound();
                  setShowAllThemes((v) => !v);
                }}
                className="w-full min-h-[44px] rounded-xl border border-border bg-elevated hover:border-border-strong text-xs font-bold text-brand inline-flex items-center justify-center gap-1.5 transition-colors tabular-nums"
              >
                {showAllThemes ? (
                  <>
                    <span>上位5件に戻す</span>
                    <ChevronUp className="h-4 w-4" aria-hidden="true" />
                  </>
                ) : (
                  <>
                    <span>すべて見る（残り {filteredThemes.length - 5}件）</span>
                    <ChevronDown className="h-4 w-4" aria-hidden="true" />
                  </>
                )}
              </button>
            )}
          </div>
        )}
      </section>

      {/* Material-Level Performance & Weakness Chart */}
      <section className="card-editorial rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex items-center gap-2">
          <BookOpen className="h-4 w-4 text-brand shrink-0" aria-hidden="true" />
          <h2 className="text-sm sm:text-base font-bold text-ink">
            教材ごとの学習状況
          </h2>
        </div>

        {analytics.bookAnalytics.length === 0 ? (
          <p className="text-xs text-ink-muted py-4 text-center">
            登録されている教材がありません。
          </p>
        ) : (
          <div className="space-y-3">
            {analytics.bookAnalytics.map((book) => {
              const coveragePct =
                book.totalQuestions > 0
                  ? Math.round((book.attemptedCount / book.totalQuestions) * 100)
                  : 0;

              return (
                <div
                  key={book.bookId}
                  className="rounded-xl bg-elevated/70 border border-border p-3.5 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        playTapSound();
                        openBook(book.bookId);
                      }}
                      className="min-w-0 flex-1 min-h-[44px] -my-1.5 py-1 text-left group flex items-center gap-2"
                    >
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: book.themeColor }}
                        aria-hidden="true"
                      />
                      <span className="text-sm font-bold text-ink group-hover:text-brand transition-colors line-clamp-2 leading-snug flex-1 min-w-0">
                        {book.title}
                      </span>
                      <ArrowRight
                        className="h-3.5 w-3.5 text-ink-subtle group-hover:text-brand shrink-0"
                        aria-hidden="true"
                      />
                    </button>

                    <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0 pl-4.5 sm:pl-0">
                      <span className="text-xs font-extrabold text-ink tabular-nums whitespace-nowrap">
                        {book.score} pt
                      </span>
                      <TierBadge tier={book.tier} size="sm" />
                    </div>
                  </div>

                  {/* Metrics Row */}
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-lg bg-surface border border-border py-1.5 px-2">
                      <div className="text-[10px] text-ink-muted font-medium">正答率</div>
                      <div className="text-xs sm:text-sm font-extrabold text-ink tabular-nums">
                        {book.accuracyPct !== null ? `${book.accuracyPct}%` : '--'}
                      </div>
                    </div>
                    <div className="rounded-lg bg-surface border border-border py-1.5 px-2">
                      <div className="text-[10px] text-ink-muted font-medium">平均定着率</div>
                      <div className="text-xs sm:text-sm font-extrabold text-ink tabular-nums">
                        {book.avgRetentionPct !== null ? `${book.avgRetentionPct}%` : '--'}
                      </div>
                    </div>
                    <div className="rounded-lg bg-surface border border-border py-1.5 px-2">
                      <div className="text-[10px] text-ink-muted font-medium">網羅率</div>
                      <div className="text-xs sm:text-sm font-extrabold text-ink tabular-nums">
                        {coveragePct}%
                      </div>
                    </div>
                  </div>

                  {/* Weakness Launch CTA (w-full on mobile, right-aligned sm:w-auto on desktop) */}
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={book.weakestQuestionIds.length === 0}
                      onClick={() => {
                        playTapSound();
                        hapticTap();
                        startWeaknessQuiz(
                          book.title,
                          book.weakestQuestionIds,
                          book.bookId,
                        );
                      }}
                      className="w-full sm:w-auto min-h-[44px] px-4 rounded-xl bg-brand-soft hover:bg-brand/15 border border-brand/30 text-brand text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                      <span className="tabular-nums">
                        弱点集中演習（{book.weakestQuestionIds.length}問）
                      </span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
