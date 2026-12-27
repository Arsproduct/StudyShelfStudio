// Volatile UI & Active Session State Store (Zustand)
// Persistent domain data lives ONLY in Dexie + useLiveQuery (Single Source of Truth).

import { create } from 'zustand';
import type { FsrsRating, StudyLog, TierName } from '../domain/schema';

export type TabId = 'home' | 'library' | 'review' | 'studio';

export type WorkflowTab = 'import';

export type GuideChapterId = 'materials' | 'study' | 'sync' | 'backup' | 'faq';

export type SettingsTabId = 'learning' | 'sync' | 'materials';

export interface QuizSessionAnswerItem {
  questionId: string;
  bookId: string;
  unitId: string;
  conceptTag: string;
  difficulty: number;
  isCorrect: boolean;
  rating: FsrsRating;
  xpEarned: number;
  durationMs: number;
}

export interface CompletedSessionSummary {
  mode: StudyLog['mode'];
  title: string;
  bookId?: string;
  unitId?: string;
  totalQuestions: number;
  correctCount: number;
  totalXpEarned: number;
  perfectBonusXp: number;
  maxCombo: number;
  durationMs: number;
  scoreBefore?: number;
  scoreAfter?: number;
  tierBefore?: TierName;
  tierAfter?: TierName;
  dailyGoalJustCompleted?: boolean;
  items: QuizSessionAnswerItem[];
}

export type AppRoute =
  | { name: 'home' }
  | { name: 'library' }
  | { name: 'book_detail'; bookId: string }
  | { name: 'lecture'; bookId: string; unitId: string; initialCardIndex?: number }
  | {
      name: 'quiz';
      mode: StudyLog['mode'];
      bookId?: string;
      unitId?: string;
      questionIds?: string[];
      targetCount?: number;
      title?: string;
    }
  | { name: 'result'; summary: CompletedSessionSummary }
  | { name: 'review' }
  | { name: 'studio' }
  | { name: 'analytics' }
  | { name: 'workflow'; initialTab?: WorkflowTab }
  | { name: 'settings'; initialTab?: SettingsTabId }
  | { name: 'guide'; chapter?: GuideChapterId };

export type ToastTone = 'info' | 'success' | 'warning' | 'danger';

export interface ToastMessage {
  id: string;
  message: string;
  tone: ToastTone;
  createdAt: number;
}

export interface EditingQuestionTarget {
  unitId: string;
  questionId: string;
}

export interface ReviewFilterPreset {
  bookId: string;
  conceptTags: string[];
  autoSelectTabIfDueEmpty: boolean;
  nonce: number;
}

export function getTabForRoute(route: AppRoute): TabId {
  switch (route.name) {
    case 'home':
      return 'home';
    case 'library':
    case 'book_detail':
      return 'library';
    case 'review':
      return 'review';
    case 'studio':
    case 'analytics':
    case 'workflow':
    case 'settings':
    case 'guide':
      return 'studio';
    case 'lecture':
    case 'quiz':
    case 'result':
      return 'library';
  }
}

export function isFullScreenRoute(route: AppRoute): boolean {
  return (
    route.name === 'lecture' ||
    route.name === 'quiz' ||
    route.name === 'result'
  );
}

interface AppUIState {
  route: AppRoute;
  activeTab: TabId;
  history: AppRoute[];

  // Network & transient sync UI flags
  isOnline: boolean;
  isManualSyncing: boolean;

  // Ephemeral lecture / quiz UI state
  lectureClozeMasked: boolean;

  // Global modal triggers (Phase 11 integration)
  editingQuestion: EditingQuestionTarget | null;

  // One-shot handoff preset for Analytics -> ReviewHub theme navigation
  reviewFilterPreset: ReviewFilterPreset | null;

  // Toast notifications
  toasts: ToastMessage[];

  // Navigation actions
  navigate: (next: AppRoute, options?: { replace?: boolean }) => void;
  selectTab: (tab: TabId) => void;
  goBack: () => void;

  // Convenience typed navigation shortcuts
  openBook: (bookId: string) => void;
  openLecture: (bookId: string, unitId: string, initialCardIndex?: number) => void;
  startUnitQuiz: (bookId: string, unitId: string, title?: string) => void;
  startAssessmentQuiz: (bookId: string, targetCount: number, title?: string) => void;
  startReviewQuiz: (options?: {
    bookId?: string;
    unitId?: string;
    questionIds?: string[];
    targetCount?: number;
    title?: string;
  }) => void;
  openResult: (summary: CompletedSessionSummary) => void;
  openWorkflow: (initialTab?: WorkflowTab) => void;
  openAnalytics: () => void;
  openSettings: (initialTab?: SettingsTabId) => void;
  openGuide: (chapter?: GuideChapterId) => void;
  openReviewWithFilter: (options: {
    bookId?: string;
    conceptTags?: string[];
    autoSelectTabIfDueEmpty?: boolean;
  }) => void;
  clearReviewFilterPreset: () => void;

  // Volatile UI controls
  setOnline: (online: boolean) => void;
  setManualSyncing: (syncing: boolean) => void;
  setLectureClozeMasked: (masked: boolean) => void;
  setEditingQuestion: (target: EditingQuestionTarget | null) => void;

  // Toast actions
  pushToast: (message: string, tone?: ToastTone, durationMs?: number) => string;
  dismissToast: (id: string) => void;
}

const MAX_HISTORY = 24;
let toastSeq = 0;
let reviewPresetSeq = 0;

function defaultOnlineState(): boolean {
  if (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean') {
    return navigator.onLine;
  }
  return true;
}

export const useAppStore = create<AppUIState>((set, get) => ({
  route: { name: 'home' },
  activeTab: 'home',
  history: [],

  isOnline: defaultOnlineState(),
  isManualSyncing: false,
  lectureClozeMasked: false,
  editingQuestion: null,
  reviewFilterPreset: null,
  toasts: [],

  navigate: (next, options) => {
    const current = get().route;
    const nextTab =
      isFullScreenRoute(next) || next.name === 'guide'
        ? get().activeTab
        : getTabForRoute(next);
    const nextHistory = options?.replace
      ? get().history
      : [...get().history, current].slice(-MAX_HISTORY);

    set({
      route: next,
      activeTab: nextTab,
      history: nextHistory,
    });
  },

  selectTab: (tab) => {
    const targetRoute: AppRoute =
      tab === 'home'
        ? { name: 'home' }
        : tab === 'library'
          ? { name: 'library' }
          : tab === 'review'
            ? { name: 'review' }
            : { name: 'studio' };

    set({
      route: targetRoute,
      activeTab: tab,
      history: [],
    });
  },

  goBack: () => {
    const history = get().history;
    if (history.length > 0) {
      const previous = history[history.length - 1]!;
      const nextTab = isFullScreenRoute(previous)
        ? get().activeTab
        : getTabForRoute(previous);
      set({
        route: previous,
        activeTab: nextTab,
        history: history.slice(0, -1),
      });
      return;
    }

    // Sensible hierarchical fallback when history is empty
    const current = get().route;
    if (current.name === 'book_detail') {
      set({ route: { name: 'library' }, activeTab: 'library' });
    } else if (current.name === 'lecture') {
      set({
        route: { name: 'book_detail', bookId: current.bookId },
        activeTab: 'library',
      });
    } else if (current.name === 'quiz' && current.bookId) {
      set({
        route: { name: 'book_detail', bookId: current.bookId },
        activeTab: 'library',
      });
    } else if (
      current.name === 'analytics' ||
      current.name === 'workflow' ||
      current.name === 'settings' ||
      current.name === 'guide'
    ) {
      set({ route: { name: 'studio' }, activeTab: 'studio' });
    } else {
      set({ route: { name: 'home' }, activeTab: 'home' });
    }
  },

  openBook: (bookId) => {
    get().navigate({ name: 'book_detail', bookId });
  },

  openLecture: (bookId, unitId, initialCardIndex) => {
    get().navigate({ name: 'lecture', bookId, unitId, initialCardIndex });
  },

  startUnitQuiz: (bookId, unitId, title) => {
    get().navigate({ name: 'quiz', mode: 'unit', bookId, unitId, title });
  },

  startAssessmentQuiz: (bookId, targetCount, title) => {
    get().navigate({
      name: 'quiz',
      mode: 'assessment',
      bookId,
      targetCount,
      title: title ?? `実力判定テスト（${targetCount}問）`,
    });
  },

  startReviewQuiz: (options = {}) => {
    get().navigate({
      name: 'quiz',
      mode: 'review',
      bookId: options.bookId,
      unitId: options.unitId,
      questionIds: options.questionIds,
      targetCount: options.targetCount,
      title: options.title ?? '今日の復習',
    });
  },

  openResult: (summary) => {
    get().navigate({ name: 'result', summary }, { replace: true });
  },

  openWorkflow: (initialTab = 'import') => {
    get().navigate({ name: 'workflow', initialTab });
  },

  openAnalytics: () => {
    get().navigate({ name: 'analytics' });
  },

  openSettings: (initialTab) => {
    get().navigate({ name: 'settings', initialTab });
  },

  openGuide: (chapter = 'materials') => {
    get().navigate({ name: 'guide', chapter });
  },

  openReviewWithFilter: (options) => {
    set({
      reviewFilterPreset: {
        bookId: options.bookId ?? 'all',
        conceptTags: options.conceptTags ?? [],
        autoSelectTabIfDueEmpty: options.autoSelectTabIfDueEmpty ?? true,
        nonce: ++reviewPresetSeq,
      },
      route: { name: 'review' },
      activeTab: 'review',
      history: [],
    });
  },

  clearReviewFilterPreset: () => {
    set({ reviewFilterPreset: null });
  },

  setOnline: (online) => set({ isOnline: online }),
  setManualSyncing: (syncing) => set({ isManualSyncing: syncing }),
  setLectureClozeMasked: (masked) => set({ lectureClozeMasked: masked }),
  setEditingQuestion: (target) => set({ editingQuestion: target }),

  pushToast: (message, tone = 'info', durationMs = 3400) => {
    const id = `toast-${Date.now()}-${++toastSeq}`;
    const toast: ToastMessage = {
      id,
      message,
      tone,
      createdAt: Date.now(),
    };
    set((state) => ({
      toasts: [...state.toasts.slice(-2), toast],
    }));

    if (durationMs > 0 && typeof window !== 'undefined') {
      window.setTimeout(() => {
        get().dismissToast(id);
      }, durationMs);
    }
    return id;
  },

  dismissToast: (id) => {
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    }));
  },
}));
