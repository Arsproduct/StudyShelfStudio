// Celebration Result Screen: Accuracy, XP, Daily Ring & Streak, Non-Decreasing / CAT Ability Score,
// Tier Promotion Celebration, Expandable Question Explanations, and Weakness Retry CTA.

import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  Award,
  BookMarked,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Flame,
  Home,
  Lightbulb,
  Play,
  RotateCcw,
  Sparkles,
  Trophy,
  XCircle,
} from 'lucide-react';
import { db } from '../../storage/db';
import {
  DEFAULT_APP_SETTINGS,
  type FsrsRating,
  type QuestionV3,
} from '../../domain/schema';
import { FSRS_RATING } from '../../domain/fsrs';
import { getTierIndex } from '../../domain/ranking';
import { formatPageReference } from '../../domain/pageRef';
import {
  evaluateDailyRing,
  evaluateStreak,
  formatLocalDateKey,
  getLevelFromXp,
} from '../../domain/gamification';
import {
  useAppStore,
  type CompletedSessionSummary,
} from '../../store/useAppStore';
import { StreakRing } from '../components/StreakRing';
import { TierBadge } from '../components/TierBadge';
import { MathText } from '../components/MathText';
import { playCelebrateSound, playTapSound } from '../../platform/sound';
import { hapticCelebrate, hapticTap } from '../../platform/haptics';

export interface ResultScreenProps {
  summary: CompletedSessionSummary;
}

const RATING_LABELS: Record<FsrsRating, { text: string; cls: string }> = {
  1: { text: 'もう一度', cls: 'bg-danger-soft text-danger border-danger/30' },
  2: { text: '迷った', cls: 'bg-warning-soft text-warning border-warning/30' },
  3: { text: 'できた', cls: 'bg-brand-soft text-brand border-brand/30' },
  4: { text: '楽勝', cls: 'bg-success-soft text-success border-success/30' },
};

function formatDuration(ms: number): string {
  const totalSec = Math.max(1, Math.round(ms / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  if (min === 0) return `${sec}秒`;
  return `${min}分${String(sec).padStart(2, '0')}秒`;
}

export function ResultScreen({ summary }: ResultScreenProps) {
  const selectTab = useAppStore((s) => s.selectTab);
  const openBook = useAppStore((s) => s.openBook);
  const startUnitQuiz = useAppStore((s) => s.startUnitQuiz);
  const startReviewQuiz = useAppStore((s) => s.startReviewQuiz);

  const accuracyPct =
    summary.totalQuestions > 0
      ? Math.round((summary.correctCount / summary.totalQuestions) * 100)
      : 0;
  const isPerfect =
    summary.totalQuestions > 0 && summary.correctCount === summary.totalQuestions;

  const tierPromoted =
    summary.tierBefore !== undefined &&
    summary.tierAfter !== undefined &&
    getTierIndex(summary.tierAfter) > getTierIndex(summary.tierBefore);

  const reviewTargetItems = useMemo(
    () =>
      summary.items.filter(
        (item) =>
          !item.isCorrect ||
          item.rating === FSRS_RATING.Again ||
          item.rating === FSRS_RATING.Hard,
      ),
    [summary.items],
  );

  const [listFilter, setListFilter] = useState<'review' | 'all'>(() =>
    reviewTargetItems.length > 0 ? 'review' : 'all',
  );
  const [expandedKeys, setExpandedKeys] = useState<ReadonlySet<string>>(() => new Set());
  const celebratedRef = useRef(false);

  // Trigger celebratory sound/haptics once on mount
  useEffect(() => {
    if (celebratedRef.current) return;
    celebratedRef.current = true;
    if (accuracyPct >= 70 || summary.dailyGoalJustCompleted || tierPromoted) {
      playCelebrateSound();
      hapticCelebrate();
    }
  }, [accuracyPct, summary.dailyGoalJustCompleted, tierPromoted]);

  // Hydrate live Dexie effort metrics + full question payloads for inline explanation review
  const liveData = useLiveQuery(async () => {
    const [dailyStats, settingsRec, units, book] = await Promise.all([
      db.dailyStats.toArray(),
      db.settings.get('app'),
      db.units.toArray(),
      summary.bookId ? db.books.get(summary.bookId) : Promise.resolve(undefined),
    ]);

    const questionMap = new Map<string, QuestionV3>();
    for (const u of units) {
      if (u.deletedAt !== null) continue;
      for (const q of u.data.questions) {
        questionMap.set(q.question_id, q);
      }
    }

    return {
      dailyStats,
      settings: settingsRec?.value
        ? { ...DEFAULT_APP_SETTINGS, ...settingsRec.value }
        : DEFAULT_APP_SETTINGS,
      questionMap,
      book,
    };
  }, [summary.bookId]);

  const todayKey = formatLocalDateKey(new Date());
  const effort = useMemo(() => {
    if (!liveData) return null;
    const todayStat = liveData.dailyStats.find((s) => s.date === todayKey);
    const dailyRing = evaluateDailyRing(
      todayStat,
      liveData.settings.dailyGoal,
      todayKey,
    );
    const streak = evaluateStreak(
      liveData.dailyStats,
      todayKey,
      liveData.settings.streakFreezes,
    );
    const totalXp = liveData.dailyStats.reduce((sum, s) => sum + s.xpEarned, 0);
    const levelInfo = getLevelFromXp(totalXp);
    return { dailyRing, streak, levelInfo };
  }, [liveData, todayKey]);

  const displayedItems =
    listFilter === 'review' ? reviewTargetItems : summary.items;

  const toggleExpand = (key: string) => {
    playTapSound();
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const scoreDelta =
    summary.scoreBefore !== undefined && summary.scoreAfter !== undefined
      ? summary.scoreAfter - summary.scoreBefore
      : null;

  const heroHeadline = tierPromoted
    ? `ランクアップ！${summary.tierAfter} 到達`
    : isPerfect
      ? 'パーフェクト！完璧な理解です'
      : accuracyPct >= 80
        ? '素晴らしいペースです！'
        : accuracyPct >= 50
          ? 'ナイスチャレンジ！着実に定着中'
          : '弱点を発見できました！復習で伸びます';

  const uniqueRetryIds = Array.from(
    new Set(reviewTargetItems.map((i) => i.questionId)),
  );
  const hasAbilityCard =
    summary.scoreAfter !== undefined && summary.tierAfter !== undefined;
  const showRoadmapCta = Boolean(summary.bookId);
  const showRepeatUnitCta = Boolean(summary.bookId && summary.unitId);
  const showReviewListCta = summary.mode === 'review';
  const navCtaCount =
    (showRoadmapCta ? 1 : 0) +
    (showRepeatUnitCta ? 1 : 0) +
    (showReviewListCta ? 1 : 0) +
    1;
  const navCtaGridClass =
    navCtaCount <= 1
      ? 'grid-cols-1'
      : navCtaCount === 2
        ? 'grid-cols-1 sm:grid-cols-2'
        : 'grid-cols-1 sm:grid-cols-3';

  return (
    <div className="min-h-dvh bg-bg text-ink pb-10">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-6 space-y-5">
        {/* 1. Celebration Hero Card */}
        <motion.section
          initial={{ opacity: 0, y: 12, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.25 }}
          className="card-editorial rounded-3xl p-5 sm:p-6 space-y-5 relative overflow-hidden"
        >
          <div
            className="absolute inset-x-0 top-0 h-1.5"
            style={{
              backgroundColor:
                tierPromoted || isPerfect
                  ? 'var(--color-success)'
                  : 'var(--color-brand)',
            }}
          />

          {/* Top Celebration Pills */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-brand bg-brand-soft px-2.5 py-1 rounded-full truncate max-w-full">
              {summary.title}
            </span>
            <div className="flex items-center gap-1.5 flex-wrap">
              {summary.dailyGoalJustCompleted && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-success-soft text-success text-xs font-bold border border-success/30">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  今日の目標達成！
                </span>
              )}
              {tierPromoted && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200 text-xs font-bold border border-amber-300 dark:border-amber-700">
                  <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
                  ランクアップ
                </span>
              )}
            </div>
          </div>

          {/* Headline & Big Accuracy Stat */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1.5 min-w-0">
              <h1 className="text-xl sm:text-2xl font-extrabold text-ink tracking-tight leading-snug">
                {heroHeadline}
              </h1>
              <p className="text-xs sm:text-sm text-ink-muted tabular-nums">
                {summary.correctCount} / {summary.totalQuestions} 問正解
                {summary.perfectBonusXp > 0
                  ? ` · パーフェクトボーナス +${summary.perfectBonusXp} XP`
                  : ''}
              </p>
            </div>

            <div className="flex items-baseline gap-1 shrink-0 self-start sm:self-center">
              <span
                className={`text-4xl sm:text-5xl font-extrabold tracking-tight tabular-nums ${
                  accuracyPct >= 80
                    ? 'text-success'
                    : accuracyPct >= 50
                      ? 'text-brand'
                      : 'text-warning'
                }`}
              >
                {accuracyPct}
              </span>
              <span className="text-lg font-bold text-ink-muted">%</span>
            </div>
          </div>

          {/* 3 Compact Metric Tiles */}
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-2xl bg-elevated border border-border px-2 py-3 text-center">
              <div className="text-[10.5px] sm:text-[11px] font-semibold text-ink-muted flex items-center justify-center gap-1 whitespace-nowrap">
                <Sparkles className="h-3.5 w-3.5 text-brand shrink-0" aria-hidden="true" />
                <span>獲得XP</span>
              </div>
              <div className="text-base sm:text-lg font-extrabold text-brand mt-1 tabular-nums">
                +{summary.totalXpEarned}
              </div>
            </div>

            <div className="rounded-2xl bg-elevated border border-border px-2 py-3 text-center">
              <div className="text-[10.5px] sm:text-[11px] font-semibold text-ink-muted flex items-center justify-center gap-1 whitespace-nowrap">
                <Flame className="h-3.5 w-3.5 text-amber-500 shrink-0" aria-hidden="true" />
                <span>最大コンボ</span>
              </div>
              <div className="text-base sm:text-lg font-extrabold text-ink mt-1 tabular-nums">
                {summary.maxCombo}
              </div>
            </div>

            <div className="rounded-2xl bg-elevated border border-border px-2 py-3 text-center">
              <div className="text-[10.5px] sm:text-[11px] font-semibold text-ink-muted flex items-center justify-center gap-1 whitespace-nowrap">
                <Clock className="h-3.5 w-3.5 text-ink-muted shrink-0" aria-hidden="true" />
                <span>所要時間</span>
              </div>
              <div className="text-base sm:text-lg font-extrabold text-ink mt-1 tabular-nums">
                {formatDuration(summary.durationMs)}
              </div>
            </div>
          </div>
        </motion.section>

        {/* 2. Effort & Book Score Cards (1-col if only one is present) */}
        <div
          className={
            effort && hasAbilityCard
              ? 'grid grid-cols-1 sm:grid-cols-2 gap-4'
              : 'grid grid-cols-1 gap-4'
          }
        >
          {/* Effort Card */}
          {effort && (
            <motion.section
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2, delay: 0.05 }}
              className="card-editorial rounded-2xl p-4 sm:p-5 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-bold text-ink-muted tracking-wide">
                  今日の学習記録
                </h2>
                <span className="text-xs font-bold text-brand tabular-nums">
                  Lv.{effort.levelInfo.level}
                </span>
              </div>

              <StreakRing
                answered={effort.dailyRing.answered}
                goal={effort.dailyRing.goal}
                completed={effort.dailyRing.completed}
                currentStreak={effort.streak.currentStreak}
                freezesAvailable={effort.streak.freezesAvailable}
                streakAtRisk={effort.streak.streakAtRisk}
                size={96}
              />
            </motion.section>
          )}

          {/* Ability Card */}
          {hasAbilityCard && (
            <motion.section
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2, delay: 0.08 }}
              className="card-editorial rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-bold text-ink-muted tracking-wide flex items-center gap-1.5">
                  <Award className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
                  {summary.mode === 'assessment' ? '実力判定の結果' : '書籍スコア'}
                </h2>
              </div>

              <div className="space-y-3">
                {/* Tier transition */}
                <div className="flex items-center gap-2 flex-wrap">
                  {summary.tierBefore && summary.tierBefore !== summary.tierAfter ? (
                    <>
                      <TierBadge tier={summary.tierBefore} size="sm" />
                      <ArrowRight className="h-4 w-4 text-ink-muted" aria-hidden="true" />
                      <TierBadge tier={summary.tierAfter!} size="md" showJapanese />
                    </>
                  ) : (
                    <TierBadge tier={summary.tierAfter!} size="md" showJapanese />
                  )}
                </div>

                {/* Score transition */}
                <div className="flex items-baseline gap-2 flex-wrap tabular-nums">
                  {summary.scoreBefore !== undefined && (
                    <>
                      <span className="text-sm font-semibold text-ink-muted">
                        {summary.scoreBefore} pt
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 text-ink-subtle" aria-hidden="true" />
                    </>
                  )}
                  <span className="text-2xl font-extrabold text-ink">
                    {summary.scoreAfter}
                  </span>
                  <span className="text-xs font-semibold text-ink-muted">/ 1000 pt</span>

                  {scoreDelta !== null && scoreDelta !== 0 && (
                    <span
                      className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                        scoreDelta > 0
                          ? 'bg-success-soft text-success'
                          : 'bg-warning-soft text-warning'
                      }`}
                    >
                      {scoreDelta > 0 ? `+${scoreDelta}` : scoreDelta} pt
                    </span>
                  )}
                </div>

                {summary.mode === 'assessment' && (
                  <p className="text-xs text-ink-muted leading-snug text-pretty">
                    {tierPromoted
                      ? 'おめでとうございます！実力判定テストでランクアップしました。'
                      : '今回の解答結果に基づき実力スコアを更新しました。'}
                  </p>
                )}
              </div>
            </motion.section>
          )}
        </div>

        {/* 3. Primary & Secondary Navigation CTAs (Dynamic column count, zero blank gaps) */}
        <section className="space-y-2.5">
          {uniqueRetryIds.length > 0 && (
            <button
              type="button"
              onClick={() => {
                playTapSound();
                hapticTap();
                startReviewQuiz({
                  bookId: summary.bookId,
                  questionIds: uniqueRetryIds,
                  targetCount: uniqueRetryIds.length,
                  title: `弱点リトライ（${uniqueRetryIds.length}問）`,
                });
              }}
              className="w-full min-h-[48px] px-5 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-xs transition-colors tabular-nums"
            >
              <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>間違えた・迷った問題を再挑戦（{uniqueRetryIds.length}問）</span>
            </button>
          )}

          <div className={`grid ${navCtaGridClass} gap-2.5`}>
            {showRoadmapCta && (
              <button
                type="button"
                onClick={() => {
                  playTapSound();
                  openBook(summary.bookId!);
                }}
                className="min-h-[44px] px-4 rounded-xl border border-border bg-surface hover:border-brand/50 text-ink text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <BookOpen className="h-4 w-4 text-brand shrink-0" aria-hidden="true" />
                <span>ロードマップへ</span>
              </button>
            )}

            {showRepeatUnitCta && (
              <button
                type="button"
                onClick={() => {
                  playTapSound();
                  startUnitQuiz(summary.bookId!, summary.unitId!, summary.title);
                }}
                className="min-h-[44px] px-4 rounded-xl border border-border bg-surface hover:border-brand/50 text-ink text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <Play className="h-4 w-4 text-brand shrink-0 fill-current" aria-hidden="true" />
                <span>もう一度演習</span>
              </button>
            )}

            {showReviewListCta && (
              <button
                type="button"
                onClick={() => {
                  playTapSound();
                  selectTab('review');
                }}
                className="min-h-[44px] px-4 rounded-xl border border-border bg-surface hover:border-brand/50 text-ink text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <RotateCcw className="h-4 w-4 text-brand shrink-0" aria-hidden="true" />
                <span>復習一覧へ</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                playTapSound();
                selectTab('home');
              }}
              className={`min-h-[44px] px-4 rounded-xl text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
                uniqueRetryIds.length === 0
                  ? 'bg-brand hover:bg-brand-hover text-white shadow-xs'
                  : 'border border-border bg-elevated hover:border-border-strong text-ink'
              }`}
            >
              <Home className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>ホームへ</span>
            </button>
          </div>
        </section>

        {/* 4. Session Questions Breakdown & Inline Explanation Inspector */}
        <section className="card-editorial rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-ink tracking-tight">
                今回の演習ふりかえり
              </h2>
              <p className="text-xs text-ink-muted mt-0.5 text-pretty">
                各問題をタップすると解説と解法のコツを確認できます
              </p>
            </div>

            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-elevated border border-border w-full sm:w-auto">
              <button
                type="button"
                onClick={() => {
                  playTapSound();
                  setListFilter('review');
                }}
                aria-pressed={listFilter === 'review'}
                className={`min-h-[44px] px-3 rounded-lg text-xs font-bold transition-colors tabular-nums whitespace-nowrap ${
                  listFilter === 'review'
                    ? 'bg-surface dark:bg-slate-700 text-brand dark:text-white shadow-xs border border-border dark:border-slate-500/70'
                    : 'text-ink-muted hover:text-ink border border-transparent'
                }`}
              >
                要復習（{reviewTargetItems.length}）
              </button>
              <button
                type="button"
                onClick={() => {
                  playTapSound();
                  setListFilter('all');
                }}
                aria-pressed={listFilter === 'all'}
                className={`min-h-[44px] px-3 rounded-lg text-xs font-bold transition-colors tabular-nums whitespace-nowrap ${
                  listFilter === 'all'
                    ? 'bg-surface dark:bg-slate-700 text-brand dark:text-white shadow-xs border border-border dark:border-slate-500/70'
                    : 'text-ink-muted hover:text-ink border border-transparent'
                }`}
              >
                すべて（{summary.items.length}）
              </button>
            </div>
          </div>

          {displayedItems.length === 0 ? (
            <div className="rounded-xl bg-success-soft/60 border border-success/25 p-4 text-center text-xs sm:text-sm text-success font-semibold">
              誤答・迷った問題はありませんでした！全問しっかり定着しています。
            </div>
          ) : (
            <div className="space-y-2.5">
              {displayedItems.map((item, idx) => {
                const rowKey = `${item.questionId}-${idx}`;
                const q = liveData?.questionMap.get(item.questionId);
                const isExpanded = expandedKeys.has(rowKey);
                const ratingMeta = RATING_LABELS[item.rating];

                return (
                  <div
                    key={rowKey}
                    className="rounded-2xl border border-border bg-surface overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => toggleExpand(rowKey)}
                      aria-expanded={isExpanded}
                      className="w-full min-h-[56px] px-3.5 py-3 text-left flex items-start gap-3 hover:bg-elevated/60 transition-colors"
                    >
                      {item.isCorrect ? (
                        <CheckCircle2
                          className="h-5 w-5 text-success shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                      ) : (
                        <XCircle
                          className="h-5 w-5 text-danger shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                      )}

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[10px] font-bold ${ratingMeta.cls}`}
                          >
                            {ratingMeta.text}
                          </span>
                          <span className="text-[11px] font-semibold text-ink-muted tabular-nums">
                            Lv.{item.difficulty}
                          </span>
                          {item.conceptTag && (
                            <span className="text-[11px] text-ink-subtle truncate max-w-[160px]">
                              #{item.conceptTag}
                            </span>
                          )}
                        </div>
                        <div className="text-xs sm:text-sm font-semibold text-ink line-clamp-2 leading-snug">
                          {q ? (
                            <MathText html={q.prompt_html} inline />
                          ) : (
                            item.questionId
                          )}
                        </div>
                      </div>

                      <span className="text-ink-muted shrink-0 mt-1">
                        {isExpanded ? (
                          <ChevronUp className="h-4.5 w-4.5" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="h-4.5 w-4.5" aria-hidden="true" />
                        )}
                      </span>
                    </button>

                    <AnimatePresence initial={false}>
                      {isExpanded && q && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.18 }}
                          className="overflow-hidden border-t border-border bg-elevated/45"
                        >
                          <div className="p-3.5 sm:p-4 space-y-3 text-xs sm:text-sm">
                            <div className="space-y-1">
                              <div className="text-[11px] font-bold text-brand">ポイント・根拠</div>
                              <div className="text-ink leading-relaxed">
                                <MathText html={q.explanation.core} />
                              </div>
                            </div>

                            {q.explanation.distractor_analysis && (
                              <div className="space-y-1">
                                <div className="text-[11px] font-bold text-ink-muted">
                                  間違いやすい点
                                </div>
                                <div className="text-ink leading-relaxed">
                                  <MathText html={q.explanation.distractor_analysis} />
                                </div>
                              </div>
                            )}

                            {q.explanation.takeaway && (
                              <div className="rounded-xl bg-warning-soft/70 border border-warning/30 p-3 flex items-start gap-2">
                                <Lightbulb
                                  className="h-4 w-4 text-warning shrink-0 mt-0.5"
                                  aria-hidden="true"
                                />
                                <div className="min-w-0 flex-1 text-ink">
                                  <div className="text-[11px] font-bold text-warning mb-0.5">
                                    解法のコツ
                                  </div>
                                  <MathText html={q.explanation.takeaway} />
                                </div>
                              </div>
                            )}

                            {formatPageReference(q.source_page) && (
                              <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-ink-muted tabular-nums">
                                <BookMarked className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>出典: {formatPageReference(q.source_page)}</span>
                              </div>
                            )}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
