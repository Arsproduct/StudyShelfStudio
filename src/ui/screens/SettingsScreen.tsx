// Settings, 3-2-1 Data Protection, GitHub Split/Gist Sync & Book Management Screen
// - GitHub Private Repo Split Sync & Secret Gist Sync (masked PAT + delete token + test + sync now + auto-sync)
// - PC -> Mobile Encrypted Transfer (syncCrypto.ts AES-256-GCM SSYNC1.* + 100% Offline SVG QR Code)
// - Local Persistence (navigator.storage.persist() + quota + 3-gen snapshots + SHA-256 export/import + 7-day reminder)
// - App Preferences (Theme, Sound/Volume, Haptics, TTS Rate, Daily Goal 5..30, FSRS Retention 0.80..0.95)
// - Registered Book Management (Title / ShortTitle / ThemeColor Edit & Tombstone Soft-Delete)

import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  Database,
  Download,
  Edit3,
  Eye,
  EyeOff,
  HardDrive,
  History,
  KeyRound,
  Lock,
  Monitor,
  Moon,
  QrCode,
  RefreshCw,
  Save,
  ShieldCheck,
  Smartphone,
  Sun,
  Trash2,
  Upload,
  Vibrate,
  Volume2,
  VolumeX,
  Wifi,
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
import { useAppStore } from '../../store/useAppStore';
import { QrCodeSvg } from '../components/QrCodeSvg';
import { ImportConfirmModal } from '../modals/ImportConfirmModal';
import { playCorrectSound, playTapSound } from '../../platform/sound';
import { hapticSuccess, hapticTap } from '../../platform/haptics';

const SNAPSHOT_REASON_LABELS: Record<SnapshotReason, string> = {
  session_complete: '演習完了自動保存',
  daily_auto: '日次自動保存',
  manual: '手動スナップショット',
  pre_import: '取込前の自動退避',
  pre_restore: '復元前の自動退避',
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

export function SettingsScreen() {
  const goBack = useAppStore((s) => s.goBack);
  const isManualSyncing = useAppStore((s) => s.isManualSyncing);
  const setManualSyncing = useAppStore((s) => s.setManualSyncing);
  const pushToast = useAppStore((s) => s.pushToast);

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
  const syncFormHydratedRef = useRef(false);

  // PC -> Mobile Encrypted Transfer state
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
  const [editBookShortTitle, setEditBookShortTitle] = useState('');
  const [editBookColor, setEditBookColor] = useState('#1D4ED8');
  const [confirmDeleteBookId, setConfirmDeleteBookId] = useState<string | null>(null);

  // Hydrate sync form once from Dexie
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
    pushToast('クラウド同期設定を保存しました', 'success');
  };

  const handleClearToken = () => {
    playTapSound();
    clearStoredSyncToken();
    setTokenInput('');
    setHasSavedToken(false);
    setGeneratedCode('');
    setTestResult(null);
    pushToast('ブラウザから GitHub トークンを削除しました', 'info');
  };

  const handleTestConnection = async () => {
    playTapSound();
    setTestResult(null);
    const activeToken = tokenInput.trim() || getStoredSyncToken() || '';
    if (provider === 'none') {
      setTestResult({ ok: false, message: '同期プロバイダを選択してください。' });
      return;
    }
    if (!activeToken) {
      setTestResult({ ok: false, message: 'GitHub PAT（トークン）を入力してください。' });
      return;
    }

    setTestingConn(true);
    try {
      if (provider === 'github_repo') {
        if (!owner.trim() || !repo.trim()) {
          setTestResult({ ok: false, message: 'owner と repo を両方入力してください。' });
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
            message: `接続成功（リポジトリ検出 · デフォルトブランチ: ${res.defaultBranch ?? 'main'}）`,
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
              ? `接続成功（Secret Gist: ${res.gistId}）`
              : '接続成功（初回同期時に Secret Gist を自動作成します）',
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

    // Ensure latest unsaved inputs are persisted before syncing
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
        `同期完了（${res.booksMerged}冊・${res.unitsMerged}単元統合 / 送信${res.booksPushed}件）`,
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

  // --- Encrypted PC -> Mobile Transfer Handlers ---
  const handleGenerateTransferCode = async () => {
    playTapSound();
    setTransferError(null);
    setGeneratedCode('');

    const activeToken = tokenInput.trim() || getStoredSyncToken() || '';
    if (provider === 'none') {
      setTransferError('先にクラウド同期プロバイダ（Repo または Gist）を選択してください。');
      return;
    }
    if (!activeToken) {
      setTransferError('引き継ぐ GitHub PAT（トークン）が入力されていません。');
      return;
    }
    if (sendPassphrase.trim().length < 4) {
      setTransferError('暗号化パスフレーズは4文字以上で入力してください。');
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
      pushToast('暗号化引き継ぎコードとオフラインQRを生成しました', 'success');
    } catch (err) {
      setTransferError(
        err instanceof Error ? err.message : '引き継ぎコードの生成に失敗しました。',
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
      playCorrectSound();
      hapticSuccess();
      pushToast('同期設定とトークンを安全に復元しました！「今すぐ同期」を実行できます', 'success');
    } catch (err) {
      setTransferError(
        err instanceof Error ? err.message : '引き継ぎコードの復号に失敗しました。',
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
      pushToast(`SHA-256検証付きバックアップ（${res.filename}）を書き出しました`, 'success');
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
      pushToast('ローカルスナップショットを作成しました（最大3世代保持）', 'success');
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'スナップショット作成に失敗しました',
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
      pushToast('スナップショットからデータを完全に復元しました', 'success');
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'スナップショット復元に失敗しました',
        'danger',
      );
    }
  };

  // --- Book Management Handlers ---
  const startEditBook = (book: BookRecord) => {
    playTapSound();
    setEditingBookId(book.bookId);
    setEditBookTitle(book.title);
    setEditBookShortTitle(book.shortTitle);
    setEditBookColor(book.themeColor);
    setConfirmDeleteBookId(null);
  };

  const handleSaveBookEdit = async () => {
    if (!editingBookId) return;
    playTapSound();
    try {
      await updateBookMetadata(editingBookId, {
        title: editBookTitle,
        shortTitle: editBookShortTitle,
        themeColor: editBookColor,
      });
      scheduleAutoSync();
      setEditingBookId(null);
      pushToast('書籍情報を更新しました', 'success');
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : '書籍情報の更新に失敗しました',
        'danger',
      );
    }
  };

  const handleDeleteBook = async (bookId: string, title: string) => {
    playTapSound();
    await softDeleteBook(bookId);
    scheduleAutoSync();
    setConfirmDeleteBookId(null);
    pushToast(`書籍「${title}」を削除しました（同期先にも論理削除が伝播します）`, 'info');
  };

  return (
    <div className="px-4 pt-4 pb-nav-safe sm:px-6 sm:pt-6 max-w-4xl mx-auto space-y-5">
      {/* Header */}
      <header className="flex items-center gap-2">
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
        <div className="min-w-0">
          <h1 className="text-lg sm:text-xl font-bold tracking-tight text-ink truncate">
            同期・バックアップ・設定
          </h1>
          <p className="text-[11px] text-ink-muted truncate">
            3-2-1 鉄壁データ保護 · GitHub 分割同期 ＆ アプリカスタマイズ
          </p>
        </div>
      </header>

      {/* 7-Day Backup Reminder Banner */}
      {showBackupReminder && (
        <section className="rounded-2xl border border-warning/40 bg-warning-soft p-4 flex items-start justify-between gap-3 flex-wrap">
          <div className="flex items-start gap-2.5 text-warning min-w-0 flex-1">
            <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-bold">
                7日以上バックアップ・クラウド同期が実行されていません
              </div>
              <p className="text-xs opacity-90 mt-0.5 leading-relaxed">
                端末のブラウザデータ消去に備え、GitHub同期を設定するか、SHA-256バックアップを書き出しておきましょう。
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleExportFullBackup()}
            className="min-h-[44px] px-3.5 rounded-xl bg-warning text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>今すぐ書き出す</span>
          </button>
        </section>
      )}

      {/* ====================================================================
          SECTION 1: GitHub Cloud Sync (Private Repo Split / Secret Gist)
         ==================================================================== */}
      <section className="card-editorial rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex items-start justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <Cloud className="h-5 w-5 text-brand shrink-0" aria-hidden="true" />
            <div>
              <h2 className="text-sm sm:text-base font-bold text-ink">
                Tier 2：GitHub 双方向クラウド同期
              </h2>
              <p className="text-xs text-ink-muted">
                サーバー維持費ゼロ・7日失効なし・409競合自動マージ対応
              </p>
            </div>
          </div>
          <div className="text-[11px] text-ink-muted tabular-nums text-right">
            <div>最終同期: {formatDateTime(syncStatus.lastSyncedAt)}</div>
            {deviceId && <div className="font-mono text-[10px]">端末: {deviceId}</div>}
          </div>
        </div>

        {/* Provider Selector */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {(
            [
              { id: 'none', label: '同期オフ', desc: 'ローカル端末のみで保存' },
              {
                id: 'github_repo',
                label: 'Private Repo 分割同期',
                desc: '推奨・Antigravity教材自動配信対応',
              },
              {
                id: 'github_gist',
                label: 'Secret Gist 同期',
                desc: 'リポジトリ不要の超軽量同期',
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
                <div className="text-[11px] opacity-85 mt-0.5 leading-snug">{opt.desc}</div>
              </button>
            );
          })}
        </div>

        {provider !== 'none' && (
          <div className="space-y-3 pt-1">
            {/* Fine-grained PAT Input (Masked + Show/Hide + Explicit Delete) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <label
                  htmlFor="sync-pat-input"
                  className="text-xs font-bold text-ink flex items-center gap-1.5"
                >
                  <KeyRound className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
                  <span>GitHub Fine-grained PAT（ブラウザ localStorage 専用保存）</span>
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
                  トークンはバックアップJSONやGitHub同期ファイルには一切出力されません。
                </span>
              </p>
            </div>

            {/* Repo or Gist Fields */}
            {provider === 'github_repo' ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <label className="space-y-1">
                  <span className="text-xs font-bold text-ink">Owner（ユーザー名）</span>
                  <input
                    type="text"
                    value={owner}
                    onChange={(e) => setOwner(e.target.value)}
                    placeholder="your-github-id"
                    className="w-full min-h-[44px] px-3 rounded-xl border border-border bg-elevated text-xs font-mono text-ink focus:outline-none focus:border-brand"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs font-bold text-ink">Repository（Private推奨）</span>
                  <input
                    type="text"
                    value={repo}
                    onChange={(e) => setRepo(e.target.value)}
                    placeholder="studyshelf-sync-data"
                    className="w-full min-h-[44px] px-3 rounded-xl border border-border bg-elevated text-xs font-mono text-ink focus:outline-none focus:border-brand"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs font-bold text-ink">Branch</span>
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
                  Gist ID（空欄なら初回同期時に Secret Gist を自動作成）
                </span>
                <input
                  type="text"
                  value={gistId}
                  onChange={(e) => setGistId(e.target.value)}
                  placeholder="任意: 既存の Secret Gist ID"
                  className="w-full min-h-[44px] px-3 rounded-xl border border-border bg-elevated text-xs font-mono text-ink focus:outline-none focus:border-brand"
                />
              </label>
            )}

            {/* Auto-Sync Toggle */}
            <label className="flex items-center justify-between gap-3 rounded-xl border border-border bg-elevated px-3.5 py-2.5 min-h-[48px] cursor-pointer">
              <div className="min-w-0">
                <div className="text-xs font-bold text-ink">自動同期（推奨）</div>
                <div className="text-[11px] text-ink-muted">
                  アプリ起動時・演習完了時・オンライン復帰時に自動マージ同期します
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

        {/* Sync Action Buttons */}
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => void handleSaveSyncSettings()}
            className="min-h-[44px] px-4 rounded-xl border border-border bg-elevated hover:border-brand/50 text-ink text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
          >
            <Save className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>設定を保存</span>
          </button>

          {provider !== 'none' && (
            <>
              <button
                type="button"
                disabled={testingConn}
                onClick={() => void handleTestConnection()}
                className="min-h-[44px] px-4 rounded-xl border border-border bg-elevated hover:border-brand/50 text-ink text-xs font-bold inline-flex items-center gap-1.5 transition-colors disabled:opacity-45"
              >
                <Wifi className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{testingConn ? '接続確認中...' : '接続テスト'}</span>
              </button>

              <button
                type="button"
                disabled={isManualSyncing}
                onClick={() => void handleSyncNow()}
                className="min-h-[44px] px-5 rounded-xl bg-brand hover:bg-brand-hover disabled:opacity-45 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition-colors"
              >
                <RefreshCw
                  className={`h-4 w-4 shrink-0 ${isManualSyncing ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>{isManualSyncing ? '同期中...' : '今すぐ同期'}</span>
              </button>
            </>
          )}
        </div>

        {/* Connection Test Feedback or Last Sync Error */}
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

        {syncStatus.lastError && (
          <div className="rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-xs text-danger flex items-start gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="min-w-0">
              <div className="font-bold">直近の同期エラー</div>
              <div className="break-words mt-0.5">{syncStatus.lastError}</div>
            </div>
          </div>
        )}
      </section>

      {/* ====================================================================
          SECTION 2: PC -> Mobile Encrypted Transfer (syncCrypto + Offline SVG QR)
         ==================================================================== */}
      <section className="card-editorial rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex items-start justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <QrCode className="h-5 w-5 text-brand shrink-0" aria-hidden="true" />
            <div>
              <h2 className="text-sm sm:text-base font-bold text-ink">
                PC → スマホ 同期設定引き継ぎ（AES-256-GCM ＆ 完全オフラインQR）
              </h2>
              <p className="text-xs text-ink-muted">
                長い GitHub PAT を手打ちせず、パスフレーズ暗号化した SSYNC1 コード／QRで安全移行
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              setTransferTab('send');
              setTransferError(null);
            }}
            className={`min-h-[44px] px-3 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 ${
              transferTab === 'send'
                ? 'bg-brand text-white border-brand'
                : 'bg-elevated border-border text-ink-muted hover:text-ink'
            }`}
          >
            <QrCode className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>コード・QRを生成（PC側）</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTransferTab('receive');
              setTransferError(null);
            }}
            className={`min-h-[44px] px-3 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 ${
              transferTab === 'receive'
                ? 'bg-brand text-white border-brand'
                : 'bg-elevated border-border text-ink-muted hover:text-ink'
            }`}
          >
            <Smartphone className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>コードから復元（スマホ側）</span>
          </button>
        </div>

        {transferTab === 'send' ? (
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="password"
                value={sendPassphrase}
                onChange={(e) => setSendPassphrase(e.target.value)}
                placeholder="暗号化パスフレーズ（4文字以上・任意）"
                aria-label="暗号化パスフレーズ"
                className="flex-1 min-h-[44px] px-3 rounded-xl border border-border bg-elevated text-xs text-ink focus:outline-none focus:border-brand"
              />
              <button
                type="button"
                onClick={() => void handleGenerateTransferCode()}
                className="min-h-[44px] px-4 rounded-xl bg-brand hover:bg-brand-hover text-white text-xs font-bold shrink-0"
              >
                SSYNC1コード＆QRを生成
              </button>
            </div>

            {generatedCode && (
              <div className="rounded-2xl border border-border bg-elevated p-4 flex flex-col sm:flex-row items-center gap-4">
                <QrCodeSvg value={generatedCode} sizePx={200} />
                <div className="flex-1 min-w-0 w-full space-y-2.5">
                  <div className="text-xs font-bold text-ink">
                    暗号化引き継ぎコード（外部サーバー不使用）
                  </div>
                  <textarea
                    readOnly
                    value={generatedCode}
                    rows={4}
                    aria-label="生成されたSSYNC1引き継ぎコード"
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
              placeholder="SSYNC1. で始まる引き継ぎコードを貼り付け..."
              aria-label="受信したSSYNC1引き継ぎコード"
              className="w-full rounded-xl border border-border bg-elevated p-3 text-xs font-mono text-ink focus:outline-none focus:border-brand"
            />
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="password"
                value={receivePassphrase}
                onChange={(e) => setReceivePassphrase(e.target.value)}
                placeholder="PC側で設定したパスフレーズを入力"
                aria-label="復号パスフレーズ"
                className="flex-1 min-h-[44px] px-3 rounded-xl border border-border bg-elevated text-xs text-ink focus:outline-none focus:border-brand"
              />
              <button
                type="button"
                disabled={!receiveCode.trim() || !receivePassphrase.trim()}
                onClick={() => void handleRestoreTransferCode()}
                className="min-h-[44px] px-4 rounded-xl bg-brand hover:bg-brand-hover disabled:opacity-45 text-white text-xs font-bold shrink-0"
              >
                復号して同期設定を復元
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

      {/* ====================================================================
          SECTION 3: Local Persistence, 3-Gen Snapshots & SHA-256 Full Backup
         ==================================================================== */}
      <section className="card-editorial rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Database className="h-5 w-5 text-success shrink-0" aria-hidden="true" />
          <div>
            <h2 className="text-sm sm:text-base font-bold text-ink">
              Tier 1 ＆ Tier 3：ローカル保護・3世代スナップショット・完全バックアップ
            </h2>
            <p className="text-xs text-ink-muted">
              SHA-256 改ざん検知付きバックアップ（GitHub PAT等の秘密鍵は完全除外）
            </p>
          </div>
        </div>

        {/* Storage Persistence Status Card */}
        <div className="rounded-xl border border-border bg-elevated p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 text-xs">
              <HardDrive className="h-4 w-4 text-brand shrink-0" aria-hidden="true" />
              <span className="font-bold text-ink">IndexedDB 永続ストレージ保護</span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                  storageStatus?.persisted
                    ? 'bg-success-soft text-success'
                    : 'bg-warning-soft text-warning'
                }`}
              >
                {storageStatus?.persisted ? '永続化済み (Protected)' : '標準管理'}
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
                      ? 'ブラウザ永続ストレージ保護が有効になりました'
                      : '永続化を要求しました（PWAインストール後に自動許可されます）',
                    next.persisted ? 'success' : 'info',
                  );
                }}
                className="min-h-[44px] px-3.5 rounded-xl border border-border bg-surface text-xs font-bold text-brand hover:border-brand/50"
              >
                永続化を要求
              </button>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 text-[11px] text-ink-muted tabular-nums">
            <span>
              使用量: {formatBytes(storageStatus?.usageBytes ?? null)} / 上限目安:{' '}
              {formatBytes(storageStatus?.quotaBytes ?? null)}
            </span>
            {storageStatus?.usagePercent !== null &&
              storageStatus?.usagePercent !== undefined && (
                <span>{storageStatus.usagePercent}%</span>
              )}
          </div>
        </div>

        {/* SHA-256 Full Backup Export & Restore */}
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
                SHA-256検証付き · 秘密鍵非含有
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
                v3.0.0 / v2.0.0 どちらも無損失対応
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

        <div className="text-[11px] text-ink-muted flex items-center gap-1.5">
          <ShieldCheck className="h-3.5 w-3.5 text-success shrink-0" aria-hidden="true" />
          <span>
            最終エクスポート: {formatDateTime(settings.lastExportedAt)}
          </span>
        </div>

        {/* Local 3-Generation Snapshots */}
        <div className="space-y-2.5 pt-2 border-t border-border">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 text-xs font-bold text-ink">
              <History className="h-4 w-4 text-brand" aria-hidden="true" />
              <span>ローカル自動スナップショット（直近3世代）</span>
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
            <p className="text-xs text-ink-muted py-2">
              まだスナップショットがありません。演習完了時または「今すぐ保存」で自動生成されます。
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
                        {snap.summary.bookCount}冊 · {snap.summary.unitCount}単元 · 復習
                        {snap.summary.reviewCardCount}枚 · ログ{snap.summary.studyLogCount}件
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
      </section>

      {/* ====================================================================
          SECTION 4: App & Learning Preferences
         ==================================================================== */}
      <section className="card-editorial rounded-2xl p-4 sm:p-5 space-y-4">
        <h2 className="text-sm sm:text-base font-bold text-ink">
          外観・サウンド・学習エンジン設定
        </h2>

        {/* Theme */}
        <div className="space-y-1.5">
          <div className="text-xs font-bold text-ink-muted">外観テーマ</div>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'system', label: 'OS追従', icon: Monitor },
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
                  className={`min-h-[44px] px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                    active
                      ? 'bg-brand-soft border-brand text-brand'
                      : 'bg-elevated border-border text-ink-muted hover:text-ink'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Sound & Haptics */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="rounded-xl border border-border bg-elevated p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-ink flex items-center gap-1.5">
                {settings.soundEnabled ? (
                  <Volume2 className="h-4 w-4 text-brand" aria-hidden="true" />
                ) : (
                  <VolumeX className="h-4 w-4 text-ink-muted" aria-hidden="true" />
                )}
                <span>Web Audio 効果音</span>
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
                className={`min-h-[44px] min-w-[52px] px-3 rounded-xl text-xs font-bold ${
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

          <div className="rounded-xl border border-border bg-elevated p-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-bold text-ink flex items-center gap-1.5">
                <Vibrate className="h-4 w-4 text-brand shrink-0" aria-hidden="true" />
                <span>ハプティクス（振動）</span>
              </div>
              <p className="text-[11px] text-ink-muted mt-0.5">
                正誤判定やボタン操作時の軽い振動フィードバック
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
              className={`min-h-[44px] min-w-[52px] px-3.5 rounded-xl text-xs font-bold shrink-0 ${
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
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-ink-muted">講義音声読み上げ（TTS）既定速度</span>
            <label className="inline-flex items-center gap-1.5 text-xs text-ink-muted cursor-pointer">
              <input
                type="checkbox"
                checked={settings.ttsAutoAdvance}
                onChange={(e) =>
                  void updateAppSettings({ ttsAutoAdvance: e.target.checked })
                }
                className="h-4 w-4 accent-brand"
              />
              <span>自動次カード</span>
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
                  {rate}x
                </button>
              );
            })}
          </div>
        </div>

        {/* Daily Goal & FSRS Target Retention */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <div className="rounded-xl border border-border bg-elevated p-3 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-ink">デイリー目標問題数</span>
              <span className="font-extrabold text-brand tabular-nums">
                {settings.dailyGoal} 問/日
              </span>
            </div>
            <input
              type="range"
              aria-label="デイリー目標問題数"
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
              <span>既定 10問</span>
              <span>30問</span>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-elevated p-3 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-ink">FSRS 目標記憶率</span>
              <span className="font-extrabold text-brand tabular-nums">
                {Math.round(settings.targetRetention * 100)}%
              </span>
            </div>
            <input
              type="range"
              aria-label="FSRS目標記憶率"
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
              <span>既定 90%</span>
              <span>95%（厳格）</span>
            </div>
          </div>
        </div>
      </section>

      {/* ====================================================================
          SECTION 5: Registered Book Management (Edit & Tombstone Soft-Delete)
         ==================================================================== */}
      <section className="card-editorial rounded-2xl p-4 sm:p-5 space-y-3.5">
        <div className="flex items-center gap-2">
          <BookOpen className="h-5 w-5 text-brand shrink-0" aria-hidden="true" />
          <div>
            <h2 className="text-sm sm:text-base font-bold text-ink">
              登録書籍の管理（{books.length}冊）
            </h2>
            <p className="text-xs text-ink-muted">
              タイトル・テーマカラーの編集および論理削除（Tombstone 同期対応）
            </p>
          </div>
        </div>

        {books.length === 0 ? (
          <p className="text-xs text-ink-muted py-2">登録されている書籍はありません。</p>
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
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <label className="space-y-1">
                        <span className="text-[11px] font-bold text-ink">書籍タイトル</span>
                        <input
                          type="text"
                          value={editBookTitle}
                          onChange={(e) => setEditBookTitle(e.target.value)}
                          className="w-full min-h-[42px] px-3 rounded-lg border border-border bg-surface text-xs text-ink"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] font-bold text-ink">略称</span>
                        <input
                          type="text"
                          value={editBookShortTitle}
                          onChange={(e) => setEditBookShortTitle(e.target.value)}
                          className="w-full min-h-[42px] px-3 rounded-lg border border-border bg-surface text-xs text-ink"
                        />
                      </label>
                    </div>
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
                  className="rounded-xl border border-border bg-elevated px-3.5 py-3 flex items-center justify-between gap-2 flex-wrap"
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <span
                      className="h-4 w-4 rounded-md shrink-0"
                      style={{ backgroundColor: book.themeColor }}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-bold text-ink truncate">
                        {book.title}
                      </div>
                      <div className="text-[11px] text-ink-muted tabular-nums">
                        {book.shortTitle} · {unitCount}単元 ·{' '}
                        <span className="font-mono">{book.bookId}</span>
                      </div>
                    </div>
                  </div>

                  {!isConfirmingDelete ? (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => startEditBook(book)}
                        className="min-h-[44px] px-3.5 rounded-xl border border-border bg-surface hover:border-brand/50 text-xs font-semibold text-ink inline-flex items-center gap-1"
                      >
                        <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>編集</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          playTapSound();
                          setConfirmDeleteBookId(book.bookId);
                        }}
                        className="min-h-[44px] px-3.5 rounded-xl border border-border bg-surface hover:border-danger/50 hover:text-danger text-xs font-semibold text-ink-muted inline-flex items-center gap-1"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>削除</span>
                      </button>
                    </div>
                  ) : (
                    <div className="w-full sm:w-auto rounded-xl border border-danger/35 bg-danger-soft p-2.5 flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-[11px] font-bold text-danger">
                        論理削除（Tombstone）しますか？同期先からも削除されます。
                      </span>
                      <div className="flex items-center gap-1.5">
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
                          className="min-h-[44px] px-3 rounded-xl bg-surface border border-border text-xs font-semibold text-ink-muted"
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

      {/* Backup File Restore Confirmation Modal */}
      <ImportConfirmModal
        open={backupRestoreModal.open}
        rawInput={backupRestoreModal.rawInput}
        sourceLabel={backupRestoreModal.sourceLabel}
        onClose={() => setBackupRestoreModal({ open: false })}
      />
    </div>
  );
}
