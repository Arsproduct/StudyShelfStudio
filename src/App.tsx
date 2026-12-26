// StudyShelf Studio Root Shell
// - Seeds sampleBook once when DB has 0 books
// - Requests persistent storage & runs daily local snapshot
// - Syncs theme (light/dark/system) + sound/haptics/tts settings live from Dexie
// - Hosts responsive 4-tab shell (BottomNav) + full-screen learning routes + global toasts

import { useEffect, useRef } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  BarChart3,
  BookOpen,
  Cloud,
  FileJson2,
  Monitor,
  Moon,
  Play,
  RotateCcw,
  Settings,
  Sun,
  X,
} from 'lucide-react';
import {
  createDailyAutoSnapshotIfDue,
  db,
  requestStoragePersistence,
} from './storage/db';
import { seedSampleBookIfEmpty } from './storage/sampleBook';
import { updateAppSettings } from './storage/repository';
import { AutoSyncScheduler } from './storage/syncEngine';
import { DEFAULT_APP_SETTINGS, type AppSettings } from './domain/schema';
import { buildReviewQueue } from './domain/fsrs';
import { configureSound, playTapSound } from './platform/sound';
import { configureHaptics } from './platform/haptics';
import { setTtsRate, stopTts } from './platform/tts';
import {
  isFullScreenRoute,
  useAppStore,
  type AppRoute,
} from './store/useAppStore';
import { BottomNav } from './ui/components/BottomNav';
import { SyncStatusBadge } from './ui/components/SyncStatusBadge';
import { HomeScreen } from './ui/screens/HomeScreen';
import { LibraryScreen } from './ui/screens/LibraryScreen';
import { BookDetailScreen } from './ui/screens/BookDetailScreen';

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

/**
 * Live-data Studio Hub & Route Bridge for Phase 9–11 dedicated screens.
 * Keeps every navigation target live-connected to Dexie with zero broken links.
 */
function StudioHubView() {
  const openAnalytics = useAppStore((s) => s.openAnalytics);
  const openWorkflow = useAppStore((s) => s.openWorkflow);
  const openSettings = useAppStore((s) => s.openSettings);

  const summary = useLiveQuery(async () => {
    const [books, units, logs, settingsRec] = await Promise.all([
      db.books.toArray(),
      db.units.toArray(),
      db.studyLogs.count(),
      db.settings.get('app'),
    ]);
    return {
      bookCount: books.filter((b) => b.deletedAt === null).length,
      unitCount: units.filter((u) => u.deletedAt === null).length,
      logCount: logs,
      settings: settingsRec?.value ?? DEFAULT_APP_SETTINGS,
    };
  }, []);

  const currentTheme = summary?.settings.theme ?? 'system';

  return (
    <div className="px-4 pt-4 pb-nav-safe sm:px-6 sm:pt-6 max-w-4xl mx-auto space-y-5">
      <header className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-ink">
            分析・ツール
          </h1>
          <p className="text-xs text-ink-muted mt-0.5 tabular-nums">
            {summary
              ? `${summary.bookCount}冊 · ${summary.unitCount}単元 · 累計${summary.logCount}解答`
              : '読み込み中...'}
          </p>
        </div>
        <SyncStatusBadge />
      </header>

      {/* Quick Theme Switcher */}
      <section className="card-editorial rounded-2xl p-4 space-y-3">
        <div className="text-xs font-bold text-ink-muted uppercase tracking-wider">
          外観テーマ
        </div>
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              { id: 'system', label: 'OS追従', icon: Monitor },
              { id: 'light', label: 'ライト', icon: Sun },
              { id: 'dark', label: 'ダーク', icon: Moon },
            ] as const
          ).map((opt) => {
            const Icon = opt.icon;
            const active = currentTheme === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  playTapSound();
                  void updateAppSettings({ theme: opt.id });
                }}
                className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                  active
                    ? 'bg-brand-soft border-brand/40 text-brand'
                    : 'bg-elevated border-border text-ink-muted hover:text-ink'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Studio Destination Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <button
          type="button"
          onClick={openAnalytics}
          className="card-editorial rounded-2xl p-4 text-left hover:border-brand/50 transition-colors space-y-2 min-h-[116px]"
        >
          <div className="h-10 w-10 rounded-xl bg-brand-soft text-brand flex items-center justify-center">
            <BarChart3 className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="text-sm font-bold text-ink">学習分析・ヒートマップ</div>
          <p className="text-xs text-ink-muted leading-snug">
            継続カレンダーと概念タグ別の弱点チャートを確認
          </p>
        </button>

        <button
          type="button"
          onClick={() => openWorkflow('import')}
          className="card-editorial rounded-2xl p-4 text-left hover:border-brand/50 transition-colors space-y-2 min-h-[116px]"
        >
          <div className="h-10 w-10 rounded-xl bg-success-soft text-success flex items-center justify-center">
            <FileJson2 className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="text-sm font-bold text-ink">教材ワークフロー</div>
          <p className="text-xs text-ink-muted leading-snug">
            JSON貼付・悪問検品・分割結合・v3スキルビルダー
          </p>
        </button>

        <button
          type="button"
          onClick={openSettings}
          className="card-editorial rounded-2xl p-4 text-left hover:border-brand/50 transition-colors space-y-2 min-h-[116px]"
        >
          <div className="h-10 w-10 rounded-xl bg-elevated text-ink flex items-center justify-center border border-border">
            <Settings className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="text-sm font-bold text-ink">同期・バックアップ・設定</div>
          <p className="text-xs text-ink-muted leading-snug">
            GitHub分割同期・暗号引き継ぎ・SHA-256バックアップ
          </p>
        </button>
      </div>
    </div>
  );
}

function ConnectedRouteShell({ route }: { route: AppRoute }) {
  const goBack = useAppStore((s) => s.goBack);
  const selectTab = useAppStore((s) => s.selectTab);

  const routeInfo = useLiveQuery(async () => {
    if (route.name === 'lecture') {
      const unit = await db.units.get(route.unitId);
      return {
        title: unit?.data.unit.title ?? 'アクティブ講義',
        subtitle: unit
          ? `講義カード ${unit.data.lecture_cards.length}枚 · Unit ${unit.data.unit.unit_number}`
          : '講義データを読み込み中',
        badge: 'アクティブ講義モード',
        icon: BookOpen,
      };
    }
    if (route.name === 'quiz') {
      const unit = route.unitId ? await db.units.get(route.unitId) : undefined;
      const book = route.bookId ? await db.books.get(route.bookId) : undefined;
      return {
        title: route.title ?? unit?.data.unit.title ?? book?.title ?? '演習セッション',
        subtitle:
          route.mode === 'assessment'
            ? `IRT-CAT 実力判定テスト（目標 ${route.targetCount ?? 10}問）`
            : route.mode === 'review'
              ? `FSRS v5 スマート復習（対象 ${route.questionIds?.length ?? route.targetCount ?? 10}問）`
              : `単元演習 · ${unit?.data.questions.length ?? 0}問`,
        badge: '演習エンジン',
        icon: Play,
      };
    }
    if (route.name === 'review') {
      const [cards, settingsRec] = await Promise.all([
        db.reviewCards.toArray(),
        db.settings.get('app'),
      ]);
      const settings = settingsRec?.value ?? DEFAULT_APP_SETTINGS;
      const due = buildReviewQueue(cards, Date.now(), {
        mode: settings.reviewQueueMode,
        limit: 999,
        targetRetention: settings.targetRetention,
      });
      return {
        title: 'スマート復習ハブ',
        subtitle: `期限到達 ${due.length}問 · 登録復習カード ${cards.length}枚`,
        badge: 'FSRS v5 復習',
        icon: RotateCcw,
      };
    }
    if (route.name === 'workflow') {
      return {
        title: '教材ワークフロー',
        subtitle: 'JSON貼付・悪問リンター・パッチ差し替え・v3スキルビルダー',
        badge: 'Material Studio',
        icon: FileJson2,
      };
    }
    if (route.name === 'analytics') {
      const logsCount = await db.studyLogs.count();
      return {
        title: '学習分析・弱点ヒートマップ',
        subtitle: `記録済み学習ログ ${logsCount}件`,
        badge: 'Analytics',
        icon: BarChart3,
      };
    }
    return {
      title: '同期・バックアップ・設定',
      subtitle: 'GitHub Private Repo 分割同期・Secret Gist・ローカル3世代スナップショット',
      badge: 'Settings & Sync',
      icon: Cloud,
    };
  }, [route]);

  const Icon = routeInfo?.icon ?? BookOpen;

  return (
    <div className="px-4 pt-4 pb-nav-safe sm:px-6 sm:pt-6 max-w-3xl mx-auto space-y-5">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={goBack}
          aria-label="前の画面に戻る"
          className="min-w-[44px] min-h-[44px] -ml-1.5 rounded-xl flex items-center justify-center text-ink-muted hover:text-ink hover:bg-surface transition-colors"
        >
          <ArrowLeft className="h-5 w-5" aria-hidden="true" />
        </button>
        <span className="text-xs font-bold text-brand bg-brand-soft px-2.5 py-1 rounded-full">
          {routeInfo?.badge ?? 'StudyShelf Studio'}
        </span>
      </div>

      <section className="card-editorial rounded-2xl p-6 space-y-4">
        <div className="flex items-start gap-3.5">
          <div className="h-12 w-12 rounded-2xl bg-brand-soft text-brand flex items-center justify-center shrink-0">
            <Icon className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg font-bold text-ink leading-snug">
              {routeInfo?.title ?? '読み込み中...'}
            </h1>
            <p className="text-sm text-ink-muted mt-1">{routeInfo?.subtitle}</p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2.5 pt-2">
          <button
            type="button"
            onClick={goBack}
            className="min-h-[44px] px-4 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-semibold transition-colors"
          >
            前の画面に戻る
          </button>
          <button
            type="button"
            onClick={() => selectTab('home')}
            className="min-h-[44px] px-4 rounded-xl border border-border bg-elevated hover:bg-border/50 text-ink text-sm font-semibold transition-colors"
          >
            ホームへ
          </button>
        </div>
      </section>
    </div>
  );
}

export function App() {
  const route = useAppStore((s) => s.route);
  const toasts = useAppStore((s) => s.toasts);
  const dismissToast = useAppStore((s) => s.dismissToast);
  const setOnline = useAppStore((s) => s.setOnline);

  const bootRanRef = useRef(false);

  // One-time startup boot: seed sample book if 0 books, request persistent storage, daily snapshot, online/sync listeners
  useEffect(() => {
    if (bootRanRef.current) return;
    bootRanRef.current = true;

    void (async () => {
      try {
        await seedSampleBookIfEmpty(db);
        await requestStoragePersistence();
        await createDailyAutoSnapshotIfDue(db);
      } catch {
        // Non-fatal boot errors should never crash the UI
      }
    })();

    const scheduler = new AutoSyncScheduler(db);
    scheduler.startListening();

    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      scheduler.stopListening();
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
      case 'studio':
        return <StudioHubView />;
      default:
        return <ConnectedRouteShell route={route} />;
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

      {/* Global Toast Region */}
      <div
        aria-live="polite"
        className="fixed z-50 left-4 right-4 bottom-20 md:bottom-6 md:left-auto md:right-6 md:w-96 flex flex-col gap-2 pointer-events-none"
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
                initial={{ opacity: 0, y: 12, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.96 }}
                className={`pointer-events-auto rounded-xl border px-3.5 py-2.5 shadow-lg flex items-center justify-between gap-2 text-xs sm:text-sm font-medium ${toneStyle}`}
              >
                <span className="min-w-0 leading-snug">{toast.message}</span>
                <button
                  type="button"
                  onClick={() => dismissToast(toast.id)}
                  aria-label="通知を閉じる"
                  className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center hover:bg-white/15 shrink-0"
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
