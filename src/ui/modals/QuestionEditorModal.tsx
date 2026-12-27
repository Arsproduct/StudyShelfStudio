// Inline Question Editor Modal (Supports all 7 v3.0.0 question types)
// - Edits prompt_html, difficulty (1..100 + auto difficulty_band), concept_tag, source_page
// - Type-specific choices / answers / ordering / matching / cloze / short_recall editors
// - Explanation (core / distractor_analysis / takeaway) + stimulus JSON editor
// - Live MathText + StimulusRenderer preview + QuestionV3Schema + lintUnit validation
// - Persists atomically via repository.ts updateQuestionInUnit (recomputes source_metrics)

import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  Edit3,
  Eye,
  Plus,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { db } from '../../storage/db';
import { updateQuestionInUnit } from '../../storage/repository';
import { scheduleAutoSync } from '../../storage/syncEngine';
import {
  QuestionV3Schema,
  StimulusV3Schema,
  computeDifficultyBand,
  computeSourceMetrics,
  type QuestionTypeV3,
  type QuestionV3,
  type StimulusV3,
} from '../../domain/schema';
import { lintUnit } from '../../domain/questionLinter';
import { formatPageReference, normalizePageRefValue } from '../../domain/pageRef';
import { useAppStore, type EditingQuestionTarget } from '../../store/useAppStore';
import { MathText } from '../components/MathText';
import { StimulusRenderer } from '../components/StimulusRenderer';
import { playCorrectSound, playTapSound } from '../../platform/sound';
import { hapticSuccess, hapticTap } from '../../platform/haptics';

export interface QuestionEditorModalProps {
  target: EditingQuestionTarget | null;
  onClose: () => void;
}

const TYPE_LABELS: Record<QuestionTypeV3, string> = {
  single_choice: '単一選択',
  multi_select: '複数選択',
  true_false: '○×判定',
  cloze_choice: '穴埋め選択',
  ordering: '並べ替え',
  matching: 'ペア結び',
  short_recall: '自己採点フラッシュ',
};

const BAND_META = {
  basic: { label: '基礎（0–39）', short: '基礎', cls: 'bg-success-soft text-success border-success/30' },
  standard: { label: '標準（40–70）', short: '標準', cls: 'bg-brand-soft text-brand border-brand/30' },
  advanced: { label: '応用（71–100）', short: '応用', cls: 'bg-warning-soft text-warning border-warning/30' },
} as const;

export function QuestionEditorModal({ target, onClose }: QuestionEditorModalProps) {
  const pushToast = useAppStore((s) => s.pushToast);

  const unitRec = useLiveQuery(async () => {
    if (!target) return null;
    const rec = await db.units.get(target.unitId);
    if (!rec || rec.deletedAt !== null) return null;
    return rec;
  }, [target?.unitId]);

  const [draft, setDraft] = useState<QuestionV3 | null>(null);
  const [stimulusText, setStimulusText] = useState('');
  const [stimulusError, setStimulusError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'edit' | 'preview'>('edit');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [openExtraExplanation, setOpenExtraExplanation] = useState(false);
  const [openMetaSection, setOpenMetaSection] = useState(false);
  const [openStimulusSection, setOpenStimulusSection] = useState(false);

  // Hydrate draft when target or unit loads
  useEffect(() => {
    if (!target || !unitRec) {
      setDraft(null);
      return;
    }
    const found = unitRec.data.questions.find(
      (q) => q.question_id === target.questionId,
    );
    if (!found) {
      setDraft(null);
      return;
    }
    const cloned = structuredClone(found);
    setDraft(cloned);
    setStimulusText(cloned.stimulus ? JSON.stringify(cloned.stimulus, null, 2) : '');
    setStimulusError(null);
    setSaveError(null);
    setViewMode('edit');
    setOpenExtraExplanation(false);
    setOpenMetaSection(false);
    setOpenStimulusSection(false);
  }, [target?.unitId, target?.questionId, unitRec?.unitId]);

  // Parse stimulus JSON live
  const parsedStimulus = useMemo((): {
    ok: boolean;
    value: StimulusV3 | null;
    error: string | null;
  } => {
    const trimmed = stimulusText.trim();
    if (!trimmed) {
      return { ok: true, value: null, error: null };
    }
    try {
      const obj: unknown = JSON.parse(trimmed);
      const checked = StimulusV3Schema.safeParse(obj);
      if (!checked.success) {
        const msg = checked.error.issues
          .slice(0, 2)
          .map((i) => `${i.path.join('.') || 'stimulus'}: ${i.message}`)
          .join('; ');
        return { ok: false, value: null, error: msg };
      }
      return { ok: true, value: checked.data, error: null };
    } catch (err) {
      return {
        ok: false,
        value: null,
        error: err instanceof Error ? err.message : 'JSON構文エラー',
      };
    }
  }, [stimulusText]);

  useEffect(() => {
    setStimulusError(parsedStimulus.error);
  }, [parsedStimulus.error]);

  // Live schema & lint preview for the edited question
  const liveValidation = useMemo(() => {
    if (!draft || !unitRec) return null;
    const candidate: QuestionV3 = {
      ...draft,
      difficulty_band: computeDifficultyBand(draft.difficulty),
      stimulus: parsedStimulus.ok ? parsedStimulus.value : draft.stimulus,
    };

    const schemaCheck = QuestionV3Schema.safeParse(candidate);
    if (!schemaCheck.success) {
      return {
        schemaOk: false as const,
        schemaErrors: schemaCheck.error.issues.map(
          (i) => `${i.path.join('.') || 'question'}: ${i.message}`,
        ),
        lintIssues: [],
        lintScore: 0,
      };
    }

    const simulatedQuestions = unitRec.data.questions.map((q) =>
      q.question_id === schemaCheck.data.question_id ? schemaCheck.data : q,
    );
    const simulatedUnit = {
      ...unitRec.data,
      questions: simulatedQuestions,
      source_metrics: computeSourceMetrics(
        unitRec.data.lecture_cards,
        simulatedQuestions,
        unitRec.data.source_metrics,
      ),
    };
    const report = lintUnit(simulatedUnit);
    const myIssues = report.issues.filter(
      (i) => i.questionId === schemaCheck.data.question_id,
    );

    return {
      schemaOk: true as const,
      validated: schemaCheck.data,
      lintIssues: myIssues,
      lintScore: report.score,
    };
  }, [draft, unitRec, parsedStimulus]);

  if (!target) return null;

  const handleSave = async () => {
    if (!draft || !unitRec || isSaving) return;
    setSaveError(null);

    if (!parsedStimulus.ok) {
      setSaveError(`図表データ（JSON）を修正してください: ${parsedStimulus.error}`);
      return;
    }

    const normalizedSourcePage = normalizePageRefValue(draft.source_page);
    const candidate: QuestionV3 = {
      ...draft,
      difficulty: Math.min(100, Math.max(1, Math.round(draft.difficulty))),
      difficulty_band: computeDifficultyBand(draft.difficulty),
      source_page: normalizedSourcePage || null,
      stimulus: parsedStimulus.value,
    };

    const checked = QuestionV3Schema.safeParse(candidate);
    if (!checked.success) {
      setSaveError(
        checked.error.issues
          .slice(0, 3)
          .map((i) => `${i.path.join('.') || 'question'}: ${i.message}`)
          .join(' / '),
      );
      return;
    }

    setIsSaving(true);
    try {
      await updateQuestionInUnit(target.unitId, checked.data);
      scheduleAutoSync();
      playCorrectSound();
      hapticSuccess();
      pushToast(`問題 ${checked.data.question_id} を保存しました`, 'success');
      onClose();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : '保存に失敗しました');
    } finally {
      setIsSaving(false);
    }
  };

  const band = draft ? computeDifficultyBand(draft.difficulty) : 'standard';

  return (
    <AnimatePresence>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="question-editor-title"
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs sm:p-4"
      >
        <motion.div
          initial={{ opacity: 0, y: 24, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 20, scale: 0.98 }}
          transition={{ duration: 0.18 }}
          className="w-full sm:max-w-3xl max-h-[94dvh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-surface border border-border shadow-2xl overflow-hidden"
        >
          {/* Header */}
          <div className="px-4 py-3 sm:px-5 border-b border-border space-y-2.5 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <Edit3 className="h-4 w-4 text-brand shrink-0" aria-hidden="true" />
                  <h2
                    id="question-editor-title"
                    className="text-sm sm:text-base font-bold text-ink"
                  >
                    問題の編集
                  </h2>
                  {draft && TYPE_LABELS[draft.type] && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-brand-soft text-brand shrink-0">
                      {TYPE_LABELS[draft.type]}
                    </span>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="編集モーダルを閉じる"
                className="min-w-[44px] min-h-[44px] -mr-1 rounded-xl flex items-center justify-center text-ink-muted hover:text-ink hover:bg-elevated shrink-0"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {/* Edit / Live Preview Segmented Switch */}
            <div className="grid grid-cols-2 rounded-xl border border-border bg-elevated p-1 gap-1">
              <button
                type="button"
                onClick={() => {
                  playTapSound();
                  setViewMode('edit');
                }}
                aria-pressed={viewMode === 'edit'}
                className={`min-h-[44px] px-3 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
                  viewMode === 'edit'
                    ? 'bg-surface dark:bg-slate-700 text-brand dark:text-white shadow-xs border border-border dark:border-slate-500/70'
                    : 'text-ink-muted hover:text-ink border border-transparent'
                }`}
              >
                <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>編集フォーム</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  playTapSound();
                  setViewMode('preview');
                }}
                aria-pressed={viewMode === 'preview'}
                className={`min-h-[44px] px-3 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
                  viewMode === 'preview'
                    ? 'bg-surface dark:bg-slate-700 text-brand dark:text-white shadow-xs border border-border dark:border-slate-500/70'
                    : 'text-ink-muted hover:text-ink border border-transparent'
                }`}
              >
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                <span>プレビュー</span>
              </button>
            </div>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto scroll-thin p-4 sm:p-5 space-y-4">
            {!draft ? (
              <div className="py-10 text-center text-sm text-ink-muted">
                問題データを読み込んでいます...
              </div>
            ) : viewMode === 'preview' ? (
              /* ============================================================
                 LIVE PREVIEW PANEL (MathText + StimulusRenderer)
                 ============================================================ */
              <div className="space-y-4">
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${BAND_META[band].cls}`}
                  >
                    Lv.{Math.round(draft.difficulty)} · {BAND_META[band].label}
                  </span>
                  {draft.concept_tag && (
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-elevated border border-border text-ink-muted">
                      #{draft.concept_tag}
                    </span>
                  )}
                  {formatPageReference(draft.source_page) && (
                    <span className="text-xs text-ink-muted tabular-nums">
                      出典: {formatPageReference(draft.source_page)}
                    </span>
                  )}
                </div>

                {/* Prompt */}
                <div className="card-editorial rounded-2xl p-4 space-y-3">
                  <div className="text-[11px] font-bold text-ink-muted">
                    問題文プレビュー
                  </div>
                  <div className="text-sm sm:text-base text-ink leading-relaxed">
                    <MathText html={draft.prompt_html} />
                  </div>
                  {parsedStimulus.ok && parsedStimulus.value && (
                    <div className="pt-2">
                      <StimulusRenderer stimulus={parsedStimulus.value} />
                    </div>
                  )}
                </div>

                {/* Type-specific Payload Preview */}
                <div className="card-editorial rounded-2xl p-4 space-y-2.5">
                  <div className="text-[11px] font-bold text-ink-muted uppercase tracking-wider">
                    選択肢・正解プレビュー
                  </div>
                  {draft.type === 'single_choice' && (
                    <div className="space-y-2">
                      {draft.payload.choices.map((c) => {
                        const isAns = draft.answer === c.id;
                        return (
                          <div
                            key={c.id}
                            className={`rounded-xl border px-3 py-2.5 text-sm flex items-start gap-2 ${
                              isAns
                                ? 'bg-success-soft border-success/40 text-ink'
                                : 'bg-elevated border-border text-ink'
                            }`}
                          >
                            <span className="font-bold text-xs px-1.5 py-0.5 rounded bg-surface border border-border shrink-0">
                              {c.id}
                            </span>
                            <div className="flex-1 min-w-0">
                              <MathText html={c.text_html} inline />
                            </div>
                            {isAns && (
                              <span className="text-xs font-bold text-success shrink-0">
                                正解
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {draft.type === 'multi_select' && (
                    <div className="space-y-2">
                      <div className="text-xs text-ink-muted">
                        選択数: {draft.payload.select_count}個
                      </div>
                      {draft.payload.choices.map((c) => {
                        const isAns = draft.answer.includes(c.id);
                        return (
                          <div
                            key={c.id}
                            className={`rounded-xl border px-3 py-2.5 text-sm flex items-start gap-2 ${
                              isAns
                                ? 'bg-success-soft border-success/40 text-ink'
                                : 'bg-elevated border-border text-ink'
                            }`}
                          >
                            <span className="font-bold text-xs px-1.5 py-0.5 rounded bg-surface border border-border shrink-0">
                              {c.id}
                            </span>
                            <div className="flex-1 min-w-0">
                              <MathText html={c.text_html} inline />
                            </div>
                            {isAns && (
                              <span className="text-xs font-bold text-success shrink-0">
                                正解
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {draft.type === 'true_false' && (
                    <div className="space-y-2 text-sm">
                      <div className="rounded-xl bg-elevated border border-border p-3">
                        <MathText html={draft.payload.statement_html} />
                      </div>
                      <div className="text-xs font-bold text-success">
                        正解: {draft.answer ? '○（正しい）' : '×（誤り）'}
                      </div>
                      {draft.payload.correction_html && (
                        <div className="rounded-xl bg-warning-soft/60 border border-warning/30 p-3 text-xs">
                          <span className="font-bold text-warning block mb-1">訂正解説:</span>
                          <MathText html={draft.payload.correction_html} />
                        </div>
                      )}
                    </div>
                  )}

                  {draft.type === 'cloze_choice' && (
                    <div className="space-y-2 text-sm">
                      <div className="rounded-xl bg-elevated border border-border p-3">
                        <MathText html={draft.payload.template_html} />
                      </div>
                      <div className="text-xs text-success font-bold">
                        正解順: {draft.answer.map((a, i) => `[[${i + 1}]]=${a}`).join(' / ')}
                      </div>
                    </div>
                  )}

                  {draft.type === 'ordering' && (
                    <div className="space-y-2 text-sm">
                      <div className="text-xs text-ink-muted">{draft.payload.instruction}</div>
                      {draft.answer.map((id, idx) => {
                        const item = draft.payload.items.find((it) => it.id === id);
                        return (
                          <div
                            key={`${id}-${idx}`}
                            className="rounded-xl bg-elevated border border-border px-3 py-2 flex items-center gap-2"
                          >
                            <span className="font-bold text-xs text-brand tabular-nums">
                              {idx + 1}.
                            </span>
                            <MathText html={item?.text_html ?? id} inline />
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {draft.type === 'matching' && (
                    <div className="space-y-2 text-sm">
                      {draft.payload.pairs.map((p) => (
                        <div
                          key={p.left_id}
                          className="rounded-xl bg-elevated border border-border px-3 py-2 grid grid-cols-1 sm:grid-cols-2 gap-2"
                        >
                          <div>
                            <MathText html={p.left_html} inline />
                          </div>
                          <div className="text-brand font-semibold">
                            → <MathText html={p.right_html} inline />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {draft.type === 'short_recall' && (
                    <div className="space-y-2 text-sm">
                      {draft.payload.prompt_hint && (
                        <div className="text-xs text-ink-muted">
                          ヒント: {draft.payload.prompt_hint}
                        </div>
                      )}
                      <div className="rounded-xl bg-success-soft/70 border border-success/30 p-3">
                        <div className="text-[11px] font-bold text-success mb-1">模範解答</div>
                        <MathText html={draft.payload.model_answer_html} />
                      </div>
                    </div>
                  )}
                </div>

                {/* Explanation Preview */}
                <div className="card-editorial rounded-2xl p-4 space-y-3 text-sm">
                  <div className="text-[11px] font-bold text-ink-muted">
                    解説プレビュー
                  </div>
                  <div className="space-y-1">
                    <div className="text-xs font-bold text-brand">ポイント・根拠</div>
                    <MathText html={draft.explanation.core} />
                  </div>
                  {draft.explanation.distractor_analysis && (
                    <div className="space-y-1">
                      <div className="text-xs font-bold text-ink-muted">
                        間違いやすい点
                      </div>
                      <MathText html={draft.explanation.distractor_analysis} />
                    </div>
                  )}
                  {draft.explanation.takeaway && (
                    <div className="space-y-1">
                      <div className="text-xs font-bold text-success">
                        解法のコツ
                      </div>
                      <MathText html={draft.explanation.takeaway} />
                    </div>
                  )}
                </div>
              </div>
            ) : (
              /* ============================================================
                 EDIT FORM PANEL
                 ============================================================ */
              <div className="space-y-4">
                {/* Live Quality Feedback for this question */}
                {liveValidation && liveValidation.schemaOk && liveValidation.lintIssues.length > 0 && (
                  <div className="rounded-xl border border-warning/35 bg-warning-soft/80 p-3 space-y-1 text-xs text-warning">
                    <div className="font-bold flex items-center gap-1.5">
                      <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>
                        品質チェックの指摘（{liveValidation.lintIssues.length}件 · 単元スコア {liveValidation.lintScore}点）
                      </span>
                    </div>
                    <ul className="list-disc list-inside space-y-0.5">
                      {liveValidation.lintIssues.map((iss, idx) => (
                        <li key={idx}>{iss.message}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Prompt HTML + Compact Live Math Preview */}
                <div className="space-y-2">
                  <label htmlFor="qe-prompt" className="text-xs font-bold text-ink block">
                    問題文（数式 $...$ 対応）
                  </label>
                  <textarea
                    id="qe-prompt"
                    value={draft.prompt_html}
                    onChange={(e) => setDraft({ ...draft, prompt_html: e.target.value })}
                    rows={3}
                    className="w-full rounded-xl border border-border bg-elevated p-3 text-xs font-mono text-ink focus:outline-none focus:border-brand"
                  />
                  <div className="rounded-xl border border-border bg-surface px-3 py-2 text-xs text-ink">
                    <span className="text-[10px] font-bold text-ink-muted block mb-1">
                      数式プレビュー:
                    </span>
                    <MathText html={draft.prompt_html} />
                  </div>
                </div>

                {/* Type-Specific Payload & Answer Editors */}
                <div className="rounded-2xl border border-border bg-elevated p-3.5 space-y-3">
                  <div className="text-xs font-bold text-ink">
                    選択肢・正解設定（{TYPE_LABELS[draft.type]}）
                  </div>

                  {/* 1. single_choice */}
                  {draft.type === 'single_choice' && (
                    <div className="space-y-2">
                      {draft.payload.choices.map((c, idx) => {
                        const isAns = draft.answer === c.id;
                        return (
                          <div key={c.id} className="flex items-start gap-2">
                            <button
                              type="button"
                              onClick={() => setDraft({ ...draft, answer: c.id })}
                              aria-label={`${c.id}を正解にする`}
                              className={`min-w-[44px] min-h-[44px] rounded-xl border text-xs font-bold shrink-0 flex items-center justify-center gap-1 ${
                                isAns
                                  ? 'bg-success text-white border-success'
                                  : 'bg-surface border-border text-ink-muted hover:text-ink'
                              }`}
                            >
                              {isAns && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                              <span>{c.id}</span>
                            </button>
                            <input
                              type="text"
                              value={c.text_html}
                              onChange={(e) => {
                                const nextChoices = draft.payload.choices.map((item, i) =>
                                  i === idx ? { ...item, text_html: e.target.value } : item,
                                );
                                setDraft({
                                  ...draft,
                                  payload: { ...draft.payload, choices: nextChoices },
                                });
                              }}
                              className="flex-1 min-w-0 min-h-[44px] px-3 rounded-xl border border-border bg-surface text-xs text-ink focus:outline-none focus:border-brand"
                            />
                            {draft.payload.choices.length > 2 && (
                              <button
                                type="button"
                                onClick={() => {
                                  const nextChoices = draft.payload.choices.filter(
                                    (_, i) => i !== idx,
                                  );
                                  const nextAns =
                                    draft.answer === c.id
                                      ? (nextChoices[0]?.id ?? 'A')
                                      : draft.answer;
                                  setDraft({
                                    ...draft,
                                    payload: { ...draft.payload, choices: nextChoices },
                                    answer: nextAns,
                                  });
                                }}
                                aria-label="選択肢を削除"
                                className="min-w-[44px] min-h-[44px] rounded-xl border border-border bg-surface text-ink-muted hover:text-danger flex items-center justify-center shrink-0"
                              >
                                <Trash2 className="h-4 w-4" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => {
                          const nextLetter = String.fromCharCode(
                            65 + draft.payload.choices.length,
                          );
                          setDraft({
                            ...draft,
                            payload: {
                              ...draft.payload,
                              choices: [
                                ...draft.payload.choices,
                                { id: nextLetter, text_html: '' },
                              ],
                            },
                          });
                        }}
                        className="min-h-[44px] px-3.5 rounded-xl border border-border bg-surface text-xs font-bold text-brand inline-flex items-center gap-1"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>選択肢を追加</span>
                      </button>
                    </div>
                  )}

                  {/* 2. multi_select */}
                  {draft.type === 'multi_select' && (
                    <div className="space-y-2">
                      {draft.payload.choices.map((c, idx) => {
                        const isAns = draft.answer.includes(c.id);
                        return (
                          <div key={c.id} className="flex items-start gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                const nextAns = isAns
                                  ? draft.answer.filter((id) => id !== c.id)
                                  : [...draft.answer, c.id];
                                if (nextAns.length === 0) return;
                                setDraft({
                                  ...draft,
                                  answer: nextAns,
                                  payload: {
                                    ...draft.payload,
                                    select_count: nextAns.length,
                                  },
                                });
                              }}
                              className={`min-w-[44px] min-h-[44px] rounded-xl border text-xs font-bold shrink-0 flex items-center justify-center gap-1 ${
                                isAns
                                  ? 'bg-success text-white border-success'
                                  : 'bg-surface border-border text-ink-muted hover:text-ink'
                              }`}
                            >
                              {isAns && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                              <span>{c.id}</span>
                            </button>
                            <input
                              type="text"
                              value={c.text_html}
                              onChange={(e) => {
                                const nextChoices = draft.payload.choices.map((item, i) =>
                                  i === idx ? { ...item, text_html: e.target.value } : item,
                                );
                                setDraft({
                                  ...draft,
                                  payload: { ...draft.payload, choices: nextChoices },
                                });
                              }}
                              className="flex-1 min-w-0 min-h-[44px] px-3 rounded-xl border border-border bg-surface text-xs text-ink focus:outline-none focus:border-brand"
                            />
                          </div>
                        );
                      })}
                      <p className="text-[11px] text-ink-muted">
                        正解の数: {draft.payload.select_count}個
                      </p>
                    </div>
                  )}

                  {/* 3. true_false */}
                  {draft.type === 'true_false' && (
                    <div className="space-y-2.5">
                      <label className="block space-y-1">
                        <span className="text-[11px] font-semibold text-ink-muted">
                          命題文
                        </span>
                        <textarea
                          value={draft.payload.statement_html}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              payload: { ...draft.payload, statement_html: e.target.value },
                            })
                          }
                          rows={2}
                          className="w-full rounded-xl border border-border bg-surface p-2.5 text-xs text-ink"
                        />
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setDraft({ ...draft, answer: true })}
                          className={`min-h-[44px] rounded-xl border text-xs font-bold ${
                            draft.answer
                              ? 'bg-success text-white border-success'
                              : 'bg-surface border-border text-ink-muted'
                          }`}
                        >
                          ○ 正しい
                        </button>
                        <button
                          type="button"
                          onClick={() => setDraft({ ...draft, answer: false })}
                          className={`min-h-[44px] rounded-xl border text-xs font-bold ${
                            !draft.answer
                              ? 'bg-danger text-white border-danger'
                              : 'bg-surface border-border text-ink-muted'
                          }`}
                        >
                          × 誤り
                        </button>
                      </div>
                      <label className="block space-y-1">
                        <span className="text-[11px] font-semibold text-ink-muted">
                          誤りの場合の訂正文
                        </span>
                        <input
                          type="text"
                          value={draft.payload.correction_html ?? ''}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              payload: {
                                ...draft.payload,
                                correction_html: e.target.value,
                              },
                            })
                          }
                          className="w-full min-h-[44px] px-3 rounded-xl border border-border bg-surface text-xs text-ink"
                        />
                      </label>
                    </div>
                  )}

                  {/* 4. cloze_choice */}
                  {draft.type === 'cloze_choice' && (
                    <div className="space-y-3">
                      <label className="block space-y-1">
                        <span className="text-[11px] font-semibold text-ink-muted">
                          テンプレート文（[[1]], [[2]] 形式で空欄指定）
                        </span>
                        <textarea
                          value={draft.payload.template_html}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              payload: { ...draft.payload, template_html: e.target.value },
                            })
                          }
                          rows={2}
                          className="w-full rounded-xl border border-border bg-surface p-2.5 text-xs text-ink"
                        />
                      </label>
                      {draft.payload.blanks.map((blank, bIdx) => (
                        <div
                          key={blank.index}
                          className="rounded-xl border border-border bg-surface p-2.5 space-y-1.5"
                        >
                          <div className="text-xs font-bold text-brand">
                            空欄 [[{blank.index}]]
                          </div>
                          <input
                            type="text"
                            aria-label={`空欄${blank.index}の選択肢（カンマ区切り）`}
                            value={blank.options.join(', ')}
                            onChange={(e) => {
                              const opts = e.target.value
                                .split(',')
                                .map((s) => s.trim())
                                .filter(Boolean);
                              const nextBlanks = draft.payload.blanks.map((b, i) =>
                                i === bIdx ? { ...b, options: opts.length >= 2 ? opts : b.options } : b,
                              );
                              setDraft({
                                ...draft,
                                payload: { ...draft.payload, blanks: nextBlanks },
                              });
                            }}
                            className="w-full min-h-[40px] px-2.5 rounded-lg border border-border bg-elevated text-xs text-ink"
                          />
                          <label className="flex items-center gap-2 text-xs">
                            <span className="text-ink-muted shrink-0">正解:</span>
                            <select
                              value={draft.answer[bIdx] ?? ''}
                              onChange={(e) => {
                                const nextAns = [...draft.answer];
                                nextAns[bIdx] = e.target.value;
                                setDraft({ ...draft, answer: nextAns });
                              }}
                              className="flex-1 min-h-[40px] px-2.5 rounded-lg border border-border bg-elevated text-ink font-semibold"
                            >
                              {blank.options.map((opt) => (
                                <option key={opt} value={opt} className="bg-surface text-ink">
                                  {opt}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* 5. ordering */}
                  {draft.type === 'ordering' && (
                    <div className="space-y-2.5">
                      <input
                        type="text"
                        value={draft.payload.instruction}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            payload: { ...draft.payload, instruction: e.target.value },
                          })
                        }
                        placeholder="並べ替え指示文"
                        className="w-full min-h-[42px] px-3 rounded-xl border border-border bg-surface text-xs text-ink"
                      />
                      <div className="text-[11px] text-ink-muted">
                        上から正解の順番（上下ボタンで正解順を変更できます）:
                      </div>
                      {draft.answer.map((id, idx) => {
                        const itemIdx = draft.payload.items.findIndex((it) => it.id === id);
                        const item = itemIdx >= 0 ? draft.payload.items[itemIdx]! : null;
                        return (
                          <div key={id} className="flex items-center gap-1.5">
                            <span className="w-6 text-center text-xs font-bold text-brand tabular-nums">
                              {idx + 1}
                            </span>
                            <input
                              type="text"
                              value={item?.text_html ?? ''}
                              onChange={(e) => {
                                const nextItems = draft.payload.items.map((it) =>
                                  it.id === id ? { ...it, text_html: e.target.value } : it,
                                );
                                setDraft({
                                  ...draft,
                                  payload: { ...draft.payload, items: nextItems },
                                });
                              }}
                              className="flex-1 min-w-0 min-h-[44px] px-3 rounded-xl border border-border bg-surface text-xs text-ink"
                            />
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => {
                                const nextAns = [...draft.answer];
                                [nextAns[idx - 1], nextAns[idx]] = [
                                  nextAns[idx]!,
                                  nextAns[idx - 1]!,
                                ];
                                setDraft({ ...draft, answer: nextAns });
                              }}
                              aria-label="上へ移動"
                              className="min-w-[44px] min-h-[44px] rounded-xl border border-border bg-surface text-ink-muted disabled:opacity-35 flex items-center justify-center"
                            >
                              <ArrowUp className="h-4 w-4" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === draft.answer.length - 1}
                              onClick={() => {
                                const nextAns = [...draft.answer];
                                [nextAns[idx], nextAns[idx + 1]] = [
                                  nextAns[idx + 1]!,
                                  nextAns[idx]!,
                                ];
                                setDraft({ ...draft, answer: nextAns });
                              }}
                              aria-label="下へ移動"
                              className="min-w-[44px] min-h-[44px] rounded-xl border border-border bg-surface text-ink-muted disabled:opacity-35 flex items-center justify-center"
                            >
                              <ArrowDown className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* 6. matching */}
                  {draft.type === 'matching' && (
                    <div className="space-y-2">
                      {draft.payload.pairs.map((p, idx) => (
                        <div
                          key={p.left_id}
                          className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-2.5 rounded-xl bg-surface border border-border"
                        >
                          <input
                            type="text"
                            value={p.left_html}
                            onChange={(e) => {
                              const nextPairs = draft.payload.pairs.map((pair, i) =>
                                i === idx ? { ...pair, left_html: e.target.value } : pair,
                              );
                              setDraft({
                                ...draft,
                                payload: { ...draft.payload, pairs: nextPairs },
                              });
                            }}
                            placeholder={`左項目 ${p.left_id}`}
                            className="min-h-[42px] px-2.5 rounded-lg border border-border bg-elevated text-xs text-ink"
                          />
                          <input
                            type="text"
                            value={p.right_html}
                            onChange={(e) => {
                              const nextPairs = draft.payload.pairs.map((pair, i) =>
                                i === idx ? { ...pair, right_html: e.target.value } : pair,
                              );
                              setDraft({
                                ...draft,
                                payload: { ...draft.payload, pairs: nextPairs },
                              });
                            }}
                            placeholder={`対応する右項目 ${p.right_id}`}
                            className="min-h-[42px] px-2.5 rounded-lg border border-border bg-elevated text-xs text-ink"
                          />
                        </div>
                      ))}
                    </div>
                  )}

                  {/* 7. short_recall */}
                  {draft.type === 'short_recall' && (
                    <div className="space-y-2.5">
                      <label className="block space-y-1">
                        <span className="text-[11px] font-semibold text-ink-muted">
                          ヒント（任意）
                        </span>
                        <input
                          type="text"
                          value={draft.payload.prompt_hint ?? ''}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              payload: {
                                ...draft.payload,
                                prompt_hint: e.target.value || null,
                              },
                            })
                          }
                          className="w-full min-h-[42px] px-3 rounded-xl border border-border bg-surface text-xs text-ink"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[11px] font-semibold text-ink-muted">
                          模範解答
                        </span>
                        <textarea
                          value={draft.payload.model_answer_html}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              payload: {
                                ...draft.payload,
                                model_answer_html: e.target.value,
                              },
                            })
                          }
                          rows={3}
                          className="w-full rounded-xl border border-border bg-surface p-2.5 text-xs text-ink"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[11px] font-semibold text-ink-muted">
                          要点語句（カンマ区切り）
                        </span>
                        <input
                          type="text"
                          value={(draft.payload.key_terms ?? []).join(', ')}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              payload: {
                                ...draft.payload,
                                key_terms: e.target.value
                                  .split(',')
                                  .map((s) => s.trim())
                                  .filter(Boolean),
                              },
                            })
                          }
                          className="w-full min-h-[42px] px-3 rounded-xl border border-border bg-surface text-xs text-ink"
                        />
                      </label>
                    </div>
                  )}
                </div>

                {/* Primary Explanation Field */}
                <div className="rounded-2xl border border-border bg-elevated p-3.5 space-y-3">
                  <div className="text-xs font-bold text-ink">解説（ポイント・根拠）</div>
                  <textarea
                    aria-label="ポイント・根拠"
                    value={draft.explanation.core}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        explanation: { ...draft.explanation, core: e.target.value },
                      })
                    }
                    rows={3}
                    className="w-full rounded-xl border border-border bg-surface p-2.5 text-xs text-ink focus:outline-none focus:border-brand"
                  />
                </div>

                {/* Collapsible Accordion 1: Supplementary Explanation */}
                <div className="rounded-2xl border border-border bg-elevated overflow-hidden">
                  <button
                    type="button"
                    onClick={() => {
                      playTapSound();
                      setOpenExtraExplanation((v) => !v);
                    }}
                    aria-expanded={openExtraExplanation}
                    className="w-full min-h-[48px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-surface/60 transition-colors"
                  >
                    <span className="text-xs font-bold text-ink">
                      詳細解説（間違いやすい点・解法のコツ）
                    </span>
                    {openExtraExplanation ? (
                      <ChevronUp className="h-4 w-4 text-ink-muted shrink-0" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-ink-muted shrink-0" aria-hidden="true" />
                    )}
                  </button>

                  {openExtraExplanation && (
                    <div className="p-3.5 pt-2 border-t border-border space-y-3">
                      <label className="block space-y-1">
                        <span className="text-[11px] font-semibold text-ink-muted">
                          間違いやすい点
                        </span>
                        <textarea
                          value={draft.explanation.distractor_analysis}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              explanation: {
                                ...draft.explanation,
                                distractor_analysis: e.target.value,
                              },
                            })
                          }
                          rows={2}
                          className="w-full rounded-xl border border-border bg-surface p-2.5 text-xs text-ink focus:outline-none focus:border-brand"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[11px] font-semibold text-ink-muted">
                          解法のコツ
                        </span>
                        <textarea
                          value={draft.explanation.takeaway}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              explanation: { ...draft.explanation, takeaway: e.target.value },
                            })
                          }
                          rows={2}
                          className="w-full rounded-xl border border-border bg-surface p-2.5 text-xs text-ink focus:outline-none focus:border-brand"
                        />
                      </label>
                    </div>
                  )}
                </div>

                {/* Collapsible Accordion 2: Difficulty, Theme, Source Page */}
                <div className="rounded-2xl border border-border bg-elevated overflow-hidden">
                  <button
                    type="button"
                    onClick={() => {
                      playTapSound();
                      setOpenMetaSection((v) => !v);
                    }}
                    aria-expanded={openMetaSection}
                    className="w-full min-h-[48px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-surface/60 transition-colors"
                  >
                    <span className="text-xs font-bold text-ink">
                      属性設定（Lv.{Math.round(draft.difficulty)} {BAND_META[band].short} · テーマ · 出典）
                    </span>
                    {openMetaSection ? (
                      <ChevronUp className="h-4 w-4 text-ink-muted shrink-0" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-ink-muted shrink-0" aria-hidden="true" />
                    )}
                  </button>

                  {openMetaSection && (
                    <div className="p-3.5 pt-2 border-t border-border grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <label
                            htmlFor="qe-difficulty"
                            className="text-xs font-bold text-ink"
                          >
                            難易度（1–100）
                          </label>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${BAND_META[band].cls}`}
                          >
                            {BAND_META[band].short}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <input
                            id="qe-difficulty"
                            type="range"
                            min={1}
                            max={100}
                            value={Math.round(draft.difficulty)}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              setDraft({
                                ...draft,
                                difficulty: v,
                                difficulty_band: computeDifficultyBand(v),
                              });
                            }}
                            className="flex-1 accent-brand"
                          />
                          <input
                            type="number"
                            aria-label="難易度数値"
                            min={1}
                            max={100}
                            value={Math.round(draft.difficulty)}
                            onChange={(e) => {
                              const v = Math.min(100, Math.max(1, Number(e.target.value) || 1));
                              setDraft({
                                ...draft,
                                difficulty: v,
                                difficulty_band: computeDifficultyBand(v),
                              });
                            }}
                            className="w-14 min-h-[38px] px-2 rounded-lg border border-border bg-surface text-xs font-bold text-ink text-center tabular-nums"
                          />
                        </div>
                      </div>

                      <label className="space-y-1.5 block">
                        <span className="text-xs font-bold text-ink block">テーマ</span>
                        <input
                          type="text"
                          value={draft.concept_tag}
                          onChange={(e) => setDraft({ ...draft, concept_tag: e.target.value })}
                          className="w-full min-h-[38px] px-2.5 rounded-lg border border-border bg-surface text-xs text-ink focus:outline-none focus:border-brand"
                        />
                      </label>

                      <label className="space-y-1.5 block">
                        <span className="text-xs font-bold text-ink block">出典ページ</span>
                        <input
                          type="text"
                          value={draft.source_page ?? ''}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              source_page: e.target.value.trim() ? e.target.value : null,
                            })
                          }
                          placeholder="例: 42-43"
                          className="w-full min-h-[38px] px-2.5 rounded-lg border border-border bg-surface text-xs text-ink focus:outline-none focus:border-brand"
                        />
                      </label>
                    </div>
                  )}
                </div>

                {/* Collapsible Accordion 3: Stimulus JSON Editor */}
                <div className="rounded-2xl border border-border bg-elevated overflow-hidden">
                  <button
                    type="button"
                    onClick={() => {
                      playTapSound();
                      setOpenStimulusSection((v) => !v);
                    }}
                    aria-expanded={openStimulusSection}
                    className="w-full min-h-[48px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-surface/60 transition-colors"
                  >
                    <span className="text-xs font-bold text-ink">
                      図表データ（上級者向け{stimulusText.trim() ? ' · 設定あり' : ''}）
                    </span>
                    {openStimulusSection ? (
                      <ChevronUp className="h-4 w-4 text-ink-muted shrink-0" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-ink-muted shrink-0" aria-hidden="true" />
                    )}
                  </button>

                  {openStimulusSection && (
                    <div className="p-3.5 pt-2 border-t border-border space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label htmlFor="qe-stimulus" className="text-[11px] font-semibold text-ink-muted">
                          図表 JSON（空欄で図表なし）
                        </label>
                        {stimulusText.trim() && (
                          <button
                            type="button"
                            onClick={() => setStimulusText('')}
                            className="min-h-[44px] px-3 rounded-xl border border-danger/30 bg-danger-soft text-xs font-bold text-danger hover:bg-danger/15 shrink-0"
                          >
                            図表を削除
                          </button>
                        )}
                      </div>
                      <textarea
                        id="qe-stimulus"
                        value={stimulusText}
                        onChange={(e) => setStimulusText(e.target.value)}
                        rows={5}
                        placeholder='例: { "type": "table", "caption": "...", "headers": [...], "rows": [...] }'
                        className="w-full rounded-xl border border-border bg-surface p-2.5 text-[11px] font-mono text-ink focus:outline-none focus:border-brand"
                      />
                      {stimulusError && (
                        <div className="text-xs text-danger flex items-start gap-1.5">
                          <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                          <span>{stimulusError}</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {saveError && (
                  <div className="rounded-xl border border-danger/35 bg-danger-soft p-3 text-xs text-danger flex items-start gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{saveError}</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="px-4 py-3 sm:px-5 border-t border-border bg-elevated/60 flex items-center justify-between gap-2 shrink-0 pb-safe">
            <div className="text-[11px] text-ink-muted hidden sm:block">
              保存時に形式チェックと集計の更新を自動で行います
            </div>
            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-4 rounded-xl border border-border bg-surface hover:bg-elevated text-ink text-xs sm:text-sm font-semibold"
              >
                キャンセル
              </button>
              <button
                type="button"
                disabled={!draft || isSaving || Boolean(stimulusError)}
                onClick={() => {
                  hapticTap();
                  void handleSave();
                }}
                className="min-h-[44px] px-5 rounded-xl bg-brand hover:bg-brand-hover disabled:opacity-45 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shadow-xs transition-colors"
              >
                <Save className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{isSaving ? '保存中...' : '変更を保存'}</span>
              </button>
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
