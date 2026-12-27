// Review Hub Screen: FSRS v5 Smart Review Hub
// - Session limit toggle (10 / 20 questions)
// - Anti-Anki-Hell Rehab Priority Mode (R=0.70..0.89 first) vs Lowest Retention Mode
// - Quick Filters: Due Today / Recent Miss / High Diff (Lv.75+) / Excluded / All + Book + Concept Tag
// - Per-card Retrievability %, Next Due Date, FSRS State Badge, 1-Tap Reset / Master Exclude / Inline Edit

import { useMemo, useState } from 'react';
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
  Play,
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
  isDue: boolean;
  isRecentMiss: boolean;
  isHighDiff: boolean;
  isExcluded: boolean;
  lastAnsweredAt: number;
}

const STATE_BADGE_MAP: Record<
  FsrsState,
  { label: string; cls: string }
> = {
  0: {
    label: '未学習',
    cls: 'bg-elevated text-ink-muted border-border',
  },
  1: {
    label: '学習中',
    cls: 'bg-brand-soft text-brand border-brand/30',
  },
  2: {
    label: '復習',
    cls: 'bg-success-soft text-success border-success/30',
  },
  3: {
    label: '再学習',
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
    return { text: '復習対象外', urgent: false };
  }
  const diffMs = card.due - nowMs;
  if (diffMs <= 0) {
    const overdueDays = Math.floor(Math.abs(diffMs) / MS_PER_DAY);
    if (overdueDays >= 1) {
      return { text: `期限超過 ${overdueDays}日`, urgent: true };
    }
    return { text: '今日期限', urgent: true };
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
  const openGuide = useAppStore((s) => s.openGuide);
  const pushToast = useAppStore((s) => s.pushToast);

  const [quickFilter, setQuickFilter] = useState<QuickFilterId>('due');
  const [selectedBookId, setSelectedBookId] = useState<string>('all');
  const [selectedConceptTag, setSelectedConceptTag] = useState<string>('all');
  const [confirmResetId, setConfirmResetId] = useState<string | null>(null);
  const [visibleLimit, setVisibleLimit] = useState<number>(30);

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
        .filter((b) => b.deletedAt === null)
        .sort((a, b) => b.updatedAt - a.updatedAt),
      units: units.filter((u) => u.deletedAt === null),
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
    const cardMap = new Map(reviewCards.map((c) => [c.questionId, c]));

    // Track most recent attempt per question to identify "直近ミス"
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

    const activeQuestionIdSet = new Set<string>();
    const allEntries: EnrichedReviewEntry[] = [];
    const conceptTagCounts = new Map<string, number>();

    for (const u of units) {
      const book = bookMap.get(u.bookId);
      if (!book) continue;
      for (const q of u.data.questions) {
        activeQuestionIdSet.add(q.question_id);
        const card = cardMap.get(q.question_id) ?? null;
        const hasHistory = card !== null && !(card.state === FSRS_STATE.New && card.reps === 0);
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
        const tag = q.concept_tag.trim();
        if (tag) {
          conceptTagCounts.set(tag, (conceptTagCounts.get(tag) ?? 0) + 1);
        }

        allEntries.push({
          question: q,
          bookId: book.bookId,
          bookShortTitle: book.shortTitle,
          bookThemeColor: book.themeColor,
          unitId: u.unitId,
          unitTitle: u.data.unit.title,
          card,
          retrievability: r,
          isDue,
          isRecentMiss,
          isHighDiff,
          isExcluded,
          lastAnsweredAt: latestLog?.answeredAt ?? card?.lastReviewedAt ?? 0,
        });
      }
    }

    // Build FSRS smart review queue over active book questions only
    const activeCards = reviewCards.filter((c) => activeQuestionIdSet.has(c.questionId));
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

    // Quick filter counts (respecting book & concept filter)
    const scopedEntries = allEntries.filter((e) => {
      if (selectedBookId !== 'all' && e.bookId !== selectedBookId) return false;
      if (selectedConceptTag !== 'all' && e.question.concept_tag !== selectedConceptTag) {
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

    // Sort filtered list thoughtfully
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
      // Default: due first, then lowest retrievability
      if (a.isDue !== b.isDue) return a.isDue ? -1 : 1;
      return a.retrievability - b.retrievability;
    });

    const conceptTags = Array.from(conceptTagCounts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([tag]) => tag);

    return {
      nowMs,
      books,
      settings,
      allDueQueued,
      sessionQueue,
      rehabBucketCount,
      deeplyOverdueCount,
      counts,
      filtered,
      conceptTags,
    };
  }, [liveData, quickFilter, selectedBookId, selectedConceptTag]);

  if (!derived) {
    return (
      <div className="px-4 pt-5 pb-nav-safe sm:px-6 max-w-4xl mx-auto space-y-4">
        <div className="h-10 w-44 rounded-xl bg-surface border border-border animate-pulse" />
        <div className="h-44 rounded-2xl bg-surface border border-border animate-pulse" />
        <div className="h-28 rounded-2xl bg-surface border border-border animate-pulse" />
      </div>
    );
  }

  const {
    nowMs,
    books,
    settings,
    allDueQueued,
    sessionQueue,
    rehabBucketCount,
    deeplyOverdueCount,
    counts,
    filtered,
    conceptTags,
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

  const handleStartSmartQueue = () => {
    if (sessionQueue.length === 0) return;
    playTapSound();
    hapticTap();
    const ids = sessionQueue.map((item) => item.card.questionId);
    const modeTag = isRehabMode ? 'リハビリ優先' : '忘れかけ優先';
    startReviewQuiz({
      bookId: selectedBookId !== 'all' ? selectedBookId : undefined,
      questionIds: ids,
      targetCount: ids.length,
      title: `スマート復習（${modeTag}・${ids.length}問）`,
    });
  };

  const handleStartFilteredQuiz = () => {
    const actionable = filtered.filter((e) => !e.isExcluded).slice(0, sessionLimit);
    if (actionable.length === 0) return;
    playTapSound();
    hapticTap();
    const labelMap: Record<QuickFilterId, string> = {
      due: '今日期限',
      recent_miss: '直近ミス',
      high_diff: '高難度 Lv.75+',
      excluded: '除外済み',
      all: '抽出復習',
    };
    startReviewQuiz({
      bookId: selectedBookId !== 'all' ? selectedBookId : undefined,
      questionIds: actionable.map((e) => e.question.question_id),
      targetCount: actionable.length,
      title: `復習：${labelMap[quickFilter]}（${actionable.length}問）`,
    });
  };

  const handleToggleMastered = async (entry: EnrichedReviewEntry) => {
    playTapSound();
    hapticTap();
    if (!entry.card) {
      // Create an excluded card record if the user excludes a never-attempted question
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
      pushToast('マスター除外（復習対象外）に設定しました', 'info');
      return;
    }
    const nextExcluded = !entry.card.masteredExcluded;
    await setCardMasteredExcluded(entry.question.question_id, nextExcluded);
    pushToast(
      nextExcluded
        ? 'マスター除外（復習対象外）にしました'
        : '復習対象に復帰させました',
      'info',
    );
  };

  const handleResetCard = async (questionId: string) => {
    playTapSound();
    hapticTap();
    await resetReviewCard(questionId);
    setConfirmResetId(null);
    pushToast('この問題の学習履歴をリセットしました', 'success');
  };

  const visibleEntries = filtered.slice(0, visibleLimit);

  return (
    <div className="px-4 pt-4 pb-nav-safe sm:px-6 sm:pt-6 max-w-4xl mx-auto space-y-5">
      {/* Header */}
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand">
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>スマート復習</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-ink mt-0.5">
            復習ハブ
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
        </div>
      </header>

      {/* Hero Smart Queue Launcher Card */}
      <motion.section
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        className="card-editorial rounded-2xl p-4 sm:p-5 space-y-4"
      >
        {/* Top Metrics */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-bold text-ink-muted uppercase tracking-wider">
                今日のスマート復習キュー
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-brand-soft text-brand tabular-nums">
                目標記憶率 {Math.round(settings.targetRetention * 100)}%
              </span>
            </div>
            <div className="flex items-baseline gap-2 flex-wrap">
              <span className="text-3xl font-extrabold text-ink tabular-nums">
                {allDueQueued.length}
              </span>
              <span className="text-sm font-semibold text-ink-muted">
                問が復習期限到達
              </span>
              {allDueQueued.length > sessionLimit && (
                <span className="text-xs font-medium text-brand tabular-nums">
                  （今回 {sessionQueue.length}問に分割出題）
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={sessionQueue.length === 0}
            onClick={handleStartSmartQueue}
            className="min-h-[48px] px-5 rounded-xl bg-brand hover:bg-brand-hover disabled:opacity-45 disabled:cursor-not-allowed text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-xs transition-colors shrink-0"
          >
            <Play className="h-4 w-4 fill-current shrink-0" aria-hidden="true" />
            <span className="tabular-nums">
              {sessionQueue.length > 0
                ? `復習を開始（${sessionQueue.length}問）`
                : '今日の復習は完了！'}
            </span>
          </button>
        </div>

        {/* Queue Mode Toggle (Rehab Priority vs Lowest Retention) + Session Cap */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-1 border-t border-border">
          {/* Mode Toggle */}
          <div className="md:col-span-8 space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-ink-muted">
              <span>復習の順番</span>
              {allDueQueued.length > 0 && (
                <span className="tabular-nums">
                  回復しやすい: {rehabBucketCount}問 · 要集中: {deeplyOverdueCount}問
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleModeChange('rehab')}
                aria-pressed={isRehabMode}
                className={`min-h-[44px] px-3 py-2 rounded-xl border text-left transition-colors flex items-center gap-2 ${
                  isRehabMode
                    ? 'bg-brand-soft border-brand/50 text-brand'
                    : 'bg-elevated border-border text-ink-muted hover:text-ink'
                }`}
              >
                <HeartHandshake className="h-4 w-4 shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="text-xs font-bold leading-tight truncate">
                    リハビリ優先
                  </div>
                  <div className="text-[10px] opacity-85 truncate">
                    思い出しやすい順
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleModeChange('lowest_retention')}
                aria-pressed={!isRehabMode}
                className={`min-h-[44px] px-3 py-2 rounded-xl border text-left transition-colors flex items-center gap-2 ${
                  !isRehabMode
                    ? 'bg-brand-soft border-brand/50 text-brand'
                    : 'bg-elevated border-border text-ink-muted hover:text-ink'
                }`}
              >
                <TrendingDown className="h-4 w-4 shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="text-xs font-bold leading-tight truncate">
                    忘れかけ優先
                  </div>
                  <div className="text-[10px] opacity-85 truncate">
                    定着率が低い順
                  </div>
                </div>
              </button>
            </div>
          </div>

          {/* Session Cap Toggle (10 / 20) */}
          <div className="md:col-span-4 space-y-1.5">
            <div className="text-[11px] font-semibold text-ink-muted">
              1セッション上限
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

        {/* Helpful Rehab Hint when backlog > 20 */}
        {allDueQueued.length > 20 && (
          <div className="rounded-xl bg-warning-soft/80 border border-warning/30 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-warning">
            <Sparkles className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="leading-relaxed">
              期限カードが{allDueQueued.length}問溜まっています。
              {isRehabMode
                ? '「リハビリ優先」により、今復習すればすぐ思い出せる問題から無理なく立て直せます。'
                : '「リハビリ優先」へ切り替えると、完全に忘れた問題で詰まらずテンポ良く立て直せます。'}
            </p>
          </div>
        )}
      </motion.section>

      {/* Filter Bar (Quick Filter Pills + Book & Concept Tag Selectors) */}
      <section className="card-editorial rounded-2xl p-4 space-y-3">
        {/* Quick Filter Pills */}
        <div className="flex items-center gap-2 flex-wrap">
          {(
            [
              { id: 'due', label: '今日期限', icon: Clock },
              { id: 'recent_miss', label: '直近ミス', icon: AlertCircle },
              { id: 'high_diff', label: '高難度 Lv.75+', icon: Flame },
              { id: 'excluded', label: 'マスター除外', icon: EyeOff },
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
                onClick={() => {
                  playTapSound();
                  setQuickFilter(pill.id);
                  setVisibleLimit(30);
                }}
                aria-pressed={active}
                className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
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

        {/* Book & Concept Tag Dropdown Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <label className="flex items-center gap-2 min-h-[44px] px-3 rounded-xl bg-elevated border border-border text-xs">
            <BookOpen className="h-4 w-4 text-ink-muted shrink-0" aria-hidden="true" />
            <span className="text-ink-muted font-semibold shrink-0">書籍</span>
            <select
              aria-label="書籍フィルタ"
              value={selectedBookId}
              onChange={(e) => {
                setSelectedBookId(e.target.value);
                setVisibleLimit(30);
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
            <span className="text-ink-muted font-semibold shrink-0">概念</span>
            <select
              aria-label="概念タグフィルタ"
              value={selectedConceptTag}
              onChange={(e) => {
                setSelectedConceptTag(e.target.value);
                setVisibleLimit(30);
              }}
              className="flex-1 min-w-0 bg-transparent text-ink font-semibold focus:outline-none py-2"
            >
              <option value="all" className="bg-surface text-ink">
                すべての概念タグ（{conceptTags.length}）
              </option>
              {conceptTags.map((tag) => (
                <option key={tag} value={tag} className="bg-surface text-ink">
                  {tag}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Filtered Action Bar */}
        {filtered.length > 0 && quickFilter !== 'excluded' && (
          <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
            <span className="text-xs text-ink-muted tabular-nums">
              該当 <strong className="text-ink">{filtered.length}</strong> 問
              {filtered.length > visibleEntries.length
                ? `（${visibleEntries.length}問を表示中）`
                : ''}
            </span>
            {quickFilter !== 'due' && (
              <button
                type="button"
                onClick={handleStartFilteredQuiz}
                className="min-h-[44px] px-3.5 rounded-xl bg-brand-soft hover:bg-brand/15 border border-brand/30 text-brand text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
              >
                <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                <span className="tabular-nums">
                  この絞り込みで演習（最大{Math.min(sessionLimit, filtered.length)}問）
                </span>
              </button>
            )}
          </div>
        )}
      </section>

      {/* Question Cards List */}
      {visibleEntries.length === 0 ? (
        <section className="card-editorial rounded-2xl p-8 text-center space-y-3">
          <div className="h-12 w-12 rounded-2xl bg-success-soft text-success flex items-center justify-center mx-auto">
            <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="text-base font-bold text-ink">
            {quickFilter === 'due'
              ? '現在、期限到達の復習問題はありません'
              : 'この条件に一致する問題はありません'}
          </h2>
          <p className="text-xs sm:text-sm text-ink-muted max-w-md mx-auto leading-relaxed">
            {quickFilter === 'due'
              ? '素晴らしいペースです！本棚から新しい単元を学習するか、「すべて」フィルタで定着済みの問題を確認できます。'
              : '別のクイックフィルタや書籍・概念タグを選択してください。'}
          </p>
          <div className="flex items-center justify-center gap-2 pt-1 flex-wrap">
            {quickFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setQuickFilter('all')}
                className="min-h-[44px] px-4 rounded-xl border border-border bg-elevated text-ink text-xs font-semibold hover:border-border-strong transition-colors"
              >
                すべての問題を見る
              </button>
            )}
            <button
              type="button"
              onClick={() => selectTab('library')}
              className="min-h-[44px] px-4 rounded-xl bg-brand hover:bg-brand-hover text-white text-xs font-bold transition-colors"
            >
              本棚から単元を学ぶ
            </button>
          </div>
        </section>
      ) : (
        <div className="space-y-3">
          {visibleEntries.map((entry) => {
            const { question, card, retrievability } = entry;
            const hasHistory =
              card !== null && !(card.state === FSRS_STATE.New && card.reps === 0);
            const retentionPct = Math.round(retrievability * 100);
            const retentionTone = getRetentionTone(retrievability, hasHistory);
            const dueInfo = formatNextDueLabel(card, nowMs);
            const stateMeta = entry.isExcluded
              ? {
                  label: 'マスター除外',
                  cls: 'bg-elevated text-ink-subtle border-border',
                }
              : STATE_BADGE_MAP[card?.state ?? FSRS_STATE.New];
            const isConfirmingReset = confirmResetId === question.question_id;

            return (
              <article
                key={question.question_id}
                className="card-editorial rounded-2xl p-4 space-y-3"
              >
                {/* Top Meta Row */}
                <div className="flex items-start justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                    <span
                      className="inline-block h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: entry.bookThemeColor }}
                      aria-hidden="true"
                    />
                    <span className="text-xs font-bold text-ink truncate max-w-[160px]">
                      {entry.bookShortTitle}
                    </span>
                    <span className="text-ink-subtle text-xs">/</span>
                    <span className="text-xs text-ink-muted truncate max-w-[170px]">
                      {entry.unitTitle}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${stateMeta.cls}`}
                    >
                      {stateMeta.label}
                    </span>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-elevated border border-border text-ink-muted tabular-nums">
                      Lv.{Math.round(question.difficulty)}
                    </span>
                  </div>
                </div>

                {/* Question Prompt Snippet */}
                <div className="text-sm text-ink leading-relaxed line-clamp-3">
                  <MathText html={question.prompt_html} />
                </div>

                {/* Retrievability Bar + Due Date + Concept Tag */}
                <div className="rounded-xl bg-elevated/80 border border-border px-3 py-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-bold tabular-nums ${retentionTone.badgeClass}`}
                      >
                        {hasHistory ? `記憶率 ${retentionPct}%` : '記憶率 --'}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-semibold tabular-nums ${
                          dueInfo.urgent ? 'text-danger' : 'text-ink-muted'
                        }`}
                      >
                        <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                        次回: {dueInfo.text}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 text-[11px] text-ink-muted tabular-nums">
                      {card && card.totalAttempts > 0 && (
                        <span>
                          正答 {card.totalCorrect}/{card.totalAttempts}
                        </span>
                      )}
                      {question.concept_tag && (
                        <span className="px-2 py-0.5 rounded-md bg-surface border border-border text-ink-muted font-medium truncate max-w-[140px]">
                          #{question.concept_tag}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Mini Progress Bar */}
                  <div className="h-1.5 rounded-full bg-surface overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-[width] duration-300 ${retentionTone.barClass}`}
                      style={{ width: `${hasHistory ? Math.max(4, retentionPct) : 0}%` }}
                    />
                  </div>
                </div>

                {/* 1-Tap Card Actions (44px+ touch targets) */}
                <div className="flex items-center gap-2 flex-wrap pt-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      playTapSound();
                      hapticTap();
                      startReviewQuiz({
                        bookId: entry.bookId,
                        questionIds: [question.question_id],
                        targetCount: 1,
                        title: `単問復習 · ${entry.bookShortTitle}`,
                      });
                    }}
                    className="min-h-[44px] px-3 rounded-xl bg-brand hover:bg-brand-hover text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    <span>解く</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleToggleMastered(entry)}
                    className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                      entry.isExcluded
                        ? 'bg-success-soft border-success/30 text-success hover:bg-success/15'
                        : 'bg-elevated border-border text-ink-muted hover:text-ink hover:border-border-strong'
                    }`}
                  >
                    {entry.isExcluded ? (
                      <>
                        <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>復習に戻す</span>
                      </>
                    ) : (
                      <>
                        <EyeOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>マスター除外</span>
                      </>
                    )}
                  </button>

                  {hasHistory && !isConfirmingReset && (
                    <button
                      type="button"
                      onClick={() => {
                        playTapSound();
                        setConfirmResetId(question.question_id);
                      }}
                      className="min-h-[44px] px-3 rounded-xl border border-border bg-elevated text-ink-muted hover:text-danger hover:border-danger/40 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                    >
                      <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>記憶リセット</span>
                    </button>
                  )}

                  {isConfirmingReset && (
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleResetCard(question.question_id)}
                        className="min-h-[44px] px-3 rounded-xl bg-danger text-white text-xs font-bold"
                      >
                        リセット確定
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmResetId(null)}
                        className="min-h-[44px] px-2.5 rounded-xl border border-border bg-elevated text-xs font-semibold text-ink-muted"
                      >
                        中止
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      playTapSound();
                      hapticTap();
                      setEditingQuestion({
                        unitId: entry.unitId,
                        questionId: question.question_id,
                      });
                    }}
                    className="min-h-[44px] px-3 rounded-xl border border-border bg-elevated text-ink-muted hover:text-brand hover:border-brand/40 text-xs font-semibold inline-flex items-center gap-1.5 ml-auto transition-colors"
                  >
                    <Edit3 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>問題編集</span>
                  </button>
                </div>
              </article>
            );
          })}

          {filtered.length > visibleLimit && (
            <button
              type="button"
              onClick={() => setVisibleLimit((prev) => prev + 30)}
              className="w-full min-h-[46px] rounded-xl border border-border bg-surface hover:bg-elevated text-xs font-bold text-brand transition-colors tabular-nums"
            >
              さらに表示する（残り {filtered.length - visibleLimit} 問）
            </button>
          )}
        </div>
      )}
    </div>
  );
}
