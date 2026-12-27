// Unified Single-Pipeline Material Import Screen ("教材を追加")
// Focused strictly on file import (single/batch + drag-and-drop) and clipboard/paste import.
// Material authoring & independent adversarial review run via the official Antigravity workflow (Guide Chapter 1).

import { useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clipboard,
  FileJson2,
  HelpCircle,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react';
import { evaluateQualityAudit, lintUnit } from '../../domain/questionLinter';
import { upsertUnit } from '../../storage/repository';
import { scheduleAutoSync } from '../../storage/syncEngine';
import { extractUnitFromText } from '../../workflow/jsonCleaner';
import { useAppStore } from '../../store/useAppStore';
import { ImportConfirmModal } from '../modals/ImportConfirmModal';
import { playCorrectSound, playTapSound } from '../../platform/sound';
import { hapticSuccess, hapticTap } from '../../platform/haptics';

interface QueuedFileItem {
  id: string;
  name: string;
  content: string;
  status: 'pending' | 'imported' | 'error';
  previewTitle?: string;
  lintScore?: number;
  auditVerified?: boolean;
  error?: string;
}

export function MaterialWorkflowScreen() {
  const goBack = useAppStore((s) => s.goBack);
  const openBook = useAppStore((s) => s.openBook);
  const openGuide = useAppStore((s) => s.openGuide);
  const pushToast = useAppStore((s) => s.pushToast);

  const [pasteInput, setPasteInput] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [queuedFiles, setQueuedFiles] = useState<QueuedFileItem[]>([]);
  const [batchImporting, setBatchImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [modalState, setModalState] = useState<{
    open: boolean;
    rawInput?: string;
    sourceLabel?: string;
    queuedFileId?: string;
  }>({ open: false });

  const openModalWithRawText = (text: string, label: string, queuedFileId?: string) => {
    if (!text.trim()) {
      pushToast('教材データ（JSON）を入力または選択してください', 'warning');
      return;
    }
    setModalState({
      open: true,
      rawInput: text,
      sourceLabel: label,
      queuedFileId,
    });
  };

  const handleReadClipboard = async () => {
    playTapSound();
    hapticTap();
    try {
      if (!navigator.clipboard?.readText) {
        pushToast(
          'このブラウザでは直接読み取りに未対応です。下の入力欄へ貼り付けてください',
          'warning',
        );
        return;
      }
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        pushToast('クリップボードが空です', 'warning');
        return;
      }
      setPasteInput(text);
      openModalWithRawText(text, 'クリップボード');
    } catch {
      pushToast(
        'クリップボードへのアクセスが許可されていないため、下の入力欄へ直接貼り付けてください',
        'warning',
      );
    }
  };

  const handleFilesSelected = async (files: FileList | File[]) => {
    const fileArr = Array.from(files);
    if (fileArr.length === 0) return;

    if (fileArr.length === 1) {
      const f = fileArr[0]!;
      const text = await f.text();
      setPasteInput(text);
      openModalWithRawText(text, f.name);
      return;
    }

    const loaded: QueuedFileItem[] = [];
    for (const f of fileArr) {
      const content = await f.text();
      const extracted = extractUnitFromText(content);
      if (extracted.ok) {
        const report = lintUnit(extracted.unit);
        const audit = evaluateQualityAudit(extracted.unit);
        loaded.push({
          id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: f.name,
          content,
          status: 'pending',
          previewTitle: `${extracted.unit.book.short_title} / ${extracted.unit.unit.title}`,
          lintScore: report.score,
          auditVerified: audit.passedAll5 && audit.isIndependentBlind,
        });
      } else {
        loaded.push({
          id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: f.name,
          content,
          status: 'error',
          error: extracted.error,
        });
      }
    }
    setQueuedFiles((prev) => [...prev, ...loaded]);
    pushToast(`${loaded.length}件のファイルを読み込みリストに追加しました`, 'info');
  };

  const handleBatchImportReady = async () => {
    const targets = queuedFiles.filter((f) => f.status === 'pending');
    if (targets.length === 0 || batchImporting) return;
    setBatchImporting(true);
    playTapSound();
    let successCount = 0;

    try {
      const nextList = [...queuedFiles];
      for (const item of targets) {
        const extracted = extractUnitFromText(item.content);
        const idx = nextList.findIndex((f) => f.id === item.id);
        if (!extracted.ok) {
          if (idx >= 0) nextList[idx] = { ...item, status: 'error', error: extracted.error };
          continue;
        }
        await upsertUnit(extracted.unit);
        successCount += 1;
        if (idx >= 0) nextList[idx] = { ...item, status: 'imported' };
      }
      setQueuedFiles(nextList);
      if (successCount > 0) {
        scheduleAutoSync();
        playCorrectSound();
        hapticSuccess();
        pushToast(`${successCount}単元を本棚へ一括取り込みしました`, 'success');
      }
    } finally {
      setBatchImporting(false);
    }
  };

  return (
    <div className="px-4 pt-4 pb-nav-safe sm:px-6 sm:pt-6 max-w-4xl mx-auto space-y-5">
      {/* Header */}
      <header className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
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
              教材を追加
            </h1>
            <p className="text-[11px] text-ink-muted truncate">
              ファイル・貼り付けから本棚へ取り込み
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            playTapSound();
            openGuide('materials');
          }}
          aria-label="使い方ガイドを開く"
          className="min-w-[44px] min-h-[44px] rounded-xl border border-border bg-surface hover:bg-elevated flex items-center justify-center text-ink-muted hover:text-brand transition-colors shrink-0"
        >
          <HelpCircle className="h-5 w-5" aria-hidden="true" />
        </button>
      </header>

      {/* Primary Section 1: File Import & Drag-and-Drop (Optimized for output_units/) */}
      <motion.section
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        className="card-editorial rounded-2xl p-4 sm:p-5 space-y-3.5"
      >
        <div className="space-y-1">
          <h2 className="text-sm sm:text-base font-bold text-ink">
            ファイルから読み込む（おすすめ）
          </h2>
          <p className="text-xs text-ink-muted leading-relaxed">
            Antigravity で作成した <code className="font-mono">output_units/</code> の教材 JSON ファイルや、バックアップファイルをそのまま取り込めます。複数ファイルの一括読み込みにも対応しています。
          </p>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            if (e.dataTransfer.files?.length) {
              void handleFilesSelected(e.dataTransfer.files);
            }
          }}
          className={`rounded-2xl border-2 border-dashed p-6 text-center transition-colors space-y-3 ${
            isDragging
              ? 'border-brand bg-brand-soft/60'
              : 'border-border-strong bg-elevated/60 hover:border-brand/50'
          }`}
        >
          <div className="h-11 w-11 rounded-2xl bg-surface border border-border text-brand flex items-center justify-center mx-auto">
            <Upload className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <div className="text-sm font-bold text-ink">
              .json ファイルをドロップ、または選択
            </div>
            <p className="text-xs text-ink-muted">
              1ファイル選択で品質チェック画面が開きます。複数選ぶとまとめて一括取り込みできます。
            </p>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,.studyshelf.json,application/json"
            multiple
            onChange={(e) => {
              if (e.target.files?.length) {
                void handleFilesSelected(e.target.files);
                e.target.value = '';
              }
            }}
            className="sr-only"
          />
          <button
            type="button"
            onClick={() => {
              playTapSound();
              fileInputRef.current?.click();
            }}
            className="min-h-[46px] px-5 rounded-xl bg-brand hover:bg-brand-hover text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 shadow-xs transition-colors"
          >
            <FileJson2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>ファイルを選択（複数可）</span>
          </button>
        </div>

        {/* Multi-file Batch Queue */}
        {queuedFiles.length > 0 && (
          <div className="space-y-2.5 pt-1">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-bold text-ink tabular-nums">
                読み込みリスト（{queuedFiles.length}件）
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setQueuedFiles([])}
                  className="min-h-[44px] min-w-[44px] px-3 rounded-xl border border-border bg-elevated text-xs font-semibold text-ink-muted"
                >
                  クリア
                </button>
                <button
                  type="button"
                  disabled={
                    batchImporting ||
                    !queuedFiles.some((f) => f.status === 'pending')
                  }
                  onClick={() => void handleBatchImportReady()}
                  className="min-h-[44px] px-3.5 rounded-xl bg-brand hover:bg-brand-hover disabled:opacity-45 text-white text-xs font-bold transition-colors"
                >
                  {batchImporting ? '一括取り込み中...' : '待機中の単元を一括取り込み'}
                </button>
              </div>
            </div>

            <div className="space-y-2">
              {queuedFiles.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl border border-border bg-elevated px-3 py-2.5 flex items-center justify-between gap-2 flex-wrap"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-ink truncate">
                      {item.name}
                    </div>
                    <div className="text-[11px] text-ink-muted truncate">
                      {item.previewTitle ?? item.error ?? '解析中'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    {item.auditVerified && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-success-soft text-success border border-success/30">
                        <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                        査読済
                      </span>
                    )}
                    {typeof item.lintScore === 'number' && (
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums ${
                          item.lintScore >= 90
                            ? 'bg-success-soft text-success'
                            : 'bg-warning-soft text-warning'
                        }`}
                      >
                        {item.lintScore}点
                      </span>
                    )}
                    {item.status === 'imported' ? (
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-success">
                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        取込済
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          openModalWithRawText(item.content, item.name, item.id)
                        }
                        className="min-h-[44px] px-3 rounded-xl bg-surface border border-border text-xs font-bold text-brand hover:border-brand/50"
                      >
                        確認・取込
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </motion.section>

      {/* Primary Section 2: Clipboard / Text Paste Import */}
      <motion.section
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.04 }}
        className="card-editorial rounded-2xl p-4 sm:p-5 space-y-3.5"
      >
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-ink">
              テキストを貼り付けて取り込む
            </h2>
            <p className="text-xs text-ink-muted mt-0.5 leading-relaxed">
              コピーした教材 JSON をそのまま貼り付けできます。前後の説明文や余計な記号があっても自動で整形し、旧版（v2.0.0）データも無損失で変換します。
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleReadClipboard()}
            className="min-h-[44px] px-4 rounded-xl border border-brand/40 bg-brand-soft hover:bg-brand/15 text-brand text-xs font-bold inline-flex items-center gap-1.5 transition-colors shrink-0"
          >
            <Clipboard className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>クリップボードから読み込み</span>
          </button>
        </div>

        <div className="space-y-2">
          <label
            htmlFor="workflow-paste-area"
            className="text-xs font-semibold text-ink-muted block"
          >
            下の欄に貼り付け（ペーストすると自動で品質チェック画面が開きます）
          </label>
          <textarea
            id="workflow-paste-area"
            value={pasteInput}
            onChange={(e) => setPasteInput(e.target.value)}
            onPaste={(e) => {
              const pasted = e.clipboardData.getData('text');
              if (pasted && (pasted.includes('{') || pasted.includes('```'))) {
                window.setTimeout(() => {
                  openModalWithRawText(pasted, 'テキスト欄ペースト');
                }, 60);
              }
            }}
            rows={5}
            placeholder='{ "schema_version": "3.0.0", ... } の教材 JSON をここに貼り付け...'
            className="w-full rounded-xl border border-border bg-elevated p-3 text-xs font-mono text-ink placeholder:text-ink-subtle focus:outline-none focus:border-brand"
          />
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <button
              type="button"
              disabled={!pasteInput.trim()}
              onClick={() => setPasteInput('')}
              className="min-h-[44px] px-3 rounded-xl border border-border bg-surface text-xs font-semibold text-ink-muted hover:text-ink disabled:opacity-40"
            >
              入力をクリア
            </button>
            <button
              type="button"
              disabled={!pasteInput.trim()}
              onClick={() => openModalWithRawText(pasteInput, 'テキスト入力')}
              className="min-h-[44px] px-4 rounded-xl bg-brand hover:bg-brand-hover disabled:opacity-40 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
            >
              <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>内容を確認して取り込む</span>
            </button>
          </div>
        </div>
      </motion.section>

      {/* Compact Material Creation Guide Card -> Direct Jump to Guide Chapter 1 */}
      <section className="card-editorial rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="h-10 w-10 rounded-xl bg-brand-soft text-brand flex items-center justify-center shrink-0">
            <BookOpen className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 space-y-0.5">
            <div className="text-sm font-bold text-ink">新しい教材をこれから作る場合</div>
            <p className="text-xs text-ink-muted leading-relaxed">
              <code className="font-mono">incoming_units/</code> に画像・資料を置き、使い方ガイドの定型プロンプトを Antigravity へ送るだけで、独立査読済みの教材 JSON が <code className="font-mono">output_units/</code> に完成します。
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            playTapSound();
            openGuide('materials');
          }}
          className="min-h-[44px] px-4 rounded-xl border border-border bg-elevated hover:border-brand/50 text-ink hover:text-brand text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors"
        >
          <span>作り方・定型プロンプトを見る</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </section>

      {/* Import Confirmation & Quality Check Modal */}
      <ImportConfirmModal
        open={modalState.open}
        rawInput={modalState.rawInput}
        sourceLabel={modalState.sourceLabel}
        onClose={() => setModalState({ open: false })}
        onImported={(info) => {
          if (modalState.queuedFileId) {
            setQueuedFiles((prev) =>
              prev.map((f) =>
                f.id === modalState.queuedFileId ? { ...f, status: 'imported' } : f,
              ),
            );
          }
          setPasteInput('');
          if (info.bookId && !modalState.queuedFileId) {
            openBook(info.bookId);
          }
        }}
      />
    </div>
  );
}
