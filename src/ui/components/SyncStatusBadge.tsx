// Subtle Online / Offline, GitHub Sync, and Backup Reminder Indicator

import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudOff,
  HardDrive,
  RefreshCw,
} from 'lucide-react';
import { db } from '../../storage/db';
import { DEFAULT_APP_SETTINGS } from '../../domain/schema';
import { shouldShowBackupReminder } from '../../storage/backup';
import {
  getStoredSyncToken,
  type SyncConfigStored,
  type SyncStatusState,
} from '../../storage/syncEngine';
import { useAppStore } from '../../store/useAppStore';

function formatRelativeSyncTime(ts: number): string {
  const diffMin = Math.floor((Date.now() - ts) / 60_000);
  if (diffMin < 1) return 'たった今';
  if (diffMin < 60) return `${diffMin}分前`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}時間前`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}日前`;
}

export interface SyncStatusBadgeProps {
  compact?: boolean;
  className?: string;
}

export function SyncStatusBadge({ compact = false, className = '' }: SyncStatusBadgeProps) {
  const isOnline = useAppStore((s) => s.isOnline);
  const isManualSyncing = useAppStore((s) => s.isManualSyncing);
  const openSettings = useAppStore((s) => s.openSettings);

  const liveMeta = useLiveQuery(async () => {
    const [configRec, statusRec, settingsRec] = await Promise.all([
      db.syncMeta.get('syncConfig'),
      db.syncMeta.get('syncStatus'),
      db.settings.get('app'),
    ]);
    return {
      syncConfig: (configRec?.value as SyncConfigStored | undefined) ?? { provider: 'none' as const },
      syncStatus: (statusRec?.value as SyncStatusState | undefined) ?? {
        status: 'idle' as const,
        lastSyncedAt: null,
        lastError: null,
      },
      settings: settingsRec?.value ?? DEFAULT_APP_SETTINGS,
    };
  }, []);

  const hasToken = Boolean(getStoredSyncToken());
  const isCloudConfigured = Boolean(
    liveMeta && liveMeta.syncConfig.provider !== 'none' && hasToken,
  );
  const isSyncing = isManualSyncing || liveMeta?.syncStatus.status === 'syncing';
  const hasError = isCloudConfigured && liveMeta?.syncStatus.status === 'error';
  const needsBackupReminder = Boolean(
    liveMeta && shouldShowBackupReminder(liveMeta.settings, isCloudConfigured),
  );

  let icon = <HardDrive className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  let label = 'ローカル保存';
  let toneClass =
    'bg-elevated text-ink-muted border-border hover:border-border-strong';

  if (!isOnline) {
    icon = <CloudOff className="h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />;
    label = 'オフライン';
    toneClass =
      'bg-warning-soft text-warning border-warning/30 hover:border-warning/50';
  } else if (isSyncing) {
    icon = <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin text-brand" aria-hidden="true" />;
    label = '同期中';
    toneClass =
      'bg-brand-soft text-brand border-brand/30';
  } else if (hasError) {
    icon = <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-danger" aria-hidden="true" />;
    label = '同期エラー';
    toneClass =
      'bg-danger-soft text-danger border-danger/30';
  } else if (isCloudConfigured) {
    icon = <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-success" aria-hidden="true" />;
    label = liveMeta?.syncStatus.lastSyncedAt
      ? compact
        ? '同期済'
        : `同期済 · ${formatRelativeSyncTime(liveMeta.syncStatus.lastSyncedAt)}`
      : 'GitHub同期';
    toneClass =
      'bg-success-soft text-success border-success/30';
  } else if (needsBackupReminder) {
    icon = <Cloud className="h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />;
    label = compact ? '未同期' : 'バックアップ推奨';
    toneClass =
      'bg-warning-soft/80 text-warning border-warning/30 hover:border-warning/50';
  }

  return (
    <button
      type="button"
      onClick={() => openSettings('sync')}
      aria-label={`データ保存状態: ${label}（同期設定を開く）`}
      className={`inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap ${toneClass} ${className}`}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}
