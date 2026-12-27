// Home Screen (Today): Daily Mission Ring, One-Tap Resume, Smart FSRS Review, 7-Day Activity

import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { motion } from 'motion/react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Flame,
  HelpCircle,
  Moon,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Sun,
  Trophy,
  X,
} from 'lucide-react';
import { db } from '../../storage/db';
import { createSampleBookUnits } from '../../storage/sampleBook';
import { updateAppSettings, upsertUnitsBulk } from '../../storage/repository';
import {
  DEFAULT_APP_SETTINGS,
  type BookRecord,
  type DailyStat,
  type UnitRecord,
} from '../../domain/schema';
import {
  buildReviewQueue,
  collectActiveQuestionIds,
  filterActiveReviewCards,
} from '../../domain/fsrs';
import {
  evaluateDailyRing,
  evaluateStreak,
  formatLocalDateKey,
  getLevelFromXp,
  parseDateKeyToUtcDayNumber,
  utcDayNumberToDateKey,
} from '../../domain/gamification';
import { useAppStore } from '../../store/useAppStore';
import { StreakRing } from '../components/StreakRing';
import { SyncStatusBadge } from '../components/SyncStatusBadge';
import { TierBadge } from '../components/TierBadge';
import { playTapSound } from '../../platform/sound';
import { hapticTap } from '../../platform/haptics';

const WEEKDAY_JA = ['日', '月', '火', '水', '木', '金', '土'] as const;

function getGreeting(hour: number): string {
  if (hour < 5) return 'こんばんは';
  if (hour < 11) return 'おはようございます';
  if (hour < 18) return 'こんにちは';
  return 'こんばんは';
}

function formatJapaneseToday(date: Date): string {
  const m = date.getMonth() + 1;
  const d = date.getDate();
  const w = WEEKDAY_JA[date.getDay()] ?? '';
  return `${m}月${d}日(${w})`;
}

interface DayBarItem {
  dateKey: string;
  weekday: string;
  shortDate: string;
  answered: number;
  correct: number;
  xp: number;
  isToday: boolean;
  goalMet: boolean;
}

interface ResumeTarget {
  book: BookRecord;
  unit: UnitRecord;
  subtitle: string;
  primaryAction: 'lecture' | 'quiz';
  primaryLabel: string;
  lectureDone: boolean;
}

export function HomeScreen() {
  const openBook = useAppStore((s) => s.openBook);
  const openLecture = useAppStore((s) => s.openLecture);
  const startUnitQuiz = useAppStore((s) => s.startUnitQuiz);
  const startReviewQuiz = useAppStore((s) => s.startReviewQuiz);
  const selectTab = useAppStore((s) => s.selectTab);
  const openWorkflow = useAppStore((s) => s.openWorkflow);
  const openGuide = useAppStore((s) => s.openGuide);
  const pushToast = useAppStore((s) => s.pushToast);
  const [seedingSample, setSeedingSample] = useState(false);

  const handleLoadSample = async () => {
    setSeedingSample(true);
    try {
      const sampleUnits = createSampleBookUnits();
      await upsertUnitsBulk(sampleUnits);
      pushToast('サンプル教材を読み込みました', 'success');
    } catch {
      pushToast('サンプル教材の読み込みに失敗しました', 'danger');
    } finally {
      setSeedingSample(false);
    }
  };

  const [guideBannerDismissed, setGuideBannerDismissed] = useState<boolean>(() => {
    try {
      return typeof localStorage !== 'undefined' &&
        localStorage.getItem('studyshelf_guide_banner_dismissed_v3') === '1';
    } catch {
      return false;
    }
  });

  const handleDismissGuideBanner = () => {
    playTapSound();
    setGuideBannerDismissed(true);
    try {
      localStorage.setItem('studyshelf_guide_banner_dismissed_v3', '1');
    } catch {
      // Ignore storage error
    }
  };

  const liveData = useLiveQuery(async () => {
    const [
      books,
      units,
      reviewCards,
      studyLogs,
      dailyStats,
      completedLectures,
      bookScores,
      settingsRec,
    ] = await Promise.all([
      db.books.toArray(),
      db.units.toArray(),
      db.reviewCards.toArray(),
      db.studyLogs.orderBy('answeredAt').reverse().limit(50).toArray(),
      db.dailyStats.toArray(),
      db.completedLectures.toArray(),
      db.bookScores.toArray(),
      db.settings.get('app'),
    ]);

    const activeBooks = books
      .filter((b) => b.deletedAt == null)
      .sort((a, b) => b.updatedAt - a.updatedAt);
    const activeUnits = units.filter((u) => u.deletedAt == null);

    return {
      books: activeBooks,
      units: activeUnits,
      reviewCards,
      recentLogs: studyLogs,
      dailyStats,
      completedLectures,
      bookScores,
      settings: settingsRec?.value ?? DEFAULT_APP_SETTINGS,
    };
  }, []);

  const now = new Date();
  const nowMs = now.getTime();
  const todayKey = formatLocalDateKey(now);

  const derived = useMemo(() => {
    if (!liveData) return null;
    const {
      books,
      units,
      reviewCards,
      recentLogs,
      dailyStats,
      completedLectures,
      bookScores,
      settings,
    } = liveData;

    const statsByDate = new Map<string, DailyStat>(
      dailyStats.map((s) => [s.date, s]),
    );
    const todayStat = statsByDate.get(todayKey);
    const dailyRing = evaluateDailyRing(todayStat, settings.dailyGoal, todayKey);
    const streak = evaluateStreak(dailyStats, todayKey, settings.streakFreezes);
    const totalXp = dailyStats.reduce((sum, s) => sum + s.xpEarned, 0);
    const levelInfo = getLevelFromXp(totalXp);

    const activeQuestionIds = collectActiveQuestionIds(books, units);
    const activeReviewCards = filterActiveReviewCards(reviewCards, activeQuestionIds);

    const allDueQueue = buildReviewQueue(activeReviewCards, nowMs, {
      mode: settings.reviewQueueMode,
      limit: 999,
      targetRetention: settings.targetRetention,
    });
    const sessionReviewQueue = allDueQueue.slice(0, settings.reviewSessionLimit);

    // Build 7-day activity window ending today
    const todayDayNum = parseDateKeyToUtcDayNumber(todayKey);
    const weekDays: DayBarItem[] = [];
    for (let offset = 6; offset >= 0; offset -= 1) {
      const dayNum = todayDayNum - offset;
      const dateKey = utcDayNumberToDateKey(dayNum);
      const stat = statsByDate.get(dateKey);
      const parts = dateKey.split('-').map(Number);
      const localDate = new Date(parts[0] ?? 2026, (parts[1] ?? 1) - 1, parts[2] ?? 1);
      const answered = stat?.questionsAnswered ?? 0;
      weekDays.push({
        dateKey,
        weekday: WEEKDAY_JA[localDate.getDay()] ?? '',
        shortDate: `${parts[1]}/${parts[2]}`,
        answered,
        correct: stat?.correctCount ?? 0,
        xp: stat?.xpEarned ?? 0,
        isToday: offset === 0,
        goalMet: answered >= settings.dailyGoal,
      });
    }

    const weekTotalAnswered = weekDays.reduce((sum, d) => sum + d.answered, 0);
    const weekTotalCorrect = weekDays.reduce((sum, d) => sum + d.correct, 0);
    const weekAccuracy =
      weekTotalAnswered > 0
        ? Math.round((weekTotalCorrect / weekTotalAnswered) * 100)
        : null;
    const maxBarValue = Math.max(
      settings.dailyGoal,
      ...weekDays.map((d) => d.answered),
      1,
    );

    // Determine one-tap resume target
    const bookMap = new Map(books.map((b) => [b.bookId, b]));
    const unitMap = new Map(units.map((u) => [u.unitId, u]));
    const completedLectureSet = new Set(completedLectures.map((l) => l.unitId));
    const scoreMap = new Map(bookScores.map((s) => [s.bookId, s]));

    let resumeTarget: ResumeTarget | null = null;
    const latestLog = recentLogs.find(
      (log) => bookMap.has(log.bookId) && unitMap.has(log.unitId),
    );
    const latestLecture = [...completedLectures]
      .sort((a, b) => b.completedAt - a.completedAt)
      .find((lec) => bookMap.has(lec.bookId) && unitMap.has(lec.unitId));

    if (latestLog && (!latestLecture || latestLog.answeredAt >= latestLecture.completedAt)) {
      const book = bookMap.get(latestLog.bookId)!;
      const unit = unitMap.get(latestLog.unitId)!;
      resumeTarget = {
        book,
        unit,
        subtitle: '前回解いた単元を続けて演習',
        primaryAction: 'quiz',
        primaryLabel: '演習を再開',
        lectureDone: completedLectureSet.has(unit.unitId),
      };
    } else if (latestLecture) {
      const book = bookMap.get(latestLecture.bookId)!;
      const unit = unitMap.get(latestLecture.unitId)!;
      resumeTarget = {
        book,
        unit,
        subtitle: '講義完了済み · 確認演習へ進みましょう',
        primaryAction: 'quiz',
        primaryLabel: '確認演習へ',
        lectureDone: true,
      };
    } else if (books.length > 0) {
      const firstBook = books[0]!;
      const bookUnits = units
        .filter((u) => u.bookId === firstBook.bookId)
        .sort((a, b) => {
          const p = (a.data.part?.order ?? 0) - (b.data.part?.order ?? 0);
          if (p !== 0) return p;
          const c = (a.data.chapter?.order ?? 0) - (b.data.chapter?.order ?? 0);
          if (c !== 0) return c;
          return a.data.unit.order - b.data.unit.order;
        });
      const firstUnit = bookUnits[0];
      if (firstUnit) {
        resumeTarget = {
          book: firstBook,
          unit: firstUnit,
          subtitle: 'まずは講義から始めましょう',
          primaryAction: 'lecture',
          primaryLabel: '講義を始める',
          lectureDone: completedLectureSet.has(firstUnit.unitId),
        };
      }
    }

    return {
      books,
      units,
      settings,
      dailyRing,
      streak,
      levelInfo,
      allDueQueue,
      sessionReviewQueue,
      weekDays,
      weekTotalAnswered,
      weekAccuracy,
      maxBarValue,
      resumeTarget,
      scoreMap,
    };
  }, [liveData, nowMs, todayKey]);

  const handleToggleTheme = async () => {
    playTapSound();
    hapticTap();
    const isCurrentlyDark =
      typeof document !== 'undefined' &&
      document.documentElement.classList.contains('dark');
    await updateAppSettings({ theme: isCurrentlyDark ? 'light' : 'dark' });
  };

  if (!derived) {
    return (
      <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-4 animate-pulse">
        <div className="h-12 w-56 rounded-xl bg-border/60" />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="h-44 rounded-2xl bg-border/50" />
          <div className="h-44 rounded-2xl bg-border/50" />
        </div>
        <div className="h-36 rounded-2xl bg-border/50" />
      </div>
    );
  }

  const {
    books,
    settings,
    dailyRing,
    streak,
    levelInfo,
    allDueQueue,
    sessionReviewQueue,
    weekDays,
    weekTotalAnswered,
    weekAccuracy,
    maxBarValue,
    resumeTarget,
    scoreMap,
  } = derived;

  const isDarkActive =
    settings.theme === 'dark' ||
    (settings.theme === 'system' &&
      typeof document !== 'undefined' &&
      document.documentElement.classList.contains('dark'));

  return (
    <div className="px-4 pt-4 pb-nav-safe sm:px-6 sm:pt-6 max-w-5xl mx-auto space-y-5">
      {/* Top Header */}
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-ink-muted whitespace-nowrap">
            <span className="whitespace-nowrap">{formatJapaneseToday(now)}</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 text-brand font-bold tabular-nums whitespace-nowrap">
              <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Lv.{levelInfo.level}
            </span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-ink mt-0.5 whitespace-nowrap">
            {getGreeting(now.getHours())}
          </h1>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="md:hidden">
            <SyncStatusBadge compact />
          </div>
          <button
            type="button"
            onClick={() => {
              playTapSound();
              openGuide('study');
            }}
            aria-label="使い方ガイドを開く"
            className="min-w-[44px] min-h-[44px] rounded-xl border border-border bg-surface hover:bg-elevated flex items-center justify-center text-ink-muted hover:text-brand transition-colors"
          >
            <HelpCircle className="h-5 w-5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => void handleToggleTheme()}
            aria-label={isDarkActive ? 'ライトモードに切替' : 'ダークモードに切替'}
            className="min-w-[44px] min-h-[44px] rounded-xl border border-border bg-surface hover:bg-elevated flex items-center justify-center text-ink-muted hover:text-ink transition-colors"
          >
            {isDarkActive ? (
              <Sun className="h-5 w-5 text-amber-400" aria-hidden="true" />
            ) : (
              <Moon className="h-5 w-5" aria-hidden="true" />
            )}
          </button>
        </div>
      </header>

      {/* First-View Empty State when 0 Books */}
      {books.length === 0 && (
        <section className="card-editorial rounded-2xl p-6 text-center space-y-4">
          <div className="h-12 w-12 rounded-2xl bg-brand-soft text-brand flex items-center justify-center mx-auto">
            <BookOpen className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="max-w-sm mx-auto space-y-1.5">
            <h2 className="text-lg font-bold text-ink text-balance">
              最初の教材を追加しましょう
            </h2>
            <p className="text-xs sm:text-sm text-ink-muted leading-relaxed text-pretty">
              教材ファイルを取り込むか、サンプル教材ですぐに学習を試せます。
            </p>
          </div>
          <div className="flex flex-col gap-2.5 max-w-xs mx-auto pt-1">
            <button
              type="button"
              onClick={() => {
                playTapSound();
                openWorkflow('import');
              }}
              className="w-full min-h-[48px] px-5 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 shadow-xs transition-colors"
            >
              <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>教材を追加</span>
            </button>
            <button
              type="button"
              disabled={seedingSample}
              onClick={() => void handleLoadSample()}
              className="w-full min-h-[48px] px-5 rounded-xl border border-border bg-elevated hover:border-border-strong text-ink text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
            >
              <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>サンプル教材を試す</span>
            </button>
          </div>
        </section>
      )}

      {/* First-Time Onboarding Guide Banner (Dismissible) */}
      {!guideBannerDismissed && (
        <section
          aria-label="はじめての使い方案内"
          className="rounded-2xl border border-brand/25 bg-brand-soft/60 p-3.5 sm:px-4 sm:py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <div className="h-9 w-9 rounded-xl bg-surface border border-brand/20 text-brand flex items-center justify-center shrink-0 mt-0.5">
              <HelpCircle className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs sm:text-sm font-bold text-ink leading-snug text-balance">
                はじめての使い方ガイド
              </div>
              <p className="text-xs text-ink-muted leading-relaxed mt-0.5 text-pretty">
                教材の追加方法や学習のコツ、スマホ同期の手順を確認できます。
              </p>
            </div>
            <button
              type="button"
              onClick={handleDismissGuideBanner}
              aria-label="使い方案内を閉じる"
              className="sm:hidden min-w-[44px] min-h-[44px] -mt-1 -mr-1 rounded-xl text-ink-muted hover:text-ink hover:bg-surface/80 flex items-center justify-center transition-colors shrink-0"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                playTapSound();
                openGuide('materials');
              }}
              className="w-full sm:w-auto min-h-[44px] px-4 rounded-xl bg-brand hover:bg-brand-hover text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <span>ガイドを見る</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={handleDismissGuideBanner}
              aria-label="使い方案内を閉じる"
              className="hidden sm:flex min-w-[44px] min-h-[44px] rounded-xl text-ink-muted hover:text-ink hover:bg-surface/80 items-center justify-center transition-colors"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </section>
      )}

      {/* Primary Hero Grid: Today's Mission + One-Tap Resume */}
      {books.length > 0 && (
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* 1. Today's Mission Card */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2 }}
            className="card-editorial rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-ink tracking-tight flex items-center gap-2">
                <Flame className="h-4 w-4 text-amber-500" aria-hidden="true" />
                今日のミッション
              </h2>
              <span className="text-xs font-semibold text-ink-muted tabular-nums whitespace-nowrap">
                累計 {levelInfo.totalXp.toLocaleString()} XP
              </span>
            </div>

            <StreakRing
              answered={dailyRing.answered}
              goal={dailyRing.goal}
              completed={dailyRing.completed}
              currentStreak={streak.currentStreak}
              freezesAvailable={streak.freezesAvailable}
              streakAtRisk={streak.streakAtRisk}
            />

            {/* Level XP Progress Bar */}
            <div className="pt-2 border-t border-border/80 space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-ink-muted">
                  Lv.{levelInfo.level} 次のレベルまで
                </span>
                <span className="font-medium text-ink-muted tabular-nums">
                  {levelInfo.currentLevelXp} / {levelInfo.requiredForNextLevel} XP
                </span>
              </div>
              <div className="h-2 rounded-full bg-elevated overflow-hidden border border-border/60">
                <div
                  className="h-full rounded-full bg-brand transition-[width] duration-300"
                  style={{ width: `${Math.round(levelInfo.progress * 100)}%` }}
                />
              </div>
            </div>
          </motion.div>

          {/* 2. One-Tap Resume Card */}
          {resumeTarget && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2, delay: 0.04 }}
              className="card-editorial rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-4 relative overflow-hidden"
            >
              <div
                className="absolute inset-x-0 top-0 h-1"
                style={{ backgroundColor: resumeTarget.book.themeColor }}
              />

              <div className="space-y-2.5 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold tracking-wide text-brand">
                    前回の続きから
                  </span>
                  <span
                    className="inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-semibold text-white truncate max-w-[160px]"
                    style={{ backgroundColor: resumeTarget.book.themeColor }}
                  >
                    {resumeTarget.book.shortTitle}
                  </span>
                </div>

                <div className="min-w-0">
                  <div className="text-xs font-medium text-ink-muted tabular-nums">
                    単元 {resumeTarget.unit.data.unit.unit_number}
                    {resumeTarget.unit.data.unit.estimated_study_minutes
                      ? ` · 約${resumeTarget.unit.data.unit.estimated_study_minutes}分`
                      : ''}
                  </div>
                  <h2 className="text-base sm:text-lg font-bold text-ink leading-snug mt-0.5 line-clamp-2 text-balance">
                    {resumeTarget.unit.data.unit.title}
                  </h2>
                  <p className="text-xs text-ink-muted mt-1 text-pretty">
                    {resumeTarget.subtitle}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    hapticTap();
                    if (resumeTarget.primaryAction === 'lecture') {
                      openLecture(resumeTarget.book.bookId, resumeTarget.unit.unitId);
                    } else {
                      startUnitQuiz(
                        resumeTarget.book.bookId,
                        resumeTarget.unit.unitId,
                        resumeTarget.unit.data.unit.title,
                      );
                    }
                  }}
                  className="min-h-[48px] px-3.5 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-bold flex items-center justify-center gap-1.5 shadow-xs transition-colors"
                >
                  {resumeTarget.primaryAction === 'lecture' ? (
                    <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
                  ) : (
                    <Play className="h-4 w-4 shrink-0 fill-current" aria-hidden="true" />
                  )}
                  <span className="whitespace-nowrap">{resumeTarget.primaryLabel}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    openBook(resumeTarget.book.bookId);
                  }}
                  className="min-h-[48px] px-3.5 rounded-xl border border-border bg-elevated hover:border-border-strong text-ink text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <span className="whitespace-nowrap">ロードマップ</span>
                  <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                </button>
              </div>
            </motion.div>
          )}
        </section>
      )}

      {/* 3. Today's Review Card (Shown only when books exist) */}
      {books.length > 0 && (
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, delay: 0.08 }}
          className="card-editorial rounded-2xl p-4 sm:p-5"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5 min-w-0">
              <div
                className={`h-11 w-11 rounded-2xl flex items-center justify-center shrink-0 ${
                  allDueQueue.length > 0
                    ? 'bg-brand-soft text-brand'
                    : 'bg-success-soft text-success'
                }`}
              >
                {allDueQueue.length > 0 ? (
                  <RotateCcw className="h-5 w-5" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                )}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-base font-bold text-ink tracking-tight text-balance">
                    今日の復習
                  </h2>
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-elevated border border-border text-ink-muted whitespace-nowrap">
                    {settings.reviewQueueMode === 'rehab' ? '思い出しやすい順' : '忘れかけ優先'}
                  </span>
                </div>

                {allDueQueue.length > 0 ? (
                  <p className="text-xs sm:text-sm text-ink-muted mt-1 leading-relaxed text-pretty">
                    復習待ちが{' '}
                    <strong className="text-ink font-bold tabular-nums">
                      {allDueQueue.length}問
                    </strong>{' '}
                    あります。
                    {allDueQueue.length > settings.reviewSessionLimit
                      ? `まずは ${sessionReviewQueue.length}問 から始めましょう。`
                      : '記憶が新しいうちに定着させましょう。'}
                  </p>
                ) : (
                  <p className="text-xs sm:text-sm text-ink-muted mt-1 leading-relaxed text-pretty">
                    今日の復習はありません。新しい単元の講義や演習に進みましょう。
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {allDueQueue.length > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    hapticTap();
                    startReviewQuiz({
                      questionIds: sessionReviewQueue.map((item) => item.card.questionId),
                      targetCount: sessionReviewQueue.length,
                      title: `今日の復習（${sessionReviewQueue.length}問）`,
                    });
                  }}
                  className="w-full sm:w-auto sm:min-w-[160px] min-h-[48px] px-5 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-bold flex items-center justify-center gap-2 shadow-xs transition-colors whitespace-nowrap tabular-nums"
                >
                  <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                  <span>復習を始める（{sessionReviewQueue.length}問）</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => selectTab('review')}
                  className="w-full sm:w-auto sm:min-w-[160px] min-h-[44px] px-4 rounded-xl border border-border bg-elevated hover:border-border-strong text-ink text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <span>復習一覧を見る</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </motion.section>
      )}

      {/* 4. Weekly 7-Day Activity Bar Chart (Shown only when books exist) */}
      {books.length > 0 && (
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, delay: 0.12 }}
          className="card-editorial rounded-2xl p-4 sm:p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-ink tracking-tight">
                今週の学習記録
              </h2>
              <p className="text-xs text-ink-muted mt-0.5 tabular-nums">
                直近7日: {weekTotalAnswered}問
                {weekAccuracy !== null ? ` · 正答率 ${weekAccuracy}%` : ''}
              </p>
            </div>
            <span className="text-[11px] font-medium text-ink-muted tabular-nums whitespace-nowrap">
              目標: {settings.dailyGoal}問/日
            </span>
          </div>

        {/* 7-Day Bars */}
        <div className="relative pt-3">
          {/* Dashed daily goal line */}
          <div
            className="absolute inset-x-0 border-t border-dashed border-brand/40 pointer-events-none"
            style={{
              bottom: `${Math.min(100, Math.round((settings.dailyGoal / maxBarValue) * 100)) * 0.72 + 28}%`,
            }}
          />

          <div className="grid grid-cols-7 gap-2 sm:gap-3 items-end h-36">
            {weekDays.map((day) => {
              const pct =
                day.answered > 0
                  ? Math.max(10, Math.round((day.answered / maxBarValue) * 100))
                  : 4;
              return (
                <div
                  key={day.dateKey}
                  className="flex flex-col items-center justify-end h-full gap-1.5 min-w-0"
                >
                  <span className="text-[11px] font-semibold text-ink-muted tabular-nums h-4 leading-4">
                    {day.answered > 0 ? day.answered : ''}
                  </span>
                  <div className="w-full max-w-[36px] flex-1 flex items-end">
                    <motion.div
                      initial={{ height: 0 }}
                      animate={{ height: `${pct}%` }}
                      transition={{ duration: 0.35, ease: 'easeOut' }}
                      title={`${day.shortDate}(${day.weekday}): ${day.answered}問`}
                      className={`w-full rounded-t-lg transition-colors ${
                        day.goalMet
                          ? 'bg-success'
                          : day.answered > 0
                            ? 'bg-brand'
                            : 'bg-border/70'
                      } ${day.isToday ? 'ring-2 ring-brand/30 ring-offset-1 ring-offset-surface' : ''}`}
                    />
                  </div>
                  <div className="text-center leading-tight">
                    <div
                      className={`text-[11px] font-bold ${
                        day.isToday ? 'text-brand' : 'text-ink-muted'
                      }`}
                    >
                      {day.weekday}
                    </div>
                    <div className="text-[10px] text-ink-subtle tabular-nums hidden sm:block">
                      {day.shortDate}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </motion.section>
      )}

      {/* 5. Quick Access to My Books */}
      {books.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-ink tracking-tight flex items-center gap-2">
              <Trophy className="h-4 w-4 text-brand" aria-hidden="true" />
              学習中の教材
            </h2>
            <button
              type="button"
              onClick={() => selectTab('library')}
              className="min-h-[44px] px-2 text-xs font-semibold text-brand hover:underline inline-flex items-center gap-1"
            >
              <span>本棚をすべて見る</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {books.slice(0, 4).map((book) => {
              const scoreRec = scoreMap.get(book.bookId);
              const score = scoreRec?.score ?? 0;
              const tier = scoreRec?.tier ?? 'Unranked';
              return (
                <button
                  key={book.bookId}
                  type="button"
                  onClick={() => {
                    playTapSound();
                    openBook(book.bookId);
                  }}
                  className="card-editorial rounded-2xl p-3.5 text-left hover:border-brand/50 transition-colors flex items-center gap-3 min-h-[68px] w-full"
                >
                  <div
                    className="h-11 w-2 rounded-full shrink-0"
                    style={{ backgroundColor: book.themeColor }}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-bold text-ink line-clamp-2 leading-snug">
                      {book.title}
                    </div>
                    <div className="flex items-center gap-2 mt-1 flex-wrap">
                      <TierBadge tier={tier} size="sm" />
                      <span className="text-xs font-semibold text-ink-muted tabular-nums">
                        {score} / 1000 pt
                      </span>
                    </div>
                  </div>
                  <ArrowRight className="h-4 w-4 text-ink-subtle shrink-0" aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
