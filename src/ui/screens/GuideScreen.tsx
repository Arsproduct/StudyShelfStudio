// Dedicated In-App Guide Screen (5 Chapters + Q&A)
// Context-directable from every screen's "?" button, Analytics card, and Home onboarding banner.
// Chapter 1 includes a 1-tap copyable Antigravity prompt with default "おまかせ" auto question-count optimization.

import { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cloud,
  Copy,
  Database,
  FileJson2,
  HelpCircle,
  Lock,
  Plus,
  Settings,
  ShieldCheck,
} from 'lucide-react';
import { useAppStore, type GuideChapterId } from '../../store/useAppStore';
import { playCorrectSound, playTapSound } from '../../platform/sound';
import { hapticSuccess, hapticTap } from '../../platform/haptics';

export interface GuideScreenProps {
  initialChapter?: GuideChapterId;
}

interface ChapterTabDef {
  id: GuideChapterId;
  num: string;
  shortTitle: string;
  icon: typeof BookOpen;
}

type PromptCountPreset = 'auto' | '8' | '12' | '15';

const PROMPT_COUNT_OPTIONS: ReadonlyArray<{
  id: PromptCountPreset;
  label: string;
}> = [
  { id: 'auto', label: 'おまかせ' },
  { id: '8', label: '8問前後' },
  { id: '12', label: '12問前後' },
  { id: '15', label: '15問前後' },
];

const CHAPTERS: readonly ChapterTabDef[] = [
  { id: 'materials', num: '1', shortTitle: '教材作成', icon: FileJson2 },
  { id: 'study', num: '2', shortTitle: '学習のコツ', icon: BookOpen },
  { id: 'sync', num: '3', shortTitle: 'スマホ同期', icon: Cloud },
  { id: 'backup', num: '4', shortTitle: 'バックアップ', icon: Database },
  { id: 'faq', num: '5', shortTitle: 'よくある質問', icon: HelpCircle },
];

const FAQ_ITEMS: ReadonlyArray<{ id: string; q: string; a: string }> = [
  {
    id: 'public-leak',
    q: '作成した教材や教科書の画像がネット上に公開されませんか？',
    a: 'ご安心ください。PC の作業フォルダ（incoming_units/ と output_units/）は公開リポジトリから除外されており、同期先もあなた専用の非公開リポジトリです。教材や学習履歴が一般公開されることはありません。',
  },
  {
    id: 'offline',
    q: '電車や飛行機など、オフライン環境でも使えますか？',
    a: 'はい、完全オフラインで動作します。スマホのホーム画面に追加しておけば、数式・図表・暗記シート・演習・復習のすべてが通信なしで使えます。オンライン復帰時に自動でクラウド同期されます。',
  },
  {
    id: 'score-drop',
    q: '通常の演習や復習で間違えると、スコアやランクは下がりますか？',
    a: 'いいえ、通常の単元演習や復習では、間違えても実力スコアやランクは下がりません。ミスを恐れずに挑戦してください。本格的な測定を行いたいときだけ、書籍詳細の「実力判定テスト」を受ける仕組みです。',
  },
  {
    id: 'review-pileup',
    q: 'しばらく勉強できず、復習問題が大量に溜まってしまいました。',
    a: '復習画面の「思い出しやすい順」（既定）と「1回10問」を使えば安心です。完全に忘れた問題で詰まらないよう、すぐ思い出せる問題から無理なく立て直せます。',
  },
  {
    id: 'edit-question',
    q: '取り込んだ問題に誤字や解説の補足を見つけたら直せますか？',
    a: 'はい。書籍詳細の各単元にある「問題一覧・編集」や、復習画面の各カード右上メニューの「問題を編集」から、問題文・選択肢・解説をその場で修正できます。',
  },
  {
    id: 'device-change',
    q: 'スマホの機種変更や、PC とスマホの併用はどうすればいいですか？',
    a: '設定の「同期・データ」タブで同期を設定し、「スマホ ⇄ PC 同期設定の引き継ぎ」から暗号化コード・QRコードを作れば、別端末でもトークンを手打ちせず簡単に引き継げます。',
  },
];

function buildAntigravityRequestPrompt(
  bookName: string,
  unitName: string,
  countPreset: PromptCountPreset,
): string {
  const safeBook = bookName.trim() || '（例：アトキンス物理化学 上）';
  const safeUnit = unitName.trim() || '（例：第3章 3.1 反応速度式）';
  const countLine =
    countPreset === 'auto'
      ? '- 問題数・講義枚数: おまかせ（資料の文章量・主要論点数・図表や数式の密度に応じて最適な問題数〔目安: 軽め6〜9問 / 標準10〜14問 / 濃密15〜18問、18問超相当は単元分割を提案〕と講義カード4〜8枚を自律決定し、選定根拠を完了報告に1行記載すること）'
      : `- 目標問題数: ${countPreset}問前後（講義カード 4〜8枚を資料密度に応じて自動調整）`;

  return [
    '`.agent/skills/create-studyshelf-unit/SKILL.md` の公式プロトコル（Stage 1 → Stage 2 → Stage 3）に従って、StudyShelf Studio v3.0.0 の単元 JSON を作成してください。',
    '',
    '【教材情報】',
    '- 入力ソース: `incoming_units/` に配置した資料・画像',
    `- 書籍名: ${safeBook}`,
    `- 対象単元・ページ範囲: ${safeUnit}`,
    countLine,
    '- 出力先: `output_units/` 配下に完成 JSON を保存（公開リポジトリへは絶対に commit / push しないこと）',
    '',
    '【必須品質ゲート】',
    '1. Stage 1：元ソースの根拠メモ（事実・数式・条件・ページ）を整理して講義＋作問。数式は KaTeX、図表参照は必ず「下図」「下表」を使用。ページ表記は `p.` なしの数値のみ、テーマは1単元2〜5種・16文字以内。',
    '2. Stage 2：`node scripts/validate_unit.mjs output_units/<file>.json` でエラー0・警告0・100点を達成。',
    '3. Stage 3：作問履歴を見ない独立コンテキストでブラインド解答テスト・元ソース事実照合・前提条件攻撃・認知レベル審査・絶対難易度校正の5チェックを実施し、NGがあれば修正して再検品。',
    '4. 全5チェック合格後、`quality_audit`（`auditor_mode: "independent_blind"`）を記録し、`node scripts/validate_unit.mjs output_units/<file>.json --require-audit` の `[PASS]` を確認してファイルパス・問題数の選定根拠・査読結果を報告してください。',
  ].join('\n');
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

export function GuideScreen({ initialChapter = 'materials' }: GuideScreenProps) {
  const goBack = useAppStore((s) => s.goBack);
  const openWorkflow = useAppStore((s) => s.openWorkflow);
  const openSettings = useAppStore((s) => s.openSettings);
  const pushToast = useAppStore((s) => s.pushToast);

  const [activeChapter, setActiveChapter] = useState<GuideChapterId>(initialChapter);
  const [promptBookName, setPromptBookName] = useState('');
  const [promptUnitName, setPromptUnitName] = useState('');
  const [promptCountPreset, setPromptCountPreset] = useState<PromptCountPreset>('auto');
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [showPromptText, setShowPromptText] = useState(false);
  const [openFaqIds, setOpenFaqIds] = useState<ReadonlySet<string>>(
    () => new Set(['public-leak', 'score-drop']),
  );

  useEffect(() => {
    setActiveChapter(initialChapter);
  }, [initialChapter]);

  const antigravityPrompt = useMemo(
    () => buildAntigravityRequestPrompt(promptBookName, promptUnitName, promptCountPreset),
    [promptBookName, promptUnitName, promptCountPreset],
  );

  const handleCopyPrompt = async () => {
    playTapSound();
    hapticTap();
    const ok = await copyText(antigravityPrompt);
    if (ok) {
      setCopiedPrompt(true);
      playCorrectSound();
      hapticSuccess();
      pushToast('教材作成プロンプトをコピーしました', 'success');
      window.setTimeout(() => setCopiedPrompt(false), 2600);
    } else {
      setShowPromptText(true);
      pushToast('下のテキスト欄から手動コピーしてください', 'warning');
    }
  };

  const toggleFaq = (id: string) => {
    playTapSound();
    setOpenFaqIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="px-4 pt-4 pb-nav-safe sm:px-6 sm:pt-6 max-w-3xl mx-auto space-y-5">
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
          <h1 className="text-lg sm:text-xl font-bold tracking-tight text-ink">
            使い方ガイド
          </h1>
          <p className="text-xs text-ink-muted">
            教材作成・学習のコツ・同期・Q&amp;A
          </p>
        </div>
      </header>

      {/* 5-Chapter Navigation: Horizontal Scroll Rail on Mobile / Equal 5-Col on Desktop */}
      <div
        role="tablist"
        aria-label="使い方ガイドの章"
        className="flex gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0 sm:grid sm:grid-cols-5"
      >
        {CHAPTERS.map((ch) => {
          const Icon = ch.icon;
          const active = activeChapter === ch.id;
          return (
            <button
              key={ch.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                playTapSound();
                setActiveChapter(ch.id);
              }}
              className={`shrink-0 whitespace-nowrap min-h-[44px] px-3 sm:px-2 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
                active
                  ? 'bg-brand text-white border-brand shadow-xs'
                  : 'bg-surface border-border text-ink-muted hover:text-ink hover:border-border-strong'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                {ch.num}. {ch.shortTitle}
              </span>
            </button>
          );
        })}
      </div>

      {/* ====================================================================
          CHAPTER 1: 教材の作り方・入れ方 + Copyable Antigravity Request Prompt
         ==================================================================== */}
      {activeChapter === 'materials' && (
        <motion.div
          key="ch-materials"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-4"
        >
          <section className="card-editorial rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="space-y-1">
              <h2 className="text-base sm:text-lg font-bold text-ink text-balance">
                第1章: 教材の作り方と取り込み
              </h2>
              <p className="text-xs sm:text-sm text-ink-muted leading-relaxed text-pretty">
                Antigravity で教材データ（JSON）を作成・独立査読し、アプリへ取り込んで同期するだけでスマホでも学習できます。
              </p>
            </div>

            <ol className="space-y-2.5">
              {[
                {
                  step: '1',
                  title: 'incoming_units/ に資料を置く',
                  body: '教科書の写真やメモを PC の incoming_units/ に入れます。公開リポジトリから除外されるため安全です。',
                },
                {
                  step: '2',
                  title: '下の定型プロンプトを Antigravity に送る',
                  body: '講義・作問から機械チェック、独立査読まで自動実行し、完成データを output_units/ へ保存します。',
                },
                {
                  step: '3',
                  title: 'アプリの「教材を追加」から読み込む',
                  body: 'output_units/ の JSON を選ぶと品質確認後に本棚へ追加されます。複数ファイルの一括追加も可能です。',
                },
                {
                  step: '4',
                  title: '設定の「今すぐ同期」でスマホへ反映',
                  body: '非公開リポジトリ経由でスマホへ安全に届きます。スマホ版はオフラインでもそのまま学習できます。',
                },
              ].map((item) => (
                <li
                  key={item.step}
                  className="rounded-xl border border-border bg-elevated p-3.5 flex items-start gap-3"
                >
                  <span className="h-7 w-7 rounded-full bg-brand text-white text-xs font-extrabold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                    {item.step}
                  </span>
                  <div className="min-w-0 space-y-1">
                    <div className="text-xs sm:text-sm font-bold text-ink text-balance">
                      {item.title}
                    </div>
                    <p className="text-xs text-ink-muted leading-relaxed text-pretty">
                      {item.body}
                    </p>
                  </div>
                </li>
              ))}
            </ol>

            <div className="rounded-xl border border-success/30 bg-success-soft/70 p-3 flex items-start gap-2.5 text-xs text-success">
              <Lock className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <p className="leading-relaxed text-pretty">
                <code className="font-mono">incoming_units/</code> と{' '}
                <code className="font-mono">output_units/</code> は公開リポジトリに追跡されず、教材データは非公開の同期先だけに保管されます。
              </p>
            </div>
          </section>

          {/* Built-in 1-Tap Copyable Antigravity Request Prompt Card */}
          <section className="card-editorial rounded-2xl p-4 sm:p-5 space-y-4 border-brand/30">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-brand shrink-0" aria-hidden="true" />
                <h3 className="text-sm sm:text-base font-bold text-ink text-balance">
                  教材作成の定型プロンプト
                </h3>
              </div>
              <p className="text-xs text-ink-muted leading-relaxed text-pretty">
                コピーして Antigravity に送るだけで、独立査読まで完了した教材が仕上がります。問題数は「おまかせ」が既定です。
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="text-[11px] font-bold text-ink-muted">書籍名（任意）</span>
                <input
                  type="text"
                  value={promptBookName}
                  onChange={(e) => setPromptBookName(e.target.value)}
                  placeholder="例: 有機化学の基礎"
                  className="w-full min-h-[44px] px-3 rounded-xl border border-border bg-elevated text-xs text-ink placeholder:text-ink-subtle focus:outline-none focus:border-brand"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] font-bold text-ink-muted">単元・ページ（任意）</span>
                <input
                  type="text"
                  value={promptUnitName}
                  onChange={(e) => setPromptUnitName(e.target.value)}
                  placeholder="例: 第2章 2.1（34-42）"
                  className="w-full min-h-[44px] px-3 rounded-xl border border-border bg-elevated text-xs text-ink placeholder:text-ink-subtle focus:outline-none focus:border-brand"
                />
              </label>
            </div>

            {/* Auto-Optimized Question Count Preset Selector (Uniform 2x2 / 4-col) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-ink-muted">問題数の設定</span>
                <span className="text-[11px] text-ink-subtle">
                  {promptCountPreset === 'auto'
                    ? '資料の分量と密度から自動調整'
                    : '指定した目安数で作成'}
                </span>
              </div>
              <div
                role="radiogroup"
                aria-label="問題数の設定"
                className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 rounded-xl bg-elevated border border-border"
              >
                {PROMPT_COUNT_OPTIONS.map((opt) => {
                  const selected = promptCountPreset === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => {
                        playTapSound();
                        setPromptCountPreset(opt.id);
                      }}
                      className={`min-h-[44px] px-2.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                        selected
                          ? 'bg-surface dark:bg-slate-700 text-brand dark:text-white border border-border dark:border-slate-500/70 shadow-xs'
                          : 'text-ink-muted hover:text-ink border border-transparent'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => void handleCopyPrompt()}
                className="w-full min-h-[48px] px-4 rounded-xl bg-brand hover:bg-brand-hover text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 shadow-xs transition-colors"
              >
                {copiedPrompt ? (
                  <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <Copy className="h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span>{copiedPrompt ? 'コピーしました！' : 'プロンプトをコピー'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  playTapSound();
                  setShowPromptText((v) => !v);
                }}
                className="w-full min-h-[48px] px-4 rounded-xl border border-border bg-elevated hover:border-border-strong text-xs sm:text-sm font-semibold text-ink-muted hover:text-ink inline-flex items-center justify-center gap-1.5"
              >
                <span>{showPromptText ? '本文を閉じる' : '本文を確認'}</span>
                {showPromptText ? (
                  <ChevronUp className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>

            {showPromptText && (
              <textarea
                readOnly
                value={antigravityPrompt}
                rows={12}
                aria-label="教材作成プロンプト本文"
                className="w-full rounded-xl border border-border bg-elevated p-3 text-[11px] font-mono text-ink leading-relaxed focus:outline-none"
              />
            )}

            <div className="pt-3 border-t border-border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <span className="text-xs text-ink-muted">
                完成した JSON ファイルを本棚へ取り込む
              </span>
              <button
                type="button"
                onClick={() => {
                  playTapSound();
                  openWorkflow('import');
                }}
                className="w-full sm:w-auto min-h-[44px] px-4 rounded-xl bg-brand-soft hover:bg-brand/15 border border-brand/30 text-brand text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>教材を追加画面へ</span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              </button>
            </div>
          </section>
        </motion.div>
      )}

      {/* ====================================================================
          CHAPTER 2: 毎日の学習・復習のコツ
         ==================================================================== */}
      {activeChapter === 'study' && (
        <motion.div
          key="ch-study"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-4"
        >
          <section className="card-editorial rounded-2xl p-4 sm:p-5 space-y-4">
            <h2 className="text-base sm:text-lg font-bold text-ink text-balance">
              第2章: 毎日の学習と復習のコツ
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl border border-border bg-elevated p-4 space-y-1.5">
                <div className="text-xs font-bold text-brand">1. 講義で理解を固める</div>
                <p className="text-xs text-ink-muted leading-relaxed text-pretty">
                  「暗記シート」で重要語句を隠して確認できます。移動中は音声読み上げで耳から復習するのも効果的です。
                </p>
              </div>

              <div className="rounded-xl border border-border bg-elevated p-4 space-y-1.5">
                <div className="text-xs font-bold text-brand">2. 正解時の手応えを正直に選ぶ</div>
                <p className="text-xs text-ink-muted leading-relaxed text-pretty">
                  「迷った / できた / 楽勝」を選ぶと、定着度に合わせて最適な復習タイミングが自動で決まります。
                </p>
              </div>

              <div className="rounded-xl border border-border bg-elevated p-4 space-y-1.5">
                <div className="text-xs font-bold text-brand">3. 復習は「思い出しやすい順」で安心</div>
                <p className="text-xs text-ink-muted leading-relaxed text-pretty">
                  1回10問に区切り、記憶が戻る問題から優先して出題します。復習が溜まっても無理なく再開できます。
                </p>
              </div>

              <div className="rounded-xl border border-border bg-elevated p-4 space-y-1.5">
                <div className="text-xs font-bold text-brand">4. 継続と実力の2つで成長を実感</div>
                <p className="text-xs text-ink-muted leading-relaxed text-pretty">
                  連続学習（7日ごとにフリーズ保護を付与）と、0〜1000点の書籍スコア・8段階ランクで成長が見えます。
                </p>
              </div>
            </div>
          </section>
        </motion.div>
      )}

      {/* ====================================================================
          CHAPTER 3: PC ⇄ スマホの同期と引き継ぎ
         ==================================================================== */}
      {activeChapter === 'sync' && (
        <motion.div
          key="ch-sync"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-4"
        >
          <section className="card-editorial rounded-2xl p-4 sm:p-5 space-y-4">
            <h2 className="text-base sm:text-lg font-bold text-ink text-balance">
              第3章: PC ⇄ スマホの同期と引き継ぎ
            </h2>
            <p className="text-xs sm:text-sm text-ink-muted leading-relaxed text-pretty">
              GitHub の非公開リポジトリを使うことで、PC とスマホの教材・学習履歴を安全に双方向同期できます。
            </p>

            <ol className="space-y-2.5 text-xs text-ink-muted">
              <li className="rounded-xl border border-border bg-elevated p-3.5 space-y-1">
                <div className="font-bold text-ink">1. 最初の1台で同期を設定する</div>
                <p className="leading-relaxed text-pretty">
                  GitHub で非公開リポジトリを作成し、読み書き権限だけのトークンを設定画面の「同期・データ」へ保存します。
                </p>
              </li>
              <li className="rounded-xl border border-border bg-elevated p-3.5 space-y-1">
                <div className="font-bold text-ink">2. コード・QR で別端末へ引き継ぐ</div>
                <p className="leading-relaxed text-pretty">
                  合言葉で暗号化した引き継ぎコードを作成し、もう1台の端末で読み込むだけでトークン手打ちなしに設定完了です。
                </p>
              </li>
              <li className="rounded-xl border border-border bg-elevated p-3.5 space-y-1">
                <div className="font-bold text-ink">3. 両端末の学習記録を自動統合</div>
                <p className="leading-relaxed text-pretty">
                  スマホの学習記録と PC で追加した新教材は、起動時や演習完了時に自動で安全に統合されます。
                </p>
              </li>
            </ol>

            <div className="flex sm:justify-end">
              <button
                type="button"
                onClick={() => {
                  playTapSound();
                  openSettings('sync');
                }}
                className="w-full sm:w-auto sm:min-w-[180px] min-h-[44px] px-4 rounded-xl bg-brand hover:bg-brand-hover text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
              >
                <Settings className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>同期・データ設定を開く</span>
              </button>
            </div>
          </section>
        </motion.div>
      )}

      {/* ====================================================================
          CHAPTER 4: データを守るバックアップと復元
         ==================================================================== */}
      {activeChapter === 'backup' && (
        <motion.div
          key="ch-backup"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-4"
        >
          <section className="card-editorial rounded-2xl p-4 sm:p-5 space-y-4">
            <h2 className="text-base sm:text-lg font-bold text-ink text-balance">
              第4章: バックアップと復元
            </h2>
            <p className="text-xs sm:text-sm text-ink-muted leading-relaxed text-pretty">
              学習履歴を守るため、端末保存・自動保存履歴・バックアップファイルの3重保護を備えています。
            </p>

            <div className="space-y-2.5 text-xs">
              <div className="rounded-xl border border-border bg-elevated p-3.5 space-y-1">
                <div className="font-bold text-ink flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-success shrink-0" aria-hidden="true" />
                  <span>自動保存履歴（直近3回分）</span>
                </div>
                <p className="text-ink-muted leading-relaxed text-pretty">
                  演習完了時や日次で復元ポイントを自動保存します。設定の「同期・データ」からいつでも戻せます。
                </p>
              </div>

              <div className="rounded-xl border border-border bg-elevated p-3.5 space-y-1">
                <div className="font-bold text-ink flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-brand shrink-0" aria-hidden="true" />
                  <span>完全バックアップ書き出し（トークン除外）</span>
                </div>
                <p className="text-ink-muted leading-relaxed text-pretty">
                  全教材と学習履歴を1ファイルに保存できます。トークンは含まれないためクラウドへの退避も安全です。
                </p>
              </div>

              <div className="rounded-xl border border-border bg-elevated p-3.5 space-y-1">
                <div className="font-bold text-ink flex items-center gap-1.5">
                  <Database className="h-4 w-4 text-brand shrink-0" aria-hidden="true" />
                  <span>旧版データからの無損失移行</span>
                </div>
                <p className="text-ink-muted leading-relaxed text-pretty">
                  旧版 StudyShelf（v2.0.0）のバックアップや単元ファイルもそのまま無損失で取り込めます。
                </p>
              </div>
            </div>

            <div className="flex sm:justify-end">
              <button
                type="button"
                onClick={() => {
                  playTapSound();
                  openSettings('sync');
                }}
                className="w-full sm:w-auto sm:min-w-[180px] min-h-[44px] px-4 rounded-xl border border-border bg-elevated hover:border-brand/50 text-ink text-xs font-bold inline-flex items-center justify-center gap-1.5"
              >
                <Database className="h-4 w-4 text-brand shrink-0" aria-hidden="true" />
                <span>バックアップ画面を開く</span>
              </button>
            </div>
          </section>
        </motion.div>
      )}

      {/* ====================================================================
          CHAPTER 5: よくある質問（Q&A）
         ==================================================================== */}
      {activeChapter === 'faq' && (
        <motion.div
          key="ch-faq"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-3"
        >
          <section className="card-editorial rounded-2xl p-4 sm:p-5 space-y-3">
            <h2 className="text-base sm:text-lg font-bold text-ink text-balance">
              第5章: よくある質問（Q&amp;A）
            </h2>
            <div className="space-y-2.5">
              {FAQ_ITEMS.map((item) => {
                const open = openFaqIds.has(item.id);
                return (
                  <div
                    key={item.id}
                    className="rounded-xl border border-border bg-elevated overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => toggleFaq(item.id)}
                      aria-expanded={open}
                      className="w-full min-h-[48px] px-3.5 py-3 text-left flex items-center justify-between gap-3 hover:bg-surface/60 transition-colors"
                    >
                      <span className="text-xs sm:text-sm font-bold text-ink leading-snug text-pretty">
                        Q. {item.q}
                      </span>
                      {open ? (
                        <ChevronUp className="h-4 w-4 text-ink-muted shrink-0" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-4 w-4 text-ink-muted shrink-0" aria-hidden="true" />
                      )}
                    </button>
                    {open && (
                      <div className="px-3.5 pb-3.5 pt-2 text-xs text-ink-muted leading-relaxed text-pretty border-t border-border/70 bg-surface/50">
                        {item.a}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </motion.div>
      )}
    </div>
  );
}
