// High-Speed 7-Format Quiz Screen & Seamless Explanation Bottom Sheet
// Supports: (1) Unit Practice, (2) FSRS Smart Review, (3) Weakness Focus, (4) IRT-CAT Assessment.
// All 7 question formats are 100% one-hand tap-friendly (zero drag required) & 390px overflow-free.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  BookMarked,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  Flame,
  HelpCircle,
  Lightbulb,
  Link2,
  Maximize2,
  Minimize2,
  RotateCcw,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import { createLocalSnapshot, db } from '../../storage/db';
import {
  recordAssessmentSession,
  recordQuestionAttempt,
} from '../../storage/repository';
import { scheduleAutoSync } from '../../storage/syncEngine';
import {
  DEFAULT_APP_SETTINGS,
  type AppSettings,
  type FsrsRating,
  type QuestionTypeV3,
  type QuestionV3,
  type ReviewCard,
  type StudyLog,
  type TierName,
} from '../../domain/schema';
import {
  FSRS_RATING,
  buildReviewQueue,
  collectActiveQuestionIds,
  createNewReviewCard,
  filterActiveReviewCards,
  scheduleAllRatings,
  type SchedulePreview,
} from '../../domain/fsrs';
import {
  createInitialBookScore,
  formatCleanQuizSubtitle,
  irtProbability,
  selectNextCatQuestion,
  type AssessmentItemResult,
} from '../../domain/ranking';
import { formatPageReference } from '../../domain/pageRef';
import {
  calculateAnswerXp,
  calculatePerfectSessionBonusXp,
  evaluateDailyRing,
  formatLocalDateKey,
} from '../../domain/gamification';
import {
  createInitialDraft,
  deterministicShuffle,
  evaluateQuestionAnswer,
  isDraftComplete,
  parseClozeTemplate,
  type QuestionDraftAnswer,
  type QuestionEvaluationResult,
} from '../../domain/quizEvaluation';
import {
  useAppStore,
  type CompletedSessionSummary,
  type QuizSessionAnswerItem,
} from '../../store/useAppStore';
import { MathText } from '../components/MathText';
import { StimulusRenderer } from '../components/StimulusRenderer';
import {
  playCorrectSound,
  playFlipSound,
  playTapSound,
  playWrongSound,
} from '../../platform/sound';
import {
  hapticError,
  hapticSuccess,
  hapticTap,
} from '../../platform/haptics';

export interface QuizScreenProps {
  mode: StudyLog['mode'];
  bookId?: string;
  unitId?: string;
  questionIds?: string[];
  targetCount?: number;
  conceptTag?: string;
  title?: string;
}

interface ResolvedQuestionEntry {
  question: QuestionV3;
  bookId: string;
  unitId: string;
  bookTitle: string;
  unitTitle: string;
}

interface SessionBootstrap {
  headerTitle: string;
  modeLabel: string;
  settings: AppSettings;
  queue: ResolvedQuestionEntry[];
  catPool: ResolvedQuestionEntry[];
  targetTotal: number;
  cardsMap: Map<string, ReviewCard>;
  scoreBefore?: number;
  tierBefore?: TierName;
  initialTheta: number;
  initialRd: number;
  dailyCompletedBefore: boolean;
}

const QUESTION_TYPE_LABELS: Record<QuestionTypeV3, string> = {
  single_choice: '単一選択',
  multi_select: '複数選択',
  true_false: '○×判定',
  cloze_choice: '穴埋め選択',
  ordering: '並べ替え',
  matching: 'ペア結び',
  short_recall: '自己採点',
};

const BAND_LABELS = {
  basic: { text: '基礎', cls: 'bg-success-soft text-success border-success/25' },
  standard: { text: '標準', cls: 'bg-brand-soft text-brand border-brand/25' },
  advanced: { text: '応用', cls: 'bg-warning-soft text-warning border-warning/25' },
} as const;

const PAIR_BADGE_STYLES = [
  'bg-blue-600 text-white border-blue-600',
  'bg-emerald-600 text-white border-emerald-600',
  'bg-amber-600 text-white border-amber-600',
  'bg-violet-600 text-white border-violet-600',
  'bg-rose-600 text-white border-rose-600',
  'bg-cyan-600 text-white border-cyan-600',
] as const;

const PAIR_RING_STYLES = [
  'border-blue-500/70 bg-blue-50/60 dark:bg-blue-950/35',
  'border-emerald-500/70 bg-emerald-50/60 dark:bg-emerald-950/35',
  'border-amber-500/70 bg-amber-50/60 dark:bg-amber-950/35',
  'border-violet-500/70 bg-violet-50/60 dark:bg-violet-950/35',
  'border-rose-500/70 bg-rose-50/60 dark:bg-rose-950/35',
  'border-cyan-500/70 bg-cyan-50/60 dark:bg-cyan-950/35',
] as const;

export function QuizScreen({
  mode,
  bookId,
  unitId,
  questionIds,
  targetCount,
  conceptTag,
  title,
}: QuizScreenProps) {
  const goBack = useAppStore((s) => s.goBack);
  const openResult = useAppStore((s) => s.openResult);

  const [boot, setBoot] = useState<SessionBootstrap | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Active question progression state
  const [currentEntry, setCurrentEntry] = useState<ResolvedQuestionEntry | null>(null);
  const [questionIndex, setQuestionIndex] = useState<number>(0);
  const [draft, setDraft] = useState<QuestionDraftAnswer | null>(null);
  const [evaluation, setEvaluation] = useState<QuestionEvaluationResult | null>(null);
  const [schedulePreview, setSchedulePreview] = useState<SchedulePreview | null>(null);
  const [sheetExpanded, setSheetExpanded] = useState<boolean>(false);
  const [isRecording, setIsRecording] = useState<boolean>(false);

  // Format-specific ephemeral UI helpers
  const [activeBlankIndex, setActiveBlankIndex] = useState<number | null>(null);
  const [selectedLeftId, setSelectedLeftId] = useState<string | null>(null);
  const [hintOpen, setHintOpen] = useState<boolean>(false);

  // Session counters & CAT tracking
  const [answeredItems, setAnsweredItems] = useState<QuizSessionAnswerItem[]>([]);
  const [combo, setCombo] = useState<number>(0);
  const [maxCombo, setMaxCombo] = useState<number>(0);
  const [exitConfirmOpen, setExitConfirmOpen] = useState<boolean>(false);

  // Mutable refs for timestamps, CAT state, and live card cache
  const sessionStartMsRef = useRef<number>(Date.now());
  const questionStartMsRef = useRef<number>(Date.now());
  const cardsMapRef = useRef<Map<string, ReviewCard>>(new Map());
  const catAnsweredIdsRef = useRef<Set<string>>(new Set());
  const catRecentTagsRef = useRef<string[]>([]);
  const catThetaRef = useRef<number>(50);
  const catRdRef = useRef<number>(20);
  const catResultsRef = useRef<AssessmentItemResult[]>([]);
  const latestBookScoreRef = useRef<{ score: number; tier: TierName } | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const sheetDragStartYRef = useRef<number | null>(null);

  const prepareQuestionState = useCallback((entry: ResolvedQuestionEntry | null) => {
    setCurrentEntry(entry);
    setEvaluation(null);
    setSchedulePreview(null);
    setSheetExpanded(false);
    setSelectedLeftId(null);
    setHintOpen(false);
    questionStartMsRef.current = Date.now();
    scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });

    if (!entry) {
      setDraft(null);
      setActiveBlankIndex(null);
      return;
    }

    setDraft(createInitialDraft(entry.question));
    if (entry.question.type === 'cloze_choice') {
      const sorted = [...entry.question.payload.blanks].sort((a, b) => a.index - b.index);
      setActiveBlankIndex(sorted[0]?.index ?? null);
    } else {
      setActiveBlankIndex(null);
    }
  }, []);

  // Load session data ONCE on mount so live DB writes mid-session never mutate the active queue
  useEffect(() => {
    let cancelled = false;

    const loadSession = async () => {
      try {
        const [allBooks, allUnits, allCards, settingsRec] = await Promise.all([
          db.books.toArray(),
          db.units.toArray(),
          db.reviewCards.toArray(),
          db.settings.get('app'),
        ]);

        const settings: AppSettings = settingsRec?.value
          ? { ...DEFAULT_APP_SETTINGS, ...settingsRec.value }
          : { ...DEFAULT_APP_SETTINGS };

        const activeBooks = new Map(
          allBooks.filter((b) => b.deletedAt == null).map((b) => [b.bookId, b]),
        );
        const activeUnits = allUnits.filter(
          (u) => u.deletedAt == null && activeBooks.has(u.bookId),
        );

        const activeQuestionIds = collectActiveQuestionIds(allBooks, allUnits);
        const activeCards = filterActiveReviewCards(allCards, activeQuestionIds);
        const cardsMap = new Map<string, ReviewCard>(
          activeCards.map((c) => [c.questionId, c]),
        );

        const entryByQuestionId = new Map<string, ResolvedQuestionEntry>();
        const entryByBookAndQuestionId = new Map<string, ResolvedQuestionEntry>();
        const entryByUnitAndQuestionId = new Map<string, ResolvedQuestionEntry>();
        for (const u of activeUnits) {
          const b = activeBooks.get(u.bookId)!;
          for (const q of u.data.questions) {
            const resolved: ResolvedQuestionEntry = {
              question: q,
              bookId: u.bookId,
              unitId: u.unitId,
              bookTitle: b.title,
              unitTitle: u.data.unit.title,
            };
            entryByQuestionId.set(q.question_id, resolved);
            entryByBookAndQuestionId.set(`${u.bookId}::${q.question_id}`, resolved);
            entryByUnitAndQuestionId.set(`${u.unitId}::${q.question_id}`, resolved);
          }
        }

        const todayKey = formatLocalDateKey(new Date());
        const todayStat = await db.dailyStats.get(todayKey);
        const dailyCompletedBefore = evaluateDailyRing(
          todayStat,
          settings.dailyGoal,
          todayKey,
        ).completed;

        let queue: ResolvedQuestionEntry[] = [];
        let catPool: ResolvedQuestionEntry[] = [];
        let headerTitle = title ?? '演習';
        let modeLabel = '単元演習';
        let effectiveTarget = 0;

        if (mode === 'unit' && unitId) {
          const targetUnit = activeUnits.find((u) => u.unitId === unitId);
          if (targetUnit) {
            const b = activeBooks.get(targetUnit.bookId);
            headerTitle = title ?? targetUnit.data.unit.title;
            queue = targetUnit.data.questions.map((q) => ({
              question: q,
              bookId: targetUnit.bookId,
              unitId: targetUnit.unitId,
              bookTitle: b?.title ?? targetUnit.data.book.title,
              unitTitle: targetUnit.data.unit.title,
            }));
            effectiveTarget = queue.length;
          }
        } else if (mode === 'assessment' && bookId) {
          modeLabel = '実力判定テスト';
          const b = activeBooks.get(bookId);
          headerTitle = b?.title ?? title ?? '実力判定テスト';
          const bookUnits = activeUnits.filter((u) => u.bookId === bookId);
          catPool = bookUnits.flatMap((u) =>
            u.data.questions.map((q) => ({
              question: q,
              bookId: u.bookId,
              unitId: u.unitId,
              bookTitle: b?.title ?? u.data.book.title,
              unitTitle: u.data.unit.title,
            })),
          );
          effectiveTarget = Math.min(
            Math.max(1, targetCount ?? 10),
            catPool.length,
          );
        } else if (mode === 'review' || mode === 'weakness') {
          modeLabel = mode === 'review' ? '復習' : '弱点集中演習';
          if (questionIds && questionIds.length > 0) {
            for (const qid of questionIds) {
              const found =
                (unitId ? entryByUnitAndQuestionId.get(`${unitId}::${qid}`) : undefined) ??
                (bookId ? entryByBookAndQuestionId.get(`${bookId}::${qid}`) : undefined) ??
                entryByQuestionId.get(qid);
              if (found && (!bookId || found.bookId === bookId)) queue.push(found);
            }
          } else if (mode === 'review') {
            const dueItems = buildReviewQueue(activeCards, Date.now(), {
              mode: settings.reviewQueueMode,
              limit: targetCount ?? settings.reviewSessionLimit,
              targetRetention: settings.targetRetention,
              bookId,
            });
            for (const item of dueItems) {
              const found = entryByQuestionId.get(item.card.questionId);
              if (found) queue.push(found);
            }
          } else if (conceptTag) {
            for (const entry of entryByQuestionId.values()) {
              if (bookId && entry.bookId !== bookId) continue;
              if (entry.question.concept_tag === conceptTag) {
                queue.push(entry);
              }
            }
          }
          effectiveTarget = queue.length;
          if (!title) {
            headerTitle = mode === 'review' ? '今日の復習' : (conceptTag ?? '演習');
          }
        }

        // Determine baseline book score if session is scoped to a single book
        const resolvedBookId =
          bookId ??
          queue[0]?.bookId ??
          catPool[0]?.bookId;
        const singleBookScope =
          Boolean(resolvedBookId) &&
          (mode === 'assessment' ||
            mode === 'unit' ||
            queue.every((item) => item.bookId === resolvedBookId));

        let scoreBefore: number | undefined;
        let tierBefore: TierName | undefined;
        let initialTheta = 50;
        let initialRd = 20;

        if (singleBookScope && resolvedBookId) {
          const existingScore =
            (await db.bookScores.get(resolvedBookId)) ??
            createInitialBookScore(resolvedBookId);
          scoreBefore = existingScore.score;
          tierBefore = existingScore.tier;
          initialTheta = existingScore.answeredCount === 0 ? 50 : existingScore.theta;
          initialRd = Math.max(12, existingScore.rd);
          latestBookScoreRef.current = {
            score: existingScore.score,
            tier: existingScore.tier,
          };
        }

        if (cancelled) return;

        cardsMapRef.current = cardsMap;
        catAnsweredIdsRef.current = new Set();
        catRecentTagsRef.current = [];
        catThetaRef.current = initialTheta;
        catRdRef.current = initialRd;
        catResultsRef.current = [];
        sessionStartMsRef.current = Date.now();

        const bootstrap: SessionBootstrap = {
          headerTitle,
          modeLabel,
          settings,
          queue,
          catPool,
          targetTotal: effectiveTarget,
          cardsMap,
          scoreBefore,
          tierBefore,
          initialTheta,
          initialRd,
          dailyCompletedBefore,
        };

        setBoot(bootstrap);

        if (mode === 'assessment') {
          const firstCat = selectNextCatQuestion(
            catPool.map((e) => e.question),
            initialTheta,
            catAnsweredIdsRef.current,
            [],
          );
          const firstEntry = firstCat
            ? catPool.find((e) => e.question.question_id === firstCat.question_id) ?? null
            : null;
          prepareQuestionState(firstEntry);
        } else {
          prepareQuestionState(queue[0] ?? null);
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(
            err instanceof Error ? err.message : '演習データの読み込みに失敗しました',
          );
        }
      }
    };

    void loadSession();
    return () => {
      cancelled = true;
    };
  }, [mode, bookId, unitId, questionIds, targetCount, conceptTag, title, prepareQuestionState]);

  // Deterministic shuffled lists for ordering & matching questions
  const shuffledOrderingItems = useMemo(() => {
    if (!currentEntry || currentEntry.question.type !== 'ordering') return [];
    return deterministicShuffle(
      currentEntry.question.payload.items,
      currentEntry.question.question_id,
      true,
    );
  }, [currentEntry]);

  const shuffledMatchingRightItems = useMemo(() => {
    if (!currentEntry || currentEntry.question.type !== 'matching') return [];
    const rights = currentEntry.question.payload.pairs.map((p) => ({
      right_id: p.right_id,
      right_html: p.right_html,
    }));
    return deterministicShuffle(
      rights,
      `${currentEntry.question.question_id}:right`,
      true,
    );
  }, [currentEntry]);

  // Submit & open seamless explanation bottom sheet
  const submitDraft = useCallback(
    (finalDraft: QuestionDraftAnswer) => {
      if (!currentEntry || !boot || evaluation) return;

      const result = evaluateQuestionAnswer(currentEntry.question, finalDraft);
      setDraft(finalDraft);
      setEvaluation(result);
      setSheetExpanded(false);

      // Compute live FSRS v5 next-interval previews for bottom-sheet rating buttons
      const nowMs = Date.now();
      const existingCard =
        cardsMapRef.current.get(currentEntry.question.question_id) ??
        createNewReviewCard(
          currentEntry.question.question_id,
          currentEntry.bookId,
          currentEntry.unitId,
          nowMs,
        );
      const preview = scheduleAllRatings(existingCard, nowMs, {
        targetRetention: boot.settings.targetRetention,
      });
      setSchedulePreview(preview);

      if (result.isCorrect) {
        playCorrectSound();
        hapticSuccess();
      } else {
        playWrongSound();
        hapticError();
      }
    },
    [currentEntry, boot, evaluation],
  );

  // Record FSRS rating into Dexie via repository.ts and advance to next question or ResultScreen
  const handleRateAndNext = useCallback(
    async (rating: FsrsRating) => {
      if (!currentEntry || !boot || !evaluation || isRecording) return;
      setIsRecording(true);
      playTapSound();
      hapticTap();

      const nowMs = Date.now();
      const durationMs = Math.max(200, nowMs - questionStartMsRef.current);
      const nextCombo = evaluation.isCorrect ? combo + 1 : 0;
      const nextMaxCombo = Math.max(maxCombo, nextCombo);

      try {
        const persisted = await recordQuestionAttempt({
          questionId: currentEntry.question.question_id,
          bookId: currentEntry.bookId,
          unitId: currentEntry.unitId,
          conceptTag: currentEntry.question.concept_tag,
          difficulty: currentEntry.question.difficulty,
          discrimination: currentEntry.question.discrimination,
          isCorrect: evaluation.isCorrect,
          rating,
          mode,
          durationMs,
          comboCount: nextCombo,
          nowMs,
        });

        cardsMapRef.current.set(
          currentEntry.question.question_id,
          persisted.reviewCard,
        );
        if (mode !== 'assessment') {
          latestBookScoreRef.current = {
            score: persisted.bookScore.score,
            tier: persisted.bookScore.tier,
          };
        }

        const answerItem: QuizSessionAnswerItem = {
          questionId: currentEntry.question.question_id,
          bookId: currentEntry.bookId,
          unitId: currentEntry.unitId,
          conceptTag: currentEntry.question.concept_tag,
          difficulty: currentEntry.question.difficulty,
          isCorrect: evaluation.isCorrect,
          rating,
          xpEarned: persisted.xpEarned,
          durationMs,
        };

        const nextItems = [...answeredItems, answerItem];
        setAnsweredItems(nextItems);
        setCombo(nextCombo);
        setMaxCombo(nextMaxCombo);

        // Determine next question or finish
        const nextIndex = questionIndex + 1;
        let nextEntry: ResolvedQuestionEntry | null = null;

        if (mode === 'assessment') {
          catAnsweredIdsRef.current.add(currentEntry.question.question_id);
          catRecentTagsRef.current.push(currentEntry.question.concept_tag);
          catResultsRef.current.push({
            questionId: currentEntry.question.question_id,
            difficulty: currentEntry.question.difficulty,
            discrimination: currentEntry.question.discrimination,
            isCorrect: evaluation.isCorrect,
          });

          // Live working IRT theta update so the next selected item adapts immediately
          const a = Math.min(2.0, Math.max(0.5, currentEntry.question.discrimination ?? 1.0));
          const p = irtProbability(
            catThetaRef.current,
            currentEntry.question.difficulty,
            a,
          );
          const residual = (evaluation.isCorrect ? 1 : 0) - p;
          const step = residual * a * Math.max(4.5, catRdRef.current * 0.45);
          catThetaRef.current = Math.min(100, Math.max(0, catThetaRef.current + step));
          catRdRef.current = Math.min(30, Math.max(6, catRdRef.current * 0.93));

          if (nextIndex < boot.targetTotal) {
            const nextCatQ = selectNextCatQuestion(
              boot.catPool.map((e) => e.question),
              catThetaRef.current,
              catAnsweredIdsRef.current,
              catRecentTagsRef.current,
            );
            if (nextCatQ) {
              nextEntry =
                boot.catPool.find((e) => e.question.question_id === nextCatQ.question_id) ??
                null;
            }
          }
        } else {
          nextEntry = boot.queue[nextIndex] ?? null;
        }

        if (nextEntry) {
          setQuestionIndex(nextIndex);
          prepareQuestionState(nextEntry);
          return;
        }

        // Session Finished!
        let finalScoreAfter = latestBookScoreRef.current?.score;
        let finalTierAfter = latestBookScoreRef.current?.tier;

        if (mode === 'assessment' && bookId && catResultsRef.current.length > 0) {
          const updatedScore = await recordAssessmentSession(
            bookId,
            catResultsRef.current,
            nowMs,
          );
          finalScoreAfter = updatedScore.score;
          finalTierAfter = updatedScore.tier;
        }

        const correctCount = nextItems.filter((i) => i.isCorrect).length;
        const isPerfect =
          nextItems.length >= 3 && correctCount === nextItems.length;
        const perfectBonusXp = isPerfect
          ? calculatePerfectSessionBonusXp(nextItems.length)
          : 0;

        if (perfectBonusXp > 0) {
          const dateKey = formatLocalDateKey(new Date(nowMs));
          const stat = await db.dailyStats.get(dateKey);
          if (stat) {
            await db.dailyStats.put({
              ...stat,
              xpEarned: stat.xpEarned + perfectBonusXp,
            });
          }
        }

        const todayKey = formatLocalDateKey(new Date(nowMs));
        const afterStat = await db.dailyStats.get(todayKey);
        const dailyCompletedAfter = evaluateDailyRing(
          afterStat,
          boot.settings.dailyGoal,
          todayKey,
        ).completed;

        // Tier 1 auto snapshot + Tier 2 debounced auto-sync in background (non-blocking)
        void createLocalSnapshot('session_complete', db, nowMs).catch(() => {});
        scheduleAutoSync();

        const totalXpEarned =
          nextItems.reduce((sum, i) => sum + i.xpEarned, 0) + perfectBonusXp;

        const resolvedBookId =
          bookId ??
          (nextItems.every((i) => i.bookId === nextItems[0]?.bookId)
            ? nextItems[0]?.bookId
            : undefined);

        const summary: CompletedSessionSummary = {
          mode,
          title: boot.headerTitle,
          bookId: resolvedBookId,
          unitId,
          totalQuestions: nextItems.length,
          correctCount,
          totalXpEarned,
          perfectBonusXp,
          maxCombo: nextMaxCombo,
          durationMs: Math.max(1000, nowMs - sessionStartMsRef.current),
          scoreBefore: boot.scoreBefore,
          scoreAfter: finalScoreAfter,
          tierBefore: boot.tierBefore,
          tierAfter: finalTierAfter,
          dailyGoalJustCompleted: !boot.dailyCompletedBefore && dailyCompletedAfter,
          items: nextItems,
        };

        openResult(summary);
      } finally {
        setIsRecording(false);
      }
    },
    [
      currentEntry,
      boot,
      evaluation,
      isRecording,
      combo,
      maxCombo,
      mode,
      answeredItems,
      questionIndex,
      prepareQuestionState,
      bookId,
      unitId,
      openResult,
    ],
  );

  // Sheet vertical drag support (touch & mouse pointer)
  const handleSheetPointerDown = (e: React.PointerEvent) => {
    sheetDragStartYRef.current = e.clientY;
  };
  const handleSheetPointerUp = (e: React.PointerEvent) => {
    if (sheetDragStartYRef.current === null) return;
    const dy = e.clientY - sheetDragStartYRef.current;
    sheetDragStartYRef.current = null;
    if (dy < -36) {
      setSheetExpanded(true);
    } else if (dy > 36) {
      setSheetExpanded(false);
    }
  };

  if (loadError) {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center p-6 text-center space-y-4 max-w-md mx-auto">
        <AlertCircle className="h-10 w-10 text-danger" aria-hidden="true" />
        <h1 className="text-lg font-bold text-ink">演習を開始できませんでした</h1>
        <p className="text-xs sm:text-sm text-ink-muted">{loadError}</p>
        <button
          type="button"
          onClick={goBack}
          className="min-h-[44px] px-5 rounded-xl bg-brand text-white text-sm font-bold"
        >
          戻る
        </button>
      </div>
    );
  }

  if (!boot) {
    return (
      <div className="min-h-dvh p-4 max-w-3xl mx-auto space-y-4 animate-pulse">
        <div className="h-14 rounded-xl bg-border/60" />
        <div className="h-36 rounded-2xl bg-border/50" />
        <div className="h-16 rounded-xl bg-border/50" />
        <div className="h-16 rounded-xl bg-border/50" />
      </div>
    );
  }

  if (!currentEntry || !draft || boot.targetTotal === 0) {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center p-6 text-center space-y-4 max-w-md mx-auto">
        <div className="h-14 w-14 rounded-2xl bg-success-soft text-success flex items-center justify-center">
          <CheckCircle2 className="h-7 w-7" aria-hidden="true" />
        </div>
        <h1 className="text-lg font-bold text-ink">対象の問題がありません</h1>
        <p className="text-xs sm:text-sm text-ink-muted">
          {mode === 'review'
            ? '現在、復習期限に到達している問題はありません。素晴らしい定着状態です！'
            : 'この条件に一致する問題が見つかりませんでした。'}
        </p>
        <button
          type="button"
          onClick={goBack}
          className="min-h-[44px] px-5 rounded-xl bg-brand text-white text-sm font-bold"
        >
          前の画面に戻る
        </button>
      </div>
    );
  }

  const question = currentEntry.question;
  const isAnswered = evaluation !== null;
  const canSubmit = !isAnswered && isDraftComplete(question, draft);
  const progressPct = Math.round(((questionIndex + (isAnswered ? 1 : 0)) / boot.targetTotal) * 100);
  const bandMeta = BAND_LABELS[question.difficulty_band];
  const previewXp = evaluation
    ? calculateAnswerXp({
        isCorrect: evaluation.isCorrect,
        difficulty: question.difficulty,
        comboCount: evaluation.isCorrect ? combo + 1 : 0,
      })
    : 0;

  // ============================================================================
  // Render All 7 Question Interaction UIs
  // ============================================================================

  const renderQuestionInteractiveArea = () => {
    switch (question.type) {
      // 1. Single Choice (1-tap immediate answer)
      case 'single_choice': {
        const selectedId = draft.type === 'single_choice' ? draft.choiceId : null;
        return (
          <div className="space-y-2.5" role="radiogroup" aria-label="選択肢">
            {question.payload.choices.map((choice, idx) => {
              const isSelected = selectedId === choice.id;
              const isCorrectChoice = choice.id === question.answer;
              const badgeLabel = choice.id.length <= 2 ? choice.id : String.fromCharCode(65 + idx);

              let cardCls =
                'bg-surface border-border hover:border-brand/60 text-ink';
              let badgeCls = 'bg-elevated text-ink-muted border-border';

              if (isAnswered) {
                if (isCorrectChoice) {
                  cardCls = 'bg-success-soft border-success text-ink ring-1 ring-success/40';
                  badgeCls = 'bg-success text-white border-success';
                } else if (isSelected && !isCorrectChoice) {
                  cardCls = 'bg-danger-soft border-danger text-ink ring-1 ring-danger/40';
                  badgeCls = 'bg-danger text-white border-danger';
                } else {
                  cardCls = 'bg-surface/60 border-border text-ink-muted opacity-65';
                }
              } else if (isSelected) {
                cardCls = 'bg-brand-soft border-brand text-ink';
                badgeCls = 'bg-brand text-white border-brand';
              }

              return (
                <button
                  key={choice.id}
                  type="button"
                  disabled={isAnswered}
                  onClick={() => {
                    submitDraft({ type: 'single_choice', choiceId: choice.id });
                  }}
                  className={`w-full min-h-[54px] px-3.5 py-3 rounded-2xl border text-left flex items-start gap-3 transition-all ${cardCls}`}
                >
                  <span
                    className={`mt-0.5 h-7 w-7 rounded-lg border text-xs font-bold flex items-center justify-center shrink-0 ${badgeCls}`}
                  >
                    {badgeLabel}
                  </span>
                  <div className="min-w-0 flex-1 text-sm sm:text-[15px] leading-relaxed">
                    <MathText html={choice.text_html} inline />
                  </div>
                  {isAnswered && isCorrectChoice && (
                    <CheckCircle2 className="h-5 w-5 text-success shrink-0 mt-0.5" aria-hidden="true" />
                  )}
                  {isAnswered && isSelected && !isCorrectChoice && (
                    <XCircle className="h-5 w-5 text-danger shrink-0 mt-0.5" aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>
        );
      }

      // 2. Multi Select (explicit required count, order-insensitive)
      case 'multi_select': {
        const selectedIds = draft.type === 'multi_select' ? draft.choiceIds : [];
        const selectedSet = new Set(selectedIds);
        const answerSet = new Set(question.answer);
        const reqCount = question.payload.select_count;
        const countStatus =
          selectedIds.length === reqCount
            ? 'text-success bg-success-soft border-success/30'
            : selectedIds.length > reqCount
              ? 'text-danger bg-danger-soft border-danger/30'
              : 'text-brand bg-brand-soft border-brand/25';

        const toggleChoice = (id: string) => {
          if (isAnswered) return;
          playTapSound();
          hapticTap();
          const next = selectedSet.has(id)
            ? selectedIds.filter((x) => x !== id)
            : [...selectedIds, id];
          setDraft({ type: 'multi_select', choiceIds: next });
        };

        return (
          <div className="space-y-3">
            <div
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-bold tabular-nums ${countStatus}`}
            >
              <span>{reqCount}つ選択してください</span>
              <span>
                （選択中 {selectedIds.length} / {reqCount}）
              </span>
            </div>

            <div className="space-y-2.5" role="group" aria-label="複数選択オプション">
              {question.payload.choices.map((choice) => {
                const isSelected = selectedSet.has(choice.id);
                const isExpected = answerSet.has(choice.id);

                let cardCls = 'bg-surface border-border hover:border-brand/50 text-ink';
                let boxCls = 'bg-surface border-border-strong text-transparent';

                if (isAnswered) {
                  if (isExpected && isSelected) {
                    cardCls = 'bg-success-soft border-success text-ink';
                    boxCls = 'bg-success border-success text-white';
                  } else if (isExpected && !isSelected) {
                    cardCls = 'bg-success-soft/50 border-success/60 border-dashed text-ink';
                    boxCls = 'bg-surface border-success text-success';
                  } else if (!isExpected && isSelected) {
                    cardCls = 'bg-danger-soft border-danger text-ink';
                    boxCls = 'bg-danger border-danger text-white';
                  } else {
                    cardCls = 'bg-surface/60 border-border text-ink-muted opacity-65';
                  }
                } else if (isSelected) {
                  cardCls = 'bg-brand-soft border-brand text-ink ring-1 ring-brand/30';
                  boxCls = 'bg-brand border-brand text-white';
                }

                return (
                  <button
                    key={choice.id}
                    type="button"
                    disabled={isAnswered}
                    aria-pressed={isSelected}
                    onClick={() => toggleChoice(choice.id)}
                    className={`w-full min-h-[54px] px-3.5 py-3 rounded-2xl border text-left flex items-start gap-3 transition-all ${cardCls}`}
                  >
                    <span
                      className={`mt-0.5 h-6 w-6 rounded-md border-2 flex items-center justify-center shrink-0 transition-colors ${boxCls}`}
                    >
                      <Check className="h-3.5 w-3.5 stroke-[3]" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1 text-sm sm:text-[15px] leading-relaxed">
                      <MathText html={choice.text_html} inline />
                    </div>
                    {isAnswered && isExpected && !isSelected && (
                      <span className="text-[11px] font-bold text-success shrink-0">正解</span>
                    )}
                    {isAnswered && !isExpected && isSelected && (
                      <XCircle className="h-5 w-5 text-danger shrink-0 mt-0.5" aria-hidden="true" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        );
      }

      // 3. True / False (with statement card & correction callout)
      case 'true_false': {
        const selectedVal = draft.type === 'true_false' ? draft.value : null;
        return (
          <div className="space-y-3.5">
            <div className="rounded-2xl bg-elevated border border-border p-4 text-sm sm:text-[15px] font-medium text-ink leading-relaxed">
              <MathText html={question.payload.statement_html} />
            </div>

            <div className="grid grid-cols-2 gap-3">
              {(
                [
                  { val: true, symbol: '○', label: '正しい' },
                  { val: false, symbol: '×', label: '誤り' },
                ] as const
              ).map((opt) => {
                const isSelected = selectedVal === opt.val;
                const isCorrectOpt = question.answer === opt.val;

                let cls = 'bg-surface border-border hover:border-brand/60 text-ink';
                if (isAnswered) {
                  if (isCorrectOpt) {
                    cls = 'bg-success-soft border-success text-success ring-1 ring-success/40';
                  } else if (isSelected && !isCorrectOpt) {
                    cls = 'bg-danger-soft border-danger text-danger ring-1 ring-danger/40';
                  } else {
                    cls = 'bg-surface/60 border-border text-ink-muted opacity-60';
                  }
                }

                return (
                  <button
                    key={String(opt.val)}
                    type="button"
                    disabled={isAnswered}
                    onClick={() => submitDraft({ type: 'true_false', value: opt.val })}
                    className={`min-h-[68px] rounded-2xl border-2 px-3 py-3 flex flex-col items-center justify-center gap-0.5 font-bold transition-all ${cls}`}
                  >
                    <span className="text-2xl leading-none">{opt.symbol}</span>
                    <span className="text-xs sm:text-sm">{opt.label}</span>
                  </button>
                );
              })}
            </div>

            {isAnswered && question.payload.correction_html && (
              <div className="rounded-2xl bg-brand-soft/75 border border-brand/30 p-3.5 text-xs sm:text-sm text-ink space-y-1">
                <div className="font-bold text-brand text-xs">正しい記述・訂正ポイント</div>
                <MathText html={question.payload.correction_html} />
              </div>
            )}
          </div>
        );
      }

      // 4. Cloze Choice ([[1]] numbered blank chips + option selector)
      case 'cloze_choice': {
        const selections = draft.type === 'cloze_choice' ? draft.selections : {};
        const sortedBlanks = [...question.payload.blanks].sort((a, b) => a.index - b.index);
        const segments = parseClozeTemplate(question.payload.template_html);
        const currentBlank =
          sortedBlanks.find((b) => b.index === activeBlankIndex) ?? sortedBlanks[0] ?? null;

        const handleSelectOption = (blankIdx: number, optionValue: string) => {
          if (isAnswered) return;
          playTapSound();
          hapticTap();
          const nextSelections = { ...selections, [blankIdx]: optionValue };
          setDraft({ type: 'cloze_choice', selections: nextSelections });

          // Auto-focus next unfilled blank
          const nextUnfilled = sortedBlanks.find(
            (b) => b.index !== blankIdx && !nextSelections[b.index],
          );
          if (nextUnfilled) {
            setActiveBlankIndex(nextUnfilled.index);
          }
        };

        return (
          <div className="space-y-4">
            {/* Template with interactive inline numbered blank chips */}
            <div className="rounded-2xl bg-surface border border-border p-4 text-sm sm:text-[15px] leading-loose text-ink">
              {segments.map((seg, sIdx) => {
                if (seg.kind === 'html') {
                  return <MathText key={`seg-${sIdx}`} html={seg.html} inline />;
                }
                const blankIdx = seg.blankIndex;
                const chosen = selections[blankIdx];
                const isActive = !isAnswered && currentBlank?.index === blankIdx;
                const blankPos = sortedBlanks.findIndex((b) => b.index === blankIdx);
                const expectedAns = blankPos >= 0 ? question.answer[blankPos] : undefined;
                const blankOk = evaluation?.itemCorrectness?.[String(blankIdx)];

                let chipCls =
                  'bg-elevated border-border-strong text-ink-muted hover:border-brand';
                if (isAnswered) {
                  chipCls = blankOk
                    ? 'bg-success-soft border-success text-success font-bold'
                    : 'bg-danger-soft border-danger text-danger font-bold';
                } else if (isActive) {
                  chipCls = 'bg-brand text-white border-brand font-bold ring-2 ring-brand/30';
                } else if (chosen) {
                  chipCls = 'bg-brand-soft border-brand/60 text-brand font-semibold';
                }

                return (
                  <span key={`blank-${blankIdx}-${sIdx}`} className="inline-flex items-center gap-1 mx-1 align-middle flex-wrap">
                    <button
                      type="button"
                      disabled={isAnswered}
                      onClick={() => {
                        playTapSound();
                        setActiveBlankIndex(blankIdx);
                      }}
                      className={`inline-flex items-center gap-1.5 min-h-[44px] px-3 py-1 rounded-xl border text-xs sm:text-sm transition-all max-w-full ${chipCls}`}
                    >
                      <span className="font-extrabold tabular-nums shrink-0">
                        ({blankIdx})
                      </span>
                      <span className="min-w-0">
                        {chosen ? <MathText html={chosen} inline /> : '空欄を選択'}
                      </span>
                    </button>
                    {isAnswered && blankOk === false && expectedAns && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-lg bg-success-soft text-success text-xs font-bold border border-success/30">
                        正: <MathText html={expectedAns} inline className="ml-1" />
                      </span>
                    )}
                  </span>
                );
              })}
            </div>

            {/* Option Picker for Active Blank */}
            {!isAnswered && currentBlank && (
              <div className="rounded-2xl bg-elevated border border-border p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-brand tabular-nums">
                    空欄 ({currentBlank.index}) に当てはまる語句を選択
                  </span>
                  <div className="flex items-center gap-1">
                    {sortedBlanks.map((b) => (
                      <button
                        key={b.index}
                        type="button"
                        onClick={() => setActiveBlankIndex(b.index)}
                        className={`min-w-[44px] min-h-[44px] rounded-xl text-xs font-bold border tabular-nums transition-colors ${
                          currentBlank.index === b.index
                            ? 'bg-brand text-white border-brand'
                            : selections[b.index]
                              ? 'bg-brand-soft text-brand border-brand/40'
                              : 'bg-surface text-ink-muted border-border'
                        }`}
                      >
                        ({b.index})
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {currentBlank.options.map((opt, oIdx) => {
                    const chosen = selections[currentBlank.index] === opt;
                    return (
                      <button
                        key={`${currentBlank.index}-${oIdx}`}
                        type="button"
                        onClick={() => handleSelectOption(currentBlank.index, opt)}
                        className={`min-h-[48px] px-3.5 py-2.5 rounded-xl border text-left text-sm font-medium transition-colors ${
                          chosen
                            ? 'bg-brand-soft border-brand text-brand font-bold'
                            : 'bg-surface border-border text-ink hover:border-brand/50'
                        }`}
                      >
                        <MathText html={opt} inline />
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        );
      }

      // 5. Ordering (Tap-to-stack + Up/Down swap + Tap-to-remove, zero drag)
      case 'ordering': {
        const orderedIds = draft.type === 'ordering' ? draft.orderedIds : [];
        const itemById = new Map(question.payload.items.map((it) => [it.id, it]));
        const placedSet = new Set(orderedIds);
        const remainingItems = shuffledOrderingItems.filter((it) => !placedSet.has(it.id));

        const addToOrder = (id: string) => {
          if (isAnswered) return;
          playTapSound();
          hapticTap();
          setDraft({ type: 'ordering', orderedIds: [...orderedIds, id] });
        };

        const removeFromOrder = (id: string) => {
          if (isAnswered) return;
          playTapSound();
          setDraft({
            type: 'ordering',
            orderedIds: orderedIds.filter((x) => x !== id),
          });
        };

        const moveOrder = (idx: number, delta: -1 | 1) => {
          if (isAnswered) return;
          const targetIdx = idx + delta;
          if (targetIdx < 0 || targetIdx >= orderedIds.length) return;
          playTapSound();
          hapticTap();
          const next = [...orderedIds];
          const tmp = next[idx]!;
          next[idx] = next[targetIdx]!;
          next[targetIdx] = tmp;
          setDraft({ type: 'ordering', orderedIds: next });
        };

        return (
          <div className="space-y-4">
            <p className="text-xs font-semibold text-ink-muted">
              {question.payload.instruction}
            </p>

            {/* Stacked Answer Zone */}
            <div className="rounded-2xl bg-elevated border border-border p-3 space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-ink-muted px-1">
                <span>並べた順番</span>
                <span className="tabular-nums">
                  {orderedIds.length} / {question.payload.items.length}
                </span>
              </div>

              {orderedIds.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border-strong py-5 px-3 text-center text-xs text-ink-muted">
                  下の選択肢を順番にタップして並べてください
                </div>
              ) : (
                <div className="space-y-2">
                  {orderedIds.map((id, idx) => {
                    const item = itemById.get(id);
                    if (!item) return null;
                    const posOk = evaluation?.itemCorrectness?.[id];
                    const rowCls = isAnswered
                      ? posOk
                        ? 'bg-success-soft border-success'
                        : 'bg-danger-soft border-danger'
                      : 'bg-surface border-border';

                    return (
                      <div
                        key={id}
                        className={`rounded-xl border px-3 py-2 flex items-center gap-2 ${rowCls}`}
                      >
                        <span className="h-7 w-7 rounded-lg bg-brand text-white text-xs font-bold flex items-center justify-center shrink-0 tabular-nums">
                          {idx + 1}
                        </span>
                        <div className="min-w-0 flex-1 text-xs sm:text-sm text-ink leading-snug">
                          <MathText html={item.text_html} inline />
                        </div>

                        {!isAnswered ? (
                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveOrder(idx, -1)}
                              aria-label="1つ上へ移動"
                              className="min-w-[44px] min-h-[44px] rounded-lg flex items-center justify-center text-ink-muted hover:text-ink hover:bg-elevated disabled:opacity-30"
                            >
                              <ArrowUp className="h-4 w-4" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === orderedIds.length - 1}
                              onClick={() => moveOrder(idx, 1)}
                              aria-label="1つ下へ移動"
                              className="min-w-[44px] min-h-[44px] rounded-lg flex items-center justify-center text-ink-muted hover:text-ink hover:bg-elevated disabled:opacity-30"
                            >
                              <ArrowDown className="h-4 w-4" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => removeFromOrder(id)}
                              aria-label="順番から外す"
                              className="min-w-[44px] min-h-[44px] rounded-lg flex items-center justify-center text-ink-muted hover:text-danger hover:bg-danger-soft"
                            >
                              <X className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </div>
                        ) : posOk ? (
                          <CheckCircle2 className="h-5 w-5 text-success shrink-0" aria-hidden="true" />
                        ) : (
                          <XCircle className="h-5 w-5 text-danger shrink-0" aria-hidden="true" />
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Remaining Pool */}
            {!isAnswered && remainingItems.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-bold text-ink-muted px-1">
                  選択肢（タップで追加）
                </div>
                {remainingItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => addToOrder(item.id)}
                    className="w-full min-h-[50px] px-3.5 py-2.5 rounded-2xl border border-border bg-surface hover:border-brand/60 text-left text-sm text-ink flex items-center justify-between gap-2 transition-colors"
                  >
                    <div className="min-w-0 flex-1 leading-snug">
                      <MathText html={item.text_html} inline />
                    </div>
                    <span className="text-xs font-bold text-brand shrink-0">＋追加</span>
                  </button>
                ))}
              </div>
            )}

            {/* Correct Sequence Display when Wrong */}
            {isAnswered && !evaluation.isCorrect && (
              <div className="rounded-2xl bg-success-soft/75 border border-success/35 p-3.5 space-y-2">
                <div className="text-xs font-bold text-success">正しい順番</div>
                <ol className="space-y-1.5 text-xs sm:text-sm text-ink">
                  {question.answer.map((id, idx) => {
                    const item = itemById.get(id);
                    return (
                      <li key={`ans-${id}`} className="flex items-start gap-2">
                        <span className="font-bold text-success tabular-nums">{idx + 1}.</span>
                        <span className="min-w-0 flex-1">
                          <MathText html={item?.text_html ?? id} inline />
                        </span>
                      </li>
                    );
                  })}
                </ol>
              </div>
            )}
          </div>
        );
      }

      // 6. Matching (Tap left -> Tap right color-coded pairing, 390px 2-column safe)
      case 'matching': {
        const pairs = draft.type === 'matching' ? draft.pairs : {};
        const leftIds = question.payload.pairs.map((p) => p.left_id);

        // Assign stable pair slot index 0..N-1 based on left_id order
        const leftIndexMap = new Map(leftIds.map((id, idx) => [id, idx]));
        const rightToLeft = new Map<string, string>();
        for (const [lId, rId] of Object.entries(pairs)) {
          if (rId) rightToLeft.set(rId, lId);
        }

        const handleLeftTap = (leftId: string) => {
          if (isAnswered) return;
          playTapSound();
          hapticTap();
          if (selectedLeftId === leftId) {
            setSelectedLeftId(null);
            return;
          }
          // If already paired and nothing selected, unlink on tap so undo is 1 tap
          if (!selectedLeftId && pairs[leftId]) {
            const next = { ...pairs };
            delete next[leftId];
            setDraft({ type: 'matching', pairs: next });
            return;
          }
          setSelectedLeftId(leftId);
        };

        const handleRightTap = (rightId: string) => {
          if (isAnswered) return;
          if (!selectedLeftId) {
            // Unlink if this right item is already paired
            const ownerLeft = rightToLeft.get(rightId);
            if (ownerLeft) {
              playTapSound();
              const next = { ...pairs };
              delete next[ownerLeft];
              setDraft({ type: 'matching', pairs: next });
            }
            return;
          }

          playFlipSound();
          hapticTap();
          const next = { ...pairs };
          // Remove any prior owner of this rightId
          for (const [k, v] of Object.entries(next)) {
            if (v === rightId) delete next[k];
          }
          next[selectedLeftId] = rightId;
          setDraft({ type: 'matching', pairs: next });
          setSelectedLeftId(null);
        };

        return (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <Link2 className="h-3.5 w-3.5 text-brand shrink-0" aria-hidden="true" />
                {selectedLeftId
                  ? '右列から対応する項目をタップ'
                  : '左と右を順にタップして結んでください（再タップで解除）'}
              </span>
              <span className="font-bold tabular-nums shrink-0">
                {Object.keys(pairs).length}/{leftIds.length}
              </span>
            </div>

            {/* 2-Column 390px-safe Grid */}
            <div className="grid grid-cols-2 gap-2 sm:gap-3 items-stretch">
              {/* Left Column */}
              <div className="space-y-2 min-w-0">
                <div className="text-[11px] font-bold text-ink-muted px-1">左の項目</div>
                {question.payload.pairs.map((p, idx) => {
                  const isActive = selectedLeftId === p.left_id;
                  const isPaired = Boolean(pairs[p.left_id]);
                  const pairColorIdx = idx % PAIR_BADGE_STYLES.length;
                  const ok = evaluation?.itemCorrectness?.[p.left_id];

                  let cls = 'bg-surface border-border hover:border-brand/50';
                  if (isAnswered) {
                    cls = ok
                      ? 'bg-success-soft border-success'
                      : 'bg-danger-soft border-danger';
                  } else if (isActive) {
                    cls = 'bg-brand-soft border-brand ring-2 ring-brand/30';
                  } else if (isPaired) {
                    cls = PAIR_RING_STYLES[pairColorIdx]!;
                  }

                  return (
                    <button
                      key={p.left_id}
                      type="button"
                      disabled={isAnswered}
                      onClick={() => handleLeftTap(p.left_id)}
                      className={`w-full min-h-[58px] p-2.5 sm:p-3 rounded-xl border-2 text-left text-xs sm:text-sm text-ink flex items-start gap-2 transition-all ${cls}`}
                    >
                      <span
                        className={`h-6 w-6 rounded-md text-[11px] font-extrabold flex items-center justify-center shrink-0 tabular-nums border ${
                          isPaired || isActive
                            ? PAIR_BADGE_STYLES[pairColorIdx]
                            : 'bg-elevated text-ink-muted border-border'
                        }`}
                      >
                        {idx + 1}
                      </span>
                      <div className="min-w-0 flex-1 leading-snug">
                        <MathText html={p.left_html} inline />
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Right Column */}
              <div className="space-y-2 min-w-0">
                <div className="text-[11px] font-bold text-ink-muted px-1">右の対応先</div>
                {shuffledMatchingRightItems.map((r) => {
                  const ownerLeft = rightToLeft.get(r.right_id);
                  const ownerIdx = ownerLeft !== undefined ? leftIndexMap.get(ownerLeft) : undefined;
                  const pairColorIdx =
                    ownerIdx !== undefined ? ownerIdx % PAIR_BADGE_STYLES.length : 0;
                  const ownerOk =
                    ownerLeft !== undefined
                      ? evaluation?.itemCorrectness?.[ownerLeft]
                      : undefined;

                  let cls = selectedLeftId
                    ? 'bg-surface border-brand/45 border-dashed hover:border-brand'
                    : 'bg-surface border-border hover:border-brand/50';
                  if (isAnswered && ownerLeft !== undefined) {
                    cls = ownerOk
                      ? 'bg-success-soft border-success'
                      : 'bg-danger-soft border-danger';
                  } else if (ownerIdx !== undefined) {
                    cls = PAIR_RING_STYLES[pairColorIdx]!;
                  }

                  return (
                    <button
                      key={r.right_id}
                      type="button"
                      disabled={isAnswered}
                      onClick={() => handleRightTap(r.right_id)}
                      className={`w-full min-h-[58px] p-2.5 sm:p-3 rounded-xl border-2 text-left text-xs sm:text-sm text-ink flex items-start gap-2 transition-all ${cls}`}
                    >
                      {ownerIdx !== undefined ? (
                        <span
                          className={`h-6 w-6 rounded-md text-[11px] font-extrabold flex items-center justify-center shrink-0 tabular-nums border ${PAIR_BADGE_STYLES[pairColorIdx]}`}
                        >
                          {ownerIdx + 1}
                        </span>
                      ) : (
                        <span className="h-6 w-6 rounded-md border border-dashed border-border-strong shrink-0" />
                      )}
                      <div className="min-w-0 flex-1 leading-snug">
                        <MathText html={r.right_html} inline />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Correct Pairs Display when Wrong */}
            {isAnswered && !evaluation.isCorrect && (
              <div className="rounded-2xl bg-success-soft/75 border border-success/35 p-3.5 space-y-2">
                <div className="text-xs font-bold text-success">正しい対応</div>
                <ul className="space-y-1.5 text-xs sm:text-sm text-ink">
                  {question.payload.pairs.map((p) => {
                    const rightId = question.answer[p.left_id];
                    const rightObj = question.payload.pairs.find(
                      (cand) => cand.right_id === rightId,
                    );
                    return (
                      <li key={`ans-pair-${p.left_id}`} className="flex items-start gap-1.5 flex-wrap">
                        <span className="font-semibold">
                          <MathText html={p.left_html} inline />
                        </span>
                        <span className="text-success font-bold">→</span>
                        <span>
                          <MathText html={rightObj?.right_html ?? rightId ?? ''} inline />
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>
        );
      }

      // 7. Short Recall (Mental Recall -> Reveal Model Answer & Key Terms -> Self-Grade)
      case 'short_recall': {
        const revealed = draft.type === 'short_recall' && draft.revealed;
        return (
          <div className="space-y-3.5">
            {question.payload.prompt_hint && !revealed && (
              <div>
                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    setHintOpen((prev) => !prev);
                  }}
                  className="min-h-[44px] px-3 rounded-xl border border-border bg-elevated hover:border-brand/40 text-xs font-semibold text-ink-muted inline-flex items-center gap-1.5"
                >
                  <HelpCircle className="h-4 w-4 text-brand" aria-hidden="true" />
                  <span>{hintOpen ? 'ヒントを隠す' : 'ヒントを見る'}</span>
                </button>
                {hintOpen && (
                  <div className="mt-2 rounded-xl bg-brand-soft/70 border border-brand/25 p-3 text-xs sm:text-sm text-ink">
                    <MathText html={question.payload.prompt_hint} />
                  </div>
                )}
              </div>
            )}

            {!revealed ? (
              <div className="rounded-2xl bg-elevated border border-border p-4 sm:p-5 text-center space-y-3.5">
                <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
                  頭の中やメモで答え・数式・要点を思い浮かべてから、模範解答を表示してください。
                </p>
                <button
                  type="button"
                  onClick={() => {
                    playFlipSound();
                    hapticTap();
                    setDraft({ type: 'short_recall', revealed: true, selfCorrect: null });
                  }}
                  className="w-full sm:w-auto min-h-[50px] px-6 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-xs transition-colors"
                >
                  <Eye className="h-4.5 w-4.5" aria-hidden="true" />
                  <span>模範解答を表示</span>
                </button>
              </div>
            ) : (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className="rounded-2xl bg-surface border-2 border-brand/30 p-4 space-y-3.5"
              >
                <div className="text-xs font-bold text-brand uppercase tracking-wider">
                  模範解答
                </div>
                <div className="text-sm sm:text-[15px] text-ink leading-relaxed">
                  <MathText html={question.payload.model_answer_html} />
                </div>

                {question.payload.key_terms && question.payload.key_terms.length > 0 && (
                  <div className="pt-2 border-t border-border space-y-1.5">
                    <div className="text-[11px] font-bold text-ink-muted">必須キーワード</div>
                    <div className="flex flex-wrap gap-1.5">
                      {question.payload.key_terms.map((term, idx) => (
                        <span
                          key={`kt-${idx}`}
                          className="inline-flex items-center px-2.5 py-1 rounded-lg bg-brand-soft text-brand text-xs font-semibold border border-brand/20"
                        >
                          <MathText html={term} inline />
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {!isAnswered && (
                  <div className="pt-2 border-t border-border space-y-2">
                    <div className="text-xs font-bold text-ink-muted text-center">
                      答えは合っていましたか？
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() =>
                          submitDraft({
                            type: 'short_recall',
                            revealed: true,
                            selfCorrect: false,
                          })
                        }
                        className="min-h-[52px] px-4 rounded-xl border-2 border-danger/45 bg-danger-soft hover:bg-danger/15 text-danger text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
                      >
                        <XCircle className="h-4.5 w-4.5 shrink-0" aria-hidden="true" />
                        <span>分からなかった</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          submitDraft({
                            type: 'short_recall',
                            revealed: true,
                            selfCorrect: true,
                          })
                        }
                        className="min-h-[52px] px-4 rounded-xl bg-success hover:opacity-95 text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-xs transition-colors"
                      >
                        <CheckCircle2 className="h-4.5 w-4.5 shrink-0" aria-hidden="true" />
                        <span>合っていた</span>
                      </button>
                    </div>
                  </div>
                )}
              </motion.div>
            )}
          </div>
        );
      }
    }
  };

  const needsManualSubmitButton =
    !isAnswered &&
    (question.type === 'multi_select' ||
      question.type === 'cloze_choice' ||
      question.type === 'ordering' ||
      question.type === 'matching');

  return (
    <div className="min-h-dvh flex flex-col bg-bg text-ink">
      {/* 1. Sticky Compact Header (short_title / min-w-0 truncate) */}
      <header className="sticky top-0 z-20 bg-surface/95 backdrop-blur-md border-b border-border">
        <div className="max-w-3xl mx-auto px-3 sm:px-5 h-14 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => {
                playTapSound();
                setExitConfirmOpen(true);
              }}
              aria-label="演習を終了"
              className="min-w-[44px] min-h-[44px] -ml-1.5 rounded-xl flex items-center justify-center text-ink-muted hover:text-ink hover:bg-elevated transition-colors shrink-0"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-semibold text-brand truncate">
                {boot.modeLabel}
              </div>
              <h1 className="text-sm font-bold text-ink truncate min-w-0">
                {formatCleanQuizSubtitle(
                  boot.modeLabel,
                  boot.headerTitle,
                  currentEntry.unitTitle,
                )}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <AnimatePresence>
              {combo >= 2 && (
                <motion.span
                  key={`combo-${combo}`}
                  initial={{ scale: 0.75, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.75, opacity: 0 }}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-700 text-[11px] font-extrabold tabular-nums"
                >
                  <Flame className="h-3.5 w-3.5 text-amber-500 fill-amber-500/30" aria-hidden="true" />
                  <span>{combo}</span>
                </motion.span>
              )}
            </AnimatePresence>

            <span className="px-2.5 py-1 rounded-full bg-elevated border border-border text-xs font-bold text-ink tabular-nums">
              {questionIndex + 1} / {boot.targetTotal}
            </span>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="h-1 bg-elevated w-full overflow-hidden">
          <motion.div
            className="h-full bg-brand"
            initial={false}
            animate={{ width: `${progressPct}%` }}
            transition={{ duration: 0.22 }}
          />
        </div>
      </header>

      {/* 2. Scrollable Question Area (Strict order: Prompt TOP -> Stimulus BELOW -> Controls) */}
      <div
        ref={scrollContainerRef}
        className={`flex-1 overflow-y-auto px-4 py-4 sm:px-6 ${
          isAnswered ? 'pb-[58dvh]' : needsManualSubmitButton ? 'pb-28' : 'pb-12'
        }`}
      >
        <div className="max-w-3xl mx-auto">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={`${question.question_id}-${questionIndex}`}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.16 }}
              className="space-y-4"
            >
              {/* Metadata Row */}
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[11px] font-bold tabular-nums ${bandMeta.cls}`}
                  >
                    Lv.{question.difficulty} {bandMeta.text}
                  </span>
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-elevated border border-border text-[11px] font-semibold text-ink-muted">
                    {QUESTION_TYPE_LABELS[question.type]}
                  </span>
                </div>

                {question.concept_tag && (
                  <span className="text-[11px] font-semibold text-ink-muted truncate max-w-[190px]">
                    #{question.concept_tag}
                  </span>
                )}
              </div>

              {/* Prompt Card (ALWAYS ABOVE STIMULUS) */}
              <section className="card-editorial rounded-2xl p-4 sm:p-5 space-y-4">
                <div className="text-[15px] sm:text-base font-semibold text-ink leading-relaxed">
                  <MathText html={question.prompt_html} />
                </div>

                {/* Stimulus ALWAYS BELOW prompt_html */}
                {question.stimulus && <StimulusRenderer stimulus={question.stimulus} />}
              </section>

              {/* Format-Specific Interactive Answer UI */}
              {renderQuestionInteractiveArea()}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>

      {/* 3. Fixed Thumb-Zone Submit Bar for Multi-step formats (multi_select / cloze / ordering / matching) */}
      {needsManualSubmitButton && (
        <div className="fixed inset-x-0 bottom-0 z-20 bg-surface/95 backdrop-blur-md border-t border-border pb-safe">
          <div className="max-w-3xl mx-auto px-4 py-3">
            <button
              type="button"
              disabled={!canSubmit}
              onClick={() => submitDraft(draft)}
              className="w-full min-h-[50px] rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-bold shadow-xs transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              解答を確定する
            </button>
          </div>
        </div>
      )}

      {/* 4. Seamless Explanation Bottom Sheet (Half <-> Full Expandable, Zero Overlap) */}
      <AnimatePresence>
        {isAnswered && evaluation && schedulePreview && (
          <motion.section
            key={`sheet-${question.question_id}`}
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 320, damping: 32 }}
            aria-label="解説ボトムシート"
            className={`fixed inset-x-0 bottom-0 z-30 max-w-3xl mx-auto flex flex-col rounded-t-3xl bg-surface border-t border-x border-border shadow-2xl transition-[height] duration-200 ${
              sheetExpanded ? 'h-[90dvh]' : 'h-[54dvh]'
            }`}
          >
            {/* Sheet Header + Drag Handle (shrink-0) */}
            <div
              onPointerDown={handleSheetPointerDown}
              onPointerUp={handleSheetPointerUp}
              className="shrink-0 px-4 pt-2 pb-3 border-b border-border select-none touch-none"
            >
              <div className="flex justify-center pb-2">
                <div className="h-1.5 w-12 rounded-full bg-border-strong" aria-hidden="true" />
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  {evaluation.isCorrect ? (
                    <span className="h-9 w-9 rounded-xl bg-success-soft text-success flex items-center justify-center shrink-0">
                      <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                    </span>
                  ) : (
                    <span className="h-9 w-9 rounded-xl bg-danger-soft text-danger flex items-center justify-center shrink-0">
                      <XCircle className="h-5 w-5" aria-hidden="true" />
                    </span>
                  )}

                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`text-base font-extrabold ${
                          evaluation.isCorrect ? 'text-success' : 'text-danger'
                        }`}
                      >
                        {evaluation.isCorrect ? '正解！' : '不正解'}
                      </span>
                      <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-brand-soft text-brand text-xs font-bold tabular-nums">
                        <Sparkles className="h-3 w-3" aria-hidden="true" />+{previewXp} XP
                      </span>
                    </div>
                    <div className="text-[11px] text-ink-muted truncate">
                      {evaluation.isCorrect
                        ? '手応えを選んで次へ進みましょう'
                        : mode === 'assessment'
                          ? 'テスト完了後にスコアを測定します'
                          : '復習リストに追加しました'}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    setSheetExpanded((prev) => !prev);
                  }}
                  aria-label={sheetExpanded ? '解説シートをハーフ表示に戻す' : '解説シートを全画面に展開'}
                  className="min-h-[44px] min-w-[44px] px-2.5 rounded-xl border border-border bg-elevated hover:bg-border/50 text-ink-muted hover:text-ink inline-flex items-center justify-center gap-1 text-xs font-semibold shrink-0"
                >
                  {sheetExpanded ? (
                    <>
                      <Minimize2 className="h-4 w-4" aria-hidden="true" />
                      <ChevronDown className="h-3.5 w-3.5 hidden sm:inline" aria-hidden="true" />
                    </>
                  ) : (
                    <>
                      <Maximize2 className="h-4 w-4" aria-hidden="true" />
                      <ChevronUp className="h-3.5 w-3.5 hidden sm:inline" aria-hidden="true" />
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Scrollable Explanation Body (flex-1 min-h-0 overflow-y-auto — NEVER overlaps action bar) */}
            <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-5 py-3.5 space-y-3.5 scroll-thin">
              {/* Core Explanation */}
              <div className="space-y-1.5">
                <div className="text-xs font-bold text-brand">ポイント・根拠</div>
                <div className="text-sm text-ink leading-relaxed">
                  <MathText html={question.explanation.core} />
                </div>
              </div>

              {/* Distractor Analysis */}
              {question.explanation.distractor_analysis && (
                <div className="rounded-xl bg-elevated border border-border p-3.5 space-y-1">
                  <div className="text-xs font-bold text-ink-muted">間違いやすい点</div>
                  <div className="text-xs sm:text-sm text-ink leading-relaxed">
                    <MathText html={question.explanation.distractor_analysis} />
                  </div>
                </div>
              )}

              {/* Takeaway */}
              {question.explanation.takeaway && (
                <div className="rounded-xl bg-warning-soft/75 border border-warning/30 p-3.5 flex items-start gap-2.5">
                  <Lightbulb className="h-4 w-4 text-warning shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="text-xs font-bold text-warning">解法のコツ</div>
                    <div className="text-xs sm:text-sm text-ink leading-relaxed">
                      <MathText html={question.explanation.takeaway} />
                    </div>
                  </div>
                </div>
              )}

              {/* Source Page */}
              {formatPageReference(question.source_page) && (
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-muted pt-1">
                  <BookMarked className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="tabular-nums">
                    出典: {formatPageReference(question.source_page)}
                  </span>
                </div>
              )}
            </div>

            {/* Fixed One-Hand Rating Action Bar (shrink-0, 44px+ guaranteed) */}
            <div className="shrink-0 border-t border-border bg-surface px-3 sm:px-5 pt-2.5 pb-3 pb-safe">
              {evaluation.isCorrect ? (
                <div className="grid grid-cols-[1fr_1.35fr_1fr] gap-2">
                  {/* Left: Subtle Hard */}
                  <button
                    type="button"
                    disabled={isRecording}
                    onClick={() => void handleRateAndNext(FSRS_RATING.Hard)}
                    className="min-h-[54px] px-2 py-1.5 rounded-xl border border-border bg-elevated hover:border-warning/60 hover:bg-warning-soft/50 text-ink flex flex-col items-center justify-center transition-colors disabled:opacity-50"
                  >
                    <span className="text-xs sm:text-sm font-bold leading-tight whitespace-nowrap">
                      迷った
                    </span>
                    <span className="text-[11px] font-semibold text-ink-muted tabular-nums mt-0.5 whitespace-nowrap">
                      {schedulePreview[FSRS_RATING.Hard].intervalLabel === '今すぐ'
                        ? '今すぐ'
                        : `${schedulePreview[FSRS_RATING.Hard].intervalLabel}後`}
                    </span>
                  </button>

                  {/* Center: Main Prominent Good */}
                  <button
                    type="button"
                    disabled={isRecording}
                    onClick={() => void handleRateAndNext(FSRS_RATING.Good)}
                    className="min-h-[54px] px-3 py-1.5 rounded-xl bg-brand hover:bg-brand-hover text-white shadow-sm flex flex-col items-center justify-center transition-colors disabled:opacity-50"
                  >
                    <span className="text-sm sm:text-base font-extrabold leading-tight whitespace-nowrap">
                      できた
                    </span>
                    <span className="text-[11px] font-semibold text-white/85 tabular-nums mt-0.5 whitespace-nowrap">
                      {schedulePreview[FSRS_RATING.Good].intervalLabel === '今すぐ'
                        ? '今すぐ'
                        : `${schedulePreview[FSRS_RATING.Good].intervalLabel}後`}
                    </span>
                  </button>

                  {/* Right: Subtle Easy */}
                  <button
                    type="button"
                    disabled={isRecording}
                    onClick={() => void handleRateAndNext(FSRS_RATING.Easy)}
                    className="min-h-[54px] px-2 py-1.5 rounded-xl border border-border bg-elevated hover:border-success/60 hover:bg-success-soft/50 text-ink flex flex-col items-center justify-center transition-colors disabled:opacity-50"
                  >
                    <span className="text-xs sm:text-sm font-bold leading-tight whitespace-nowrap">
                      楽勝
                    </span>
                    <span className="text-[11px] font-semibold text-ink-muted tabular-nums mt-0.5 whitespace-nowrap">
                      {schedulePreview[FSRS_RATING.Easy].intervalLabel === '今すぐ'
                        ? '今すぐ'
                        : `${schedulePreview[FSRS_RATING.Easy].intervalLabel}後`}
                    </span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={isRecording}
                  onClick={() => void handleRateAndNext(FSRS_RATING.Again)}
                  className="w-full min-h-[54px] px-4 py-2 rounded-xl bg-danger hover:opacity-95 text-white shadow-sm flex flex-col items-center justify-center transition-opacity disabled:opacity-50"
                >
                  <span className="text-sm sm:text-base font-extrabold inline-flex items-center gap-1.5 leading-tight">
                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                    次へ進む
                  </span>
                  <span className="text-[11px] font-semibold text-white/85 tabular-nums mt-0.5">
                    {schedulePreview[FSRS_RATING.Again].intervalLabel === '今すぐ'
                      ? 'すぐに再復習'
                      : `${schedulePreview[FSRS_RATING.Again].intervalLabel}後に再復習`}
                  </span>
                </button>
              )}
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      {/* 5. Exit Confirmation Modal (Prevents Accidental Mid-Quiz Exit) */}
      <AnimatePresence>
        {exitConfirmOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            role="dialog"
            aria-modal="true"
            aria-label="演習中断の確認"
            onClick={() => setExitConfirmOpen(false)}
            className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-2xl bg-surface border border-border p-5 shadow-2xl space-y-4"
            >
              <div className="space-y-1.5">
                <h2 className="text-base font-bold text-ink">演習を中断しますか？</h2>
                <p className="text-xs sm:text-sm text-ink-muted leading-relaxed prose-justify">
                  {answeredItems.length > 0
                    ? `解答済みの ${answeredItems.length}問の記録は保存されています。`
                    : '現在の演習を終了して前の画面に戻ります。'}
                  {mode === 'assessment'
                    ? ' 実力判定テストは最後まで完了するとスコアが更新されます。'
                    : ''}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    setExitConfirmOpen(false);
                  }}
                  className="min-h-[44px] px-3 rounded-xl border border-border bg-elevated hover:bg-border/50 text-ink text-sm font-semibold"
                >
                  演習を続ける
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    setExitConfirmOpen(false);
                    goBack();
                  }}
                  className="min-h-[44px] px-3 rounded-xl bg-danger hover:opacity-95 text-white text-sm font-bold"
                >
                  終了する
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
