// Book Detail Screen: Non-Decreasing 0..1000 Score, Unified Tier, Transparent 3-Metric
// Promotion Checklist, IRT-CAT Assessment Launcher, and 4-Structure Visual Unit Roadmap

import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Crown,
  Edit3,
  Gauge,
  HelpCircle,
  Play,
  Sparkles,
  Target,
} from 'lucide-react';
import { db } from '../../storage/db';
import type { ReviewCard, StructureType, UnitRecord } from '../../domain/schema';
import {
  buildAssessmentCourses,
  createInitialBookScore,
  evaluateBookRank,
  HIGH_DIFFICULTY_THRESHOLD,
  resolveAssessmentCount,
} from '../../domain/ranking';
import { formatPageReference } from '../../domain/pageRef';
import { filterActiveReviewCards } from '../../domain/fsrs';
import {
  computeUnitMastery,
  type UnitMasteryStage,
} from '../../domain/gamification';
import { useAppStore } from '../../store/useAppStore';
import { TierBadge } from '../components/TierBadge';
import { MathText } from '../components/MathText';
import { playTapSound } from '../../platform/sound';
import { hapticTap } from '../../platform/haptics';

interface RoadmapChapterGroup {
  key: string;
  chapterNumber: string | null;
  chapterTitle: string | null;
  units: UnitRecord[];
}

interface RoadmapPartGroup {
  key: string;
  partNumber: string | null;
  partTitle: string | null;
  chapters: RoadmapChapterGroup[];
}

function sortUnits(units: ReadonlyArray<UnitRecord>): UnitRecord[] {
  return [...units].sort((a, b) => {
    const p = (a.data.part?.order ?? 0) - (b.data.part?.order ?? 0);
    if (p !== 0) return p;
    const c = (a.data.chapter?.order ?? 0) - (b.data.chapter?.order ?? 0);
    if (c !== 0) return c;
    return a.data.unit.order - b.data.unit.order;
  });
}

function groupUnitsByStructure(
  structureType: StructureType,
  rawUnits: ReadonlyArray<UnitRecord>,
): RoadmapPartGroup[] {
  const sorted = sortUnits(rawUnits);

  if (structureType === 'flat') {
    return [
      {
        key: 'part-flat',
        partNumber: null,
        partTitle: null,
        chapters: [
          {
            key: 'chapter-flat',
            chapterNumber: null,
            chapterTitle: null,
            units: sorted,
          },
        ],
      },
    ];
  }

  if (structureType === 'chapter_only' || structureType === 'chapter_unit') {
    const chapterMap = new Map<string, RoadmapChapterGroup>();
    for (const u of sorted) {
      const ch = u.data.chapter;
      const key = ch ? `ch-${ch.chapter_id}` : 'ch-default';
      const existing = chapterMap.get(key);
      if (existing) {
        existing.units.push(u);
      } else {
        chapterMap.set(key, {
          key,
          chapterNumber: ch ? ch.chapter_number : null,
          chapterTitle: ch ? ch.title : null,
          units: [u],
        });
      }
    }
    return [
      {
        key: 'part-root',
        partNumber: null,
        partTitle: null,
        chapters: Array.from(chapterMap.values()),
      },
    ];
  }

  // part_chapter_unit
  const partMap = new Map<string, { part: RoadmapPartGroup; chMap: Map<string, RoadmapChapterGroup> }>();
  for (const u of sorted) {
    const pt = u.data.part;
    const ptKey = pt ? `pt-${pt.part_id}` : 'pt-default';
    let ptEntry = partMap.get(ptKey);
    if (!ptEntry) {
      ptEntry = {
        part: {
          key: ptKey,
          partNumber: pt ? pt.part_number : null,
          partTitle: pt ? pt.title : null,
          chapters: [],
        },
        chMap: new Map(),
      };
      partMap.set(ptKey, ptEntry);
    }

    const ch = u.data.chapter;
    const chKey = `${ptKey}-${ch ? ch.chapter_id : 'default'}`;
    let chGroup = ptEntry.chMap.get(chKey);
    if (!chGroup) {
      chGroup = {
        key: chKey,
        chapterNumber: ch ? ch.chapter_number : null,
        chapterTitle: ch ? ch.title : null,
        units: [],
      };
      ptEntry.chMap.set(chKey, chGroup);
      ptEntry.part.chapters.push(chGroup);
    }
    chGroup.units.push(u);
  }

  return Array.from(partMap.values()).map((entry) => entry.part);
}

const MASTERY_BADGE_META: Record<
  UnitMasteryStage,
  { label: string; pillClass: string; nodeClass: string }
> = {
  not_started: {
    label: '未着手',
    pillClass: 'bg-elevated text-ink-muted border-border',
    nodeClass: 'bg-surface border-border-strong text-ink-muted',
  },
  in_progress: {
    label: '学習中',
    pillClass: 'bg-brand-soft text-brand border-brand/30',
    nodeClass: 'bg-brand-soft border-brand text-brand',
  },
  cleared: {
    label: 'クリア',
    pillClass: 'bg-success-soft text-success border-success/30',
    nodeClass: 'bg-success border-success text-white',
  },
  mastered: {
    label: 'マスター冠',
    pillClass:
      'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-700',
    nodeClass:
      'bg-amber-500 border-amber-500 text-white shadow-xs',
  },
};

export interface BookDetailScreenProps {
  bookId: string;
}

export function BookDetailScreen({ bookId }: BookDetailScreenProps) {
  const goBack = useAppStore((s) => s.goBack);
  const openLecture = useAppStore((s) => s.openLecture);
  const startUnitQuiz = useAppStore((s) => s.startUnitQuiz);
  const startAssessmentQuiz = useAppStore((s) => s.startAssessmentQuiz);
  const setEditingQuestion = useAppStore((s) => s.setEditingQuestion);
  const openGuide = useAppStore((s) => s.openGuide);
  const [selectedCatCount, setSelectedCatCount] = useState<number>(10);
  const [chapterCollapseOverrides, setChapterCollapseOverrides] = useState<
    ReadonlyMap<string, boolean>
  >(() => new Map());
  const [expandedQuestionUnits, setExpandedQuestionUnits] = useState<ReadonlySet<string>>(
    () => new Set(),
  );

  const toggleUnitQuestions = (unitId: string) => {
    playTapSound();
    setExpandedQuestionUnits((prev) => {
      const next = new Set(prev);
      if (next.has(unitId)) next.delete(unitId);
      else next.add(unitId);
      return next;
    });
  };

  const liveData = useLiveQuery(async () => {
    const [book, units, bookScore, reviewCards, completedLectures] =
      await Promise.all([
        db.books.get(bookId),
        db.units.where('bookId').equals(bookId).toArray(),
        db.bookScores.get(bookId),
        db.reviewCards.where('bookId').equals(bookId).toArray(),
        db.completedLectures.where('bookId').equals(bookId).toArray(),
      ]);

    if (!book || book.deletedAt != null) {
      return { found: false as const };
    }

    const activeUnits = units.filter((u) => u.deletedAt == null);
    const activeQIds = new Set(
      activeUnits.flatMap((u) => u.data.questions.map((q) => q.question_id)),
    );
    const activeReviewCards = filterActiveReviewCards(reviewCards, activeQIds);
    return {
      found: true as const,
      book,
      units: activeUnits,
      bookScore: bookScore ?? createInitialBookScore(bookId),
      reviewCards: activeReviewCards,
      completedLectures,
    };
  }, [bookId]);

  const derived = useMemo(() => {
    if (!liveData || !liveData.found) return null;
    const { book, units, bookScore, reviewCards, completedLectures } = liveData;

    const totalQuestions = units.reduce((sum, u) => sum + u.data.questions.length, 0);
    const highDiffTotalInBook = units.reduce(
      (sum, u) =>
        sum + u.data.questions.filter((q) => q.difficulty >= HIGH_DIFFICULTY_THRESHOLD).length,
      0,
    );
    const nowMs = Date.now();

    const rankEval = evaluateBookRank(bookScore, {
      totalBookQuestions: totalQuestions,
      reviewCards,
      nowMs,
      highDiffTotalInBook,
    });

    const completedSet = new Set(completedLectures.map((l) => l.unitId));
    const cardsByQuestion = new Map<string, ReviewCard>(
      reviewCards.map((c) => [c.questionId, c]),
    );
    const partGroups = groupUnitsByStructure(book.structureType, units);

    const masteryByUnit = new Map(
      units.map((u) => [
        u.unitId,
        computeUnitMastery({
          questionIds: u.data.questions.map((q) => q.question_id),
          reviewCardsByQuestionId: cardsByQuestion,
          lectureCompleted: completedSet.has(u.unitId),
          nowMs,
        }),
      ]),
    );

    return {
      book,
      units,
      bookScore,
      totalQuestions,
      rankEval,
      partGroups,
      masteryByUnit,
    };
  }, [liveData]);

  const toggleChapter = (key: string, currentlyCollapsed: boolean) => {
    setChapterCollapseOverrides((prev) => {
      const next = new Map(prev);
      next.set(key, !currentlyCollapsed);
      return next;
    });
  };

  if (!liveData) {
    return (
      <div className="p-4 sm:p-6 max-w-4xl mx-auto space-y-4 animate-pulse">
        <div className="h-12 w-full rounded-xl bg-border/60" />
        <div className="h-56 w-full rounded-2xl bg-border/50" />
        <div className="h-44 w-full rounded-2xl bg-border/50" />
      </div>
    );
  }

  if (!liveData.found || !derived) {
    return (
      <div className="p-6 max-w-xl mx-auto text-center space-y-4">
        <h1 className="text-lg font-bold text-ink">書籍が見つかりませんでした</h1>
        <button
          type="button"
          onClick={goBack}
          className="min-h-[44px] px-5 rounded-xl bg-brand text-white text-sm font-semibold"
        >
          本棚に戻る
        </button>
      </div>
    );
  }

  const { book, bookScore, totalQuestions, rankEval, partGroups, masteryByUnit } =
    derived;

  const assessmentPlan = buildAssessmentCourses(totalQuestions);
  const effectiveCatCount = resolveAssessmentCount(totalQuestions, selectedCatCount);
  const effectiveCourse =
    assessmentPlan.courses.find((c) => c.count === effectiveCatCount) ??
    assessmentPlan.courses[0] ??
    null;

  return (
    <div className="pb-nav-safe">
      {/* Sticky Compact Editorial Header */}
      <header className="sticky top-0 z-20 bg-bg/90 backdrop-blur-md border-b border-border">
        <div className="max-w-5xl mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={goBack}
              aria-label="戻る"
              className="min-w-[44px] min-h-[44px] -ml-1.5 rounded-xl flex items-center justify-center text-ink-muted hover:text-ink hover:bg-surface transition-colors shrink-0"
            >
              <ArrowLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            <span
              className="h-3 w-3 rounded-full shrink-0"
              style={{ backgroundColor: book.themeColor }}
              aria-hidden="true"
            />
            <span className="text-sm sm:text-base font-bold text-ink truncate min-w-0">
              {book.shortTitle}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <TierBadge tier={rankEval.currentTier} size="sm" />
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
        </div>
      </header>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-5 space-y-5">
        {/* 1. Book Ability Score + Transparent Promotion Checklist */}
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
          className="card-editorial rounded-2xl overflow-hidden"
        >
          <div
            className="h-2 w-full"
            style={{ backgroundColor: book.themeColor }}
          />
          <div className="p-4 sm:p-6 space-y-5">
            {/* Title & Score Hero */}
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="min-w-0 space-y-1">
                <h1 className="text-lg sm:text-xl font-bold text-ink leading-snug text-balance">
                  {book.title}
                </h1>
                <p className="text-xs text-ink-muted tabular-nums">
                  全{derived.units.length}単元 · 全{totalQuestions}問
                </p>
              </div>

              <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0 pt-1 sm:pt-0">
                <TierBadge tier={rankEval.currentTier} size="lg" showJapanese />
                <div className="flex items-baseline gap-1">
                  <span className="text-3xl font-extrabold text-ink tracking-tight tabular-nums">
                    {bookScore.score}
                  </span>
                  <span className="text-xs font-semibold text-ink-muted tabular-nums">
                    / 1000 pt
                  </span>
                </div>
              </div>
            </div>

            {/* Transparent Promotion Checklist */}
            <div className="rounded-xl bg-elevated border border-border p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-ink">
                  <Target className="h-4 w-4 text-brand shrink-0" aria-hidden="true" />
                  {rankEval.nextTier ? (
                    <span>
                      次のランク <strong className="text-brand">{rankEval.nextTier}</strong>{' '}
                      への条件
                    </span>
                  ) : (
                    <span className="text-amber-600 dark:text-amber-400">
                      最高ランク Grandmaster 到達！
                    </span>
                  )}
                </div>
                <span className="text-[11px] font-semibold text-ink-muted tabular-nums whitespace-nowrap">
                  達成 {rankEval.checklist.filter((c) => c.met).length} / {rankEval.checklist.length}
                </span>
              </div>

              <div className="space-y-3">
                {rankEval.checklist.map((criterion) => {
                  const pct = Math.round(criterion.progress * 100);
                  return (
                    <div key={criterion.key} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="flex items-center gap-1.5 font-semibold text-ink min-w-0">
                          {criterion.met ? (
                            <CheckCircle2
                              className="h-4 w-4 text-success shrink-0"
                              aria-hidden="true"
                            />
                          ) : (
                            <span
                              className="h-4 w-4 rounded-full border-2 border-border-strong shrink-0"
                              aria-hidden="true"
                            />
                          )}
                          <span className="truncate">{criterion.label}</span>
                        </span>
                        <span className="font-semibold text-ink-muted tabular-nums shrink-0">
                          <span className={criterion.met ? 'text-success' : 'text-ink'}>
                            {criterion.displayCurrent}
                          </span>
                          {' / '}
                          {criterion.displayTarget}
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-surface border border-border/70 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-[width] duration-300 ${
                            criterion.met ? 'bg-success' : 'bg-brand'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </motion.section>

        {/* 2. IRT-CAT Assessment Panel */}
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, delay: 0.05 }}
          className="card-editorial rounded-2xl p-4 sm:p-5 space-y-4"
        >
          <div className="flex items-start gap-3">
            <div className="h-11 w-11 rounded-xl bg-brand-soft text-brand flex items-center justify-center shrink-0">
              <Gauge className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-bold text-ink tracking-tight">
                  実力判定テスト
                </h2>
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-elevated border border-border text-ink-muted tabular-nums">
                  受験 {bookScore.assessmentCount}回
                </span>
              </div>
              <p className="text-xs text-ink-muted mt-1 leading-relaxed text-pretty">
                解答に合わせて難易度を調整し、0〜1000点で実力を測定します。
              </p>
              {assessmentPlan.isSmallPool && (
                <p className="text-[11px] text-ink-subtle mt-1 text-pretty">
                  10問以上でより精密に測定できます。
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            {assessmentPlan.showSelector && (
              <div
                className={`grid gap-1 p-1 rounded-xl bg-elevated border border-border w-full sm:w-auto sm:min-w-[260px] ${
                  assessmentPlan.courses.length === 2 ? 'grid-cols-2' : 'grid-cols-3'
                }`}
                role="radiogroup"
                aria-label="実力判定テストの問題数"
              >
                {assessmentPlan.courses.map((course) => {
                  const selected = effectiveCatCount === course.count;
                  return (
                    <button
                      key={course.count}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => {
                        playTapSound();
                        setSelectedCatCount(course.count);
                      }}
                      className={`min-h-[44px] px-3 rounded-lg text-xs font-bold transition-colors tabular-nums whitespace-nowrap ${
                        selected
                          ? 'bg-surface dark:bg-slate-700 text-brand dark:text-white shadow-xs border border-border dark:border-slate-500/70'
                          : 'text-ink-muted hover:text-ink border border-transparent'
                      }`}
                    >
                      {course.label}
                    </button>
                  );
                })}
              </div>
            )}

            <button
              type="button"
              disabled={!assessmentPlan.canStart || !effectiveCourse}
              onClick={() => {
                if (!effectiveCourse) return;
                playTapSound();
                hapticTap();
                startAssessmentQuiz(
                  book.bookId,
                  effectiveCourse.count,
                  `実力判定（${effectiveCourse.label}）`,
                );
              }}
              className="w-full sm:w-auto sm:min-w-[180px] min-h-[48px] px-5 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-xs transition-colors disabled:opacity-40 whitespace-nowrap tabular-nums"
            >
              <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {assessmentPlan.canStart && effectiveCourse
                  ? `テストを始める（${effectiveCourse.label}）`
                  : '問題がまだ登録されていません'}
              </span>
            </button>
          </div>
        </motion.section>

        {/* 3. Visual Unit Roadmap (Supports flat / chapter_only / chapter_unit / part_chapter_unit) */}
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-ink tracking-tight">
              学習ロードマップ
            </h2>
            <span className="text-xs font-medium text-ink-muted tabular-nums">
              全{derived.units.length}単元 · 全{totalQuestions}問
            </span>
          </div>

          <div className="space-y-5">
            {partGroups.map((partGroup) => (
              <div key={partGroup.key} className="space-y-4">
                {/* Part Banner (part_chapter_unit) */}
                {partGroup.partTitle && (
                  <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-elevated border border-border">
                    <span
                      className="px-2 py-0.5 rounded-md text-[11px] font-bold text-white shrink-0"
                      style={{ backgroundColor: book.themeColor }}
                    >
                      Part {partGroup.partNumber}
                    </span>
                    <span className="text-sm font-bold text-ink truncate">
                      {partGroup.partTitle}
                    </span>
                  </div>
                )}

                {partGroup.chapters.map((chapter) => {
                  const chapterClearedCount = chapter.units.filter((u) => {
                    const m = masteryByUnit.get(u.unitId);
                    return m?.stage === 'cleared' || m?.stage === 'mastered';
                  }).length;
                  const defaultCollapsed =
                    derived.units.length >= 6 &&
                    chapter.units.length > 0 &&
                    chapterClearedCount === chapter.units.length;
                  const isCollapsed = chapterCollapseOverrides.has(chapter.key)
                    ? Boolean(chapterCollapseOverrides.get(chapter.key))
                    : defaultCollapsed;

                  return (
                    <div key={chapter.key} className="space-y-3">
                      {/* Chapter Collapsible Header */}
                      {chapter.chapterTitle && (
                        <button
                          type="button"
                          onClick={() => toggleChapter(chapter.key, isCollapsed)}
                          aria-expanded={!isCollapsed}
                          className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-surface border border-border hover:border-border-strong flex items-center justify-between gap-3 text-left transition-colors"
                        >
                          <div className="min-w-0 flex items-center gap-2.5">
                            <span className="text-xs font-extrabold text-brand bg-brand-soft px-2 py-0.5 rounded-md shrink-0 tabular-nums">
                              第{chapter.chapterNumber}章
                            </span>
                            <span className="text-sm font-bold text-ink truncate">
                              {chapter.chapterTitle}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0 text-xs font-semibold text-ink-muted tabular-nums">
                            <span>
                              {chapterClearedCount}/{chapter.units.length}
                            </span>
                            {isCollapsed ? (
                              <ChevronDown className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <ChevronUp className="h-4 w-4" aria-hidden="true" />
                            )}
                          </div>
                        </button>
                      )}

                      {/* Vertical Connected Roadmap Nodes */}
                      {!isCollapsed && (
                        <div className="relative pl-4 sm:pl-5 space-y-3">
                          {/* Vertical Rail Line */}
                          <div
                            className="absolute left-[26px] sm:left-[30px] top-6 bottom-6 w-0.5 bg-border"
                            aria-hidden="true"
                          />

                          {chapter.units.map((unitRec, uIdx) => {
                            const u = unitRec.data;
                            const mastery = masteryByUnit.get(unitRec.unitId)!;
                            const badgeMeta = MASTERY_BADGE_META[mastery.stage];
                            const cardCount = u.lecture_cards.length;
                            const qCount = u.questions.length;
                            const attemptPct =
                              qCount > 0
                                ? Math.round((mastery.attemptedQuestions / qCount) * 100)
                                : 0;

                            return (
                              <div
                                key={unitRec.unitId}
                                className="relative flex items-start gap-3 sm:gap-4"
                              >
                                {/* Timeline Stage Node */}
                                <div
                                  className={`relative z-10 mt-4 h-7 w-7 rounded-full border-2 flex items-center justify-center shrink-0 text-xs font-bold tabular-nums ${badgeMeta.nodeClass}`}
                                  aria-hidden="true"
                                >
                                  {mastery.stage === 'mastered' ? (
                                    <Crown className="h-3.5 w-3.5" />
                                  ) : mastery.stage === 'cleared' ? (
                                    <Check className="h-3.5 w-3.5 stroke-[2.8]" />
                                  ) : (
                                    uIdx + 1
                                  )}
                                </div>

                                {/* Unit Card */}
                                <article className="flex-1 min-w-0 card-editorial rounded-2xl p-4 space-y-3">
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0 space-y-1">
                                      <div className="flex items-center gap-2 flex-wrap">
                                        <span className="text-[11px] font-bold text-ink-muted tabular-nums">
                                          単元 {u.unit.unit_number}
                                        </span>
                                        <span
                                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${badgeMeta.pillClass}`}
                                        >
                                          {mastery.hasCrown && (
                                            <Crown className="h-3 w-3" aria-hidden="true" />
                                          )}
                                          {badgeMeta.label}
                                        </span>
                                        {mastery.lectureCompleted && (
                                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border bg-success-soft text-success border-success/30">
                                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                                            講義完了
                                          </span>
                                        )}
                                      </div>
                                      <h3 className="text-sm sm:text-base font-bold text-ink leading-snug text-balance">
                                        {u.unit.title}
                                      </h3>
                                      {u.unit.subtitle && (
                                        <div className="text-xs text-ink-muted leading-relaxed text-pretty">
                                          <MathText html={u.unit.subtitle} inline />
                                        </div>
                                      )}
                                    </div>
                                  </div>

                                  {/* Unit Meta & Mini Mastery Bar */}
                                  <div className="space-y-1.5">
                                    <div className="flex items-center justify-between gap-2 text-[11px] text-ink-muted flex-wrap tabular-nums">
                                      <div className="flex items-center gap-2.5 flex-wrap">
                                        <span className="inline-flex items-center gap-1">
                                          <Clock className="h-3 w-3" aria-hidden="true" />
                                          約{u.unit.estimated_study_minutes}分
                                        </span>
                                        {formatPageReference(u.unit.page_range) && (
                                          <span>{formatPageReference(u.unit.page_range)}</span>
                                        )}
                                      </div>
                                      <span>
                                        演習 {mastery.attemptedQuestions}/{qCount}問
                                        {mastery.attemptedQuestions > 0
                                          ? ` · 定着 ${mastery.fsrsRetainedQuestions}/${qCount}問`
                                          : ''}
                                      </span>
                                    </div>
                                    <div className="h-1.5 rounded-full bg-elevated overflow-hidden">
                                      <div
                                        className={`h-full rounded-full transition-[width] duration-300 ${
                                          mastery.stage === 'mastered'
                                            ? 'bg-amber-500'
                                            : mastery.stage === 'cleared'
                                              ? 'bg-success'
                                              : 'bg-brand'
                                        }`}
                                        style={{ width: `${attemptPct}%` }}
                                      />
                                    </div>
                                  </div>

                                  {/* Lecture & Quiz Action Buttons (44px+ touch targets, bounded width on desktop) */}
                                  <div className="grid grid-cols-2 gap-2.5 pt-0.5 sm:max-w-md">
                                    <button
                                      type="button"
                                      disabled={cardCount === 0}
                                      onClick={() => {
                                        playTapSound();
                                        hapticTap();
                                        openLecture(book.bookId, unitRec.unitId);
                                      }}
                                      className={`min-h-[44px] px-3 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40 ${
                                        mastery.lectureCompleted
                                          ? 'bg-success-soft/70 border-success/30 text-success hover:bg-success-soft'
                                          : 'bg-elevated border-border text-ink hover:border-brand/50'
                                      }`}
                                    >
                                      {mastery.lectureCompleted ? (
                                        <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                                      ) : (
                                        <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
                                      )}
                                      <span className="truncate tabular-nums">
                                        講義（{cardCount}枚）
                                      </span>
                                    </button>

                                    <button
                                      type="button"
                                      disabled={qCount === 0}
                                      onClick={() => {
                                        playTapSound();
                                        hapticTap();
                                        startUnitQuiz(
                                          book.bookId,
                                          unitRec.unitId,
                                          u.unit.title,
                                        );
                                      }}
                                      className="min-h-[44px] px-3 rounded-xl bg-brand hover:bg-brand-hover text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 shadow-xs transition-colors disabled:opacity-40"
                                    >
                                      <Play className="h-4 w-4 shrink-0 fill-current" aria-hidden="true" />
                                      <span className="truncate tabular-nums">
                                        演習（{qCount}問）
                                      </span>
                                    </button>
                                  </div>

                                  {/* Question Management Drawer (Opens QuestionEditorModal) */}
                                  {qCount > 0 && (
                                    <div className="pt-1 border-t border-border/70">
                                      <button
                                        type="button"
                                        onClick={() => toggleUnitQuestions(unitRec.unitId)}
                                        aria-expanded={expandedQuestionUnits.has(unitRec.unitId)}
                                        className="w-full min-h-[44px] px-1 flex items-center justify-between text-xs font-semibold text-ink-muted hover:text-brand transition-colors"
                                      >
                                        <span className="inline-flex items-center gap-1.5">
                                          <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                                          <span>問題一覧・編集（{qCount}問）</span>
                                        </span>
                                        {expandedQuestionUnits.has(unitRec.unitId) ? (
                                          <ChevronUp className="h-4 w-4" aria-hidden="true" />
                                        ) : (
                                          <ChevronDown className="h-4 w-4" aria-hidden="true" />
                                        )}
                                      </button>

                                      {expandedQuestionUnits.has(unitRec.unitId) && (
                                        <div className="mt-2 space-y-1.5">
                                          {u.questions.map((q, qIdx) => (
                                            <div
                                              key={q.question_id}
                                              className="rounded-xl bg-elevated/80 border border-border px-3 py-2 flex items-center justify-between gap-2"
                                            >
                                              <div className="min-w-0 flex-1 space-y-0.5">
                                                <div className="flex items-center gap-1.5 text-[10px] text-ink-muted flex-wrap tabular-nums">
                                                  <span className="font-bold text-ink">
                                                    Q{qIdx + 1}
                                                  </span>
                                                  <span className="px-1.5 py-0.5 rounded bg-surface border border-border font-semibold">
                                                    Lv.{Math.round(q.difficulty)}
                                                  </span>
                                                  {q.concept_tag && (
                                                    <span className="truncate max-w-[140px]">
                                                      #{q.concept_tag}
                                                    </span>
                                                  )}
                                                </div>
                                                <div className="text-xs text-ink line-clamp-1">
                                                  <MathText html={q.prompt_html} inline />
                                                </div>
                                              </div>
                                              <button
                                                type="button"
                                                onClick={() => {
                                                  playTapSound();
                                                  hapticTap();
                                                  setEditingQuestion({
                                                    unitId: unitRec.unitId,
                                                    questionId: q.question_id,
                                                  });
                                                }}
                                                className="min-h-[44px] min-w-[44px] px-3 rounded-lg border border-border bg-surface hover:border-brand/50 text-xs font-bold text-brand inline-flex items-center justify-center gap-1 shrink-0"
                                              >
                                                <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                                                <span>編集</span>
                                              </button>
                                            </div>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </article>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
