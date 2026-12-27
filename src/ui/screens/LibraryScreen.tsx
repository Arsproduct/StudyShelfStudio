// Library Screen: Premium Book Cover Cards + Quick Material Import Entry

import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { motion } from 'motion/react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock,
  Crown,
  HelpCircle,
  Layers,
  Plus,
  Sparkles,
} from 'lucide-react';
import { db } from '../../storage/db';
import { createSampleBookUnits } from '../../storage/sampleBook';
import { upsertUnitsBulk } from '../../storage/repository';
import type { ReviewCard, StructureType } from '../../domain/schema';
import { computeUnitMastery } from '../../domain/gamification';
import { useAppStore } from '../../store/useAppStore';
import { TierBadge } from '../components/TierBadge';
import { playTapSound } from '../../platform/sound';
import { hapticTap } from '../../platform/haptics';

type LibrarySortMode = 'recent' | 'score' | 'title';

const STRUCTURE_LABELS: Record<StructureType, string> = {
  flat: 'フラット構成',
  chapter_only: '章構成',
  chapter_unit: '章・単元構成',
  part_chapter_unit: '部・章・単元構成',
};

function formatLastStudied(ts: number | null): string {
  if (!ts) return '未着手';
  const diffMs = Date.now() - ts;
  const diffDays = Math.floor(diffMs / 86_400_000);
  if (diffDays <= 0) return '今日学習';
  if (diffDays === 1) return '昨日学習';
  if (diffDays < 30) return `${diffDays}日前`;
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

export function LibraryScreen() {
  const openBook = useAppStore((s) => s.openBook);
  const openWorkflow = useAppStore((s) => s.openWorkflow);
  const openGuide = useAppStore((s) => s.openGuide);
  const pushToast = useAppStore((s) => s.pushToast);
  const [sortMode, setSortMode] = useState<LibrarySortMode>('recent');
  const [seedingSample, setSeedingSample] = useState(false);

  const liveData = useLiveQuery(async () => {
    const [books, units, bookScores, reviewCards, completedLectures, studyLogs] =
      await Promise.all([
        db.books.toArray(),
        db.units.toArray(),
        db.bookScores.toArray(),
        db.reviewCards.toArray(),
        db.completedLectures.toArray(),
        db.studyLogs.toArray(),
      ]);

    return {
      books: books.filter((b) => b.deletedAt === null),
      units: units.filter((u) => u.deletedAt === null),
      bookScores,
      reviewCards,
      completedLectures,
      studyLogs,
    };
  }, []);

  const enrichedBooks = useMemo(() => {
    if (!liveData) return null;
    const { books, units, bookScores, reviewCards, completedLectures, studyLogs } =
      liveData;

    const scoreMap = new Map(bookScores.map((s) => [s.bookId, s]));
    const completedSet = new Set(completedLectures.map((l) => l.unitId));
    const cardsByQuestion = new Map<string, ReviewCard>(
      reviewCards.map((c) => [c.questionId, c]),
    );

    // Latest study timestamp per book
    const lastStudiedByBook = new Map<string, number>();
    for (const log of studyLogs) {
      const prev = lastStudiedByBook.get(log.bookId) ?? 0;
      if (log.answeredAt > prev) lastStudiedByBook.set(log.bookId, log.answeredAt);
    }
    for (const lec of completedLectures) {
      const prev = lastStudiedByBook.get(lec.bookId) ?? 0;
      if (lec.completedAt > prev) lastStudiedByBook.set(lec.bookId, lec.completedAt);
    }

    const nowMs = Date.now();
    const items = books.map((book) => {
      const bookUnits = units.filter((u) => u.bookId === book.bookId);
      const totalQuestions = bookUnits.reduce(
        (sum, u) => sum + u.data.questions.length,
        0,
      );
      const scoreRec = scoreMap.get(book.bookId);
      const score = scoreRec?.score ?? 0;
      const tier = scoreRec?.tier ?? 'Unranked';
      const solvedUnique = scoreRec?.uniqueSolvedIds.length ?? 0;
      const progressPct =
        totalQuestions > 0
          ? Math.min(100, Math.round((solvedUnique / totalQuestions) * 100))
          : 0;

      let completedLectureCount = 0;
      let masteredUnitCount = 0;
      for (const u of bookUnits) {
        const lectureDone = completedSet.has(u.unitId);
        if (lectureDone) completedLectureCount += 1;
        const mastery = computeUnitMastery({
          questionIds: u.data.questions.map((q) => q.question_id),
          reviewCardsByQuestionId: cardsByQuestion,
          lectureCompleted: lectureDone,
          nowMs,
        });
        if (mastery.hasCrown) masteredUnitCount += 1;
      }

      const lastStudiedAt = lastStudiedByBook.get(book.bookId) ?? null;

      return {
        book,
        unitCount: bookUnits.length,
        totalQuestions,
        score,
        tier,
        solvedUnique,
        progressPct,
        completedLectureCount,
        masteredUnitCount,
        lastStudiedAt,
      };
    });

    items.sort((a, b) => {
      if (sortMode === 'score') {
        if (b.score !== a.score) return b.score - a.score;
        return b.progressPct - a.progressPct;
      }
      if (sortMode === 'title') {
        return a.book.title.localeCompare(b.book.title, 'ja');
      }
      const aTs = a.lastStudiedAt ?? a.book.updatedAt;
      const bTs = b.lastStudiedAt ?? b.book.updatedAt;
      return bTs - aTs;
    });

    const totalAllQuestions = items.reduce((s, x) => s + x.totalQuestions, 0);
    return { items, totalAllQuestions };
  }, [liveData, sortMode]);

  const handleReloadSample = async () => {
    setSeedingSample(true);
    try {
      const units = createSampleBookUnits();
      await upsertUnitsBulk(units);
      pushToast('サンプル教材（反応速度論と化学平衡）を読み込みました', 'success');
    } catch {
      pushToast('サンプル教材の読み込みに失敗しました', 'danger');
    } finally {
      setSeedingSample(false);
    }
  };

  if (!enrichedBooks) {
    return (
      <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-4 animate-pulse">
        <div className="h-11 w-48 rounded-xl bg-border/60" />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="h-52 rounded-2xl bg-border/50" />
          <div className="h-52 rounded-2xl bg-border/50" />
        </div>
      </div>
    );
  }

  const { items, totalAllQuestions } = enrichedBooks;

  return (
    <div className="px-4 pt-4 pb-nav-safe sm:px-6 sm:pt-6 max-w-5xl mx-auto space-y-5">
      {/* Header */}
      <header className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-ink">
            本棚
          </h1>
          <p className="text-xs text-ink-muted mt-0.5 tabular-nums">
            {items.length}冊の教材 · 全{totalAllQuestions}問
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              playTapSound();
              openGuide('materials');
            }}
            aria-label="使い方ガイドを開く"
            className="min-w-[44px] min-h-[44px] rounded-xl border border-border bg-surface hover:bg-elevated flex items-center justify-center text-ink-muted hover:text-brand transition-colors"
          >
            <HelpCircle className="h-5 w-5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => {
              playTapSound();
              hapticTap();
              openWorkflow('import');
            }}
            className="shrink-0 min-h-[44px] px-4 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-bold inline-flex items-center gap-1.5 shadow-xs transition-colors"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>教材を追加</span>
          </button>
        </div>
      </header>

      {/* Sort Selector (shown when multiple books exist) */}
      {items.length > 1 && (
        <div className="flex items-center gap-2 overflow-x-auto scroll-thin pb-1">
          {(
            [
              { id: 'recent', label: '最近学習順' },
              { id: 'score', label: 'スコア順' },
              { id: 'title', label: 'タイトル順' },
            ] as const
          ).map((opt) => {
            const active = sortMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSortMode(opt.id)}
                className={`min-h-[44px] px-3.5 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-brand-soft text-brand border-brand/40'
                    : 'bg-surface text-ink-muted border-border hover:text-ink'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Book Cover Cards Grid */}
      {items.length > 0 ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {items.map((item, idx) => (
            <motion.article
              key={item.book.bookId}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2, delay: Math.min(0.2, idx * 0.04) }}
              className="card-editorial rounded-2xl overflow-hidden flex flex-col justify-between group hover:border-brand/50 transition-colors"
            >
              {/* Colored Book Spine Accent */}
              <div
                className="h-2 w-full"
                style={{ backgroundColor: item.book.themeColor }}
              />

              <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-4">
                {/* Top Meta Row */}
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap min-w-0">
                      <span
                        className="inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-bold text-white max-w-[160px] truncate"
                        style={{ backgroundColor: item.book.themeColor }}
                      >
                        {item.book.shortTitle}
                      </span>
                      <span className="text-[11px] font-medium text-ink-muted inline-flex items-center gap-1">
                        <Layers className="h-3 w-3 shrink-0" aria-hidden="true" />
                        {STRUCTURE_LABELS[item.book.structureType]}
                      </span>
                    </div>

                    <TierBadge tier={item.tier} size="sm" />
                  </div>

                  {/* Book Title */}
                  <h2 className="text-base sm:text-lg font-bold text-ink leading-snug line-clamp-2 min-w-0">
                    {item.book.title}
                  </h2>

                  {/* Score + Coverage Readout */}
                  <div className="flex items-baseline justify-between gap-2 pt-1">
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-2xl font-extrabold text-ink tracking-tight tabular-nums">
                        {item.score}
                      </span>
                      <span className="text-xs font-semibold text-ink-muted tabular-nums">
                        / 1000 pt
                      </span>
                    </div>

                    <span className="text-xs font-semibold text-ink-muted tabular-nums">
                      網羅率 {item.progressPct}% ({item.solvedUnique}/{item.totalQuestions}問)
                    </span>
                  </div>

                  {/* Progress Bar */}
                  <div className="h-2 rounded-full bg-elevated overflow-hidden border border-border/60">
                    <div
                      className="h-full rounded-full transition-[width] duration-300"
                      style={{
                        width: `${item.progressPct}%`,
                        backgroundColor: item.book.themeColor,
                      }}
                    />
                  </div>
                </div>

                {/* Bottom Metrics & Open Action */}
                <div className="pt-3 border-t border-border/80 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 flex-wrap text-xs text-ink-muted tabular-nums min-w-0">
                    <span className="inline-flex items-center gap-1">
                      <BookOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      {item.unitCount}単元
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <CheckCircle2 className="h-3.5 w-3.5 text-success shrink-0" aria-hidden="true" />
                      講義 {item.completedLectureCount}/{item.unitCount}
                    </span>
                    {item.masteredUnitCount > 0 && (
                      <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-semibold">
                        <Crown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        {item.masteredUnitCount}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      {formatLastStudied(item.lastStudiedAt)}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      playTapSound();
                      hapticTap();
                      openBook(item.book.bookId);
                    }}
                    className="shrink-0 min-h-[44px] px-3.5 rounded-xl bg-elevated hover:bg-brand hover:text-white border border-border hover:border-brand text-ink text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                  >
                    <span>開く</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </motion.article>
          ))}
        </div>
      ) : (
        /* Empty Library State */
        <div className="card-editorial rounded-2xl p-8 text-center space-y-4">
          <div className="h-14 w-14 rounded-2xl bg-brand-soft text-brand flex items-center justify-center mx-auto">
            <Sparkles className="h-7 w-7" aria-hidden="true" />
          </div>
          <div className="max-w-md mx-auto space-y-1">
            <h2 className="text-lg font-bold text-ink">まだ教材が登録されていません</h2>
            <p className="text-sm text-ink-muted leading-relaxed">
              Antigravity で作成した教材 JSON や旧版のバックアップファイルを取り込むか、サンプル教材から学習を始められます。
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => openWorkflow('import')}
              className="min-h-[44px] px-5 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-bold inline-flex items-center gap-1.5 transition-colors"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>教材を取り込む</span>
            </button>
            <button
              type="button"
              disabled={seedingSample}
              onClick={() => void handleReloadSample()}
              className="min-h-[44px] px-5 rounded-xl border border-border bg-elevated hover:bg-border/50 text-ink text-sm font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
            >
              <BookOpen className="h-4 w-4" aria-hidden="true" />
              <span>サンプル教材を読み込む</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
