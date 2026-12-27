// Refactored 3-Category Tab Settings Screen ("設定")
// Tabs:
// 1. 学習・表示 (learning): Theme, Sound/Volume, Haptics, TTS Rate, Daily Goal, Target Retention
// 2. 同期・データ (sync): Cloud Sync (with collapsible connection form), Bidirectional Smartphone <-> PC Transfer & Offline QR,
//    Full Backup / Restore, Local 3-Gen Snapshots, and collapsible Technical Storage Info
// 3. 教材管理 (materials): Quick Jump to Import + Registered Book Edit & Delete

import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cloud,
  Copy,
  Database,
  Download,
  Edit3,
  Eye,
  EyeOff,
  HardDrive,
  HelpCircle,
  History,
  KeyRound,
  Lock,
  Monitor,
  Moon,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Sliders,
  Smartphone,
  Sun,
  Trash2,
  Upload,
  Vibrate,
  Volume2,
  VolumeX,
  Wifi,
  X,
} from 'lucide-react';
import {
  createLocalSnapshot,
  db,
  getStorageStatus,
  requestStoragePersistence,
  restoreLocalSnapshot,
  type SnapshotReason,
  type StoragePersistenceStatus,
} from '../../storage/db';
import {
  getOrCreateDeviceId,
  resetLearningProgress,
  softDeleteBook,
  updateAppSettings,
  updateBookMetadata,
} from '../../storage/repository';
import {
  exportFullBackup,
  shouldShowBackupReminder,
} from '../../storage/backup';
import {
  clearStoredSyncToken,
  getStoredSyncToken,
  saveSyncConfig,
  scheduleAutoSync,
  setStoredSyncToken,
  syncNow,
  type SyncConfigStored,
  type SyncProviderType,
  type SyncStatusState,
} from '../../storage/syncEngine';
import {
  decryptSyncConfig,
  encryptSyncConfig,
} from '../../storage/syncCrypto';
import { GitHubRepoSyncProvider } from '../../storage/providers/githubRepoSync';
import { GitHubGistSyncProvider } from '../../storage/providers/githubGistSync';
import {
  DEFAULT_APP_SETTINGS,
  type BookRecord,
} from '../../domain/schema';
import {
  useAppStore,
  type GuideChapterId,
  type SettingsTabId,
} from '../../store/useAppStore';
import { QrCodeSvg } from '../components/QrCodeSvg';
import { ImportConfirmModal } from '../modals/ImportConfirmModal';
import { playCorrectSound, playTapSound } from '../../platform/sound';
import { hapticSuccess, hapticTap } from '../../platform/haptics';
import { formatTtsRate } from '../../platform/tts';
import {
  APP_VERSION_LABEL,
  forceRefreshAppCacheSafely,
} from '../../platform/pwaUpdate';

export interface SettingsScreenProps {
  initialTab?: SettingsTabId;
}

const SNAPSHOT_REASON_LABELS: Record<SnapshotReason, string> = {
  session_complete: '演習完了時の自動保存',
  daily_auto: '1日1回の自動保存',
  manual: '手動で保存',
  pre_import: '取り込み前の自動退避',
  pre_restore: '復元前の自動退避',
  pre_reset: 'リセット前の自動退避',
};

const TTS_RATES = [0.8, 1.0, 1.25, 1.5, 1.75] as const;

const BOOK_COLOR_PRESETS = [
  '#1D4ED8',
  '#059669',
  '#7C3AED',
  '#D97706',
  '#E11D48',
  '#0284C7',
  '#0F766E',
  '#4F46E5',
] as const;

function formatDateTime(ts: number | null): string {
  if (!ts) return '未実行';
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes)) return '不明';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function SettingsScreen({ initialTab = 'learning' }: SettingsScreenProps) {
  const goBack = useAppStore((s) => s.goBack);
  const openWorkflow = useAppStore((s) => s.openWorkflow);
  const openGuide = useAppStore((s) => s.openGuide);
  const isManualSyncing = useAppStore((s) => s.isManualSyncing);
  const setManualSyncing = useAppStore((s) => s.setManualSyncing);
  const pushToast = useAppStore((s) => s.pushToast);

  const [activeTab, setActiveTab] = useState<SettingsTabId>(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  // Live Dexie data (Single Source of Truth)
  const liveData = useLiveQuery(async () => {
    const [settingsRec, configRec, statusRec, snapshots, books, units] =
      await Promise.all([
        db.settings.get('app'),
        db.syncMeta.get('syncConfig'),
        db.syncMeta.get('syncStatus'),
        db.snapshots.orderBy('createdAt').reverse().toArray(),
        db.books.toArray(),
        db.units.toArray(),
      ]);

    const activeUnits = units.filter((u) => u.deletedAt === null);
    const unitCountByBook = new Map<string, number>();
    for (const u of activeUnits) {
      unitCountByBook.set(u.bookId, (unitCountByBook.get(u.bookId) ?? 0) + 1);
    }

    return {
      settings: settingsRec?.value
        ? { ...DEFAULT_APP_SETTINGS, ...settingsRec.value }
        : DEFAULT_APP_SETTINGS,
      syncConfig: (configRec?.value as SyncConfigStored | undefined) ?? {
        provider: 'none' as SyncProviderType,
        autoSyncEnabled: true,
      },
      syncStatus: (statusRec?.value as SyncStatusState | undefined) ?? {
        status: 'idle' as const,
        lastSyncedAt: null,
        lastError: null,
      },
      snapshots,
      books: books
        .filter((b) => b.deletedAt === null)
        .sort((a, b) => b.updatedAt - a.updatedAt),
      unitCountByBook,
    };
  }, []);

  // Sync form state
  const [provider, setProvider] = useState<SyncProviderType>('none');
  const [owner, setOwner] = useState('');
  const [repo, setRepo] = useState('');
  const [branch, setBranch] = useState('main');
  const [gistId, setGistId] = useState('');
  const [autoSyncEnabled, setAutoSyncEnabled] = useState(true);
  const [tokenInput, setTokenInput] = useState(() => getStoredSyncToken() ?? '');
  const [showToken, setShowToken] = useState(false);
  const [hasSavedToken, setHasSavedToken] = useState(() => Boolean(getStoredSyncToken()));
  const [deviceId, setDeviceId] = useState<string>('');
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [testingConn, setTestingConn] = useState(false);
  const [syncFormExpanded, setSyncFormExpanded] = useState<boolean>(true);
  const [techDetailsExpanded, setTechDetailsExpanded] = useState<boolean>(false);
  const syncFormHydratedRef = useRef(false);

  // Bidirectional Smartphone <-> PC Encrypted Transfer state
  const [transferTab, setTransferTab] = useState<'send' | 'receive'>('send');
  const [sendPassphrase, setSendPassphrase] = useState('');
  const [generatedCode, setGeneratedCode] = useState('');
  const [transferError, setTransferError] = useState<string | null>(null);
  const [receiveCode, setReceiveCode] = useState('');
  const [receivePassphrase, setReceivePassphrase] = useState('');

  // Storage & Snapshots & Backup state
  const [storageStatus, setStorageStatus] = useState<StoragePersistenceStatus | null>(
    null,
  );
  const [confirmRestoreSnapId, setConfirmRestoreSnapId] = useState<string | null>(null);
  const [backupRestoreModal, setBackupRestoreModal] = useState<{
    open: boolean;
    rawInput?: string;
    sourceLabel?: string;
  }>({ open: false });
  const backupFileInputRef = useRef<HTMLInputElement | null>(null);

  // Book management state
  const [editingBookId, setEditingBookId] = useState<string | null>(null);
  const [editBookTitle, setEditBookTitle] = useState('');
  const [editBookColor, setEditBookColor] = useState('#1D4ED8');
  const [confirmDeleteBookId, setConfirmDeleteBookId] = useState<string | null>(null);
  const [refreshingCache, setRefreshingCache] = useState(false);

  // Progress-only reset 2-step confirmation modal state
  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const [resetChecked, setResetChecked] = useState(false);
  const [isResettingProgress, setIsResettingProgress] = useState(false);

  const handleCheckLatestVersion = async () => {
    if (refreshingCache) return;
    playTapSound();
    hapticTap();
    setRefreshingCache(true);
    const res = await forceRefreshAppCacheSafely();
    if (!res.ok) {
      setRefreshingCache(false);
      pushToast(
        res.reason === 'offline'
          ? 'オフラインのため更新を確認できません。通信環境のある場所で再度お試しください'
          : '更新の確認に失敗しました。ページを再読み込みしてください',
        'warning',
      );
    }
  };

  // Hydrate sync form once from Dexie; collapse connection form automatically when already configured
  useEffect(() => {
    if (!liveData || syncFormHydratedRef.current) return;
    syncFormHydratedRef.current = true;
    const cfg = liveData.syncConfig;
    setProvider(cfg.provider);
    setOwner(cfg.owner ?? '');
    setRepo(cfg.repo ?? '');
    setBranch(cfg.branch ?? 'main');
    setGistId(cfg.gistId ?? '');
    setAutoSyncEnabled(cfg.autoSyncEnabled !== false);
    const alreadyReady = cfg.provider !== 'none' && Boolean(getStoredSyncToken());
    setSyncFormExpanded(!alreadyReady);
  }, [liveData]);

  // Fetch storage persistence status & device ID on mount
  useEffect(() => {
    void getStorageStatus().then(setStorageStatus);
    void getOrCreateDeviceId().then(setDeviceId);
  }, []);

  if (!liveData) {
    return (
      <div className="px-4 pt-5 pb-nav-safe sm:px-6 max-w-4xl mx-auto space-y-4">
        <div className="h-10 w-44 rounded-xl bg-surface border border-border animate-pulse" />
        <div className="h-56 rounded-2xl bg-surface border border-border animate-pulse" />
        <div className="h-44 rounded-2xl bg-surface border border-border animate-pulse" />
      </div>
    );
  }

  const { settings, syncConfig, syncStatus, snapshots, books, unitCountByBook } = liveData;
  const isCloudConfigured = syncConfig.provider !== 'none' && hasSavedToken;
  const showBackupReminder = shouldShowBackupReminder(settings, isCloudConfigured);

  const guideChapterForTab: GuideChapterId =
    activeTab === 'learning'
      ? 'study'
      : activeTab === 'materials'
        ? 'materials'
        : 'sync';

  // --- Sync Handlers ---
  const handleSaveSyncSettings = async () => {
    playTapSound();
    hapticTap();
    setTestResult(null);

    if (tokenInput.trim()) {
      setStoredSyncToken(tokenInput.trim());
      setHasSavedToken(true);
    }

    await saveSyncConfig({
      provider,
      owner: owner.trim() || undefined,
      repo: repo.trim() || undefined,
      branch: branch.trim() || 'main',
      gistId: gistId.trim() || undefined,
      autoSyncEnabled,
    });
    pushToast('クラウド同期の設定を保存しました', 'success');
  };

  const handleClearToken = () => {
    playTapSound();
    clearStoredSyncToken();
    setTokenInput('');
    setHasSavedToken(false);
    setGeneratedCode('');
    setTestResult(null);
    setSyncFormExpanded(true);
    pushToast('この端末からアクセストークンを削除しました', 'info');
  };

  const handleTestConnection = async () => {
    playTapSound();
    setTestResult(null);
    const activeToken = tokenInput.trim() || getStoredSyncToken() || '';
    if (provider === 'none') {
      setTestResult({ ok: false, message: '同期先を選択してください。' });
      return;
    }
    if (!activeToken) {
      setTestResult({ ok: false, message: 'GitHub アクセストークンを入力してください。' });
      return;
    }

    setTestingConn(true);
    try {
      if (provider === 'github_repo') {
        if (!owner.trim() || !repo.trim()) {
          setTestResult({
            ok: false,
            message: 'ユーザー名（Owner）とリポジトリ名を両方入力してください。',
          });
          return;
        }
        const client = new GitHubRepoSyncProvider({
          owner: owner.trim(),
          repo: repo.trim(),
          branch: branch.trim() || undefined,
          token: activeToken,
        });
        const res = await client.testConnection();
        if (res.ok) {
          setTestResult({
            ok: true,
            message: `接続できました（リポジトリ確認済み · ブランチ: ${res.defaultBranch ?? 'main'}）`,
          });
          playCorrectSound();
        } else {
          setTestResult({ ok: false, message: res.error ?? '接続に失敗しました。' });
        }
      } else {
        const client = new GitHubGistSyncProvider({
          token: activeToken,
          gistId: gistId.trim() || undefined,
        });
        const res = await client.testConnection();
        if (res.ok) {
          setTestResult({
            ok: true,
            message: res.gistId
              ? `接続できました（非公開 Gist: ${res.gistId}）`
              : '接続できました（初回同期時に非公開 Gist を自動で作成します）',
          });
          playCorrectSound();
        } else {
          setTestResult({ ok: false, message: res.error ?? '接続に失敗しました。' });
        }
      }
    } catch (err) {
      setTestResult({
        ok: false,
        message: err instanceof Error ? err.message : '接続テストに失敗しました。',
      });
    } finally {
      setTestingConn(false);
    }
  };

  const handleSyncNow = async () => {
    if (isManualSyncing) return;
    playTapSound();
    hapticTap();
    setTestResult(null);

    await handleSaveSyncSettings();

    setManualSyncing(true);
    try {
      const res = await syncNow();
      if (res.gistId && !gistId) {
        setGistId(res.gistId);
      }
      playCorrectSound();
      hapticSuccess();
      pushToast(
        `同期が完了しました（${res.booksMerged}件・${res.unitsMerged}単元を確認 / 更新${res.booksPushed}件）`,
        'success',
      );
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : '同期に失敗しました',
        'danger',
        5000,
      );
    } finally {
      setManualSyncing(false);
    }
  };

  // --- Encrypted Bidirectional Transfer Handlers ---
  const handleGenerateTransferCode = async () => {
    playTapSound();
    setTransferError(null);
    setGeneratedCode('');

    const activeToken = tokenInput.trim() || getStoredSyncToken() || '';
    if (provider === 'none') {
      setTransferError('先にクラウド同期先（非公開リポジトリ または Gist）を設定してください。');
      return;
    }
    if (!activeToken) {
      setTransferError('引き継ぐ GitHub アクセストークンが入力されていません。');
      return;
    }
    if (sendPassphrase.trim().length < 4) {
      setTransferError('合言葉（パスフレーズ）は4文字以上で入力してください。');
      return;
    }

    try {
      const code = await encryptSyncConfig(
        {
          version: 1,
          provider,
          token: activeToken,
          owner: owner.trim() || undefined,
          repo: repo.trim() || undefined,
          branch: branch.trim() || undefined,
          gistId: gistId.trim() || undefined,
          createdAt: Date.now(),
        },
        sendPassphrase,
      );
      setGeneratedCode(code);
      playCorrectSound();
      hapticSuccess();
      pushToast('暗号化引き継ぎコードとQRコードを作成しました', 'success');
    } catch (err) {
      setTransferError(
        err instanceof Error ? err.message : '引き継ぎコードの作成に失敗しました。',
      );
    }
  };

  const handleRestoreTransferCode = async () => {
    playTapSound();
    setTransferError(null);
    try {
      const payload = await decryptSyncConfig(receiveCode, receivePassphrase);
      setStoredSyncToken(payload.token);
      setTokenInput(payload.token);
      setHasSavedToken(true);

      setProvider(payload.provider);
      setOwner(payload.owner ?? '');
      setRepo(payload.repo ?? '');
      setBranch(payload.branch ?? 'main');
      setGistId(payload.gistId ?? '');

      await saveSyncConfig({
        provider: payload.provider,
        owner: payload.owner,
        repo: payload.repo,
        branch: payload.branch,
        gistId: payload.gistId,
        autoSyncEnabled: true,
      });

      setReceiveCode('');
      setReceivePassphrase('');
      setSyncFormExpanded(false);
      playCorrectSound();
      hapticSuccess();
      pushToast('同期設定を引き継ぎました！「今すぐ同期」を押して最新データを読み込みましょう', 'success');
    } catch (err) {
      setTransferError(
        err instanceof Error ? err.message : '引き継ぎコードの復号に失敗しました。合言葉を確認してください。',
      );
    }
  };

  // --- Backup & Snapshot Handlers ---
  const handleExportFullBackup = async () => {
    playTapSound();
    hapticTap();
    try {
      const res = await exportFullBackup();
      const blob = new Blob([res.json], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = res.filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      playCorrectSound();
      hapticSuccess();
      pushToast(`完全バックアップ（${res.filename}）を書き出しました`, 'success');
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'バックアップ書き出しに失敗しました',
        'danger',
      );
    }
  };

  const handleManualSnapshot = async () => {
    playTapSound();
    hapticTap();
    try {
      await createLocalSnapshot('manual');
      pushToast('復元ポイントを保存しました（直近3回分を保持します）', 'success');
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : '復元ポイントの保存に失敗しました',
        'danger',
      );
    }
  };

  const handleRestoreSnapshot = async (snapshotId: string) => {
    playTapSound();
    try {
      await restoreLocalSnapshot(snapshotId);
      setConfirmRestoreSnapId(null);
      playCorrectSound();
      hapticSuccess();
      pushToast('選んだ時点のデータに復元しました', 'success');
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : '復元に失敗しました',
        'danger',
      );
    }
  };

  // --- Progress-Only Reset Handler (Preserves Books, Units, Sync & App Settings) ---
  const handleConfirmResetProgress = async () => {
    if (!resetChecked || isResettingProgress) return;
    setIsResettingProgress(true);
    playTapSound();
    hapticTap();

    try {
      const res = await resetLearningProgress({ createPreResetSnapshot: true });
      setResetDialogOpen(false);
      setResetChecked(false);

      // Reflect reset marker immediately to cloud if configured & online
      const token = getStoredSyncToken();
      const cloudReady = syncConfig.provider !== 'none' && Boolean(token);
      if (cloudReady && (typeof navigator === 'undefined' || navigator.onLine)) {
        try {
          await syncNow();
          playCorrectSound();
          hapticSuccess();
          pushToast(
            `学習記録をリセットし、クラウドへ反映しました（教材${res.preservedBookCount}件と同期設定は保持）`,
            'success',
          );
        } catch {
          scheduleAutoSync();
          playCorrectSound();
          pushToast(
            `学習記録をリセットしました（教材${res.preservedBookCount}件と同期設定は保持・次回同期で反映）`,
            'success',
          );
        }
      } else {
        if (cloudReady) scheduleAutoSync();
        playCorrectSound();
        hapticSuccess();
        pushToast(
          `学習記録をリセットしました（教材${res.preservedBookCount}件と設定は保持）`,
          'success',
        );
      }
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : '学習記録のリセットに失敗しました',
        'danger',
      );
    } finally {
      setIsResettingProgress(false);
    }
  };

  // --- Book Management Handlers ---
  const startEditBook = (book: BookRecord) => {
    playTapSound();
    setEditingBookId(book.bookId);
    setEditBookTitle(book.title);
    setEditBookColor(book.themeColor);
    setConfirmDeleteBookId(null);
  };

  const handleSaveBookEdit = async () => {
    if (!editingBookId) return;
    playTapSound();
    try {
      await updateBookMetadata(editingBookId, {
        title: editBookTitle,
        themeColor: editBookColor,
      });
      scheduleAutoSync();
      setEditingBookId(null);
      pushToast('教材の情報を更新しました', 'success');
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : '教材情報の更新に失敗しました',
        'danger',
      );
    }
  };

  const handleDeleteBook = async (bookId: string, title: string) => {
    playTapSound();
    await softDeleteBook(bookId);
    scheduleAutoSync();
    setConfirmDeleteBookId(null);
    pushToast(`教材「${title}」を削除しました（同期先の端末にも反映されます）`, 'info');
  };

  const providerSummaryText =
    provider === 'github_repo'
      ? owner && repo
        ? `GitHub 非公開リポジトリ（${owner}/${repo}）`
        : 'GitHub 非公開リポジトリ（未入力あり）'
      : provider === 'github_gist'
        ? 'GitHub 非公開 Gist 同期'
        : 'オフ（この端末のみに保存）';

  return (
    <div className="px-4 pt-4 pb-nav-safe sm:px-6 sm:pt-6 max-w-3xl mx-auto space-y-5">
      {/* Header (Unified sub-screen header) */}
      <header className="min-h-[44px] flex items-center gap-2">
        <button
          type="button"
          onClick={() => {
            playTapSound();
            goBack();
          }}
          aria-label="前の画面に戻る"
          className="min-w-[44px] min-h-[44px] -ml-1.5 rounded-xl flex items-center justify-center text-ink-muted hover:text-ink hover:bg-surface transition-colors shrink-0"
        >
          <ArrowLeft className="h-5 w-5" aria-hidden="true" />
        </button>
        <h1 className="text-lg sm:text-xl font-bold tracking-tight text-ink truncate">
          設定
        </h1>
      </header>

      {/* 7-Day Backup Reminder Banner */}
      {showBackupReminder && (
        <section className="rounded-2xl border border-warning/40 bg-warning-soft p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-warning min-w-0 flex-1">
            <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-bold text-balance">
                7日以上バックアップが未実行です
              </div>
              <p className="text-xs opacity-90 mt-0.5 leading-relaxed text-pretty">
                クラウド同期を設定するか、バックアップを書き出しておきましょう。
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleExportFullBackup()}
            className="w-full sm:w-auto min-h-[44px] px-4 rounded-xl bg-warning text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0 whitespace-nowrap"
          >
            <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>今すぐ書き出す</span>
          </button>
        </section>
      )}

      {/* 3-Category Tab Bar (Zero truncation at 360px) */}
      <div
        role="tablist"
        aria-label="設定カテゴリ"
        className="grid grid-cols-3 gap-1.5 sm:gap-2"
      >
        {(
          [
            { id: 'learning', label: '学習・表示', icon: Sliders },
            { id: 'sync', label: '同期・データ', icon: Cloud },
            { id: 'materials', label: '教材管理', icon: BookOpen },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                playTapSound();
                setActiveTab(tab.id);
              }}
              className={`min-h-[44px] px-1.5 sm:px-3 rounded-xl border text-[11px] sm:text-sm font-bold inline-flex items-center justify-center gap-1 sm:gap-1.5 transition-colors whitespace-nowrap ${
                active
                  ? 'bg-brand text-white border-brand shadow-xs'
                  : 'bg-surface border-border text-ink-muted hover:text-ink hover:border-border-strong'
              }`}
            >
              <Icon className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* ====================================================================
          TAB 1: 学習・表示 (Theme, Audio/Haptics, TTS, Daily Goal & Retention)
         ==================================================================== */}
      {activeTab === 'learning' && (
        <section className="card-editorial rounded-2xl p-4 sm:p-5 space-y-5">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-ink">
              表示・操作・学習ペース設定
            </h2>
            <p className="text-xs text-ink-muted mt-0.5 text-pretty">
              学習ペースや見やすさを調整できます
            </p>
          </div>

          {/* Theme */}
          <div className="space-y-1.5">
            <div className="text-xs font-bold text-ink-muted">外観テーマ</div>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'system', label: 'OS連動', icon: Monitor },
                  { id: 'light', label: 'ライト', icon: Sun },
                  { id: 'dark', label: 'ダーク', icon: Moon },
                ] as const
              ).map((opt) => {
                const Icon = opt.icon;
                const active = settings.theme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      playTapSound();
                      void updateAppSettings({ theme: opt.id });
                    }}
                    aria-pressed={active}
                    className={`min-h-[44px] px-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                      active
                        ? 'bg-brand-soft dark:bg-slate-700 border-brand dark:border-slate-500/70 text-brand dark:text-white'
                        : 'bg-elevated border-border text-ink-muted hover:text-ink'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Sound & Haptics */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-xl border border-border bg-elevated p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-ink flex items-center gap-1.5">
                  {settings.soundEnabled ? (
                    <Volume2 className="h-4 w-4 text-brand" aria-hidden="true" />
                  ) : (
                    <VolumeX className="h-4 w-4 text-ink-muted" aria-hidden="true" />
                  )}
                  <span>効果音</span>
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.soundEnabled}
                  onClick={() => {
                    const next = !settings.soundEnabled;
                    void updateAppSettings({ soundEnabled: next });
                    if (next) playTapSound();
                  }}
                  className={`min-h-[44px] min-w-[56px] px-3 rounded-xl text-xs font-bold ${
                    settings.soundEnabled
                      ? 'bg-brand text-white'
                      : 'bg-surface border border-border text-ink-muted'
                  }`}
                >
                  {settings.soundEnabled ? 'ON' : 'OFF'}
                </button>
              </div>
              <label className="flex items-center gap-2 text-xs text-ink-muted">
                <span className="shrink-0">音量</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  disabled={!settings.soundEnabled}
                  value={Math.round(settings.soundVolume * 100)}
                  onChange={(e) => {
                    void updateAppSettings({
                      soundVolume: Number(e.target.value) / 100,
                    });
                  }}
                  className="flex-1 accent-brand disabled:opacity-40"
                />
                <span className="w-9 text-right font-bold text-ink tabular-nums">
                  {Math.round(settings.soundVolume * 100)}%
                </span>
              </label>
            </div>

            <div className="rounded-xl border border-border bg-elevated p-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-bold text-ink flex items-center gap-1.5">
                  <Vibrate className="h-4 w-4 text-brand shrink-0" aria-hidden="true" />
                  <span>操作時の振動</span>
                </div>
                <p className="text-[11px] text-ink-muted mt-0.5 leading-snug text-pretty">
                  正誤や操作時に軽く振動します
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.hapticsEnabled}
                onClick={() => {
                  const next = !settings.hapticsEnabled;
                  void updateAppSettings({ hapticsEnabled: next });
                  if (next) hapticTap();
                }}
                className={`min-h-[44px] min-w-[56px] px-3.5 rounded-xl text-xs font-bold shrink-0 ${
                  settings.hapticsEnabled
                    ? 'bg-brand text-white'
                    : 'bg-surface border border-border text-ink-muted'
                }`}
              >
                {settings.hapticsEnabled ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>

          {/* TTS Rate */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-bold text-ink-muted">
                講義の音声読み上げ速度
              </span>
              <label className="inline-flex items-center gap-1.5 text-xs text-ink-muted cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.ttsAutoAdvance}
                  onChange={(e) =>
                    void updateAppSettings({ ttsAutoAdvance: e.target.checked })
                  }
                  className="h-4 w-4 accent-brand"
                />
                <span>読み上げ後に次のカードへ自動移動</span>
              </label>
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {TTS_RATES.map((rate) => {
                const active = settings.ttsRate === rate;
                return (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => {
                      playTapSound();
                      void updateAppSettings({ ttsRate: rate });
                    }}
                    className={`min-h-[44px] rounded-xl border text-xs font-bold tabular-nums transition-colors ${
                      active
                        ? 'bg-brand text-white border-brand'
                        : 'bg-elevated border-border text-ink-muted hover:text-ink'
                    }`}
                  >
                    {formatTtsRate(rate)}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Daily Goal & Target Retention */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div className="rounded-xl border border-border bg-elevated p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-ink">1日の目標問題数</span>
                <span className="font-extrabold text-brand tabular-nums">
                  {settings.dailyGoal} 問/日
                </span>
              </div>
              <input
                type="range"
                aria-label="1日の目標問題数"
                min={5}
                max={30}
                step={1}
                value={settings.dailyGoal}
                onChange={(e) =>
                  void updateAppSettings({ dailyGoal: Number(e.target.value) })
                }
                className="w-full accent-brand"
              />
              <div className="flex justify-between text-[10px] text-ink-subtle tabular-nums">
                <span>5問</span>
                <span>標準 10問</span>
                <span>30問</span>
              </div>
            </div>

            <div className="rounded-xl border border-border bg-elevated p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-ink">復習の目標定着率</span>
                <span className="font-extrabold text-brand tabular-nums">
                  {Math.round(settings.targetRetention * 100)}%
                </span>
              </div>
              <input
                type="range"
                aria-label="復習の目標定着率"
                min={80}
                max={95}
                step={1}
                value={Math.round(settings.targetRetention * 100)}
                onChange={(e) =>
                  void updateAppSettings({
                    targetRetention: Number(e.target.value) / 100,
                  })
                }
                className="w-full accent-brand"
              />
              <div className="flex justify-between text-[10px] text-ink-subtle tabular-nums">
                <span>80%（ゆとり）</span>
                <span>標準 90%</span>
                <span>95%（しっかり）</span>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* ====================================================================
          TAB 2: 同期・データ (Cloud Sync, Bidirectional Transfer, Backups, Tech Info)
         ==================================================================== */}
      {activeTab === 'sync' && (
        <div className="space-y-4">
          {/* Card 2.1: Cloud Sync Summary + Collapsible Connection Settings */}
          <section className="card-editorial rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div className="flex items-start gap-2.5 min-w-0">
                <Cloud className="h-5 w-5 text-brand shrink-0 mt-0.5" aria-hidden="true" />
                <div className="min-w-0">
                  <h2 className="text-sm sm:text-base font-bold text-ink">
                    クラウド同期（スマホ ⇄ PC）
                  </h2>
                  <p className="text-xs text-ink-muted mt-0.5 text-pretty">
                    {providerSummaryText}
                    {provider !== 'none'
                      ? ` · 最終同期: ${formatDateTime(syncStatus.lastSyncedAt)}`
                      : ''}
                  </p>
                </div>
              </div>

              {provider !== 'none' && (
                <button
                  type="button"
                  disabled={isManualSyncing}
                  onClick={() => void handleSyncNow()}
                  className="min-h-[44px] px-4 rounded-xl bg-brand hover:bg-brand-hover disabled:opacity-45 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition-colors shrink-0"
                >
                  <RefreshCw
                    className={`h-4 w-4 shrink-0 ${isManualSyncing ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>{isManualSyncing ? '同期中...' : '今すぐ同期'}</span>
                </button>
              )}
            </div>

            {syncStatus.lastError && (
              <div className="rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-xs text-danger flex items-start gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="font-bold">直近の同期エラー</div>
                  <div className="break-words mt-0.5">{syncStatus.lastError}</div>
                </div>
              </div>
            )}

            {/* Collapsible Connection Config Accordion */}
            <div className="rounded-xl border border-border bg-elevated/60 overflow-hidden">
              <button
                type="button"
                onClick={() => {
                  playTapSound();
                  setSyncFormExpanded((v) => !v);
                }}
                aria-expanded={syncFormExpanded}
                className="w-full min-h-[48px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-elevated transition-colors"
              >
                <span className="text-xs font-bold text-ink">
                  {isCloudConfigured ? '接続設定を確認・変更する' : 'クラウド同期の接続を設定する'}
                </span>
                {syncFormExpanded ? (
                  <ChevronUp className="h-4 w-4 text-ink-muted shrink-0" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-ink-muted shrink-0" aria-hidden="true" />
                )}
              </button>

              {syncFormExpanded && (
                <div className="p-3.5 pt-1 border-t border-border space-y-3.5 bg-surface/60">
                  {/* Provider Selector */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2">
                    {(
                      [
                        { id: 'none', label: '同期オフ', desc: 'この端末のみで保存' },
                        {
                          id: 'github_repo',
                          label: 'GitHub 非公開リポジトリ',
                          desc: 'おすすめ・教材も進捗も高速同期',
                        },
                        {
                          id: 'github_gist',
                          label: 'GitHub 非公開 Gist',
                          desc: 'リポジトリ不要のシンプル同期',
                        },
                      ] as const
                    ).map((opt) => {
                      const active = provider === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            playTapSound();
                            setProvider(opt.id);
                            setTestResult(null);
                          }}
                          aria-pressed={active}
                          className={`min-h-[56px] p-3 rounded-xl border text-left transition-colors ${
                            active
                              ? 'bg-brand-soft border-brand text-brand'
                              : 'bg-elevated border-border text-ink-muted hover:text-ink'
                          }`}
                        >
                          <div className="text-xs font-bold">{opt.label}</div>
                          <div className="text-[11px] opacity-85 mt-0.5 leading-snug">
                            {opt.desc}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {provider !== 'none' && (
                    <div className="space-y-3">
                      {/* Access Token Input */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <label
                            htmlFor="sync-pat-input"
                            className="text-xs font-bold text-ink flex items-center gap-1.5"
                          >
                            <KeyRound className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
                            <span>GitHub アクセストークン（この端末のみに安全保存）</span>
                          </label>
                          {hasSavedToken && (
                            <button
                              type="button"
                              onClick={handleClearToken}
                              className="min-h-[44px] px-3 rounded-xl border border-danger/35 bg-danger-soft text-danger text-xs font-bold inline-flex items-center gap-1.5"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>トークン削除</span>
                            </button>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <input
                            id="sync-pat-input"
                            type={showToken ? 'text' : 'password'}
                            autoComplete="off"
                            value={tokenInput}
                            onChange={(e) => setTokenInput(e.target.value)}
                            placeholder="github_pat_..."
                            className="flex-1 min-w-0 min-h-[44px] px-3 rounded-xl border border-border bg-elevated text-xs font-mono text-ink focus:outline-none focus:border-brand"
                          />
                          <button
                            type="button"
                            onClick={() => setShowToken((v) => !v)}
                            aria-label={showToken ? 'トークンを隠す' : 'トークンを表示'}
                            className="min-w-[44px] min-h-[44px] rounded-xl border border-border bg-elevated text-ink-muted hover:text-ink flex items-center justify-center shrink-0"
                          >
                            {showToken ? (
                              <EyeOff className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <Eye className="h-4 w-4" aria-hidden="true" />
                            )}
                          </button>
                        </div>
                        <p className="text-[11px] text-ink-muted flex items-center gap-1">
                          <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span>
                            トークンはバックアップファイルや同期先データには一切出力されません。
                          </span>
                        </p>
                      </div>

                      {/* Repo or Gist Fields */}
                      {provider === 'github_repo' ? (
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                          <label className="space-y-1">
                            <span className="text-xs font-bold text-ink">GitHub ユーザー名</span>
                            <input
                              type="text"
                              value={owner}
                              onChange={(e) => setOwner(e.target.value)}
                              placeholder="your-github-id"
                              className="w-full min-h-[44px] px-3 rounded-xl border border-border bg-elevated text-xs font-mono text-ink focus:outline-none focus:border-brand"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-xs font-bold text-ink">
                              同期リポジトリ名（非公開推奨）
                            </span>
                            <input
                              type="text"
                              value={repo}
                              onChange={(e) => setRepo(e.target.value)}
                              placeholder="studyshelf-sync-data"
                              className="w-full min-h-[44px] px-3 rounded-xl border border-border bg-elevated text-xs font-mono text-ink focus:outline-none focus:border-brand"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-xs font-bold text-ink">ブランチ名</span>
                            <input
                              type="text"
                              value={branch}
                              onChange={(e) => setBranch(e.target.value)}
                              placeholder="main"
                              className="w-full min-h-[44px] px-3 rounded-xl border border-border bg-elevated text-xs font-mono text-ink focus:outline-none focus:border-brand"
                            />
                          </label>
                        </div>
                      ) : (
                        <label className="block space-y-1">
                          <span className="text-xs font-bold text-ink">
                            Gist ID（空欄なら初回同期時に自動作成）
                          </span>
                          <input
                            type="text"
                            value={gistId}
                            onChange={(e) => setGistId(e.target.value)}
                            placeholder="任意: 既存の Gist ID"
                            className="w-full min-h-[44px] px-3 rounded-xl border border-border bg-elevated text-xs font-mono text-ink focus:outline-none focus:border-brand"
                          />
                        </label>
                      )}

                      {/* Auto-Sync Toggle */}
                      <label className="flex items-center justify-between gap-3 rounded-xl border border-border bg-elevated px-3.5 py-2.5 min-h-[48px] cursor-pointer">
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-ink">自動同期（おすすめ）</div>
                          <div className="text-[11px] text-ink-muted">
                            起動時・演習完了時・オンライン復帰時に自動で最新化します
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={autoSyncEnabled}
                          onChange={(e) => setAutoSyncEnabled(e.target.checked)}
                          className="h-5 w-5 accent-brand shrink-0"
                        />
                      </label>
                    </div>
                  )}

                  {/* Action Buttons */}
                  <div className="grid grid-cols-1 sm:flex sm:items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleSaveSyncSettings()}
                      className="w-full sm:w-auto sm:min-w-[140px] min-h-[44px] px-4 rounded-xl bg-brand hover:bg-brand-hover text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-xs transition-colors"
                    >
                      <Save className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>設定を保存</span>
                    </button>

                    {provider !== 'none' && (
                      <button
                        type="button"
                        disabled={testingConn}
                        onClick={() => void handleTestConnection()}
                        className="w-full sm:w-auto sm:min-w-[140px] min-h-[44px] px-4 rounded-xl border border-border bg-elevated hover:border-brand/50 text-ink text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-45"
                      >
                        <Wifi className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>{testingConn ? '接続確認中...' : '接続テスト'}</span>
                      </button>
                    )}
                  </div>

                  {testResult && (
                    <div
                      className={`rounded-xl border px-3.5 py-2.5 text-xs flex items-start gap-2 ${
                        testResult.ok
                          ? 'bg-success-soft border-success/30 text-success'
                          : 'bg-danger-soft border-danger/30 text-danger'
                      }`}
                    >
                      {testResult.ok ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                      ) : (
                        <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                      )}
                      <span>{testResult.message}</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* Card 2.2: Smartphone <-> PC Bidirectional Transfer (Encrypted Code & Offline QR) */}
          <section className="card-editorial rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex items-start gap-2.5">
              <QrCode className="h-5 w-5 text-brand shrink-0 mt-0.5" aria-hidden="true" />
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-bold text-ink">
                  スマホ ⇄ PC 同期設定の引き継ぎ
                </h2>
                <p className="text-xs text-ink-muted mt-0.5 leading-relaxed prose-justify">
                  長いトークンを手打ちせず、合言葉で暗号化した引き継ぎコード／QRコードで別端末へ安全にコピーできます（PC→スマホ・スマホ→PC どちらでも利用可能）。
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                aria-pressed={transferTab === 'send'}
                onClick={() => {
                  setTransferTab('send');
                  setTransferError(null);
                }}
                className={`min-h-[44px] px-2.5 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap ${
                  transferTab === 'send'
                    ? 'bg-brand text-white border-brand'
                    : 'bg-elevated border-border text-ink-muted hover:text-ink'
                }`}
              >
                <QrCode className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>送る（コード作成）</span>
              </button>
              <button
                type="button"
                aria-pressed={transferTab === 'receive'}
                onClick={() => {
                  setTransferTab('receive');
                  setTransferError(null);
                }}
                className={`min-h-[44px] px-2.5 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap ${
                  transferTab === 'receive'
                    ? 'bg-brand text-white border-brand'
                    : 'bg-elevated border-border text-ink-muted hover:text-ink'
                }`}
              >
                <Smartphone className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>受け取る（入力）</span>
              </button>
            </div>

            {transferTab === 'send' ? (
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="password"
                    value={sendPassphrase}
                    onChange={(e) => setSendPassphrase(e.target.value)}
                    placeholder="暗号化用の合言葉（4文字以上・お好きな文字列）"
                    aria-label="暗号化用の合言葉"
                    className="flex-1 min-h-[44px] px-3 rounded-xl border border-border bg-elevated text-xs text-ink focus:outline-none focus:border-brand"
                  />
                  <button
                    type="button"
                    onClick={() => void handleGenerateTransferCode()}
                    className="min-h-[44px] px-4 rounded-xl bg-brand hover:bg-brand-hover text-white text-xs font-bold shrink-0"
                  >
                    引き継ぎコード＆QRを作成
                  </button>
                </div>

                {generatedCode && (
                  <div className="rounded-2xl border border-border bg-elevated p-4 flex flex-col sm:flex-row items-center gap-4">
                    <QrCodeSvg value={generatedCode} sizePx={200} />
                    <div className="flex-1 min-w-0 w-full space-y-2.5">
                      <div className="text-xs font-bold text-ink">
                        暗号化引き継ぎコード（外部サーバー不使用・オフライン生成）
                      </div>
                      <textarea
                        readOnly
                        value={generatedCode}
                        rows={4}
                        aria-label="生成された暗号化引き継ぎコード"
                        className="w-full rounded-xl border border-border bg-surface p-2.5 text-[11px] font-mono text-ink break-all"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await copyText(generatedCode);
                          pushToast(
                            ok ? '引き継ぎコードをコピーしました' : 'コピーに失敗しました',
                            ok ? 'success' : 'danger',
                          );
                        }}
                        className="min-h-[44px] px-4 rounded-xl bg-surface hover:bg-brand-soft border border-brand/40 text-brand text-xs font-bold inline-flex items-center gap-1.5"
                      >
                        <Copy className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>引き継ぎコードをコピー</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <textarea
                  value={receiveCode}
                  onChange={(e) => setReceiveCode(e.target.value)}
                  rows={3}
                  placeholder="もう1台の端末で作った引き継ぎコードを貼り付け..."
                  aria-label="受信した引き継ぎコード"
                  className="w-full rounded-xl border border-border bg-elevated p-3 text-xs font-mono text-ink focus:outline-none focus:border-brand"
                />
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="password"
                    value={receivePassphrase}
                    onChange={(e) => setReceivePassphrase(e.target.value)}
                    placeholder="送り側で決めた合言葉を入力"
                    aria-label="復号用の合言葉"
                    className="flex-1 min-h-[44px] px-3 rounded-xl border border-border bg-elevated text-xs text-ink focus:outline-none focus:border-brand"
                  />
                  <button
                    type="button"
                    disabled={!receiveCode.trim() || !receivePassphrase.trim()}
                    onClick={() => void handleRestoreTransferCode()}
                    className="min-h-[44px] px-4 rounded-xl bg-brand hover:bg-brand-hover disabled:opacity-45 text-white text-xs font-bold shrink-0"
                  >
                    復号して同期設定を反映
                  </button>
                </div>
              </div>
            )}

            {transferError && (
              <div className="rounded-xl border border-danger/30 bg-danger-soft px-3 py-2 text-xs text-danger flex items-start gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{transferError}</span>
              </div>
            )}
          </section>

          {/* Card 2.3: Backup & Restore + Local 3-Generation Snapshots */}
          <section className="card-editorial rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex items-start gap-2.5">
              <Database className="h-5 w-5 text-success shrink-0 mt-0.5" aria-hidden="true" />
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-bold text-ink">
                  バックアップと復元
                </h2>
                <p className="text-xs text-ink-muted mt-0.5">
                  全教材・学習履歴を1ファイルに保存できます（秘密トークンは含まれません）
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => void handleExportFullBackup()}
                className="min-h-[52px] px-4 py-2.5 rounded-xl bg-brand hover:bg-brand-hover text-white text-xs font-bold flex items-center justify-center gap-2 shadow-xs transition-colors"
              >
                <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                <div className="text-left">
                  <div>完全バックアップを書き出す</div>
                  <div className="text-[10px] opacity-85 font-normal">
                    整合性チェック付き · 秘密トークン除外
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  playTapSound();
                  backupFileInputRef.current?.click();
                }}
                className="min-h-[52px] px-4 py-2.5 rounded-xl border border-border-strong bg-elevated hover:border-brand/50 text-ink text-xs font-bold flex items-center justify-center gap-2 transition-colors"
              >
                <Upload className="h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
                <div className="text-left">
                  <div>バックアップファイルから復元</div>
                  <div className="text-[10px] text-ink-muted font-normal">
                    最新版・旧版（v2.0.0）どちらも無損失対応
                  </div>
                </div>
              </button>
              <input
                ref={backupFileInputRef}
                type="file"
                accept=".json,.studyshelf.json,application/json"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  const txt = await f.text();
                  e.target.value = '';
                  setBackupRestoreModal({
                    open: true,
                    rawInput: txt,
                    sourceLabel: f.name,
                  });
                }}
                className="sr-only"
              />
            </div>

            {/* Local 3-Generation Auto Snapshots */}
            <div className="space-y-2.5 pt-2 border-t border-border">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 text-xs font-bold text-ink">
                  <History className="h-4 w-4 text-brand" aria-hidden="true" />
                  <span>端末内の自動保存履歴（直近3回分）</span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleManualSnapshot()}
                  className="min-h-[44px] px-3.5 rounded-xl border border-border bg-elevated hover:border-brand/50 text-xs font-bold text-ink"
                >
                  今すぐ保存
                </button>
              </div>

              {snapshots.length === 0 ? (
                <p className="text-xs text-ink-muted py-1">
                  まだ履歴がありません。演習完了時または「今すぐ保存」で自動作成されます。
                </p>
              ) : (
                <div className="space-y-2">
                  {snapshots.map((snap) => {
                    const isConfirming = confirmRestoreSnapId === snap.id;
                    return (
                      <div
                        key={snap.id}
                        className="rounded-xl border border-border bg-elevated px-3.5 py-2.5 flex items-center justify-between gap-2 flex-wrap"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="text-xs font-bold text-ink flex items-center gap-2 flex-wrap tabular-nums">
                            <span>{formatDateTime(snap.createdAt)}</span>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-surface border border-border text-ink-muted">
                              {SNAPSHOT_REASON_LABELS[snap.reason]}
                            </span>
                          </div>
                          <div className="text-[11px] text-ink-muted tabular-nums">
                            {snap.summary.bookCount}件 · {snap.summary.unitCount}単元 · 復習
                            {snap.summary.reviewCardCount}問 · 記録{snap.summary.studyLogCount}件
                          </div>
                        </div>

                        {!isConfirming ? (
                          <button
                            type="button"
                            onClick={() => {
                              playTapSound();
                              setConfirmRestoreSnapId(snap.id);
                            }}
                            className="min-h-[44px] px-3.5 rounded-xl border border-border bg-surface hover:border-brand/50 text-xs font-bold text-brand shrink-0"
                          >
                            この時点へ復元
                          </button>
                        ) : (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => void handleRestoreSnapshot(snap.id)}
                              className="min-h-[44px] px-3.5 rounded-xl bg-danger text-white text-xs font-bold"
                            >
                              復元を実行
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmRestoreSnapId(null)}
                              className="min-h-[44px] px-3 rounded-xl border border-border bg-surface text-xs font-semibold text-ink-muted"
                            >
                              中止
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Collapsible Technical Storage Details */}
            <div className="rounded-xl border border-border bg-elevated/60 overflow-hidden">
              <button
                type="button"
                onClick={() => {
                  playTapSound();
                  setTechDetailsExpanded((v) => !v);
                }}
                aria-expanded={techDetailsExpanded}
                className="w-full min-h-[46px] px-3.5 py-2 flex items-center justify-between gap-2 text-left hover:bg-elevated transition-colors"
              >
                <span className="text-xs font-semibold text-ink-muted flex items-center gap-1.5">
                  <HardDrive className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>端末ストレージ・技術情報</span>
                </span>
                {techDetailsExpanded ? (
                  <ChevronUp className="h-4 w-4 text-ink-muted shrink-0" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-ink-muted shrink-0" aria-hidden="true" />
                )}
              </button>

              {techDetailsExpanded && (
                <div className="p-3.5 border-t border-border space-y-2.5 text-xs bg-surface/60">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-ink">端末データの永続保護</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          storageStatus?.persisted
                            ? 'bg-success-soft text-success'
                            : 'bg-warning-soft text-warning'
                        }`}
                      >
                        {storageStatus?.persisted ? '保護済み' : '標準管理'}
                      </span>
                    </div>

                    {!storageStatus?.persisted && (
                      <button
                        type="button"
                        onClick={async () => {
                          playTapSound();
                          const next = await requestStoragePersistence();
                          setStorageStatus(next);
                          pushToast(
                            next.persisted
                              ? 'ブラウザの永続データ保護が有効になりました'
                              : '永続保護を要求しました（ホーム画面へ追加後に自動で許可されます）',
                            next.persisted ? 'success' : 'info',
                          );
                        }}
                        className="min-h-[44px] px-3.5 rounded-xl border border-border bg-elevated text-xs font-bold text-brand hover:border-brand/50"
                      >
                        保護を有効にする
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] text-ink-muted tabular-nums">
                    <div>
                      使用量: {formatBytes(storageStatus?.usageBytes ?? null)} / 目安:{' '}
                      {formatBytes(storageStatus?.quotaBytes ?? null)}
                    </div>
                    <div>
                      最終バックアップ書き出し: {formatDateTime(settings.lastExportedAt)}
                    </div>
                    {deviceId && (
                      <div className="sm:col-span-2 flex items-center gap-1.5">
                        <ShieldCheck className="h-3.5 w-3.5 text-success shrink-0" aria-hidden="true" />
                        <span>端末識別子:</span>
                        <span className="font-mono">{deviceId}</span>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Card 2.4: Learning Progress Only Reset (Preserves Books & Sync Settings) */}
          <section className="card-editorial rounded-2xl p-4 sm:p-5 space-y-3 border-danger/25">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <h2 className="text-sm sm:text-base font-bold text-ink flex items-center gap-2">
                  <RotateCcw className="h-4 w-4 text-danger shrink-0" aria-hidden="true" />
                  <span>学習記録のリセット</span>
                </h2>
                <p className="text-xs text-ink-muted leading-relaxed prose-justify">
                  登録済みの教材データとクラウド同期・アプリ設定は保持したまま、解答履歴・復習予定・講義完了・継続日数・教材スコアのみ初期状態に戻します。
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  playTapSound();
                  setResetChecked(false);
                  setResetDialogOpen(true);
                }}
                className="w-full sm:w-auto min-h-[44px] px-4 rounded-xl border border-danger/40 bg-danger-soft hover:bg-danger hover:text-white text-danger text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors shrink-0 whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>学習記録のみリセット</span>
              </button>
            </div>
          </section>
        </div>
      )}

      {/* ====================================================================
          TAB 3: 教材管理 (Add Material Shortcut + Registered Book Edit & Delete)
         ==================================================================== */}
      {activeTab === 'materials' && (
        <section className="card-editorial rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <BookOpen className="h-5 w-5 text-brand shrink-0 mt-0.5" aria-hidden="true" />
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-bold text-ink">
                  登録中の教材（{books.length}件）
                </h2>
                <p className="text-xs text-ink-muted mt-0.5 text-pretty">
                  教材の編集や削除を行えます
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                playTapSound();
                openWorkflow('import');
              }}
              className="w-full sm:w-auto min-h-[44px] px-4 rounded-xl bg-brand hover:bg-brand-hover text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-xs transition-colors shrink-0 whitespace-nowrap"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>教材を追加</span>
            </button>
          </div>

          {books.length === 0 ? (
            <p className="text-xs text-ink-muted py-4 text-center">
              登録されている教材はありません。「教材を追加」から取り込んで始めましょう。
            </p>
          ) : (
            <div className="space-y-2.5">
              {books.map((book) => {
                const isEditing = editingBookId === book.bookId;
                const isConfirmingDelete = confirmDeleteBookId === book.bookId;
                const unitCount = unitCountByBook.get(book.bookId) ?? 0;

                if (isEditing) {
                  return (
                    <div
                      key={book.bookId}
                      className="rounded-xl border border-brand/50 bg-elevated p-3.5 space-y-3"
                    >
                      <label className="block space-y-1">
                        <span className="text-[11px] font-bold text-ink">教材タイトル</span>
                        <input
                          type="text"
                          value={editBookTitle}
                          onChange={(e) => setEditBookTitle(e.target.value)}
                          className="w-full min-h-[44px] px-3 rounded-lg border border-border bg-surface text-xs text-ink"
                        />
                      </label>
                      <div className="flex items-center gap-2 flex-wrap">
                        {BOOK_COLOR_PRESETS.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            onClick={() => setEditBookColor(hex)}
                            aria-label={`色 ${hex}`}
                            className={`h-11 w-11 rounded-xl border-2 ${
                              editBookColor.toLowerCase() === hex.toLowerCase()
                                ? 'border-ink ring-2 ring-brand/40'
                                : 'border-transparent'
                            }`}
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                        <input
                          type="color"
                          value={editBookColor}
                          onChange={(e) => setEditBookColor(e.target.value)}
                          aria-label="カスタム色"
                          className="h-11 w-12 rounded-xl border border-border bg-surface cursor-pointer"
                        />
                      </div>
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingBookId(null)}
                          className="min-h-[44px] px-3.5 rounded-xl border border-border bg-surface text-xs font-semibold text-ink-muted"
                        >
                          キャンセル
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleSaveBookEdit()}
                          className="min-h-[44px] px-4 rounded-xl bg-brand text-white text-xs font-bold inline-flex items-center gap-1"
                        >
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>保存</span>
                        </button>
                      </div>
                    </div>
                  );
                }

                return (
                  <div
                    key={book.bookId}
                    className="rounded-xl border border-border bg-elevated p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <span
                        className="h-4 w-4 rounded-md shrink-0 mt-0.5"
                        style={{ backgroundColor: book.themeColor }}
                        aria-hidden="true"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs sm:text-sm font-bold text-ink line-clamp-2 leading-snug">
                          {book.title}
                        </div>
                        <div className="text-[11px] text-ink-muted tabular-nums mt-0.5 whitespace-nowrap">
                          {unitCount}単元
                        </div>
                      </div>
                    </div>

                    {!isConfirmingDelete ? (
                      <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => startEditBook(book)}
                          className="min-h-[44px] px-3.5 rounded-xl border border-border bg-surface hover:border-brand/50 text-xs font-semibold text-ink inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                        >
                          <Edit3 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>編集</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            playTapSound();
                            setConfirmDeleteBookId(book.bookId);
                          }}
                          className="min-h-[44px] px-3.5 rounded-xl border border-border bg-surface hover:border-danger/50 hover:text-danger text-xs font-semibold text-ink-muted inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                        >
                          <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>削除</span>
                        </button>
                      </div>
                    ) : (
                      <div className="w-full sm:w-auto rounded-xl border border-danger/35 bg-danger-soft p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-danger text-pretty">
                          この教材を削除しますか？（同期先の端末にも反映されます）
                        </span>
                        <div className="grid grid-cols-2 sm:flex sm:items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleDeleteBook(book.bookId, book.title)}
                            className="min-h-[44px] px-3.5 rounded-xl bg-danger text-white text-xs font-bold"
                          >
                            削除確定
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteBookId(null)}
                            className="min-h-[44px] px-3 rounded-xl border border-border bg-surface text-xs font-semibold text-ink-muted"
                          >
                            中止
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* App Version, Guide Link & Safe Cache Update Bar */}
      <section
        aria-label="アプリバージョンと更新"
        className="card-editorial rounded-2xl p-4 space-y-3"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <div className="text-xs font-bold text-ink tabular-nums">
              アプリバージョン: <span className="text-brand">{APP_VERSION_LABEL}</span>
            </div>
            <p className="text-[11px] text-ink-muted leading-snug prose-justify">
              学習データと同期設定を保ったまま、画面のキャッシュのみ更新します。
            </p>
          </div>

          <button
            type="button"
            disabled={refreshingCache}
            onClick={() => void handleCheckLatestVersion()}
            className="w-full sm:w-auto min-h-[44px] px-4 rounded-xl border border-border bg-elevated hover:border-brand/50 text-ink hover:text-brand text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 shrink-0 whitespace-nowrap"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 shrink-0 ${refreshingCache ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>
              {refreshingCache ? '更新を確認中...' : '最新バージョンを確認・再読み込み'}
            </span>
          </button>
        </div>

        <div className="pt-2.5 border-t border-border/80 flex items-center justify-between gap-2">
          <span className="text-xs text-ink-muted">使い方に迷ったとき</span>
          <button
            type="button"
            onClick={() => {
              playTapSound();
              openGuide(guideChapterForTab);
            }}
            className="min-h-[44px] px-3 rounded-xl text-xs font-bold text-brand hover:bg-brand-soft inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <HelpCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>使い方ガイドを開く</span>
          </button>
        </div>
      </section>

      {/* Safe 2-Step Progress-Only Reset Confirmation Dialog */}
      {resetDialogOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="学習記録リセットの確認"
          onClick={() => {
            if (!isResettingProgress) setResetDialogOpen(false);
          }}
          className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-surface border border-border shadow-2xl p-5 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2 text-danger">
                <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden="true" />
                <h2 className="text-base font-bold text-ink">
                  学習記録のみリセットしますか？
                </h2>
              </div>
              <button
                type="button"
                disabled={isResettingProgress}
                onClick={() => setResetDialogOpen(false)}
                aria-label="確認ダイアログを閉じる"
                className="min-w-[44px] min-h-[44px] -mt-2 -mr-2 rounded-xl flex items-center justify-center text-ink-muted hover:text-ink hover:bg-elevated"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-2.5 text-xs">
              <div className="rounded-xl border border-danger/30 bg-danger-soft/70 p-3 space-y-1">
                <div className="font-bold text-danger">初期化されるデータ</div>
                <p className="text-ink leading-relaxed prose-justify">
                  解答履歴、復習スケジュール、講義完了状態、日別学習記録、継続日数、実力判定履歴、教材スコア、累計XP
                </p>
              </div>

              <div className="rounded-xl border border-success/30 bg-success-soft/70 p-3 space-y-1">
                <div className="font-bold text-success">そのまま残るデータ</div>
                <p className="text-ink leading-relaxed prose-justify">
                  登録済みの教材・単元・講義・問題データ（{books.length}件）、クラウド同期設定（アクセストークン・リポジトリ情報）、外観や音量などのアプリ設定
                </p>
              </div>

              <p className="text-[11px] text-ink-muted leading-relaxed prose-justify">
                リセット前の状態は端末内の自動保存履歴へ退避され、クラウド同期を実行しても古い記録は復活しません。
              </p>
            </div>

            <label className="flex items-start gap-2.5 rounded-xl border border-border bg-elevated p-3 min-h-[48px] cursor-pointer">
              <input
                type="checkbox"
                checked={resetChecked}
                onChange={(e) => setResetChecked(e.target.checked)}
                className="h-4.5 w-4.5 mt-0.5 accent-danger shrink-0"
              />
              <span className="text-xs font-semibold text-ink leading-snug prose-justify">
                教材と同期設定を残し、学習記録のみ初期状態に戻すことを確認しました
              </span>
            </label>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={isResettingProgress}
                onClick={() => setResetDialogOpen(false)}
                className="min-h-[44px] px-3 rounded-xl border border-border bg-elevated text-ink text-xs sm:text-sm font-semibold"
              >
                キャンセル
              </button>
              <button
                type="button"
                disabled={!resetChecked || isResettingProgress}
                onClick={() => void handleConfirmResetProgress()}
                className="min-h-[44px] px-3 rounded-xl bg-danger hover:opacity-95 disabled:opacity-40 text-white text-xs sm:text-sm font-bold"
              >
                {isResettingProgress ? 'リセット中...' : 'リセットを実行する'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Shared Backup Restore Confirmation Modal */}
      <ImportConfirmModal
        open={backupRestoreModal.open}
        rawInput={backupRestoreModal.rawInput}
        sourceLabel={backupRestoreModal.sourceLabel}
        onClose={() => setBackupRestoreModal({ open: false })}
      />
    </div>
  );
}
