// StudyShelf Studio Root Shell (Phase 11 Complete Integration)
// - Seeds sampleBook once when DB has 0 books
// - Requests persistent storage & runs daily local snapshot
// - Runs sharedAutoSyncScheduler (startup, session completion, online recovery)
// - Syncs theme (light/dark/system) + sound/haptics/tts settings live from Dexie
// - Hosts responsive 4-tab shell (BottomNav) + full-screen learning routes + global modals & toasts

import { useEffect, useRef } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';
import {
  createDailyAutoSnapshotIfDue,
  db,
  requestStoragePersistence,
} from './storage/db';
import { seedSampleBookIfEmpty } from './storage/sampleBook';
import { sharedAutoSyncScheduler } from './storage/syncEngine';
import { DEFAULT_APP_SETTINGS, type AppSettings } from './domain/schema';
import { configureSound } from './platform/sound';
import { configureHaptics } from './platform/haptics';
import { setTtsRate, stopTts } from './platform/tts';
import { setupAutoPwaUpdateListener } from './platform/pwaUpdate';
import { isFullScreenRoute, useAppStore } from './store/useAppStore';
import { BottomNav } from './ui/components/BottomNav';
import { HomeScreen } from './ui/screens/HomeScreen';
import { LibraryScreen } from './ui/screens/LibraryScreen';
import { BookDetailScreen } from './ui/screens/BookDetailScreen';
import { LectureScreen } from './ui/screens/LectureScreen';
import { QuizScreen } from './ui/screens/QuizScreen';
import { ResultScreen } from './ui/screens/ResultScreen';
import { ReviewHubScreen } from './ui/screens/ReviewHubScreen';
import { AnalyticsScreen } from './ui/screens/AnalyticsScreen';
import { MaterialWorkflowScreen } from './ui/screens/MaterialWorkflowScreen';
import { SettingsScreen } from './ui/screens/SettingsScreen';
import { GuideScreen } from './ui/screens/GuideScreen';
import { QuestionEditorModal } from './ui/modals/QuestionEditorModal';

function applyThemeToDocument(theme: AppSettings['theme']): () => void {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return () => {};
  }

  const root = document.documentElement;
  const metaTheme = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');

  const syncClass = (isDark: boolean) => {
    root.classList.toggle('dark', isDark);
    if (metaTheme) {
      metaTheme.content = isDark ? '#0B1120' : '#1D4ED8';
    }
  };

  if (theme === 'dark') {
    syncClass(true);
    return () => {};
  }
  if (theme === 'light') {
    syncClass(false);
    return () => {};
  }

  const mql = window.matchMedia?.('(prefers-color-scheme: dark)');
  if (!mql) {
    syncClass(false);
    return () => {};
  }

  syncClass(mql.matches);
  const handler = (ev: MediaQueryListEvent) => syncClass(ev.matches);
  mql.addEventListener('change', handler);
  return () => mql.removeEventListener('change', handler);
}

export function App() {
  const route = useAppStore((s) => s.route);
  const toasts = useAppStore((s) => s.toasts);
  const dismissToast = useAppStore((s) => s.dismissToast);
  const setOnline = useAppStore((s) => s.setOnline);
  const editingQuestion = useAppStore((s) => s.editingQuestion);
  const setEditingQuestion = useAppStore((s) => s.setEditingQuestion);

  const bootRanRef = useRef(false);

  // One-time startup boot: seed sample book if 0 books, request persistent storage,
  // daily snapshot, online/sync listeners, and initial startup auto-sync
  useEffect(() => {
    if (bootRanRef.current) return;
    bootRanRef.current = true;

    void (async () => {
      try {
        await seedSampleBookIfEmpty(db);
        await requestStoragePersistence();
        await createDailyAutoSnapshotIfDue(db);
        sharedAutoSyncScheduler.scheduleSync();
      } catch {
        // Non-fatal boot errors should never crash the UI
      }
    })();

    sharedAutoSyncScheduler.startListening();
    const stopPwaUpdateListener = setupAutoPwaUpdateListener();

    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      stopPwaUpdateListener();
      sharedAutoSyncScheduler.stopListening();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      stopTts();
    };
  }, [setOnline]);

  // Live settings subscription from Dexie (Single Source of Truth)
  const settings = useLiveQuery(async () => {
    const rec = await db.settings.get('app');
    return rec?.value ? { ...DEFAULT_APP_SETTINGS, ...rec.value } : DEFAULT_APP_SETTINGS;
  }, []);

  // Synchronize theme & platform audio/haptics/TTS with live Dexie settings
  useEffect(() => {
    const activeSettings = settings ?? DEFAULT_APP_SETTINGS;
    configureSound({
      enabled: activeSettings.soundEnabled,
      volume: activeSettings.soundVolume,
    });
    configureHaptics({ enabled: activeSettings.hapticsEnabled });
    setTtsRate(activeSettings.ttsRate);
    return applyThemeToDocument(activeSettings.theme);
  }, [settings]);

  // Stop any running speech synthesis when navigating away from lecture
  useEffect(() => {
    if (route.name !== 'lecture') {
      stopTts();
    }
  }, [route.name]);

  const fullScreen = isFullScreenRoute(route);

  const renderScreen = () => {
    switch (route.name) {
      case 'home':
        return <HomeScreen />;
      case 'library':
        return <LibraryScreen />;
      case 'book_detail':
        return <BookDetailScreen bookId={route.bookId} />;
      case 'lecture':
        return (
          <LectureScreen
            bookId={route.bookId}
            unitId={route.unitId}
            initialCardIndex={route.initialCardIndex}
          />
        );
      case 'quiz':
        return (
          <QuizScreen
            mode={route.mode}
            bookId={route.bookId}
            unitId={route.unitId}
            questionIds={route.questionIds}
            targetCount={route.targetCount}
            conceptTag={route.conceptTag}
            title={route.title}
          />
        );
      case 'result':
        return <ResultScreen summary={route.summary} />;
      case 'review':
        return <ReviewHubScreen />;
      case 'studio':
      case 'analytics':
        return <AnalyticsScreen />;
      case 'workflow':
        return <MaterialWorkflowScreen />;
      case 'settings':
        return <SettingsScreen initialTab={route.initialTab} />;
      case 'guide':
        return <GuideScreen initialChapter={route.chapter} />;
    }
  };

  return (
    <div className="min-h-dvh bg-bg text-ink">
      {!fullScreen && <BottomNav />}

      <main className={fullScreen ? 'min-h-dvh' : 'min-h-dvh md:pl-64'}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={
              route.name === 'book_detail'
                ? `book-${route.bookId}`
                : route.name === 'lecture'
                  ? `lecture-${route.unitId}`
                  : route.name === 'quiz'
                    ? `quiz-${route.mode}-${route.unitId ?? route.bookId ?? 'all'}-${route.questionIds?.join(',') ?? route.targetCount ?? 0}`
                    : route.name === 'workflow'
                      ? 'workflow-import'
                      : route.name === 'settings'
                        ? `settings-${route.initialTab ?? 'default'}`
                        : route.name === 'guide'
                          ? `guide-${route.chapter ?? 'materials'}`
                          : route.name === 'studio' || route.name === 'analytics'
                            ? 'analytics-studio'
                            : route.name
            }
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16 }}
          >
            {renderScreen()}
          </motion.div>
        </AnimatePresence>
      </main>

      {/* Global Inline Question Editor Modal (Accessible from BookDetail & ReviewHub) */}
      <QuestionEditorModal
        target={editingQuestion}
        onClose={() => setEditingQuestion(null)}
      />

      {/* Global Toast Region (Top-aligned so it never covers BottomNav, Quiz choices, or Explanation Sheet CTAs) */}
      <div
        aria-live="polite"
        className={`fixed z-50 left-3 right-3 sm:left-auto sm:right-6 sm:w-96 flex flex-col gap-2 pointer-events-none ${
          fullScreen ? 'top-16' : 'top-3 sm:top-4'
        }`}
      >
        <AnimatePresence>
          {toasts.map((toast) => {
            const toneStyle =
              toast.tone === 'success'
                ? 'bg-success text-white border-success'
                : toast.tone === 'danger'
                  ? 'bg-danger text-white border-danger'
                  : toast.tone === 'warning'
                    ? 'bg-warning text-white border-warning'
                    : 'bg-slate-900 text-white border-slate-700 dark:bg-slate-800';
            return (
              <motion.div
                key={toast.id}
                initial={{ opacity: 0, y: -10, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.96 }}
                className={`pointer-events-auto rounded-xl border pl-3.5 pr-1.5 py-1.5 shadow-lg flex items-center justify-between gap-2 text-xs sm:text-sm font-medium ${toneStyle}`}
              >
                <span className="min-w-0 leading-snug py-1">{toast.message}</span>
                <button
                  type="button"
                  onClick={() => dismissToast(toast.id)}
                  aria-label="通知を閉じる"
                  className="min-w-[44px] min-h-[44px] rounded-lg flex items-center justify-center hover:bg-white/15 shrink-0"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </div>
  );
}
