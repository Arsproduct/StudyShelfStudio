// Import & Quality Gate Confirmation Modal
// - Auto-detects v3.0.0 unit / v2.0.0 unit / v3.0.0 backup (SHA-256) / v2.0.0 lossless backup
// - Runs jsonCleaner + questionLinter (0..100 score + violations)
// - 1-Tap Auto-Fix (runOneTapAutoFix)
// - Pinpoint Repair Prompt Copy (generateRepairPrompt) + Patch JSON Auto-Replace & Re-Lint (applyQuestionPatch)
// - Duplicate Unit / Book Guard (Overwrite vs Add as New Unit with safe ID remapping)

import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clipboard,
  Copy,
  Database,
  FileCheck2,
  Info,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import { db } from '../../storage/db';
import { upsertUnit } from '../../storage/repository';
import { importBackupJson, verifyBackupV3 } from '../../storage/backup';
import { scheduleAutoSync } from '../../storage/syncEngine';
import {
  UnitV3Schema,
  computeSourceMetrics,
  type UnitV3,
} from '../../domain/schema';
import { migrateBackupV2ToV3 } from '../../domain/v2Migration';
import {
  evaluateQualityAudit,
  lintUnit,
  type LintReport,
  type QualityAuditStatus,
} from '../../domain/questionLinter';
import {
  cleanAndParseJson,
  extractUnitFromText,
} from '../../workflow/jsonCleaner';
import {
  applyQuestionPatch,
  generateRepairPrompt,
  runOneTapAutoFix,
} from '../../workflow/repairPrompt';
import type { MergeConflict } from '../../workflow/unitMerger';
import { useAppStore } from '../../store/useAppStore';
import { playCorrectSound, playTapSound } from '../../platform/sound';
import { hapticSuccess, hapticTap } from '../../platform/haptics';

export interface ImportConfirmModalProps {
  open: boolean;
  rawInput?: string;
  preMergedUnit?: UnitV3;
  sourceLabel?: string;
  mergeConflicts?: MergeConflict[];
  onClose: () => void;
  onImported?: (info: { format: string; bookId?: string }) => void;
}

type DetectedPayload =
  | { kind: 'loading' }
  | { kind: 'error'; error: string; issues?: string[] }
  | {
      kind: 'unit';
      unit: UnitV3;
      sourceVersion: '2.0.0' | '3.0.0' | 'merged';
      cleanerFixes: string[];
    }
  | {
      kind: 'backup_v3';
      rawObj: unknown;
      bookCount: number;
      unitCount: number;
      reviewCardCount: number;
      studyLogCount: number;
      exportedAt: string;
      checksumShort: string;
    }
  | {
      kind: 'backup_v2';
      rawObj: unknown;
      bookCount: number;
      unitCount: number;
      reviewCardCount: number;
      completedLectureCount: number;
      exportedAt?: string;
    };

function cloneUnitWithNewIds(unit: UnitV3): UnitV3 {
  const suffix = `copy-${Date.now().toString(36).slice(-5)}`;
  const cloned = structuredClone(unit);
  cloned.unit.unit_id = `${cloned.unit.unit_id}-${suffix}`;
  cloned.unit.title = `${cloned.unit.title}（複製）`;
  cloned.lecture_cards = cloned.lecture_cards.map((c) => ({
    ...c,
    card_id: `${c.card_id}-${suffix}`,
  }));
  cloned.questions = cloned.questions.map((q) => ({
    ...q,
    question_id: `${q.question_id}-${suffix}`,
  }));
  cloned.source_metrics = computeSourceMetrics(
    cloned.lecture_cards,
    cloned.questions,
    cloned.source_metrics,
  );
  return UnitV3Schema.parse(cloned);
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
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

export function ImportConfirmModal({
  open,
  rawInput,
  preMergedUnit,
  sourceLabel,
  mergeConflicts,
  onClose,
  onImported,
}: ImportConfirmModalProps) {
  const pushToast = useAppStore((s) => s.pushToast);

  const [detected, setDetected] = useState<DetectedPayload>({ kind: 'loading' });
  const [workingUnit, setWorkingUnit] = useState<UnitV3 | null>(null);
  const [autoFixNotes, setAutoFixNotes] = useState<string[]>([]);
  const [duplicateStrategy, setDuplicateStrategy] = useState<'overwrite' | 'add_new'>(
    'overwrite',
  );
  const [backupImportMode, setBackupImportMode] = useState<'replace' | 'merge'>('replace');

  // Pinpoint Repair & Patch State
  const [showPromptPreview, setShowPromptPreview] = useState(false);
  const [patchText, setPatchText] = useState('');
  const [patchStatus, setPatchStatus] = useState<{
    tone: 'success' | 'danger';
    message: string;
    details?: string[];
  } | null>(null);
  const [showIssuesList, setShowIssuesList] = useState(true);
  const [showAuditDetails, setShowAuditDetails] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Parse input whenever modal opens or inputs change
  useEffect(() => {
    if (!open) return;

    setAutoFixNotes([]);
    setPatchText('');
    setPatchStatus(null);
    setShowPromptPreview(false);
    setDuplicateStrategy('overwrite');
    setBackupImportMode('replace');
    setIsSubmitting(false);

    if (preMergedUnit) {
      const cloned = structuredClone(preMergedUnit);
      setWorkingUnit(cloned);
      setDetected({
        kind: 'unit',
        unit: cloned,
        sourceVersion: 'merged',
        cleanerFixes: [],
      });
      return;
    }

    if (!rawInput || !rawInput.trim()) {
      setWorkingUnit(null);
      setDetected({
        kind: 'error',
        error: '入力データが空です。教材ファイルまたはJSONを指定してください。',
      });
      return;
    }

    let cancelled = false;
    setDetected({ kind: 'loading' });
    setWorkingUnit(null);

    void (async () => {
      const cleaned = cleanAndParseJson(rawInput, { target: 'auto' });
      if (!cleaned.ok) {
        if (!cancelled) {
          setDetected({ kind: 'error', error: cleaned.error });
        }
        return;
      }

      const data = cleaned.data;
      if (data && typeof data === 'object' && !Array.isArray(data)) {
        const obj = data as Record<string, unknown>;

        // 1) StudyShelf v3.0.0 Full Backup
        if (obj['backup_version'] === '3.0.0') {
          const verified = await verifyBackupV3(data);
          if (cancelled) return;
          if (!verified.valid || !verified.backup) {
            setDetected({
              kind: 'error',
              error: verified.error ?? 'v3.0.0 バックアップの検証に失敗しました。',
            });
            return;
          }
          const payload = verified.backup.payload;
          setDetected({
            kind: 'backup_v3',
            rawObj: data,
            bookCount: payload.books.filter((b) => b.deletedAt === null).length,
            unitCount: payload.units.filter((u) => u.deletedAt === null).length,
            reviewCardCount: payload.reviewCards.length,
            studyLogCount: payload.studyLogs.length,
            exportedAt: verified.backup.exported_at,
            checksumShort: verified.backup.checksum_sha256.slice(0, 12),
          });
          return;
        }

        // 2) StudyShelf v2.0.0 Full Backup
        if (obj['backup_version'] === '2.0.0') {
          try {
            const preview = migrateBackupV2ToV3(data);
            if (cancelled) return;
            setDetected({
              kind: 'backup_v2',
              rawObj: data,
              bookCount: preview.books.length,
              unitCount: preview.units.length,
              reviewCardCount: preview.reviewCards.length,
              completedLectureCount: preview.completedLectures.length,
              exportedAt:
                typeof obj['exported_at'] === 'string' ? obj['exported_at'] : undefined,
            });
            return;
          } catch (err) {
            if (!cancelled) {
              setDetected({
                kind: 'error',
                error:
                  err instanceof Error
                    ? `v2.0.0 バックアップの解析に失敗しました: ${err.message}`
                    : 'v2.0.0 バックアップの解析に失敗しました。',
              });
            }
            return;
          }
        }
      }

      // 3) Single Unit JSON (v3.0.0 or v2.0.0)
      const extracted = extractUnitFromText(rawInput);
      if (cancelled) return;
      if (!extracted.ok) {
        setDetected({
          kind: 'error',
          error: extracted.error,
          issues: extracted.issues,
        });
        return;
      }

      setWorkingUnit(extracted.unit);
      setDetected({
        kind: 'unit',
        unit: extracted.unit,
        sourceVersion: extracted.sourceVersion,
        cleanerFixes: extracted.appliedFixes,
      });
    })();

    return () => {
      cancelled = true;
    };
  }, [open, rawInput, preMergedUnit]);

  // Duplicate book / unit detection via live Dexie query
  const existingMatch = useLiveQuery(async () => {
    if (!workingUnit) return null;
    const [existingBook, existingUnit] = await Promise.all([
      db.books.get(workingUnit.book.book_id),
      db.units.get(workingUnit.unit.unit_id),
    ]);
    return {
      book: existingBook && existingBook.deletedAt === null ? existingBook : null,
      unit: existingUnit && existingUnit.deletedAt === null ? existingUnit : null,
    };
  }, [workingUnit?.book.book_id, workingUnit?.unit.unit_id]);

  // Live lint & repair prompt computation on workingUnit
  const lintReport: LintReport | null = useMemo(() => {
    if (!workingUnit) return null;
    return lintUnit(workingUnit);
  }, [workingUnit]);

  const auditStatus: QualityAuditStatus | null = useMemo(() => {
    if (!workingUnit) return null;
    return evaluateQualityAudit(workingUnit);
  }, [workingUnit]);

  const repairInfo = useMemo(() => {
    if (!workingUnit || !lintReport) return null;
    return generateRepairPrompt(workingUnit, lintReport);
  }, [workingUnit, lintReport]);

  if (!open) return null;

  const handleOneTapAutoFix = () => {
    if (!workingUnit) return;
    playTapSound();
    hapticTap();
    const res = runOneTapAutoFix(workingUnit);
    setWorkingUnit(res.fixedUnit);
    setAutoFixNotes(
      res.appliedFixes.map((a) =>
        a.description
          .replace(/source_metrics/g, '集計情報')
          .replace(/difficulty_band/g, '難易度帯')
          .replace(/unit\.page_range/g, 'ページ範囲')
          .replace(/source_page/g, '出典ページ'),
      ),
    );
    if (res.appliedFixes.length > 0) {
      pushToast(
        `${res.appliedFixes.length}件を自動修復しました（品質スコア ${res.beforeReport.score} → ${res.afterReport.score}点）`,
        'success',
      );
    } else {
      pushToast('自動修復可能な違反はありませんでした', 'info');
    }
  };

  const handleCopyRepairPrompt = async () => {
    if (!repairInfo?.prompt) return;
    playTapSound();
    hapticTap();
    const ok = await copyTextToClipboard(repairInfo.prompt);
    if (ok) {
      pushToast(
        `NG問題 ${repairInfo.targetQuestionIds.length}問のピンポイント修正プロンプトをコピーしました`,
        'success',
      );
    } else {
      setShowPromptPreview(true);
      pushToast('クリップボードへコピーできなかったため、下のテキスト欄から手動コピーしてください', 'warning');
    }
  };

  const handlePastePatchFromClipboard = async () => {
    playTapSound();
    try {
      const txt = await navigator.clipboard.readText();
      if (!txt.trim()) {
        pushToast('クリップボードが空です', 'warning');
        return;
      }
      setPatchText(txt);
      pushToast('クリップボードから修正パッチを貼り付けました', 'info');
    } catch {
      pushToast('クリップボード読み取り権限がないため、テキスト欄へ直接貼り付けてください', 'warning');
    }
  };

  const handleApplyPatch = () => {
    if (!workingUnit || !patchText.trim()) return;
    playTapSound();
    hapticTap();

    const result = applyQuestionPatch(workingUnit, patchText);
    if (!result.ok) {
      setPatchStatus({
        tone: 'danger',
        message: result.error,
        details: result.validationErrors ?? result.unknownQuestionIds,
      });
      return;
    }

    setWorkingUnit(result.unit);
    setPatchText('');
    setPatchStatus({
      tone: 'success',
      message: `${result.replacedQuestionIds.length}問（${result.replacedQuestionIds.join(', ')}）を自動差し替えし、再検品しました（現在 ${result.lintReport.score}点）。`,
    });
    playCorrectSound();
    hapticSuccess();
    pushToast(
      `パッチ適用完了（品質スコア ${result.lintReport.score}点）`,
      'success',
    );
  };

  const handleConfirmImport = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    playTapSound();

    try {
      if (detected.kind === 'unit' && workingUnit) {
        const unitToSave =
          existingMatch?.unit && duplicateStrategy === 'add_new'
            ? cloneUnitWithNewIds(workingUnit)
            : workingUnit;

        await upsertUnit(unitToSave);
        scheduleAutoSync();
        playCorrectSound();
        hapticSuccess();
        pushToast(
          `「${unitToSave.unit.title}」（${unitToSave.questions.length}問）を取り込みました`,
          'success',
        );
        onImported?.({ format: detected.sourceVersion, bookId: unitToSave.book.book_id });
        onClose();
        return;
      }

      if (detected.kind === 'backup_v3' || detected.kind === 'backup_v2') {
        const res = await importBackupJson(detected.rawObj, {
          mode: backupImportMode,
          createPreImportSnapshot: true,
        });
        scheduleAutoSync();
        playCorrectSound();
        hapticSuccess();
        pushToast(
          `${res.format === 'backup_v2' ? 'v2.0.0資産を無損失移行' : 'バックアップ復元'}完了（${res.bookCount}冊・${res.unitCount}単元）`,
          'success',
        );
        onImported?.({ format: res.format });
        onClose();
      }
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : '取り込みに失敗しました',
        'danger',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const scoreTone =
    !lintReport
      ? 'text-ink'
      : lintReport.score >= 90
        ? 'text-success'
        : lintReport.score >= 70
          ? 'text-warning'
          : 'text-danger';

  const scoreBg =
    !lintReport
      ? 'bg-elevated border-border'
      : lintReport.score >= 90
        ? 'bg-success-soft border-success/30'
        : lintReport.score >= 70
          ? 'bg-warning-soft border-warning/30'
          : 'bg-danger-soft border-danger/30';

  return (
    <AnimatePresence>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-confirm-title"
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs sm:p-4"
      >
        <motion.div
          initial={{ opacity: 0, y: 24, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 20, scale: 0.98 }}
          transition={{ duration: 0.18 }}
          className="w-full sm:max-w-2xl max-h-[92dvh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-surface border border-border shadow-2xl overflow-hidden"
        >
          {/* Modal Header */}
          <div className="px-4 py-3.5 sm:px-5 border-b border-border flex items-center justify-between gap-3 shrink-0">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <FileCheck2 className="h-4 w-4 text-brand shrink-0" aria-hidden="true" />
                <h2
                  id="import-confirm-title"
                  className="text-base font-bold text-ink truncate"
                >
                  取り込み確認・品質チェック
                </h2>
              </div>
              {sourceLabel && (
                <p className="text-[11px] text-ink-muted truncate mt-0.5">
                  ソース: {sourceLabel}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="モーダルを閉じる"
              className="min-w-[44px] min-h-[44px] -mr-1 rounded-xl flex items-center justify-center text-ink-muted hover:text-ink hover:bg-elevated transition-colors"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>

          {/* Modal Scrollable Body */}
          <div className="flex-1 overflow-y-auto scroll-thin p-4 sm:p-5 space-y-4">
            {detected.kind === 'loading' && (
              <div className="py-12 flex flex-col items-center justify-center gap-3 text-ink-muted">
                <RefreshCw className="h-6 w-6 animate-spin text-brand" aria-hidden="true" />
                <span className="text-sm font-semibold">JSONを解析・品質検品しています...</span>
              </div>
            )}

            {detected.kind === 'error' && (
              <div className="rounded-2xl border border-danger/35 bg-danger-soft p-4 space-y-2.5">
                <div className="flex items-start gap-2.5 text-danger">
                  <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="min-w-0 space-y-1">
                    <div className="text-sm font-bold">JSONの読み込み・検証に失敗しました</div>
                    <p className="text-xs leading-relaxed break-words">{detected.error}</p>
                  </div>
                </div>
                {detected.issues && detected.issues.length > 0 && (
                  <ul className="text-xs text-danger/90 bg-surface/70 rounded-xl p-3 space-y-1 list-disc list-inside font-mono">
                    {detected.issues.map((iss, i) => (
                      <li key={i} className="break-all">
                        {iss}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {/* Full Backup Import Preview (v3.0.0 or v2.0.0) */}
            {(detected.kind === 'backup_v3' || detected.kind === 'backup_v2') && (
              <div className="space-y-4">
                <div className="rounded-2xl border border-brand/30 bg-brand-soft/60 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <Database className="h-5 w-5 text-brand shrink-0" aria-hidden="true" />
                      <span className="text-sm font-bold text-ink">
                        {detected.kind === 'backup_v3'
                          ? 'StudyShelf v3.0.0 完全バックアップ'
                          : 'StudyShelf v2.0.0 バックアップ（無損失移行）'}
                      </span>
                    </div>
                    {detected.kind === 'backup_v3' && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-success-soft text-success border border-success/30">
                        <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        データ整合性チェック済み
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                    <div className="rounded-xl bg-surface border border-border py-2 px-2">
                      <div className="text-[10px] text-ink-muted">教材</div>
                      <div className="text-base font-extrabold text-ink tabular-nums">
                        {detected.bookCount}件
                      </div>
                    </div>
                    <div className="rounded-xl bg-surface border border-border py-2 px-2">
                      <div className="text-[10px] text-ink-muted">単元</div>
                      <div className="text-base font-extrabold text-ink tabular-nums">
                        {detected.unitCount}単元
                      </div>
                    </div>
                    <div className="rounded-xl bg-surface border border-border py-2 px-2">
                      <div className="text-[10px] text-ink-muted">復習カード</div>
                      <div className="text-base font-extrabold text-ink tabular-nums">
                        {detected.reviewCardCount}枚
                      </div>
                    </div>
                    <div className="rounded-xl bg-surface border border-border py-2 px-2">
                      <div className="text-[10px] text-ink-muted">
                        {detected.kind === 'backup_v3' ? '学習ログ' : '完了講義'}
                      </div>
                      <div className="text-base font-extrabold text-ink tabular-nums">
                        {detected.kind === 'backup_v3'
                          ? `${detected.studyLogCount}件`
                          : `${detected.completedLectureCount}単元`}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Replace vs Merge Selector */}
                <div className="rounded-2xl border border-border bg-elevated p-4 space-y-2.5">
                  <div className="text-xs font-bold text-ink">復元方式を選択してください</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setBackupImportMode('replace')}
                      className={`min-h-[48px] p-3 rounded-xl border text-left transition-colors ${
                        backupImportMode === 'replace'
                          ? 'bg-brand-soft border-brand text-brand'
                          : 'bg-surface border-border text-ink-muted hover:text-ink'
                      }`}
                    >
                      <div className="text-xs font-bold">完全復元（既存データ置換え）</div>
                      <div className="text-[11px] opacity-85 mt-0.5">
                        現在の状態を自動保存してから置換します
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setBackupImportMode('merge')}
                      className={`min-h-[48px] p-3 rounded-xl border text-left transition-colors ${
                        backupImportMode === 'merge'
                          ? 'bg-brand-soft border-brand text-brand'
                          : 'bg-surface border-border text-ink-muted hover:text-ink'
                      }`}
                    >
                      <div className="text-xs font-bold">既存データへ追加・統合</div>
                      <div className="text-[11px] opacity-85 mt-0.5">
                        現在の教材を残したままバックアップ内容を追加
                      </div>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Unit Quality Gate View */}
            {detected.kind === 'unit' && workingUnit && lintReport && (
              <>
                {/* Book & Unit Summary Card */}
                <div className="rounded-2xl border border-border bg-elevated p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2 flex-wrap">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: workingUnit.book.theme_color }}
                          aria-hidden="true"
                        />
                        <span className="text-xs font-bold text-ink">
                          {workingUnit.book.title}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-brand-soft text-brand">
                          {detected.sourceVersion === '2.0.0'
                            ? 'v2.0.0 → v3.0.0 自動移行済'
                            : detected.sourceVersion === 'merged'
                              ? '分割結合 v3.0.0'
                              : 'v3.0.0'}
                        </span>
                      </div>
                      <h3 className="text-base font-bold text-ink mt-1">
                        {workingUnit.unit.title}
                      </h3>
                    </div>
                    <div className="flex items-center gap-2 text-xs font-bold tabular-nums shrink-0">
                      <span className="px-2.5 py-1 rounded-lg bg-surface border border-border text-ink">
                        講義 {workingUnit.lecture_cards.length}枚
                      </span>
                      <span className="px-2.5 py-1 rounded-lg bg-surface border border-border text-ink">
                        問題 {workingUnit.questions.length}問
                      </span>
                    </div>
                  </div>

                  {detected.cleanerFixes.length > 0 && (
                    <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-success">
                      <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="font-semibold">データの自動整形:</span>
                      {detected.cleanerFixes.map((fix) => (
                        <span
                          key={fix}
                          className="px-1.5 py-0.5 rounded-md bg-success-soft border border-success/25 font-medium"
                        >
                          {fix}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Merge Conflicts Info (if coming from split merger) */}
                {mergeConflicts && mergeConflicts.length > 0 && (
                  <div className="rounded-xl border border-warning/35 bg-warning-soft/80 p-3 text-xs text-warning space-y-1">
                    <div className="font-bold flex items-center gap-1.5">
                      <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>分割結合時の自動調整（{mergeConflicts.length}件）</span>
                    </div>
                    <ul className="list-disc list-inside space-y-0.5">
                      {mergeConflicts.map((c, idx) => (
                        <li key={idx}>{c.message}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Duplicate Unit / Book Guard */}
                {existingMatch?.unit ? (
                  <div className="rounded-2xl border border-warning/40 bg-warning-soft/80 p-4 space-y-3">
                    <div className="flex items-start gap-2 text-warning">
                      <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-bold">
                          同じ単元がすでに登録されています
                        </div>
                        <p className="text-xs opacity-90 mt-0.5">
                          既存単元「{existingMatch.unit.data.unit.title}」（
                          {existingMatch.unit.data.questions.length}問）を上書きするか、別単元として追加するか選んでください。
                        </p>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setDuplicateStrategy('overwrite')}
                        className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-bold text-left transition-colors ${
                          duplicateStrategy === 'overwrite'
                            ? 'bg-surface border-warning text-ink shadow-xs'
                            : 'bg-surface/50 border-warning/30 text-ink-muted'
                        }`}
                      >
                        既存単元を上書き更新（推奨）
                      </button>
                      <button
                        type="button"
                        onClick={() => setDuplicateStrategy('add_new')}
                        className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-bold text-left transition-colors ${
                          duplicateStrategy === 'add_new'
                            ? 'bg-surface border-warning text-ink shadow-xs'
                            : 'bg-surface/50 border-warning/30 text-ink-muted'
                        }`}
                      >
                        別単元として新規追加（ID自動採番）
                      </button>
                    </div>
                  </div>
                ) : existingMatch?.book ? (
                  <div className="rounded-xl border border-brand/25 bg-brand-soft/60 px-3.5 py-2.5 flex items-center gap-2 text-xs text-brand">
                    <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="prose-justify">
                      既存の教材「<strong>{existingMatch.book.title}</strong>」へ新しい単元として追加されます。
                    </span>
                  </div>
                ) : null}

                {/* Stage 3 Independent Quality Audit Verification Card */}
                {auditStatus && (
                  auditStatus.present && auditStatus.passedAll5 && auditStatus.isIndependentBlind ? (
                    <div className="rounded-2xl border border-success/35 bg-success-soft/75 p-3.5 space-y-2">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2 text-success">
                          <ShieldCheck className="h-5 w-5 shrink-0" aria-hidden="true" />
                          <div className="min-w-0">
                            <div className="text-xs sm:text-sm font-bold">
                              独立査読・品質チェック済み（5 / 5 合格）
                            </div>
                            {auditStatus.audit?.audited_at && (
                              <div className="text-[11px] opacity-90 tabular-nums">
                                実施日時: {auditStatus.audit.audited_at}
                                {typeof auditStatus.audit.blind_solve_accuracy === 'number'
                                  ? ` · ブラインド正答率 ${auditStatus.audit.blind_solve_accuracy}%`
                                  : ''}
                              </div>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setShowAuditDetails((v) => !v)}
                          className="min-h-[44px] px-3 rounded-xl bg-surface/80 border border-success/30 text-success text-xs font-bold inline-flex items-center gap-1"
                        >
                          <span>{showAuditDetails ? '詳細を閉じる' : '5項目を見る'}</span>
                          {showAuditDetails ? (
                            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                      {auditStatus.audit?.summary && (
                        <p className="text-xs text-ink leading-relaxed bg-surface/75 rounded-xl px-3 py-2 border border-success/20">
                          {auditStatus.audit.summary}
                        </p>
                      )}
                      {showAuditDetails && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                          {auditStatus.items.map((chk) => (
                            <div
                              key={chk.key}
                              className="rounded-lg bg-surface/90 border border-success/20 px-2.5 py-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-ink"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5 text-success shrink-0" aria-hidden="true" />
                              <span className="truncate">{chk.label}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : auditStatus.present ? (
                    <div className="rounded-2xl border border-warning/40 bg-warning-soft/80 p-3.5 flex items-start gap-2.5 text-xs text-warning">
                      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                      <div className="min-w-0 space-y-0.5">
                        <div className="font-bold">
                          独立査読が未完了です（合格 {auditStatus.passedCount}/5）
                        </div>
                        <p className="leading-relaxed opacity-90">
                          {!auditStatus.isIndependentBlind
                            ? '独立査読が未実施のデータです。'
                            : `未合格項目: ${auditStatus.failedLabels.join(' / ')}`}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-border bg-elevated px-3.5 py-2.5 flex items-center gap-2 text-xs text-ink-muted">
                      <Info className="h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
                      <span>
                        自動品質チェック済み（独立査読メモ未付与のデータです。そのまま取り込み可能です）
                      </span>
                    </div>
                  )
                )}

                {/* Quality Score & Linter Panel */}
                <div className={`rounded-2xl border p-4 space-y-3 ${scoreBg}`}>
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div className="flex items-center gap-3">
                      <div className="h-14 w-14 rounded-2xl bg-surface border border-border flex flex-col items-center justify-center shrink-0">
                        <span className={`text-xl font-black tabular-nums leading-none ${scoreTone}`}>
                          {lintReport.score}
                        </span>
                        <span className="text-[10px] font-bold text-ink-muted mt-0.5">/100</span>
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-ink flex items-center gap-1.5">
                          <span>自動品質チェック結果</span>
                          {lintReport.issues.length === 0 && (
                            <CheckCircle2 className="h-4 w-4 text-success" aria-hidden="true" />
                          )}
                        </div>
                        <div className="flex items-center gap-2 text-xs text-ink-muted mt-1 flex-wrap tabular-nums">
                          <span>重大: {lintReport.errorCount}件</span>
                          <span>注意: {lintReport.warningCount}件</span>
                          <span>提案: {lintReport.infoCount}件</span>
                        </div>
                      </div>
                    </div>

                    {lintReport.autoFixableCount > 0 && (
                      <button
                        type="button"
                        onClick={handleOneTapAutoFix}
                        className="min-h-[44px] px-3.5 rounded-xl bg-brand hover:bg-brand-hover text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition-colors"
                      >
                        <Wrench className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span className="tabular-nums">
                          ワンタップ自動修復（{lintReport.autoFixableCount}件）
                        </span>
                      </button>
                    )}
                  </div>

                  {autoFixNotes.length > 0 && (
                    <div className="rounded-xl bg-surface/90 border border-success/30 px-3 py-2 text-[11px] text-success space-y-0.5">
                      <div className="font-bold">自動修復を実行しました:</div>
                      {autoFixNotes.slice(0, 5).map((note, idx) => (
                        <div key={idx} className="truncate">
                          ・{note}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Violations List */}
                  {lintReport.issues.length > 0 && (
                    <div className="space-y-2">
                      <button
                        type="button"
                        onClick={() => setShowIssuesList((v) => !v)}
                        className="w-full min-h-[44px] flex items-center justify-between text-xs font-bold text-ink"
                      >
                        <span>検出された指摘一覧（{lintReport.issues.length}件）</span>
                        {showIssuesList ? (
                          <ChevronUp className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="h-4 w-4" aria-hidden="true" />
                        )}
                      </button>

                      {showIssuesList && (
                        <div className="max-h-48 overflow-y-auto scroll-thin space-y-1.5 pr-1">
                          {lintReport.issues.map((iss, idx) => {
                            const sevIcon =
                              iss.severity === 'error' ? (
                                <AlertCircle className="h-3.5 w-3.5 text-danger shrink-0 mt-0.5" />
                              ) : iss.severity === 'warning' ? (
                                <AlertTriangle className="h-3.5 w-3.5 text-warning shrink-0 mt-0.5" />
                              ) : (
                                <Info className="h-3.5 w-3.5 text-brand shrink-0 mt-0.5" />
                              );
                            return (
                              <div
                                key={`${iss.ruleId}-${iss.questionId ?? iss.cardId ?? idx}-${idx}`}
                                className="rounded-xl bg-surface border border-border px-3 py-2 flex items-start gap-2 text-xs"
                              >
                                {sevIcon}
                                <div className="min-w-0 flex-1 space-y-0.5">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    {(iss.questionId || iss.cardId) && (
                                      <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-elevated text-ink">
                                        {iss.questionId ?? iss.cardId}
                                      </span>
                                    )}
                                    {iss.autoFixable && (
                                      <span className="text-[10px] font-bold text-brand bg-brand-soft px-1.5 py-0.5 rounded">
                                        自動修復可
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-ink leading-snug">
                                    {iss.message
                                      .replace(/source_metrics/g, '集計情報')
                                      .replace(/difficulty_band/g, '難易度帯')
                                      .replace(/concept_tag/g, 'テーマ')
                                      .replace(/prompt_html/g, '問題文')}
                                  </p>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Pinpoint Repair Prompt & Patch JSON Auto-Replace */}
                {repairInfo && repairInfo.needsManualRepair && (
                  <div className="rounded-2xl border border-border bg-elevated p-4 space-y-3">
                    <div className="space-y-1">
                      <div className="text-xs sm:text-sm font-bold text-ink flex items-center gap-1.5">
                        <Sparkles className="h-4 w-4 text-brand shrink-0" aria-hidden="true" />
                        <span>指摘問題の修正と差し替え</span>
                      </div>
                      <p className="text-xs text-ink-muted leading-relaxed text-pretty">
                        ①修正プロンプトをAIへ送る → ②返ってきた修正データを下に貼ると、該当問題だけを差し替えて再チェックします。
                      </p>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => void handleCopyRepairPrompt()}
                        className="min-h-[44px] px-3.5 rounded-xl bg-surface hover:bg-brand-soft border border-brand/40 text-brand text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                      >
                        <Copy className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>
                          NG {repairInfo.targetQuestionIds.length}問の修正プロンプトをコピー
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setShowPromptPreview((v) => !v)}
                        className="min-h-[44px] px-3 rounded-xl border border-border bg-surface text-xs font-semibold text-ink-muted hover:text-ink"
                      >
                        {showPromptPreview ? 'プロンプトを隠す' : 'プロンプト内容を表示'}
                      </button>
                    </div>

                    {showPromptPreview && (
                      <textarea
                        readOnly
                        value={repairInfo.prompt}
                        rows={6}
                        aria-label="生成されたピンポイント修正プロンプト"
                        className="w-full rounded-xl border border-border bg-surface p-3 text-[11px] font-mono text-ink leading-relaxed focus:outline-none"
                      />
                    )}

                    {/* Patch JSON Input & Apply */}
                    <div className="space-y-2 pt-2 border-t border-border">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <label
                          htmlFor="repair-patch-textarea"
                          className="text-xs font-bold text-ink"
                        >
                          修正データ（JSON）
                        </label>
                        <button
                          type="button"
                          onClick={() => void handlePastePatchFromClipboard()}
                          className="min-h-[44px] px-3 rounded-xl border border-border bg-surface hover:bg-brand-soft text-xs font-semibold text-ink-muted hover:text-brand inline-flex items-center gap-1.5"
                        >
                          <Clipboard className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>クリップボードから貼付</span>
                        </button>
                      </div>

                      <textarea
                        id="repair-patch-textarea"
                        value={patchText}
                        onChange={(e) => setPatchText(e.target.value)}
                        rows={4}
                        placeholder='AIの返答をそのまま貼り付け（```json [ { "question_id": "...", ... } ] ```）'
                        className="w-full rounded-xl border border-border bg-surface p-3 text-xs font-mono text-ink placeholder:text-ink-subtle focus:outline-none focus:border-brand"
                      />

                      <button
                        type="button"
                        disabled={!patchText.trim()}
                        onClick={handleApplyPatch}
                        className="min-h-[44px] px-4 rounded-xl bg-brand hover:bg-brand-hover disabled:opacity-45 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                      >
                        <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>修正パッチを自動差し替えして再検品</span>
                      </button>

                      {patchStatus && (
                        <div
                          className={`rounded-xl border p-3 text-xs space-y-1 ${
                            patchStatus.tone === 'success'
                              ? 'bg-success-soft border-success/30 text-success'
                              : 'bg-danger-soft border-danger/30 text-danger'
                          }`}
                        >
                          <div className="font-bold">{patchStatus.message}</div>
                          {patchStatus.details && patchStatus.details.length > 0 && (
                            <ul className="list-disc list-inside font-mono text-[11px] space-y-0.5">
                              {patchStatus.details.map((d, i) => (
                                <li key={i}>{d}</li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Modal Footer */}
          <div className="px-4 py-3 sm:px-5 border-t border-border bg-elevated/60 flex items-center justify-end gap-2.5 shrink-0 pb-safe">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 rounded-xl border border-border bg-surface hover:bg-elevated text-ink text-xs sm:text-sm font-semibold transition-colors"
            >
              キャンセル
            </button>
            <button
              type="button"
              disabled={
                isSubmitting ||
                detected.kind === 'loading' ||
                detected.kind === 'error'
              }
              onClick={() => void handleConfirmImport()}
              className="min-h-[44px] px-5 rounded-xl bg-brand hover:bg-brand-hover disabled:opacity-45 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shadow-xs transition-colors"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {isSubmitting
                  ? '保存中...'
                  : detected.kind === 'backup_v3' || detected.kind === 'backup_v2'
                    ? backupImportMode === 'replace'
                      ? 'バックアップを完全復元'
                      : 'バックアップを統合取込'
                    : existingMatch?.unit && duplicateStrategy === 'overwrite'
                      ? '既存単元を上書き保存'
                      : 'この内容で本棚へ取り込む'}
              </span>
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
