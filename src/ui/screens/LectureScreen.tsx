// Active Lecture Screen: Interactive Cloze Masking (<mark> + cloze_terms),
// Unified StimulusRenderer + Lightbox, In-Card Micro-Check, Web Speech TTS Bar,
// Swipe / Keyboard / Thumb-Zone Navigation, and One-Tap Transition to Unit Quiz.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  HelpCircle,
  Lightbulb,
  Pause,
  Play,
  SkipForward,
  Sparkles,
  Square,
  Volume2,
  XCircle,
} from 'lucide-react';
import { db } from '../../storage/db';
import { markLectureCompleted, updateAppSettings } from '../../storage/repository';
import { scheduleAutoSync } from '../../storage/syncEngine';
import {
  DEFAULT_APP_SETTINGS,
  type LectureCardV3,
  type TableStimulus,
} from '../../domain/schema';
import { injectClozeTermsIntoHtml } from '../../domain/quizEvaluation';
import { useAppStore } from '../../store/useAppStore';
import { MathText } from '../components/MathText';
import { StimulusRenderer } from '../components/StimulusRenderer';
import {
  playCelebrateSound,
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
import {
  TTS_RATES,
  formatTtsRate,
  getTtsState,
  pauseTts,
  resumeTts,
  setTtsRate,
  speakQueue,
  speakText,
  stopTts,
  subscribeTts,
  type TtsState,
} from '../../platform/tts';

export interface LectureScreenProps {
  bookId: string;
  unitId: string;
  initialCardIndex?: number;
}

function buildCardSpeechScript(card: LectureCardV3): string {
  const parts: string[] = [card.title, card.body_html];
  if (card.key_points.length > 0) {
    parts.push('重要ポイント。' + card.key_points.join('。'));
  }
  if (card.memory_hook) {
    parts.push('覚え方のコツ。' + card.memory_hook);
  }
  return parts.join('。 ');
}

function isSwipeBlockedTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (document.querySelector('[role="dialog"]')) return true;
  if (
    target.closest(
      'table, .katex-display, .overflow-x-auto, [data-cloze-interactive="true"], button, a, input, select, textarea',
    )
  ) {
    return true;
  }
  // Check if any ancestor is horizontally scrollable
  let el: Element | null = target;
  while (el && el !== document.body) {
    if (el instanceof HTMLElement && el.scrollWidth > el.clientWidth + 4) {
      const style = window.getComputedStyle(el);
      if (style.overflowX === 'auto' || style.overflowX === 'scroll') {
        return true;
      }
    }
    el = el.parentElement;
  }
  return false;
}

export function LectureScreen({
  bookId,
  unitId,
  initialCardIndex = 0,
}: LectureScreenProps) {
  const goBack = useAppStore((s) => s.goBack);
  const startUnitQuiz = useAppStore((s) => s.startUnitQuiz);
  const openBook = useAppStore((s) => s.openBook);
  const pushToast = useAppStore((s) => s.pushToast);
  const clozeMode = useAppStore((s) => s.lectureClozeMasked);
  const setClozeMode = useAppStore((s) => s.setLectureClozeMasked);

  const liveData = useLiveQuery(async () => {
    const [book, unit, completed, settingsRec] = await Promise.all([
      db.books.get(bookId),
      db.units.get(unitId),
      db.completedLectures.get(unitId),
      db.settings.get('app'),
    ]);
    return {
      book,
      unit: unit && unit.deletedAt === null ? unit : undefined,
      alreadyCompleted: Boolean(completed),
      settings: settingsRec?.value
        ? { ...DEFAULT_APP_SETTINGS, ...settingsRec.value }
        : DEFAULT_APP_SETTINGS,
    };
  }, [bookId, unitId]);

  const cards = useMemo(() => {
    const raw = liveData?.unit?.data.lecture_cards ?? [];
    return [...raw].sort((a, b) => a.order - b.order);
  }, [liveData?.unit]);

  const [cardIndex, setCardIndex] = useState<number>(Math.max(0, initialCardIndex));
  const [slideDir, setSlideDir] = useState<1 | -1>(1);
  const [clozeRevealedAll, setClozeRevealedAll] = useState<boolean>(false);
  const [clozeStats, setClozeStats] = useState<{ revealedCount: number; totalCount: number }>({
    revealedCount: 0,
    totalCount: 0,
  });
  const [microAnswers, setMicroAnswers] = useState<Record<string, 0 | 1>>({});
  const [isCompleting, setIsCompleting] = useState<boolean>(false);
  const [ttsState, setTtsState] = useState<TtsState>(() => getTtsState());

  // Touch swipe tracking refs
  const touchStartRef = useRef<{ x: number; y: number; blocked: boolean } | null>(null);
  const scrollAreaRef = useRef<HTMLDivElement | null>(null);
  const lectureStartMsRef = useRef<number>(Date.now());

  // Clamp cardIndex if card count changes
  useEffect(() => {
    if (cards.length > 0 && cardIndex >= cards.length) {
      setCardIndex(cards.length - 1);
    }
  }, [cards.length, cardIndex]);

  // Subscribe to TTS updates and ALWAYS stopTts on unmount
  useEffect(() => {
    const unsubscribe = subscribeTts(setTtsState);
    return () => {
      unsubscribe();
      stopTts();
    };
  }, []);

  // Reset bulk reveal toggle when switching cards
  useEffect(() => {
    setClozeRevealedAll(false);
    scrollAreaRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, [cardIndex]);

  const goToCard = useCallback(
    (nextIndex: number, options?: { fromTts?: boolean }) => {
      if (cards.length === 0) return;
      const clamped = Math.max(0, Math.min(cards.length - 1, nextIndex));
      if (clamped === cardIndex) return;

      if (!options?.fromTts && ttsState.status !== 'idle') {
        stopTts();
      }
      setSlideDir(clamped > cardIndex ? 1 : -1);
      setCardIndex(clamped);
      if (!options?.fromTts) {
        playTapSound();
        hapticTap();
      }
    },
    [cardIndex, cards.length, ttsState.status],
  );

  // Keyboard ArrowLeft / ArrowRight navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (document.querySelector('[role="dialog"]')) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === 'ArrowRight') {
        if (cardIndex < cards.length - 1) {
          e.preventDefault();
          goToCard(cardIndex + 1);
        }
      } else if (e.key === 'ArrowLeft') {
        if (cardIndex > 0) {
          e.preventDefault();
          goToCard(cardIndex - 1);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cardIndex, cards.length, goToCard]);

  const currentCard = cards[cardIndex];
  const settings = liveData?.settings ?? DEFAULT_APP_SETTINGS;
  const questionCount = liveData?.unit?.data.questions.length ?? 0;

  // Prepare HTML with cloze_terms automatically wrapped in <mark>
  const preparedBodyHtml = useMemo(() => {
    if (!currentCard) return '';
    return injectClozeTermsIntoHtml(currentCard.body_html, currentCard.cloze_terms);
  }, [currentCard]);

  const preparedKeyPoints = useMemo(() => {
    if (!currentCard) return [];
    return currentCard.key_points.map((pt) =>
      injectClozeTermsIntoHtml(pt, currentCard.cloze_terms),
    );
  }, [currentCard]);

  const preparedMemoryHook = useMemo(() => {
    if (!currentCard?.memory_hook) return '';
    return injectClozeTermsIntoHtml(currentCard.memory_hook, currentCard.cloze_terms);
  }, [currentCard]);

  const comparisonStimulus: TableStimulus | null = useMemo(() => {
    if (!currentCard?.comparison_table) return null;
    return {
      type: 'table',
      caption: '比較表',
      headers: currentCard.comparison_table.headers,
      rows: currentCard.comparison_table.rows,
    };
  }, [currentCard]);

  const hasClozeMarks = useMemo(() => {
    if (!currentCard) return false;
    return (
      preparedBodyHtml.includes('<mark') ||
      (currentCard.cloze_terms?.length ?? 0) > 0 ||
      preparedKeyPoints.some((p) => p.includes('<mark')) ||
      preparedMemoryHook.includes('<mark')
    );
  }, [currentCard, preparedBodyHtml, preparedKeyPoints, preparedMemoryHook]);

  const handleClozeStateChange = useCallback(
    (state: { revealedCount: number; totalCount: number }) => {
      setClozeStats((prev) =>
        prev.revealedCount === state.revealedCount && prev.totalCount === state.totalCount
          ? prev
          : state,
      );
    },
    [],
  );

  // TTS Playback controls
  const startSpeechFromCard = useCallback(
    (index: number, rateOverride?: number) => {
      const rate = rateOverride ?? settings.ttsRate;
      if (settings.ttsAutoAdvance) {
        const scripts = cards.map(buildCardSpeechScript);
        speakQueue(scripts, {
          rate,
          startIndex: index,
          onItemStart: (spokenIndex) => {
            setCardIndex((prev) => {
              if (prev !== spokenIndex) {
                setSlideDir(spokenIndex > prev ? 1 : -1);
                return spokenIndex;
              }
              return prev;
            });
          },
          onError: (reason) => {
            if (reason === 'unsupported') {
              pushToast('このブラウザは音声読み上げに未対応です', 'warning');
            }
          },
        });
      } else {
        const target = cards[index];
        if (!target) return;
        speakText(buildCardSpeechScript(target), {
          rate,
          onError: (reason) => {
            if (reason === 'unsupported') {
              pushToast('このブラウザは音声読み上げに未対応です', 'warning');
            }
          },
        });
      }
    },
    [cards, settings.ttsAutoAdvance, settings.ttsRate, pushToast],
  );

  const handleToggleTts = () => {
    playTapSound();
    hapticTap();
    if (!ttsState.supported) {
      pushToast('この端末・ブラウザでは音声読み上げが利用できません', 'warning');
      return;
    }
    if (ttsState.status === 'speaking') {
      pauseTts();
    } else if (ttsState.status === 'paused') {
      resumeTts();
    } else {
      startSpeechFromCard(cardIndex);
    }
  };

  const handleStopTts = () => {
    playTapSound();
    stopTts();
  };

  const handleCycleTtsRate = async () => {
    playTapSound();
    const curIdx = TTS_RATES.indexOf(ttsState.rate);
    const nextRate = TTS_RATES[(curIdx + 1) % TTS_RATES.length] ?? 1.0;
    setTtsRate(nextRate);
    await updateAppSettings({ ttsRate: nextRate });
    if (ttsState.status === 'speaking') {
      startSpeechFromCard(cardIndex, nextRate);
    }
  };

  const handleToggleAutoAdvance = async () => {
    playTapSound();
    const nextVal = !settings.ttsAutoAdvance;
    await updateAppSettings({ ttsAutoAdvance: nextVal });
    if (ttsState.status === 'speaking') {
      // Restart with new auto-advance preference on next action or immediately
      stopTts();
    }
  };

  const handleMicroCheckSelect = (cardId: string, optionIdx: 0 | 1, answerIdx: 0 | 1) => {
    setMicroAnswers((prev) => ({ ...prev, [cardId]: optionIdx }));
    if (optionIdx === answerIdx) {
      playCorrectSound();
      hapticSuccess();
    } else {
      playWrongSound();
      hapticError();
    }
  };

  const handleFinishLecture = async (launchQuiz: boolean) => {
    if (isCompleting || !liveData?.unit) return;
    setIsCompleting(true);
    stopTts();
    try {
      const elapsedMs = Math.max(0, Date.now() - lectureStartMsRef.current);
      const result = await markLectureCompleted(
        unitId,
        bookId,
        cards.length,
        Date.now(),
        db,
        undefined,
        elapsedMs,
      );
      scheduleAutoSync();
      playCelebrateSound();
      hapticSuccess();
      if (!result.alreadyCompleted && result.xpEarned > 0) {
        pushToast(`講義を完了しました！ +${result.xpEarned} XP`, 'success');
      } else {
        pushToast('講義の復習を完了しました！', 'success');
      }

      if (launchQuiz && questionCount > 0) {
        startUnitQuiz(bookId, unitId, liveData.unit.data.unit.title);
      } else {
        openBook(bookId);
      }
    } finally {
      setIsCompleting(false);
    }
  };

  // Swipe handlers (never interfere with horizontal table/math scroll or lightbox)
  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    const touch = e.touches[0]!;
    touchStartRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      blocked: isSwipeBlockedTarget(e.target),
    };
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || start.blocked || e.changedTouches.length !== 1) return;
    if (document.querySelector('[role="dialog"]')) return;

    const touch = e.changedTouches[0]!;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;

    if (Math.abs(dx) >= 56 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      if (dx < 0 && cardIndex < cards.length - 1) {
        goToCard(cardIndex + 1);
      } else if (dx > 0 && cardIndex > 0) {
        goToCard(cardIndex - 1);
      }
    }
  };

  if (!liveData) {
    return (
      <div className="min-h-dvh p-4 max-w-3xl mx-auto space-y-4 animate-pulse">
        <div className="h-12 rounded-xl bg-border/60" />
        <div className="h-12 rounded-xl bg-border/50" />
        <div className="h-80 rounded-2xl bg-border/50" />
      </div>
    );
  }

  if (!liveData.unit || cards.length === 0 || !currentCard) {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center p-6 text-center space-y-4 max-w-md mx-auto">
        <div className="h-14 w-14 rounded-2xl bg-brand-soft text-brand flex items-center justify-center">
          <BookOpen className="h-7 w-7" aria-hidden="true" />
        </div>
        <h1 className="text-lg font-bold text-ink">講義カードが見つかりません</h1>
        <p className="text-xs sm:text-sm text-ink-muted">
          この単元にはまだ講義カードが登録されていません。
        </p>
        <div className="flex flex-wrap justify-center gap-2.5">
          <button
            type="button"
            onClick={goBack}
            className="min-h-[44px] px-4 rounded-xl border border-border bg-surface text-ink text-sm font-semibold"
          >
            前の画面に戻る
          </button>
          {questionCount > 0 && liveData.unit && (
            <button
              type="button"
              onClick={() => startUnitQuiz(bookId, unitId, liveData.unit!.data.unit.title)}
              className="min-h-[44px] px-4 rounded-xl bg-brand text-white text-sm font-bold"
            >
              この単元の演習へ進む
            </button>
          )}
        </div>
      </div>
    );
  }

  const isFirst = cardIndex === 0;
  const isLast = cardIndex === cards.length - 1;
  const progressPct = Math.round(((cardIndex + 1) / cards.length) * 100);
  const microAnswer = microAnswers[currentCard.card_id];

  return (
    <div className="min-h-dvh flex flex-col bg-bg text-ink">
      {/* 1. Sticky Compact Header */}
      <header className="sticky top-0 z-20 bg-surface/95 backdrop-blur-md border-b border-border">
        <div className="max-w-3xl mx-auto px-3 sm:px-5 h-14 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => {
                stopTts();
                goBack();
              }}
              aria-label="講義を終了して戻る"
              className="min-w-[44px] min-h-[44px] -ml-1.5 rounded-xl flex items-center justify-center text-ink-muted hover:text-ink hover:bg-elevated transition-colors shrink-0"
            >
              <ArrowLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-semibold text-ink-muted truncate">
                {liveData.book?.shortTitle ?? liveData.unit.data.book.short_title} · 単元{' '}
                {liveData.unit.data.unit.unit_number}
              </div>
              <h1 className="text-sm font-bold text-ink truncate">
                {liveData.unit.data.unit.title}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {liveData.alreadyCompleted && (
              <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-success-soft text-success text-[11px] font-semibold">
                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                講義完了
              </span>
            )}
            <span className="px-2.5 py-1 rounded-full bg-elevated border border-border text-xs font-bold text-ink tabular-nums">
              {cardIndex + 1} / {cards.length}
            </span>
          </div>
        </div>

        {/* Thin Linear Progress Bar */}
        <div className="h-1 bg-elevated w-full overflow-hidden">
          <motion.div
            className="h-full bg-brand"
            initial={false}
            animate={{ width: `${progressPct}%` }}
            transition={{ duration: 0.22 }}
          />
        </div>
      </header>

      {/* 2. Compact Action Strip: Cloze Mask + TTS Audio Bar */}
      <div className="bg-surface/80 border-b border-border">
        <div className="max-w-3xl mx-auto px-3 sm:px-5 py-2 flex flex-wrap items-center justify-between gap-2">
          {/* Cloze Sheet Controls */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => {
                playFlipSound();
                hapticTap();
                setClozeMode(!clozeMode);
              }}
              aria-pressed={clozeMode}
              className={`min-h-[44px] px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
                clozeMode
                  ? 'bg-brand text-white border-brand shadow-xs'
                  : 'bg-elevated text-ink border-border hover:border-brand/50'
              }`}
            >
              {clozeMode ? (
                <EyeOff className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <Eye className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>暗記シート</span>
            </button>

            {clozeMode && hasClozeMarks && (
              <button
                type="button"
                onClick={() => {
                  playFlipSound();
                  hapticTap();
                  setClozeRevealedAll((prev) => !prev);
                }}
                className="min-h-[44px] px-2.5 rounded-xl border border-border bg-surface hover:bg-elevated text-xs font-semibold text-ink inline-flex items-center gap-1 transition-colors tabular-nums"
              >
                <span>{clozeRevealedAll ? 'すべて隠す' : '一括表示'}</span>
                {clozeStats.totalCount > 0 && (
                  <span className="text-[11px] text-ink-muted">
                    ({clozeStats.revealedCount}/{clozeStats.totalCount})
                  </span>
                )}
              </button>
            )}
          </div>

          {/* TTS Audio Controls */}
          <div
            className="flex items-center gap-1"
            role="group"
            aria-label="音声読み上げコントロール"
          >
            <button
              type="button"
              onClick={handleToggleTts}
              aria-label={
                ttsState.status === 'speaking'
                  ? '読み上げを一時停止'
                  : ttsState.status === 'paused'
                    ? '読み上げを再開'
                    : 'このカードを音声読み上げ'
              }
              className={`min-w-[44px] min-h-[44px] px-2.5 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                ttsState.status === 'speaking'
                  ? 'bg-brand-soft border-brand/40 text-brand'
                  : ttsState.status === 'paused'
                    ? 'bg-warning-soft border-warning/40 text-warning'
                    : 'bg-elevated border-border text-ink hover:border-brand/40'
              } ${!ttsState.supported ? 'opacity-50' : ''}`}
            >
              {ttsState.status === 'speaking' ? (
                <Pause className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : ttsState.status === 'paused' ? (
                <Play className="h-4 w-4 shrink-0 fill-current" aria-hidden="true" />
              ) : (
                <Volume2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span className="hidden xs:inline sm:inline">
                {ttsState.status === 'speaking'
                  ? '一時停止'
                  : ttsState.status === 'paused'
                    ? '再開'
                    : '聴く'}
              </span>
            </button>

            {ttsState.status !== 'idle' && (
              <button
                type="button"
                onClick={handleStopTts}
                aria-label="読み上げを停止"
                className="min-w-[44px] min-h-[44px] rounded-xl border border-border bg-elevated hover:bg-danger-soft hover:text-danger text-ink-muted flex items-center justify-center transition-colors"
              >
                <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleCycleTtsRate()}
              aria-label={`読み上げ速度切替（現在 ${formatTtsRate(ttsState.rate)}）`}
              className="min-h-[44px] min-w-[52px] px-2 rounded-xl border border-border bg-elevated hover:border-brand/40 text-xs font-bold text-ink tabular-nums transition-colors"
            >
              {formatTtsRate(ttsState.rate)}
            </button>

            <button
              type="button"
              onClick={() => void handleToggleAutoAdvance()}
              aria-pressed={settings.ttsAutoAdvance}
              aria-label="自動次カード読み上げ切替"
              title="自動次カード読み上げ"
              className={`min-w-[44px] min-h-[44px] px-2.5 rounded-xl border text-[11px] font-semibold inline-flex items-center justify-center gap-1 transition-colors ${
                settings.ttsAutoAdvance
                  ? 'bg-brand-soft border-brand/35 text-brand'
                  : 'bg-elevated border-border text-ink-muted hover:text-ink'
              }`}
            >
              <SkipForward className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">連続</span>
            </button>
          </div>
        </div>
      </div>

      {/* 3. Swipeable Lecture Card Content */}
      <div
        ref={scrollAreaRef}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className="flex-1 overflow-y-auto px-4 py-5 sm:px-6 pb-32"
      >
        <div className="max-w-3xl mx-auto">
          <AnimatePresence mode="wait" initial={false}>
            <motion.article
              key={currentCard.card_id}
              initial={{ opacity: 0, x: slideDir * 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: slideDir * -24 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              className="space-y-5"
            >
              {/* Main Editorial Card */}
              <section className="card-editorial rounded-2xl p-4 sm:p-6 space-y-5">
                {/* Tag & Card Title */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    {currentCard.tag ? (
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-brand-soft text-brand text-xs font-bold">
                        {currentCard.tag}
                      </span>
                    ) : (
                      <span className="text-xs font-semibold text-ink-muted">
                        講義カード {cardIndex + 1}
                      </span>
                    )}
                    {clozeMode && (
                      <span className="text-[11px] font-semibold text-brand">
                        青色の語句をタップして確認
                      </span>
                    )}
                  </div>

                  <h2 className="text-lg sm:text-xl font-bold text-ink leading-snug tracking-tight">
                    <MathText html={currentCard.title} inline />
                  </h2>
                </div>

                {/* Body HTML with Cloze Support */}
                <div className="text-[15px] sm:text-base text-ink leading-relaxed">
                  <MathText
                    html={preparedBodyHtml}
                    clozeMode={clozeMode}
                    clozeRevealedAll={clozeRevealedAll}
                    clozeResetKey={currentCard.card_id}
                    onClozeStateChange={handleClozeStateChange}
                  />
                </div>

                {/* Key Points List */}
                {preparedKeyPoints.length > 0 && (
                  <div className="rounded-xl bg-elevated border border-border p-4 space-y-2.5">
                    <div className="text-xs font-bold text-brand uppercase tracking-wider flex items-center gap-1.5">
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>ここを押さえる</span>
                    </div>
                    <ul className="space-y-2">
                      {preparedKeyPoints.map((pt, idx) => (
                        <li
                          key={`${currentCard.card_id}-kp-${idx}`}
                          className="flex items-start gap-2.5 text-sm text-ink"
                        >
                          <span className="mt-1 h-5 w-5 rounded-full bg-brand-soft text-brand text-[11px] font-bold flex items-center justify-center shrink-0 tabular-nums">
                            {idx + 1}
                          </span>
                          <div className="min-w-0 flex-1">
                            <MathText
                              html={pt}
                              inline
                              clozeMode={clozeMode}
                              clozeRevealedAll={clozeRevealedAll}
                              clozeResetKey={`${currentCard.card_id}-kp-${idx}`}
                            />
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Unified Stimulus (xy_plot / bar / table / svg) + Tap Lightbox */}
                {currentCard.stimulus && (
                  <StimulusRenderer stimulus={currentCard.stimulus} />
                )}

                {/* Comparison Table (via StimulusRenderer for KaTeX + Lightbox) */}
                {comparisonStimulus && (
                  <StimulusRenderer stimulus={comparisonStimulus} />
                )}

                {/* Memory Hook Callout */}
                {preparedMemoryHook && (
                  <div className="rounded-xl bg-warning-soft/80 border border-warning/30 p-3.5 sm:p-4 flex items-start gap-3">
                    <div className="h-8 w-8 rounded-lg bg-warning/15 text-warning flex items-center justify-center shrink-0 mt-0.5">
                      <Lightbulb className="h-4.5 w-4.5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="text-xs font-bold text-warning">覚え方のコツ</div>
                      <div className="text-sm text-ink leading-relaxed">
                        <MathText
                          html={preparedMemoryHook}
                          inline
                          clozeMode={clozeMode}
                          clozeRevealedAll={clozeRevealedAll}
                          clozeResetKey={`${currentCard.card_id}-hook`}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </section>

              {/* In-Card Active Micro-Check (1-Tap 2-Choice Confirmation) */}
              {currentCard.micro_check && (
                <section className="card-editorial rounded-2xl p-4 sm:p-5 space-y-3.5 border-brand/25">
                  <div className="flex items-center gap-2">
                    <span className="h-7 w-7 rounded-lg bg-brand-soft text-brand flex items-center justify-center shrink-0">
                      <HelpCircle className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="text-xs font-bold text-brand">
                      ミニ確認
                    </span>
                  </div>

                  <div className="text-sm sm:text-[15px] font-semibold text-ink leading-relaxed">
                    <MathText html={currentCard.micro_check.question_html} />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {currentCard.micro_check.options.map((opt, idx) => {
                      const optIdx = idx as 0 | 1;
                      const answered = microAnswer !== undefined;
                      const isChosen = microAnswer === optIdx;
                      const isCorrectOpt = currentCard.micro_check!.answer_index === optIdx;

                      let btnStyle =
                        'bg-elevated border-border text-ink hover:border-brand/50';
                      if (answered) {
                        if (isCorrectOpt) {
                          btnStyle =
                            'bg-success-soft border-success text-success font-bold';
                        } else if (isChosen && !isCorrectOpt) {
                          btnStyle =
                            'bg-danger-soft border-danger text-danger font-bold';
                        } else {
                          btnStyle = 'bg-elevated/60 border-border text-ink-muted opacity-70';
                        }
                      }

                      return (
                        <button
                          key={optIdx}
                          type="button"
                          onClick={() =>
                            handleMicroCheckSelect(
                              currentCard.card_id,
                              optIdx,
                              currentCard.micro_check!.answer_index,
                            )
                          }
                          className={`min-h-[48px] px-3.5 py-2.5 rounded-xl border text-left text-xs sm:text-sm font-medium flex items-center justify-between gap-2 transition-colors ${btnStyle}`}
                        >
                          <span className="min-w-0 flex-1">
                            <MathText html={opt} inline />
                          </span>
                          {answered && isCorrectOpt && (
                            <CheckCircle2 className="h-4.5 w-4.5 shrink-0" aria-hidden="true" />
                          )}
                          {answered && isChosen && !isCorrectOpt && (
                            <XCircle className="h-4.5 w-4.5 shrink-0" aria-hidden="true" />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  <AnimatePresence>
                    {microAnswer !== undefined && (
                      <motion.div
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0 }}
                        className={`rounded-xl p-3 text-xs sm:text-sm leading-relaxed border ${
                          microAnswer === currentCard.micro_check.answer_index
                            ? 'bg-success-soft/70 border-success/30 text-ink'
                            : 'bg-danger-soft/70 border-danger/30 text-ink'
                        }`}
                      >
                        <div className="font-bold mb-1">
                          {microAnswer === currentCard.micro_check.answer_index
                            ? '正解！しっかり理解できています。'
                            : '惜しい！ポイントを確認しましょう。'}
                        </div>
                        <MathText html={currentCard.micro_check.feedback_html} />
                      </motion.div>
                    )}
                  </AnimatePresence>
                </section>
              )}

              {/* Card Index Progress Dots (visual indicator; navigation uses 48px buttons/swipe/keys) */}
              <div
                className="flex items-center justify-center gap-2 pt-1"
                aria-hidden="true"
              >
                {cards.map((c, idx) => (
                  <span
                    key={c.card_id}
                    className={`block rounded-full transition-all ${
                      idx === cardIndex
                        ? 'w-6 h-2 bg-brand'
                        : idx < cardIndex
                          ? 'w-2 h-2 bg-brand/45'
                          : 'w-2 h-2 bg-border-strong'
                    }`}
                  />
                ))}
              </div>
            </motion.article>
          </AnimatePresence>
        </div>
      </div>

      {/* 4. Fixed Thumb-Zone Bottom Navigation Bar (44px+ touch targets) */}
      <footer className="fixed inset-x-0 bottom-0 z-20 bg-surface/95 backdrop-blur-md border-t border-border pb-safe">
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center gap-2.5">
          <button
            type="button"
            disabled={isFirst}
            onClick={() => goToCard(cardIndex - 1)}
            className="min-h-[48px] px-4 rounded-xl border border-border bg-elevated hover:bg-border/50 text-ink text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-35 shrink-0"
          >
            <ChevronLeft className="h-4.5 w-4.5" aria-hidden="true" />
            <span>前へ</span>
          </button>

          {!isLast ? (
            <button
              type="button"
              onClick={() => goToCard(cardIndex + 1)}
              className="flex-1 min-h-[48px] px-5 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 shadow-xs transition-colors"
            >
              <span>次のカードへ</span>
              <ChevronRight className="h-4.5 w-4.5" aria-hidden="true" />
            </button>
          ) : (
            <div className="flex-1 flex items-center gap-2 min-w-0">
              {questionCount > 0 ? (
                <button
                  type="button"
                  disabled={isCompleting}
                  onClick={() => void handleFinishLecture(true)}
                  className="flex-1 min-h-[48px] px-4 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 shadow-xs transition-colors disabled:opacity-60 truncate"
                >
                  <Play className="h-4 w-4 fill-current shrink-0" aria-hidden="true" />
                  <span className="truncate">この単元の演習を始める</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isCompleting}
                  onClick={() => void handleFinishLecture(false)}
                  className="flex-1 min-h-[48px] px-4 rounded-xl bg-success hover:opacity-95 text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 shadow-xs transition-colors disabled:opacity-60"
                >
                  <CheckCircle2 className="h-4.5 w-4.5 shrink-0" aria-hidden="true" />
                  <span>講義を完了する</span>
                </button>
              )}

              {questionCount > 0 && (
                <button
                  type="button"
                  disabled={isCompleting}
                  onClick={() => void handleFinishLecture(false)}
                  aria-label="講義を完了して書籍画面へ戻る"
                  className="min-h-[48px] px-3 rounded-xl border border-border bg-elevated hover:bg-border/50 text-ink text-xs font-semibold inline-flex items-center justify-center gap-1 shrink-0 whitespace-nowrap"
                >
                  <span>講義だけ完了</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          )}
        </div>
      </footer>
    </div>
  );
}
