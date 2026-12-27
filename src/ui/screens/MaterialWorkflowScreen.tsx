// Material Workflow Screen (Zero-API Dual-Track Material Studio)
// 1. JSON Import (3 Entry Points: Clipboard 1-Tap / Paste Auto-Parse / Multi-File & Drag-and-Drop)
// 2. Split JSON Merger (unitMerger.ts: Part 1 Lecture + Part 2 Basic/Std + Part 3 Adv/Charts -> 1-Tap Merge)
// 3. Book Skill Builder v3.0.0 (skillBuilder.ts: 5 Fields + Standard Single / Split Dense -> Copy & schema_v3.json Download)
// 4. Antigravity Local Material Factory Guide (CLI validate_unit.mjs + GitHub books/<book_id>.json git push)

import { useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clipboard,
  Copy,
  Download,
  FileJson2,
  GitBranch,
  Layers,
  Plus,
  Settings,
  Sparkles,
  Terminal,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import type { StructureType, UnitV3 } from '../../domain/schema';
import { lintUnit } from '../../domain/questionLinter';
import { upsertUnit } from '../../storage/repository';
import { scheduleAutoSync } from '../../storage/syncEngine';
import { extractUnitFromText } from '../../workflow/jsonCleaner';
import {
  mergeSplitUnits,
  type MergeConflict,
  type MergeConflictStrategy,
} from '../../workflow/unitMerger';
import {
  buildBookSkill,
  type GenerationMode,
} from '../../workflow/skillBuilder';
import { useAppStore, type WorkflowTab } from '../../store/useAppStore';
import { ImportConfirmModal } from '../modals/ImportConfirmModal';
import { SyncStatusBadge } from '../components/SyncStatusBadge';
import { playCorrectSound, playTapSound } from '../../platform/sound';
import { hapticSuccess, hapticTap } from '../../platform/haptics';

export interface MaterialWorkflowScreenProps {
  initialTab?: WorkflowTab;
}

interface QueuedFileItem {
  id: string;
  name: string;
  content: string;
  status: 'pending' | 'imported' | 'error';
  previewTitle?: string;
  lintScore?: number;
  error?: string;
}

interface SplitPartDraft {
  id: string;
  label: string;
  placeholder: string;
  content: string;
}

const THEME_SWATCHES = [
  '#1D4ED8',
  '#059669',
  '#7C3AED',
  '#D97706',
  '#E11D48',
  '#0284C7',
  '#0F766E',
  '#4F46E5',
] as const;

const STRUCTURE_OPTIONS: ReadonlyArray<{
  value: StructureType;
  label: string;
  desc: string;
}> = [
  { value: 'chapter_unit', label: '章・単元構成', desc: '標準的な専門書・参考書（第1章 → 1.1節）' },
  { value: 'part_chapter_unit', label: '部・章・単元構成', desc: '大部構成の教科書（第1部 → 第1章 → 節）' },
  { value: 'chapter_only', label: '章構成（1章=1単元）', desc: '章単位でそのまま演習する構成' },
  { value: 'flat', label: 'フラット構成', desc: '単元のみを並列配置（単語帳・問題集など）' },
];

function downloadTextFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

async function copyToClipboard(text: string): Promise<boolean> {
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

export function MaterialWorkflowScreen({
  initialTab = 'import',
}: MaterialWorkflowScreenProps) {
  const goBack = useAppStore((s) => s.goBack);
  const openBook = useAppStore((s) => s.openBook);
  const openSettings = useAppStore((s) => s.openSettings);
  const pushToast = useAppStore((s) => s.pushToast);

  const [activeTab, setActiveTab] = useState<WorkflowTab>(initialTab);

  // --- Tab 1: Import state ---
  const [pasteInput, setPasteInput] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [queuedFiles, setQueuedFiles] = useState<QueuedFileItem[]>([]);
  const [batchImporting, setBatchImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Modal state shared by Import & Merge tabs
  const [modalState, setModalState] = useState<{
    open: boolean;
    rawInput?: string;
    preMergedUnit?: UnitV3;
    sourceLabel?: string;
    mergeConflicts?: MergeConflict[];
    queuedFileId?: string;
  }>({ open: false });

  // --- Tab 2: Split Merger state ---
  const [splitParts, setSplitParts] = useState<SplitPartDraft[]>([
    {
      id: 'part-1',
      label: 'Part 1（講義＋正のメタデータ）',
      placeholder: 'Part 1 のJSONまたはAI出力を貼り付け...',
      content: '',
    },
    {
      id: 'part-2',
      label: 'Part 2（基礎〜標準演習）',
      placeholder: 'Part 2 のJSONまたはAI出力を貼り付け...',
      content: '',
    },
    {
      id: 'part-3',
      label: 'Part 3（応用・図表演習）',
      placeholder: 'Part 3 のJSONまたはAI出力（任意）を貼り付け...',
      content: '',
    },
  ]);
  const [conflictStrategy, setConflictStrategy] =
    useState<MergeConflictStrategy>('rename');
  const [mergeError, setMergeError] = useState<string | null>(null);

  // --- Tab 3: Book Skill Builder state ---
  const [bookId, setBookId] = useState('my_book_01');
  const [bookTitle, setBookTitle] = useState('応用化学・反応工学の基礎');
  const [bookShortTitle, setBookShortTitle] = useState('反応工学基礎');
  const [themeColor, setThemeColor] = useState<string>('#1D4ED8');
  const [structureType, setStructureType] = useState<StructureType>('chapter_unit');
  const [generationMode, setGenerationMode] =
    useState<GenerationMode>('standard_single');

  const skillResult = useMemo(() => {
    try {
      if (!bookId.trim() || !bookTitle.trim() || !bookShortTitle.trim()) {
        return { ok: false as const, error: 'book_id・書籍名・略称を入力してください。' };
      }
      const out = buildBookSkill({
        book_id: bookId,
        title: bookTitle,
        short_title: bookShortTitle,
        theme_color: themeColor,
        structure_type: structureType,
        mode: generationMode,
      });
      return { ok: true as const, out };
    } catch (err) {
      return {
        ok: false as const,
        error: err instanceof Error ? err.message : '入力値を確認してください。',
      };
    }
  }, [bookId, bookTitle, bookShortTitle, themeColor, structureType, generationMode]);

  // --- Handlers: Tab 1 (Import) ---
  const openModalWithRawText = (text: string, label: string, queuedFileId?: string) => {
    if (!text.trim()) {
      pushToast('JSONまたはチャット出力を入力してください', 'warning');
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
        pushToast('このブラウザでは直接読み取り未対応です。下の入力欄へペーストしてください', 'warning');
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
      pushToast('権限エラーのため、下のテキスト欄をタップして直接ペーストしてください', 'warning');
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

    // Multiple files: build batch queue with instant lint preview
    const loaded: QueuedFileItem[] = [];
    for (const f of fileArr) {
      const content = await f.text();
      const extracted = extractUnitFromText(content);
      if (extracted.ok) {
        const report = lintUnit(extracted.unit);
        loaded.push({
          id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: f.name,
          content,
          status: 'pending',
          previewTitle: `${extracted.unit.book.short_title} / ${extracted.unit.unit.title}`,
          lintScore: report.score,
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
    pushToast(`${loaded.length}件のファイルをキューに追加しました`, 'info');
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
        pushToast(`${successCount}単元を一括取り込みしました`, 'success');
      }
    } finally {
      setBatchImporting(false);
    }
  };

  // --- Handlers: Tab 2 (Merge) ---
  const handleRunMerge = () => {
    playTapSound();
    hapticTap();
    setMergeError(null);
    const nonEmpty = splitParts.map((p) => p.content.trim()).filter((c) => c.length > 0);
    if (nonEmpty.length < 2) {
      setMergeError('結合するには2つ以上のパートにJSONを貼り付けてください。');
      return;
    }

    const res = mergeSplitUnits(nonEmpty, { conflictStrategy });
    if (!res.ok) {
      setMergeError(res.error);
      return;
    }

    setModalState({
      open: true,
      preMergedUnit: res.unit,
      mergeConflicts: res.conflicts,
      sourceLabel: `分割結合（${nonEmpty.length}パート → ${res.unit.lecture_cards.length}講義 / ${res.unit.questions.length}問）`,
    });
  };

  const handlePartFileLoad = async (partId: string, file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    setSplitParts((prev) =>
      prev.map((p) => (p.id === partId ? { ...p, content: text } : p)),
    );
    pushToast(`${file.name} を読み込みました`, 'info');
  };

  return (
    <div className="px-4 pt-4 pb-nav-safe sm:px-6 sm:pt-6 max-w-4xl mx-auto space-y-5">
      {/* Top Bar */}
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
              教材ワークフロー
            </h1>
            <p className="text-[11px] text-ink-muted truncate">
              API不要 · Geminiチャット ＆ Antigravity 2刀流スタジオ
            </p>
          </div>
        </div>
        <div className="md:hidden">
          <SyncStatusBadge compact />
        </div>
      </header>

      {/* 4-Mode Tab Switcher (390px-safe 2x2 on narrow mobile, 4-col on sm+) */}
      <div
        role="tablist"
        aria-label="教材ワークフローメニュー"
        className="grid grid-cols-2 sm:grid-cols-4 gap-2"
      >
        {(
          [
            { id: 'import', label: 'JSON取込', icon: FileJson2 },
            { id: 'merge', label: '分割JSON結合', icon: Layers },
            { id: 'skill', label: 'v3スキル生成', icon: Wand2 },
            { id: 'factory', label: 'ローカル工場', icon: Terminal },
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
              className={`min-h-[44px] px-3 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
                active
                  ? 'bg-brand text-white border-brand shadow-xs'
                  : 'bg-surface border-border text-ink-muted hover:text-ink hover:border-border-strong'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* ================================================================
          TAB 1: 3-Entry JSON Import (Clipboard / Paste Auto-Parse / Files)
         ================================================================ */}
      {activeTab === 'import' && (
        <motion.div
          key="tab-import"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-4"
        >
          {/* Entry 1 & 2: Clipboard + Auto-Parse Textarea */}
          <section className="card-editorial rounded-2xl p-4 sm:p-5 space-y-3.5">
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-bold text-ink">
                  チャット出力・JSONをそのまま取り込む
                </h2>
                <p className="text-xs text-ink-muted mt-0.5 leading-relaxed">
                  v3.0.0 / v2.0.0 単元JSON・完全バックアップを自動判別。前後の解説文やMarkdown枠・LaTeXエスケープ崩れも自動修復します。
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleReadClipboard()}
                className="min-h-[44px] px-4 rounded-xl bg-brand hover:bg-brand-hover text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition-colors shrink-0"
              >
                <Clipboard className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>クリップボードから即読み込み</span>
              </button>
            </div>

            <div className="space-y-2">
              <label htmlFor="workflow-paste-area" className="text-xs font-semibold text-ink-muted block">
                または下の欄にペースト（貼り付けた瞬間に自動解析します）
              </label>
              <textarea
                id="workflow-paste-area"
                value={pasteInput}
                onChange={(e) => setPasteInput(e.target.value)}
                onPaste={(e) => {
                  const pasted = e.clipboardData.getData('text');
                  if (pasted && (pasted.includes('{') || pasted.includes('```'))) {
                    // Defer slightly so textarea updates cleanly before opening modal
                    window.setTimeout(() => {
                      openModalWithRawText(pasted, 'テキスト欄ペースト');
                    }, 60);
                  }
                }}
                rows={6}
                placeholder='Geminiチャットの返答や単元JSON（```json { "schema_version": "3.0.0", ... } ```）をここに貼り付け...'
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
                  <span>解析して品質検品へ進む</span>
                </button>
              </div>
            </div>
          </section>

          {/* Entry 3: Multi-File Upload & Drag-and-Drop */}
          <section className="card-editorial rounded-2xl p-4 sm:p-5 space-y-3.5">
            <h2 className="text-sm sm:text-base font-bold text-ink">
              .json ファイル読込（複数選択・ドラッグ＆ドロップ対応）
            </h2>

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
                  .json / .studyshelf.json をドロップ、またはファイルを選択
                </div>
                <p className="text-xs text-ink-muted">
                  1ファイル選択で品質検品モーダルを即起動。複数ファイル同時選択で一括取込キューを作成できます。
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
                className="min-h-[44px] px-4 rounded-xl bg-surface hover:bg-brand-soft border border-border-strong text-ink hover:text-brand text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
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
                    読み込みキュー（{queuedFiles.length}件）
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
                      {batchImporting ? '一括取込中...' : '待機中の単元を一括取込'}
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
                      <div className="flex items-center gap-2 shrink-0">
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
                            検品・取込
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        </motion.div>
      )}

      {/* ================================================================
          TAB 2: Split JSON Merger (unitMerger.ts)
         ================================================================ */}
      {activeTab === 'merge' && (
        <motion.div
          key="tab-merge"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-4"
        >
          <section className="card-editorial rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="space-y-1">
              <h2 className="text-sm sm:text-base font-bold text-ink">
                分割濃密モード JSON 1タップ結合
              </h2>
              <p className="text-xs text-ink-muted leading-relaxed">
                Part 1（講義＋正の書籍・単元メタ）に、Part 2（基礎〜標準）・Part 3（応用・図表）を順番に貼り付けて1つの v3.0.0 単元へ自動結合し、そのまま品質検品モーダルへ進めます。
              </p>
            </div>

            <div className="space-y-3">
              {splitParts.map((part, idx) => (
                <div
                  key={part.id}
                  className="rounded-xl border border-border bg-elevated p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-xs font-bold text-ink">{part.label}</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          playTapSound();
                          try {
                            const txt = await navigator.clipboard.readText();
                            if (txt.trim()) {
                              setSplitParts((prev) =>
                                prev.map((p) =>
                                  p.id === part.id ? { ...p, content: txt } : p,
                                ),
                              );
                              pushToast(`Part ${idx + 1} に貼り付けました`, 'info');
                            }
                          } catch {
                            pushToast('直接テキスト欄へペーストしてください', 'warning');
                          }
                        }}
                        className="min-h-[44px] min-w-[44px] px-3 rounded-xl border border-border bg-surface text-xs font-semibold text-ink-muted hover:text-brand inline-flex items-center justify-center gap-1"
                      >
                        <Clipboard className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>貼付</span>
                      </button>

                      <label className="min-h-[44px] min-w-[44px] px-3 rounded-xl border border-border bg-surface text-xs font-semibold text-ink-muted hover:text-brand inline-flex items-center justify-center gap-1 cursor-pointer">
                        <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>ファイル</span>
                        <input
                          type="file"
                          accept=".json,application/json"
                          onChange={(e) => {
                            void handlePartFileLoad(part.id, e.target.files?.[0]);
                            e.target.value = '';
                          }}
                          className="sr-only"
                        />
                      </label>

                      {idx >= 2 && (
                        <button
                          type="button"
                          onClick={() =>
                            setSplitParts((prev) =>
                              prev.filter((p) => p.id !== part.id),
                            )
                          }
                          aria-label={`Part ${idx + 1} を削除`}
                          className="min-w-[44px] min-h-[44px] rounded-xl border border-border bg-surface text-ink-muted hover:text-danger flex items-center justify-center"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>

                  <textarea
                    value={part.content}
                    onChange={(e) =>
                      setSplitParts((prev) =>
                        prev.map((p) =>
                          p.id === part.id ? { ...p, content: e.target.value } : p,
                        ),
                      )
                    }
                    rows={4}
                    placeholder={part.placeholder}
                    className="w-full rounded-xl border border-border bg-surface p-2.5 text-xs font-mono text-ink placeholder:text-ink-subtle focus:outline-none focus:border-brand"
                  />
                </div>
              ))}
            </div>

            {/* Add Part & Conflict Policy */}
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => {
                  const nextNum = splitParts.length + 1;
                  setSplitParts((prev) => [
                    ...prev,
                    {
                      id: `part-${Date.now()}`,
                      label: `Part ${nextNum}（追加パーツ）`,
                      placeholder: `Part ${nextNum} のJSONを貼り付け...`,
                      content: '',
                    },
                  ]);
                }}
                className="min-h-[44px] px-3.5 rounded-xl border border-border bg-elevated hover:border-border-strong text-xs font-bold text-ink inline-flex items-center gap-1.5"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>パーツを追加</span>
              </button>

              <label className="flex items-center gap-2 text-xs text-ink-muted">
                <span>ID重複時:</span>
                <select
                  value={conflictStrategy}
                  onChange={(e) =>
                    setConflictStrategy(e.target.value as MergeConflictStrategy)
                  }
                  className="min-h-[44px] px-3 rounded-xl border border-border bg-elevated text-ink font-semibold"
                >
                  <option value="rename" className="bg-surface text-ink">
                    自動改名して結合（推奨）
                  </option>
                  <option value="error" className="bg-surface text-ink">
                    エラーで停止
                  </option>
                </select>
              </label>
            </div>

            {mergeError && (
              <div className="rounded-xl border border-danger/35 bg-danger-soft p-3 text-xs text-danger flex items-start gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span className="whitespace-pre-line">{mergeError}</span>
              </div>
            )}

            <button
              type="button"
              onClick={handleRunMerge}
              className="w-full min-h-[48px] rounded-xl bg-brand hover:bg-brand-hover text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-xs transition-colors"
            >
              <Layers className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>1タップ結合して品質検品へ進む</span>
            </button>
          </section>
        </motion.div>
      )}

      {/* ================================================================
          TAB 3: Book Skill Builder v3.0.0 (skillBuilder.ts)
         ================================================================ */}
      {activeTab === 'skill' && (
        <motion.div
          key="tab-skill"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-4"
        >
          <section className="card-editorial rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="space-y-1">
              <h2 className="text-sm sm:text-base font-bold text-ink">
                書籍別 v3.0.0 スキルビルダー
              </h2>
              <p className="text-xs text-ink-muted leading-relaxed">
                普段の Gemini チャット（高思考モデル）のシステム指示・Gem へ貼るだけで、KaTeX・統一4図表・伏せ字講義・悪問禁止ルール準拠の単元JSONを量産できます。
              </p>
            </div>

            {/* 5 Book Metadata Inputs */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-xs font-bold text-ink">book_id（半角英数字・_）</span>
                <input
                  type="text"
                  value={bookId}
                  onChange={(e) => setBookId(e.target.value)}
                  placeholder="例: zeolite_01"
                  className="w-full min-h-[44px] px-3 rounded-xl border border-border bg-elevated text-sm font-mono text-ink focus:outline-none focus:border-brand"
                />
              </label>

              <label className="space-y-1">
                <span className="text-xs font-bold text-ink">略称（short_title）</span>
                <input
                  type="text"
                  value={bookShortTitle}
                  onChange={(e) => setBookShortTitle(e.target.value)}
                  placeholder="例: 反応工学基礎"
                  className="w-full min-h-[44px] px-3 rounded-xl border border-border bg-elevated text-sm text-ink focus:outline-none focus:border-brand"
                />
              </label>

              <label className="space-y-1 sm:col-span-2">
                <span className="text-xs font-bold text-ink">正式書籍タイトル（title）</span>
                <input
                  type="text"
                  value={bookTitle}
                  onChange={(e) => setBookTitle(e.target.value)}
                  placeholder="例: 応用化学・反応工学の基礎"
                  className="w-full min-h-[44px] px-3 rounded-xl border border-border bg-elevated text-sm text-ink focus:outline-none focus:border-brand"
                />
              </label>

              {/* Theme Color Swatches */}
              <div className="space-y-1.5 sm:col-span-2">
                <span className="text-xs font-bold text-ink block">テーマカラー（theme_color）</span>
                <div className="flex items-center gap-2 flex-wrap">
                  {THEME_SWATCHES.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setThemeColor(hex)}
                      aria-label={`テーマカラー ${hex}`}
                      className={`h-11 w-11 rounded-xl border-2 transition-transform ${
                        themeColor.toLowerCase() === hex.toLowerCase()
                          ? 'border-ink ring-2 ring-brand/40'
                          : 'border-transparent hover:scale-105'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                  <input
                    type="color"
                    aria-label="カスタムカラー選択"
                    value={themeColor}
                    onChange={(e) => setThemeColor(e.target.value)}
                    className="h-11 w-12 rounded-xl border border-border bg-surface cursor-pointer p-0.5"
                  />
                  <span className="text-xs font-mono text-ink-muted">{themeColor}</span>
                </div>
              </div>

              {/* Structure Type */}
              <div className="space-y-1.5 sm:col-span-2">
                <span className="text-xs font-bold text-ink block">階層構造（structure_type）</span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {STRUCTURE_OPTIONS.map((opt) => {
                    const active = structureType === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setStructureType(opt.value)}
                        className={`min-h-[52px] p-2.5 rounded-xl border text-left transition-colors ${
                          active
                            ? 'bg-brand-soft border-brand text-brand'
                            : 'bg-elevated border-border text-ink-muted hover:text-ink'
                        }`}
                      >
                        <div className="text-xs font-bold">{opt.label}</div>
                        <div className="text-[11px] opacity-85">{opt.desc}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Generation Mode Switch */}
              <div className="space-y-1.5 sm:col-span-2">
                <span className="text-xs font-bold text-ink block">生成モード</span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setGenerationMode('standard_single')}
                    aria-pressed={generationMode === 'standard_single'}
                    className={`min-h-[56px] p-3 rounded-xl border text-left transition-colors ${
                      generationMode === 'standard_single'
                        ? 'bg-brand text-white border-brand shadow-xs'
                        : 'bg-elevated border-border text-ink-muted hover:text-ink'
                    }`}
                  >
                    <div className="text-xs font-bold">標準1発モード（おすすめ）</div>
                    <div className="text-[11px] opacity-90 mt-0.5">
                      講義5〜8枚＋良問10〜12問を1回の応答で完結生成
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setGenerationMode('split_dense')}
                    aria-pressed={generationMode === 'split_dense'}
                    className={`min-h-[56px] p-3 rounded-xl border text-left transition-colors ${
                      generationMode === 'split_dense'
                        ? 'bg-brand text-white border-brand shadow-xs'
                        : 'bg-elevated border-border text-ink-muted hover:text-ink'
                    }`}
                  >
                    <div className="text-xs font-bold">分割濃密モード（長文専門書向け）</div>
                    <div className="text-[11px] opacity-90 mt-0.5">
                      Part 1講義 / Part 2基礎標準 / Part 3応用図表に分けて濃密生成
                    </div>
                  </button>
                </div>
              </div>
            </div>

            {/* Generated Prompt Actions & Preview */}
            {skillResult.ok ? (
              <div className="space-y-3 pt-2 border-t border-border">
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={async () => {
                      playTapSound();
                      hapticTap();
                      const ok = await copyToClipboard(skillResult.out.skillPrompt);
                      pushToast(
                        ok
                          ? 'v3.0.0 スキルプロンプトをコピーしました'
                          : 'コピーに失敗しました',
                        ok ? 'success' : 'danger',
                      );
                    }}
                    className="min-h-[44px] px-4 rounded-xl bg-brand hover:bg-brand-hover text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition-colors"
                  >
                    <Copy className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>スキルプロンプトを1タップコピー</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      playTapSound();
                      downloadTextFile(
                        skillResult.out.fileNames.skillMarkdown,
                        skillResult.out.skillPrompt,
                        'text/markdown;charset=utf-8',
                      );
                      pushToast(
                        `${skillResult.out.fileNames.skillMarkdown} を保存しました`,
                        'success',
                      );
                    }}
                    className="min-h-[44px] px-3.5 rounded-xl border border-border bg-elevated hover:border-brand/50 text-ink text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>スキル .md 保存</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      playTapSound();
                      downloadTextFile(
                        skillResult.out.fileNames.schemaJson,
                        skillResult.out.schemaJson,
                        'application/json;charset=utf-8',
                      );
                      pushToast('schema_v3.json をダウンロードしました', 'success');
                    }}
                    className="min-h-[44px] px-3.5 rounded-xl border border-border bg-elevated hover:border-brand/50 text-ink text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                  >
                    <FileJson2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>schema_v3.json ダウンロード</span>
                  </button>
                </div>

                <textarea
                  readOnly
                  value={skillResult.out.skillPrompt}
                  rows={10}
                  aria-label="生成されたスキルプロンプトプレビュー"
                  className="w-full rounded-xl border border-border bg-elevated p-3 text-[11px] font-mono text-ink leading-relaxed focus:outline-none"
                />
              </div>
            ) : (
              <div className="rounded-xl border border-danger/30 bg-danger-soft p-3 text-xs text-danger">
                {skillResult.error}
              </div>
            )}
          </section>
        </motion.div>
      )}

      {/* ================================================================
          TAB 4: Antigravity Local Material Factory Guide
         ================================================================ */}
      {activeTab === 'factory' && (
        <motion.div
          key="tab-factory"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-4"
        >
          <section className="card-editorial rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="h-11 w-11 rounded-2xl bg-brand-soft text-brand flex items-center justify-center shrink-0">
                <Terminal className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h2 className="text-base font-bold text-ink">
                  Antigravity ローカル教材工場 ＆ 自動配信フロー
                </h2>
                <p className="text-xs text-ink-muted mt-1 leading-relaxed">
                  PC上で大量の単元をまとめ作りする最強ルートです。アプリ本体と同一の純粋TSスキーマ・悪問リンターCLIで自動検品し、GitHub同期リポジトリへ push するだけでスマホPWAへ自動配信されます。
                </p>
              </div>
            </div>

            {/* 3 Steps */}
            <div className="space-y-3">
              <div className="rounded-xl border border-border bg-elevated p-3.5 space-y-2">
                <div className="text-xs font-bold text-ink">
                  Step 1. ローカルCLIで v3.0.0 単元JSONを自動検品・修復
                </div>
                <p className="text-xs text-ink-muted">
                  `incoming_units/` に生成した単元JSONを置き、悪問・スキーマ違反 0 件を確認します（`--fix` で `上図/上表`・`difficulty_band`・`source_metrics` を自動修復して上書き保存）。
                </p>
                <div className="rounded-xl bg-slate-900 text-slate-100 p-3 font-mono text-[11px] flex items-center justify-between gap-2 overflow-x-auto">
                  <code className="whitespace-nowrap">
                    node scripts/validate_unit.mjs incoming_units/unit01.json --fix
                  </code>
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await copyToClipboard(
                        'node scripts/validate_unit.mjs incoming_units/unit01.json --fix',
                      );
                      pushToast(ok ? 'CLIコマンドをコピーしました' : 'コピー失敗', 'info');
                    }}
                    aria-label="検品コマンドをコピー"
                    className="min-w-[44px] min-h-[44px] rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center shrink-0"
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-border bg-elevated p-3.5 space-y-2">
                <div className="text-xs font-bold text-ink flex items-center gap-1.5">
                  <GitBranch className="h-4 w-4 text-brand shrink-0" aria-hidden="true" />
                  <span>Step 2. GitHub同期リポジトリの books/ へ git push</span>
                </div>
                <p className="text-xs text-ink-muted leading-relaxed">
                  合格した単元JSON（単体または配列）を同期用 Private Repo の{' '}
                  <code className="px-1 py-0.5 rounded bg-surface border border-border font-mono">
                    books/&lt;book_id&gt;.json
                  </code>{' '}
                  に配置して <code className="font-mono">git push</code> すると、スマホ側PWAの次回起動・同期時に自動で本棚へ取り込まれます。
                </p>
                <div className="rounded-xl bg-slate-900 text-slate-100 p-3 font-mono text-[11px] overflow-x-auto space-y-1">
                  <div className="text-slate-400"># 例: 同期用プライベートリポジトリで実行</div>
                  <div>git add books/my_book_01.json</div>
                  <div>git commit -m &quot;feat(books): add unit01&quot;</div>
                  <div>git push origin main</div>
                </div>
              </div>

              <div className="rounded-xl border border-border bg-elevated p-3.5 flex items-center justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-ink">
                    Step 3. スマホ側で GitHub Private Repo 同期を有効化
                  </div>
                  <p className="text-xs text-ink-muted mt-0.5">
                    PCで設定した同期情報も、オフラインQRコードでスマホへ一発引き継ぎできます。
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    openSettings();
                  }}
                  className="min-h-[44px] px-4 rounded-xl bg-brand hover:bg-brand-hover text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
                >
                  <Settings className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>GitHub同期を設定</span>
                </button>
              </div>
            </div>
          </section>
        </motion.div>
      )}

      {/* Shared Import & Quality Gate Modal */}
      <ImportConfirmModal
        open={modalState.open}
        rawInput={modalState.rawInput}
        preMergedUnit={modalState.preMergedUnit}
        sourceLabel={modalState.sourceLabel}
        mergeConflicts={modalState.mergeConflicts}
        onClose={() => setModalState({ open: false })}
        onImported={(info) => {
          if (modalState.queuedFileId) {
            setQueuedFiles((prev) =>
              prev.map((f) =>
                f.id === modalState.queuedFileId ? { ...f, status: 'imported' } : f,
              ),
            );
          } else if (info.bookId) {
            openBook(info.bookId);
          }
        }}
      />
    </div>
  );
}
