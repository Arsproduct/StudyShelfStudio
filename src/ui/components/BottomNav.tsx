// 4-Tab Persistent Navigation (Mobile Bottom Bar + Desktop/Tablet Left Rail)

import { useLiveQuery } from 'dexie-react-hooks';
import { motion } from 'motion/react';
import {
  BarChart3,
  BookOpen,
  Home,
  Plus,
  RotateCcw,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';
import { db } from '../../storage/db';
import { DEFAULT_APP_SETTINGS } from '../../domain/schema';
import {
  buildReviewQueue,
  collectActiveQuestionIds,
  filterActiveReviewCards,
} from '../../domain/fsrs';
import { useAppStore, type TabId } from '../../store/useAppStore';
import { SyncStatusBadge } from './SyncStatusBadge';

interface NavItem {
  id: TabId;
  label: string;
  shortLabel: string;
  icon: LucideIcon;
}

const NAV_ITEMS: readonly NavItem[] = [
  { id: 'home', label: 'ホーム', shortLabel: 'ホーム', icon: Home },
  { id: 'library', label: '本棚', shortLabel: '本棚', icon: BookOpen },
  { id: 'review', label: '復習', shortLabel: '復習', icon: RotateCcw },
  { id: 'studio', label: '分析・ツール', shortLabel: '分析', icon: BarChart3 },
];

export function BottomNav() {
  const activeTab = useAppStore((s) => s.activeTab);
  const selectTab = useAppStore((s) => s.selectTab);
  const openWorkflow = useAppStore((s) => s.openWorkflow);

  const dueCount = useLiveQuery(async () => {
    const [books, units, cards, settingsRec] = await Promise.all([
      db.books.toArray(),
      db.units.toArray(),
      db.reviewCards.toArray(),
      db.settings.get('app'),
    ]);
    const activeQuestionIds = collectActiveQuestionIds(books, units);
    const activeCards = filterActiveReviewCards(cards, activeQuestionIds);
    const settings = settingsRec?.value ?? DEFAULT_APP_SETTINGS;
    const queued = buildReviewQueue(activeCards, Date.now(), {
      mode: settings.reviewQueueMode,
      limit: 999,
      targetRetention: settings.targetRetention,
    });
    return queued.length;
  }, []);

  const badgeCount = dueCount ?? 0;

  return (
    <>
      {/* Desktop / Tablet Left Sidebar Rail (md+) */}
      <aside
        aria-label="メインナビゲーション"
        className="hidden md:flex md:flex-col md:fixed md:inset-y-0 md:left-0 md:w-64 bg-surface border-r border-border z-30"
      >
        {/* Brand Header */}
        <div className="px-5 py-5 border-b border-border flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-brand text-white flex items-center justify-center shadow-sm shrink-0">
            <Sparkles className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold tracking-tight text-ink truncate">
              StudyShelf Studio
            </div>
            <div className="text-[11px] font-medium text-ink-muted truncate">
              個人向け学習プラットフォーム
            </div>
          </div>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 p-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`relative w-full min-h-[46px] px-3.5 rounded-xl flex items-center gap-3 text-sm font-semibold transition-colors ${
                  active
                    ? 'text-brand bg-brand-soft'
                    : 'text-ink-muted hover:text-ink hover:bg-elevated'
                }`}
              >
                <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
                {item.id === 'review' && badgeCount > 0 && (
                  <span className="ml-auto inline-flex items-center justify-center min-w-[22px] h-5 px-1.5 rounded-full text-[11px] font-bold bg-danger text-white tabular-nums">
                    {badgeCount > 99 ? '99+' : badgeCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Quick Action & Sync Footer */}
        <div className="p-3 border-t border-border space-y-2.5">
          <button
            type="button"
            onClick={() => openWorkflow('import')}
            className="w-full min-h-[44px] px-3.5 rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-xs transition-colors"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>教材を追加</span>
          </button>
          <SyncStatusBadge className="w-full justify-center" />
        </div>
      </aside>

      {/* Mobile Bottom Navigation Bar (< md) */}
      <nav
        aria-label="ボトムナビゲーション"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-surface/92 backdrop-blur-md border-t border-border pb-safe"
      >
        <div className="grid grid-cols-4 max-w-lg mx-auto px-2 py-1.5 gap-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`relative min-h-[50px] min-w-[44px] rounded-xl flex flex-col items-center justify-center gap-0.5 px-1 transition-colors ${
                  active ? 'text-brand' : 'text-ink-muted hover:text-ink'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="bottom-nav-active-pill"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="absolute inset-x-2 top-0.5 bottom-0.5 rounded-xl bg-brand-soft -z-10"
                  />
                )}
                <span className="relative">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                  {item.id === 'review' && badgeCount > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[18px] h-[18px] px-1 rounded-full bg-danger text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                      {badgeCount > 99 ? '99+' : badgeCount}
                    </span>
                  )}
                </span>
                <span className="text-[11px] font-semibold leading-tight truncate max-w-full">
                  {item.shortLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}
