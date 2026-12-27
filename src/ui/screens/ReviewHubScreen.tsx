// Review Hub Screen: FSRS v5 Review Hub
// - Strict 3-state empty handling (0 books / unattempted / all caught up)
// - Queue order: 思い出しやすい順 (rehab) vs 忘れかけ優先 (lowest_retention) + 10/20 cap
// - Horizontal scroll rail quick filters on mobile (no 2+2+1 wrap), book-linked Theme dropdown
// - Slim cards (<= 210px) with 2 direct actions ([解く] + […] menu), initial 10 cards

import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { motion } from 'motion/react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Clock,
  Edit3,
  EyeOff,
  Filter,
  Flame,
  HeartHandshake,
  HelpCircle,
  MoreHorizontal,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Tag,
  TrendingDown,
} from 'lucide-react';
import { db } from '../../storage/db';
import {
  resetReviewCard,
  setCardMasteredExcluded,
  updateAppSettings,
} from '../../storage/repository';
import {
  DEFAULT_APP_SETTINGS,
  type FsrsState,
  type QuestionV3,
  type ReviewCard,
} from '../../domain/schema';
import {
  FSRS_STATE,
  MS_PER_DAY,
  buildReviewQueue,
  collectActiveQuestionIds,
  filterActiveReviewCards,
  getCardRetrievability,
  type ReviewQueueMode,
} from '../../domain/fsrs';
import { useAppStore } from '../../store/useAppStore';
import { MathText } from '../components/MathText';
import { SyncStatusBadge } from '../components/SyncStatusBadge';
import { playTapSound } from '../../platform/sound';
import { hapticTap } from '../../platform/haptics';

type QuickFilterId = 'due' | 'recent_miss' | 'high_diff' | 'excluded' | 'all';

interface EnrichedReviewEntry {
  question: QuestionV3;
  bookId: string;
  bookShortTitle: string;
  bookThemeColor: string;
  unitId: string;
  unitTitle: string;
  card: ReviewCard | null;
  retrievability: number; // 0..1
  hasHistory: boolean;
  isDue: boolean;
  isRecentMiss: boolean;
  isHighDiff: boolean;
  isExcluded: boolean;
  lastAnsweredAt: number;
}

const STATE_BADGE_MAP: Record<FsrsState, { label: string; cls: string }> = {
  0: {
    label: '未学習',
    cls: 'bg-elevated text-ink-muted border-border',
  },
  1: {
    label: '学習中',
    cls: 'bg-brand-soft text-brand border-brand/30',
  },
  2: {
    label: '定着中',
    cls: 'bg-success-soft text-success border-success/30',
  },
  3: {
    label: '要復習',
    cls: 'bg-danger-soft text-danger border-danger/30',
  },
};

function formatNextDueLabel(card: ReviewCard | null, nowMs: number): {
  text: string;
  urgent: boolean;
} {
  if (!card || (card.state === FSRS_STATE.New && card.reps === 0)) {
    return { text: '未学習', urgent: false };
  }
  if (card.masteredExcluded) {
    return { text: '対象外', urgent: false };
  }
  const diffMs = card.due - nowMs;
  if (diffMs <= 0) {
    const overdueDays = Math.floor(Math.abs(diffMs) / MS_PER_DAY);
    if (overdueDays >= 1) {
      return { text: `${overdueDays}日超過`, urgent: true };
    }
    return { text: '今日', urgent: true };
  }
  const days = Math.ceil(diffMs / MS_PER_DAY);
  if (days <= 1) {
    const hours = Math.max(1, Math.round(diffMs / 3_600_000));
    if (hours < 24) return { text: `${hours}時間後`, urgent: false };
    return { text: '明日', urgent: false };
  }
  if (days < 30) return { text: `${days}日後`, urgent: false };
  const d = new Date(card.due);
  return { text: `${d.getMonth() + 1}/${d.getDate()}`, urgent: false };
}

function getRetentionTone(r: number, hasCard: boolean): {
  badgeClass: string;
  barClass: string;
} {
  if (!hasCard) {
    return {
      badgeClass: 'bg-elevated text-ink-muted border-border',
      barClass: 'bg-border-strong',
    };
  }
  if (r >= 0.9) {
    return {
      badgeClass: 'bg-success-soft text-success border-success/30',
      barClass: 'bg-success',
    };
  }
  if (r >= 0.7) {
    return {
      badgeClass: 'bg-warning-soft text-warning border-warning/30',
      barClass: 'bg-warning',
    };
  }
  return {
    badgeClass: 'bg-danger-soft text-danger border-danger/30',
    barClass: 'bg-danger',
  };
}

export function ReviewHubScreen() {
  const startReviewQuiz = useAppStore((s) => s.startReviewQuiz);
  const setEditingQuestion = useAppStore((s) => s.setEditingQuestion);
  const selectTab = useAppStore((s) => s.selectTab);
  const openWorkflow = useAppStore((s) => s.openWorkflow);
  const openGuide = useAppStore((s) => s.openGuide);
  const pushToast = useAppStore((s) => s.pushToast);

  const [quickFilter, setQuickFilter] = useState<QuickFilterId>('due');
  const [selectedBookId, setSelectedBookId] = useState<string>('all');
  const [selectedConceptTag, setSelectedConceptTag] = useState<string>('all');
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [confirmResetId, setConfirmResetId] = useState<string | null>(null);
  const [visibleLimit, setVisibleLimit] = useState<number>(10);

  const liveData = useLiveQuery(async () => {
    const [books, units, reviewCards, studyLogs, settingsRec] = await Promise.all([
      db.books.toArray(),
      db.units.toArray(),
      db.reviewCards.toArray(),
      db.studyLogs.orderBy('answeredAt').reverse().limit(400).toArray(),
      db.settings.get('app'),
    ]);

    return {
      books: books
        .filter((b) => b.deletedAt == null)
        .sort((a, b) => b.updatedAt - a.updatedAt),
      units: units.filter((u) => u.deletedAt == null),
      reviewCards,
      recentLogs: studyLogs,
      settings: settingsRec?.value
        ? { ...DEFAULT_APP_SETTINGS, ...settingsRec.value }
        : DEFAULT_APP_SETTINGS,
    };
  }, []);

  const derived = useMemo(() => {
    if (!liveData) return null;
    const { books, units, reviewCards, recentLogs, settings } = liveData;
    const nowMs = Date.now();

    const bookMap = new Map(books.map((b) => [b.bookId, b]));
    const activeQuestionIds = collectActiveQuestionIds(books, units);
    const activeCards = filterActiveReviewCards(reviewCards, activeQuestionIds);
    const cardMap = new Map(activeCards.map((c) => [c.questionId, c]));

    const latestLogByQuestion = new Map<
      string,
      { isCorrect: boolean; answeredAt: number }
    >();
    for (const log of recentLogs) {
      if (!latestLogByQuestion.has(log.questionId)) {
        latestLogByQuestion.set(log.questionId, {
          isCorrect: log.isCorrect,
          answeredAt: log.answeredAt,
        });
      }
    }

    const allEntries: EnrichedReviewEntry[] = [];
    let totalLearnedCount = 0;

    for (const u of units) {
      const book = bookMap.get(u.bookId);
      if (!book) continue;
      for (const q of u.data.questions) {
        const card = cardMap.get(q.question_id) ?? null;
        const hasHistory =
          card !== null && !(card.state === FSRS_STATE.New && card.reps === 0);
        if (hasHistory) totalLearnedCount += 1;

        const r = card ? getCardRetrievability(card, nowMs) : 0;
        const isExcluded = Boolean(card?.masteredExcluded);
        const isDue =
          hasHistory &&
          !isExcluded &&
          (card!.due <= nowMs || r < settings.targetRetention);

        const latestLog = latestLogByQuestion.get(q.question_id);
        const isRecentMiss =
          !isExcluded &&
          ((latestLog !== undefined && !latestLog.isCorrect) ||
            (card !== null &&
              (card.state === FSRS_STATE.Relearning || card.lapses > 0) &&
              card.totalCorrect < card.totalAttempts));

        const isHighDiff = q.difficulty >= 75;

        allEntries.push({
          question: q,
          bookId: book.bookId,
          bookShortTitle: book.shortTitle,
          bookThemeColor: book.themeColor,
          unitId: u.unitId,
          unitTitle: u.data.unit.title,
          card,
          retrievability: r,
          hasHistory,
          isDue,
          isRecentMiss,
          isHighDiff,
          isExcluded,
          lastAnsweredAt: latestLog?.answeredAt ?? card?.lastReviewedAt ?? 0,
        });
      }
    }

    // Book-scoped theme aggregation (never mixes tags from other books)
    const bookScopedEntries =
      selectedBookId === 'all'
        ? allEntries
        : allEntries.filter((e) => e.bookId === selectedBookId);

    const conceptTagCounts = new Map<string, number>();
    for (const e of bookScopedEntries) {
      const tag = e.question.concept_tag.trim();
      if (tag) {
        conceptTagCounts.set(tag, (conceptTagCounts.get(tag) ?? 0) + 1);
      }
    }
    const conceptTagOptions = Array.from(conceptTagCounts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ja'))
      .map(([tag, count]) => ({ tag, count }));

    const effectiveConceptTag =
      selectedConceptTag === 'all' || conceptTagCounts.has(selectedConceptTag)
        ? selectedConceptTag
        : 'all';

    // Build FSRS review queue over active book questions only
    const allDueQueued = buildReviewQueue(activeCards, nowMs, {
      mode: settings.reviewQueueMode,
      limit: 9999,
      targetRetention: settings.targetRetention,
      bookId: selectedBookId !== 'all' ? selectedBookId : undefined,
    });
    const sessionQueue = allDueQueued.slice(0, settings.reviewSessionLimit);
    const rehabBucketCount = allDueQueued.filter((item) => item.priorityBucket === 1).length;
    const deeplyOverdueCount = allDueQueued.filter((item) => item.priorityBucket === 3).length;

    const queueOrderMap = new Map(
      allDueQueued.map((item, idx) => [item.card.questionId, idx]),
    );

    const scopedEntries = bookScopedEntries.filter((e) => {
      if (effectiveConceptTag !== 'all' && e.question.concept_tag !== effectiveConceptTag) {
        return false;
      }
      return true;
    });

    const counts: Record<QuickFilterId, number> = {
      due: scopedEntries.filter((e) => e.isDue).length,
      recent_miss: scopedEntries.filter((e) => e.isRecentMiss).length,
      high_diff: scopedEntries.filter((e) => e.isHighDiff && !e.isExcluded).length,
      excluded: scopedEntries.filter((e) => e.isExcluded).length,
      all: scopedEntries.length,
    };

    const filtered = scopedEntries.filter((e) => {
      switch (quickFilter) {
        case 'due':
          return e.isDue;
        case 'recent_miss':
          return e.isRecentMiss;
        case 'high_diff':
          return e.isHighDiff && !e.isExcluded;
        case 'excluded':
          return e.isExcluded;
        case 'all':
          return true;
      }
    });

    filtered.sort((a, b) => {
      if (quickFilter === 'due') {
        const oa = queueOrderMap.get(a.question.question_id) ?? 99999;
        const ob = queueOrderMap.get(b.question.question_id) ?? 99999;
        return oa - ob;
      }
      if (quickFilter === 'recent_miss') {
        return b.lastAnsweredAt - a.lastAnsweredAt;
      }
      if (quickFilter === 'high_diff') {
        if (b.question.difficulty !== a.question.difficulty) {
          return b.question.difficulty - a.question.difficulty;
        }
        return a.retrievability - b.retrievability;
      }
      if (a.isDue !== b.isDue) return a.isDue ? -1 : 1;
      return a.retrievability - b.retrievability;
    });

    return {
      nowMs,
      books,
      allEntriesCount: allEntries.length,
      totalLearnedCount,
      settings,
      allDueQueued,
      sessionQueue,
      rehabBucketCount,
      deeplyOverdueCount,
      counts,
      filtered,
      conceptTagOptions,
      effectiveConceptTag,
    };
  }, [liveData, quickFilter, selectedBookId, selectedConceptTag]);

  // Keep state synced when switching book invalidates previous theme selection
  useEffect(() => {
    if (derived && derived.effectiveConceptTag !== selectedConceptTag) {
      setSelectedConceptTag('all');
    }
  }, [derived, selectedConceptTag]);

  if (!derived) {
    return (
      <div className="px-4 pt-5 pb-nav-safe sm:px-6 max-w-5xl mx-auto space-y-4">
        <div className="h-10 w-36 rounded-xl bg-surface border border-border animate-pulse" />
        <div className="h-44 rounded-2xl bg-surface border border-border animate-pulse" />
        <div className="h-28 rounded-2xl bg-surface border border-border animate-pulse" />
      </div>
    );
  }

  const {
    nowMs,
    books,
    allEntriesCount,
    totalLearnedCount,
    settings,
    allDueQueued,
    sessionQueue,
    rehabBucketCount,
    deeplyOverdueCount,
    counts,
    filtered,
    conceptTagOptions,
    effectiveConceptTag,
  } = derived;

  const isRehabMode = settings.reviewQueueMode === 'rehab';
  const sessionLimit = settings.reviewSessionLimit === 20 ? 20 : 10;

  const handleModeChange = (mode: ReviewQueueMode) => {
    if (settings.reviewQueueMode === mode) return;
    playTapSound();
    hapticTap();
    void updateAppSettings({ reviewQueueMode: mode });
  };

  const handleLimitChange = (limit: 10 | 20) => {
    if (settings.reviewSessionLimit === limit) return;
    playTapSound();
    hapticTap();
    void updateAppSettings({ reviewSessionLimit: limit });
  };

  const handleStartQueue = () => {
    if (sessionQueue.length === 0) return;
    playTapSound();
    hapticTap();
    const ids = sessionQueue.map((item) => item.card.questionId);
    startReviewQuiz({
      bookId: selectedBookId !== 'all' ? selectedBookId : undefined,
      questionIds: ids,
      targetCount: ids.length,
      title: `今日の復習（${ids.length}問）`,
    });
  };

  const handleStartFilteredQuiz = () => {
    const actionable = filtered.filter((e) => !e.isExcluded).slice(0, sessionLimit);
    if (actionable.length === 0) return;
    playTapSound();
    hapticTap();
    const labelMap: Record<QuickFilterId, string> = {
      due: '今日の復習',
      recent_miss: '直近ミス',
      high_diff: '高難度',
      excluded: '除外済み',
      all: '絞り込み復習',
    };
    startReviewQuiz({
      bookId: selectedBookId !== 'all' ? selectedBookId : undefined,
      questionIds: actionable.map((e) => e.question.question_id),
      targetCount: actionable.length,
      title: `${labelMap[quickFilter]}（${actionable.length}問）`,
    });
  };

  const handleToggleMastered = async (entry: EnrichedReviewEntry) => {
    playTapSound();
    hapticTap();
    setOpenMenuId(null);
    if (!entry.card) {
      await db.reviewCards.put({
        questionId: entry.question.question_id,
        bookId: entry.bookId,
        unitId: entry.unitId,
        state: FSRS_STATE.Review,
        stability: 30,
        difficulty: 3,
        elapsedDays: 0,
        scheduledDays: 30,
        reps: 1,
        lapses: 0,
        due: Date.now() + 30 * MS_PER_DAY,
        lastReviewedAt: Date.now(),
        masteredExcluded: true,
        totalAttempts: 0,
        totalCorrect: 0,
      });
      pushToast('復習対象から外しました', 'info');
      return;
    }
    const nextExcluded = !entry.card.masteredExcluded;
    await setCardMasteredExcluded(entry.question.question_id, nextExcluded);
    pushToast(
      nextExcluded ? '復習対象から外しました' : '復習対象に戻しました',
      'info',
    );
  };

  const handleResetCard = async (questionId: string) => {
    playTapSound();
    hapticTap();
    await resetReviewCard(questionId);
    setConfirmResetId(null);
    setOpenMenuId(null);
    pushToast('この問題の学習履歴をリセットしました', 'success');
  };

  const visibleEntries = filtered.slice(0, visibleLimit);

  return (
    <div className="px-4 pt-4 pb-nav-safe sm:px-6 sm:pt-6 max-w-5xl mx-auto space-y-4 sm:space-y-5">
      {/* Header */}
      <header className="flex items-center justify-between gap-3">
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-ink">
          復習
        </h1>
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
        </div>
      </header>

      {/* State 1: No Books / No Questions */}
      {books.length === 0 || allEntriesCount === 0 ? (
        <section className="card-editorial rounded-2xl p-6 sm:p-8 text-center space-y-4">
          <div className="h-12 w-12 rounded-2xl bg-brand-soft text-brand flex items-center justify-center mx-auto">
            <BookOpen className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="max-w-sm mx-auto space-y-1.5">
            <h2 className="text-base sm:text-lg font-bold text-ink text-balance">
              本棚に教材がありません
            </h2>
            <p className="text-xs sm:text-sm text-ink-muted leading-relaxed text-pretty">
              教材を追加して演習を始めると、復習する問題がここに表示されます。
            </p>
          </div>
          <div className="max-w-xs mx-auto pt-1">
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
          </div>
        </section>
      ) : totalLearnedCount === 0 ? (
        /* State 2: Books Exist, But Zero Questions Attempted Yet */
        <section className="card-editorial rounded-2xl p-6 sm:p-8 text-center space-y-4">
          <div className="h-12 w-12 rounded-2xl bg-brand-soft text-brand flex items-center justify-center mx-auto">
            <RotateCcw className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="max-w-sm mx-auto space-y-1.5">
            <h2 className="text-base sm:text-lg font-bold text-ink text-balance">
              まだ復習する問題がありません
            </h2>
            <p className="text-xs sm:text-sm text-ink-muted leading-relaxed text-pretty">
              まずは本棚から講義や演習を進めましょう。解いた問題が自動で復習に追加されます。
            </p>
          </div>
          <div className="max-w-xs mx-auto pt-1">
            <button
              type="button"
              onClick={() => {
                playTapSound();
                selectTab('library');
              }}
              className="w-full min-h-[48px] px-5 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 shadow-xs transition-colors"
            >
              <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>本棚から演習を始める</span>
            </button>
          </div>
        </section>
      ) : (
        /* State 3: Active Learner Review Hub */
        <>
          {/* Hero Review Launcher Card */}
          <motion.section
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            className="card-editorial rounded-2xl p-4 sm:p-5 space-y-4"
          >
            {/* Top Metrics */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-bold text-ink-muted">
                    今日の復習
                  </span>
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-brand-soft text-brand tabular-nums whitespace-nowrap">
                    目標定着率 {Math.round(settings.targetRetention * 100)}%
                  </span>
                </div>
                <div className="flex items-baseline gap-2 flex-wrap">
                  <span className="text-sm font-semibold text-ink-muted">復習待ち</span>
                  <span className="text-3xl font-extrabold text-ink tabular-nums">
                    {allDueQueued.length}
                  </span>
                  <span className="text-sm font-semibold text-ink-muted">問</span>
                  {allDueQueued.length > sessionLimit && (
                    <span className="text-xs font-medium text-brand tabular-nums">
                      （今回 {sessionQueue.length}問を出題）
                    </span>
                  )}
                </div>
              </div>

              <button
                type="button"
                disabled={sessionQueue.length === 0}
                onClick={handleStartQueue}
                className="w-full sm:w-auto sm:min-w-[180px] min-h-[48px] px-5 rounded-xl bg-brand hover:bg-brand-hover disabled:opacity-45 disabled:cursor-not-allowed text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-xs transition-colors shrink-0 whitespace-nowrap"
              >
                <Play className="h-4 w-4 fill-current shrink-0" aria-hidden="true" />
                <span className="tabular-nums">
                  {sessionQueue.length > 0
                    ? `復習を始める（${sessionQueue.length}問）`
                    : '今日の復習は完了'}
                </span>
              </button>
            </div>

            {/* Queue Order & Session Size Controls */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-3 border-t border-border">
              <div className="md:col-span-8 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-ink-muted">
                  <span>復習の順番</span>
                  {allDueQueued.length > 0 && (
                    <span className="tabular-nums whitespace-nowrap">
                      回復しやすい {rehabBucketCount}問 · 要集中 {deeplyOverdueCount}問
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handleModeChange('rehab')}
                    aria-pressed={isRehabMode}
                    className={`min-h-[44px] px-2.5 sm:px-3 py-2 rounded-xl border text-left transition-colors flex items-center gap-1.5 sm:gap-2 ${
                      isRehabMode
                        ? 'bg-brand-soft dark:bg-slate-700 border-brand dark:border-slate-500/70 text-brand dark:text-white'
                        : 'bg-elevated border-border text-ink-muted hover:text-ink'
                    }`}
                  >
                    <HeartHandshake className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <div className="text-[11px] sm:text-xs font-bold leading-tight whitespace-nowrap">
                        思い出しやすい順
                      </div>
                      <div className="text-[10px] opacity-85 truncate">
                        忘却直前から回復
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleModeChange('lowest_retention')}
                    aria-pressed={!isRehabMode}
                    className={`min-h-[44px] px-2.5 sm:px-3 py-2 rounded-xl border text-left transition-colors flex items-center gap-1.5 sm:gap-2 ${
                      !isRehabMode
                        ? 'bg-brand-soft dark:bg-slate-700 border-brand dark:border-slate-500/70 text-brand dark:text-white'
                        : 'bg-elevated border-border text-ink-muted hover:text-ink'
                    }`}
                  >
                    <TrendingDown className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <div className="text-[11px] sm:text-xs font-bold leading-tight whitespace-nowrap">
                        忘れかけ優先
                      </div>
                      <div className="text-[10px] opacity-85 truncate">
                        定着率が低い順
                      </div>
                    </div>
                  </button>
                </div>
              </div>

              <div className="md:col-span-4 space-y-1.5">
                <div className="text-[11px] font-semibold text-ink-muted">
                  1回の問題数
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {([10, 20] as const).map((cap) => {
                    const active = sessionLimit === cap;
                    return (
                      <button
                        key={cap}
                        type="button"
                        onClick={() => handleLimitChange(cap)}
                        aria-pressed={active}
                        className={`min-h-[44px] px-3 rounded-xl border text-xs font-bold tabular-nums transition-colors ${
                          active
                            ? 'bg-brand text-white border-brand shadow-xs'
                            : 'bg-elevated border-border text-ink-muted hover:text-ink'
                        }`}
                      >
                        {cap}問
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Helpful Hint when backlog > 20 */}
            {allDueQueued.length > 20 && (
              <div className="rounded-xl bg-warning-soft/80 border border-warning/30 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-warning">
                <Sparkles className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <p className="leading-relaxed text-pretty">
                  復習待ちが{allDueQueued.length}問あります。
                  {isRehabMode
                    ? '「思い出しやすい順」で、無理なくテンポ良く立て直せます。'
                    : '「思い出しやすい順」へ切り替えると、負担を抑えて立て直せます。'}
                </p>
              </div>
            )}
          </motion.section>

          {/* Filter Bar: Horizontal Scroll Rail on Mobile, 5-Col on Desktop */}
          <section className="card-editorial rounded-2xl p-4 space-y-3">
            <div
              role="tablist"
              aria-label="復習フィルタ"
              className="flex gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 md:mx-0 md:px-0 md:grid md:grid-cols-5"
            >
              {(
                [
                  { id: 'due', label: '今日', icon: Clock },
                  { id: 'recent_miss', label: '直近ミス', icon: AlertCircle },
                  { id: 'high_diff', label: '高難度', icon: Flame },
                  { id: 'excluded', label: '除外済み', icon: EyeOff },
                  { id: 'all', label: 'すべて', icon: Filter },
                ] as const
              ).map((pill) => {
                const Icon = pill.icon;
                const active = quickFilter === pill.id;
                const count = counts[pill.id];
                return (
                  <button
                    key={pill.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      playTapSound();
                      setQuickFilter(pill.id);
                      setVisibleLimit(10);
                      setOpenMenuId(null);
                    }}
                    className={`shrink-0 whitespace-nowrap min-h-[44px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                      active
                        ? 'bg-brand text-white border-brand shadow-xs'
                        : 'bg-elevated border-border text-ink-muted hover:text-ink hover:border-border-strong'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{pill.label}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
                        active ? 'bg-white/20 text-white' : 'bg-surface text-ink-muted'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Book & Theme Dropdown Filters */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="flex items-center gap-2 min-h-[44px] px-3 rounded-xl bg-elevated border border-border text-xs">
                <BookOpen className="h-4 w-4 text-ink-muted shrink-0" aria-hidden="true" />
                <span className="text-ink-muted font-semibold shrink-0">書籍</span>
                <select
                  aria-label="書籍フィルタ"
                  value={selectedBookId}
                  onChange={(e) => {
                    setSelectedBookId(e.target.value);
                    setVisibleLimit(10);
                  }}
                  className="flex-1 min-w-0 bg-transparent text-ink font-semibold focus:outline-none py-2"
                >
                  <option value="all" className="bg-surface text-ink">
                    すべての書籍（{books.length}冊）
                  </option>
                  {books.map((b) => (
                    <option key={b.bookId} value={b.bookId} className="bg-surface text-ink">
                      {b.shortTitle}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex items-center gap-2 min-h-[44px] px-3 rounded-xl bg-elevated border border-border text-xs">
                <Tag className="h-4 w-4 text-ink-muted shrink-0" aria-hidden="true" />
                <span className="text-ink-muted font-semibold shrink-0">テーマ</span>
                <select
                  aria-label="テーマフィルタ"
                  value={effectiveConceptTag}
                  onChange={(e) => {
                    setSelectedConceptTag(e.target.value);
                    setVisibleLimit(10);
                  }}
                  className="flex-1 min-w-0 bg-transparent text-ink font-semibold focus:outline-none py-2"
                >
                  <option value="all" className="bg-surface text-ink">
                    すべてのテーマ（{conceptTagOptions.length}）
                  </option>
                  {conceptTagOptions.map((opt) => (
                    <option key={opt.tag} value={opt.tag} className="bg-surface text-ink">
                      {opt.tag}（{opt.count}問）
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {filtered.length > 0 && quickFilter !== 'excluded' && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
                <span className="text-xs text-ink-muted tabular-nums">
                  該当 <strong className="text-ink">{filtered.length}</strong> 問
                  {filtered.length > visibleEntries.length
                    ? `（上位${visibleEntries.length}問を表示中）`
                    : ''}
                </span>
                {quickFilter !== 'due' && (
                  <button
                    type="button"
                    onClick={handleStartFilteredQuiz}
                    className="w-full sm:w-auto min-h-[44px] px-3.5 rounded-xl bg-brand-soft hover:bg-brand/15 border border-brand/30 text-brand text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    <span className="tabular-nums">
                      この絞り込みで演習（{Math.min(sessionLimit, filtered.length)}問）
                    </span>
                  </button>
                )}
              </div>
            )}
          </section>

          {/* Question Cards List */}
          {visibleEntries.length === 0 ? (
            <section className="card-editorial rounded-2xl p-6 sm:p-8 text-center space-y-3.5">
              <div className="h-12 w-12 rounded-2xl bg-success-soft text-success flex items-center justify-center mx-auto">
                <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
              </div>
              <h2 className="text-base font-bold text-ink text-balance">
                {quickFilter === 'due'
                  ? '今日の復習はありません'
                  : '条件に一致する問題はありません'}
              </h2>
              <p className="text-xs sm:text-sm text-ink-muted max-w-sm mx-auto leading-relaxed text-pretty">
                {quickFilter === 'due'
                  ? 'この調子です！本棚で新しい単元に進むか、「すべて」から問題を見直せます。'
                  : '別のフィルタや書籍・テーマを選んでください。'}
              </p>
              <div className="flex flex-col gap-2.5 max-w-xs mx-auto pt-1">
                {quickFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setQuickFilter('all')}
                    className="w-full min-h-[44px] px-4 rounded-xl border border-border bg-elevated text-ink text-xs font-semibold hover:border-border-strong transition-colors"
                  >
                    すべての問題を見る
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => selectTab('library')}
                  className="w-full min-h-[44px] px-4 rounded-xl bg-brand hover:bg-brand-hover text-white text-xs font-bold transition-colors"
                >
                  本棚から単元を学ぶ
                </button>
              </div>
            </section>
          ) : (
            <div className="space-y-2.5">
              {visibleEntries.map((entry) => {
                const { question, card, retrievability, hasHistory } = entry;
                const retentionPct = Math.round(retrievability * 100);
                const retentionTone = getRetentionTone(retrievability, hasHistory);
                const dueInfo = formatNextDueLabel(card, nowMs);
                const stateMeta = entry.isExcluded
                  ? {
                      label: '除外済み',
                      cls: 'bg-elevated text-ink-subtle border-border',
                    }
                  : STATE_BADGE_MAP[card?.state ?? FSRS_STATE.New];
                const isMenuOpen = openMenuId === question.question_id;
                const isConfirmingReset = confirmResetId === question.question_id;

                return (
                  <article
                    key={question.question_id}
                    className="card-editorial rounded-2xl p-3.5 sm:p-4 space-y-2.5"
                  >
                    {/* Top Row: Book + Lv + State (max 2 badges) */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="inline-block h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: entry.bookThemeColor }}
                          aria-hidden="true"
                        />
                        <span className="text-xs font-bold text-ink truncate">
                          {entry.bookShortTitle}
                        </span>
                        {question.concept_tag && (
                          <span className="text-[11px] text-ink-muted truncate hidden sm:inline">
                            · {question.concept_tag}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold border whitespace-nowrap ${stateMeta.cls}`}
                        >
                          {stateMeta.label}
                        </span>
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold bg-elevated border border-border text-ink-muted tabular-nums whitespace-nowrap">
                          Lv.{Math.round(question.difficulty)}
                        </span>
                      </div>
                    </div>

                    {/* Compact Prompt (2 lines max) */}
                    <div className="text-sm text-ink leading-snug line-clamp-2">
                      <MathText html={question.prompt_html} inline />
                    </div>

                    {/* Slim Metrics & Actions Row */}
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2 text-[11px] tabular-nums flex-wrap">
                          <span
                            className={`inline-flex items-center px-1.5 py-0.5 rounded-md border font-bold whitespace-nowrap ${retentionTone.badgeClass}`}
                          >
                            {hasHistory ? `定着率 ${retentionPct}%` : '未演習'}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 font-semibold whitespace-nowrap ${
                              dueInfo.urgent ? 'text-danger' : 'text-ink-muted'
                            }`}
                          >
                            <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                            次回: {dueInfo.text}
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-elevated overflow-hidden max-w-[200px]">
                          <div
                            className={`h-full rounded-full transition-[width] duration-300 ${retentionTone.barClass}`}
                            style={{
                              width: `${hasHistory ? Math.max(5, retentionPct) : 0}%`,
                            }}
                          />
                        </div>
                      </div>

                      {/* Strict 2-Button Action Pair: [解く] + […] Menu */}
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            playTapSound();
                            hapticTap();
                            startReviewQuiz({
                              bookId: entry.bookId,
                              unitId: entry.unitId,
                              questionIds: [question.question_id],
                              targetCount: 1,
                              title: entry.unitTitle,
                            });
                          }}
                          className="min-h-[44px] px-3.5 rounded-xl bg-brand hover:bg-brand-hover text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                        >
                          <Play className="h-3.5 w-3.5 fill-current shrink-0" aria-hidden="true" />
                          <span>解く</span>
                        </button>

                        <button
                          type="button"
                          aria-label="その他の操作を開く"
                          aria-expanded={isMenuOpen}
                          onClick={() => {
                            playTapSound();
                            setConfirmResetId(null);
                            setOpenMenuId((prev) =>
                              prev === question.question_id ? null : question.question_id,
                            );
                          }}
                          className={`min-w-[44px] min-h-[44px] rounded-xl border flex items-center justify-center transition-colors ${
                            isMenuOpen
                              ? 'bg-brand-soft border-brand/40 text-brand'
                              : 'bg-elevated border-border text-ink-muted hover:text-ink hover:border-border-strong'
                          }`}
                        >
                          <MoreHorizontal className="h-4.5 w-4.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    {/* Collapsible Secondary Actions Drawer */}
                    {isMenuOpen && (
                      <div className="pt-2 border-t border-border space-y-2">
                        {!isConfirmingReset ? (
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                            <button
                              type="button"
                              onClick={() => void handleToggleMastered(entry)}
                              className="min-h-[44px] px-3 rounded-xl border border-border bg-elevated hover:border-border-strong text-xs font-semibold text-ink inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                            >
                              {entry.isExcluded ? (
                                <>
                                  <ShieldCheck className="h-3.5 w-3.5 text-success shrink-0" aria-hidden="true" />
                                  <span>復習に戻す</span>
                                </>
                              ) : (
                                <>
                                  <EyeOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                  <span>復習から外す</span>
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                playTapSound();
                                hapticTap();
                                setOpenMenuId(null);
                                setEditingQuestion({
                                  unitId: entry.unitId,
                                  questionId: question.question_id,
                                });
                              }}
                              className="min-h-[44px] px-3 rounded-xl border border-border bg-elevated hover:border-brand/40 text-xs font-semibold text-ink inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                            >
                              <Edit3 className="h-3.5 w-3.5 text-brand shrink-0" aria-hidden="true" />
                              <span>問題を編集</span>
                            </button>

                            {hasHistory && (
                              <button
                                type="button"
                                onClick={() => {
                                  playTapSound();
                                  setConfirmResetId(question.question_id);
                                }}
                                className="col-span-2 sm:col-span-1 min-h-[44px] px-3 rounded-xl border border-border bg-elevated hover:border-danger/40 hover:text-danger text-xs font-semibold text-ink-muted inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                              >
                                <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span>履歴リセット</span>
                              </button>
                            )}
                          </div>
                        ) : (
                          <div className="rounded-xl border border-danger/35 bg-danger-soft p-2.5 flex items-center justify-between gap-2 flex-wrap">
                            <span className="text-xs font-bold text-danger">
                              この問題の学習履歴をリセットしますか？
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleResetCard(question.question_id)}
                                className="min-h-[44px] px-3.5 rounded-xl bg-danger text-white text-xs font-bold"
                              >
                                リセット確定
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmResetId(null)}
                                className="min-h-[44px] px-3 rounded-xl border border-border bg-surface text-xs font-semibold text-ink-muted"
                              >
                                中止
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}

              {filtered.length > visibleLimit && (
                <button
                  type="button"
                  onClick={() => setVisibleLimit((prev) => prev + 10)}
                  className="w-full min-h-[48px] rounded-xl border border-border bg-surface hover:bg-elevated text-xs font-bold text-brand transition-colors tabular-nums"
                >
                  さらに表示（残り {filtered.length - visibleLimit}問）
                </button>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
