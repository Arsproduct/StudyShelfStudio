// Home Screen (Today): Daily Mission Ring, One-Tap Resume, Smart FSRS Review, 7-Day Activity

import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { motion } from 'motion/react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Moon,
  Play,
  Plus,
  RotateCcw,
  Sun,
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
      {/* Top Header (Unified across top-level tabs) */}
      <header className="min-h-[44px] flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold text-ink-muted whitespace-nowrap">
            {formatJapaneseToday(now)}
          </div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-ink leading-tight whitespace-nowrap">
            {getGreeting(now.getHours())}
          </h1>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="md:hidden">
            <SyncStatusBadge compact />
          </div>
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

      {/* Primary Hero Grid: Today's Mission + One-Tap Resume */}
      {books.length > 0 && (
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* 1. Today's Mission Card (Simplified: Today's Questions & Streak Only) */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2 }}
            className="card-editorial rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-4"
          >
            <h2 className="text-sm font-bold text-ink tracking-tight">
              今日のミッション
            </h2>

            <StreakRing
              answered={dailyRing.answered}
              goal={dailyRing.goal}
              completed={dailyRing.completed}
              currentStreak={streak.currentStreak}
            />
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

              <div className="space-y-2 min-w-0">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="h-2.5 w-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: resumeTarget.book.themeColor }}
                    aria-hidden="true"
                  />
                  <span className="text-xs font-semibold text-ink-muted truncate">
                    {resumeTarget.book.title}
                  </span>
                </div>

                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-ink-subtle tabular-nums">
                    単元 {resumeTarget.unit.data.unit.unit_number}
                    {resumeTarget.unit.data.unit.estimated_study_minutes
                      ? ` · 約${resumeTarget.unit.data.unit.estimated_study_minutes}分`
                      : ''}
                  </div>
                  <h2 className="text-base sm:text-lg font-bold text-ink leading-snug mt-0.5 line-clamp-2 text-balance">
                    {resumeTarget.unit.data.unit.title}
                  </h2>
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
                <h2 className="text-base font-bold text-ink tracking-tight text-balance">
                  今日の復習
                </h2>

                {allDueQueue.length > 0 ? (
                  <p className="text-xs sm:text-sm text-ink-muted mt-1 leading-relaxed prose-justify">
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
                  <p className="text-xs sm:text-sm text-ink-muted mt-1 leading-relaxed prose-justify">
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
            <h2 className="text-sm font-bold text-ink tracking-tight">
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
