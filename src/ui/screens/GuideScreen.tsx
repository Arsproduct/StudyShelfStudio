// Dedicated In-App Guide Screen (5 Chapters + Q&A)
// Context-directable from every screen's "?" button, Analytics card, and Home onboarding banner.
// Chapter 1 includes a 1-tap copyable Antigravity material creation request prompt.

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
  Sparkles,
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
  fullTitle: string;
  icon: typeof BookOpen;
}

const CHAPTERS: readonly ChapterTabDef[] = [
  {
    id: 'materials',
    num: '1',
    shortTitle: '教材作成',
    fullTitle: '第1章：教材の作り方・入れ方',
    icon: FileJson2,
  },
  {
    id: 'study',
    num: '2',
    shortTitle: '学習のコツ',
    fullTitle: '第2章：毎日の学習・復習のコツ',
    icon: BookOpen,
  },
  {
    id: 'sync',
    num: '3',
    shortTitle: 'スマホ同期',
    fullTitle: '第3章：PC ⇄ スマホの同期と引き継ぎ',
    icon: Cloud,
  },
  {
    id: 'backup',
    num: '4',
    shortTitle: 'バックアップ',
    fullTitle: '第4章：データを守るバックアップと復元',
    icon: Database,
  },
  {
    id: 'faq',
    num: '5',
    shortTitle: 'よくある質問',
    fullTitle: '第5章：よくある質問（Q&A）',
    icon: HelpCircle,
  },
];

const FAQ_ITEMS: ReadonlyArray<{ id: string; q: string; a: string }> = [
  {
    id: 'public-leak',
    q: '自分が作った教材や教科書の画像がネット上に公開されてしまいませんか？',
    a: 'ご安心ください。PC 側の作業フォルダ（incoming_units/ と output_units/）は公開リポジトリから除外されており、同期先もあなた専用の「非公開（Private）リポジトリ」です。アプリから取り込んだ教材や学習履歴が一般公開されることはありません。',
  },
  {
    id: 'offline',
    q: '電車の中や飛行機など、オフライン環境でも使えますか？',
    a: 'はい、完全オフラインで動作します。スマホのホーム画面に追加しておけば、数式表示・グラフ描画・講義の暗記シート・演習・復習のすべてが通信なしで快適に使えます。オンラインに戻ったタイミングで自動的にクラウド同期されます。',
  },
  {
    id: 'score-drop',
    q: '通常の演習や復習で間違えると、実力スコアやランクは下がりますか？',
    a: 'いいえ、通常の単元演習やスマート復習では、何度間違えても実力スコアやランクは絶対に下がりません。ミスを恐れずに挑戦してください。本格的な実力測定を行いたいときだけ、書籍詳細画面の「実力判定テスト」を受ける仕組みです。',
  },
  {
    id: 'review-pileup',
    q: 'しばらく勉強できなくて、復習問題が大量に溜まってしまいました。',
    a: '復習ハブの「リハビリ優先」モード（既定）と「1セッション10問上限」を使えば大丈夫です。完全に忘れた問題で詰まらないよう、「今復習すればすぐ思い出せる問題」から少しずつテンポ良く立て直せます。',
  },
  {
    id: 'edit-question',
    q: '取り込んだ問題に誤字や解説の補足を見つけたら、アプリ上で直せますか？',
    a: 'はい。書籍詳細の各単元にある「問題一覧・インライン編集」または復習ハブの各問題カードの「問題編集」ボタンから、問題文・選択肢・正解・解説をその場で修正して保存できます（同期にも反映されます）。',
  },
  {
    id: 'device-change',
    q: 'スマホを機種変更したり、PC とスマホを両方使いたいときはどうすればいいですか？',
    a: '設定の「同期・データ」タブでクラウド同期をオンにしておき、「スマホ ⇄ PC 同期設定の引き継ぎ」から暗号化コード・QRコードを生成すれば、新しい端末でも長いトークンを手打ちせずに1分で同期を引き継げます。',
  },
];

function buildAntigravityRequestPrompt(
  bookName: string,
  unitName: string,
  questionCount: string,
): string {
  const safeBook = bookName.trim() || '（例：アトキンス物理化学 上）';
  const safeUnit = unitName.trim() || '（例：第3章 3.1 反応速度式）';
  const safeCount = questionCount.trim() || '12';

  return [
    '`.agent/skills/create-studyshelf-unit/SKILL.md` の公式プロトコル（Stage 1 → Stage 2 → Stage 3）に従って、StudyShelf Studio v3.0.0 の単元 JSON を作成してください。',
    '',
    '【教材情報】',
    `- 入力ソース: \`incoming_units/\` に配置した資料・画像`,
    `- 書籍名: ${safeBook}`,
    `- 対象単元・ページ範囲: ${safeUnit}`,
    `- 目標問題数: ${safeCount}問（講義カード 5〜8枚＋理解・適用・分析重視の良問）`,
    `- 出力先: \`output_units/\` 配下に完成 JSON を保存（公開リポジトリへは絶対に commit / push しないこと）`,
    '',
    '【必須品質ゲート】',
    '1. Stage 1：元ソースの根拠メモ（事実・数式・条件・ページ）を整理して講義＋作問。数式は KaTeX、図表参照は必ず「下図」「下表」を使用。',
    '2. Stage 2：`node scripts/validate_unit.mjs output_units/<file>.json` でエラー0・警告0・100点を達成。',
    '3. Stage 3：作問履歴を見ない独立コンテキストでブラインド解答テスト・元ソース事実照合・前提条件攻撃・認知レベル審査・難易度校正の5チェックを実施し、NGがあれば修正して再検品。',
    '4. 全5チェック合格後、`quality_audit`（`auditor_mode: "independent_blind"`）を記録し、`node scripts/validate_unit.mjs output_units/<file>.json --require-audit` の `[PASS]` を確認してファイルパスと査読結果を報告してください。',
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
  const [promptCount, setPromptCount] = useState('12');
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [showPromptText, setShowPromptText] = useState(false);
  const [openFaqIds, setOpenFaqIds] = useState<ReadonlySet<string>>(
    () => new Set(['public-leak', 'score-drop']),
  );

  useEffect(() => {
    setActiveChapter(initialChapter);
  }, [initialChapter]);

  const antigravityPrompt = useMemo(
    () => buildAntigravityRequestPrompt(promptBookName, promptUnitName, promptCount),
    [promptBookName, promptUnitName, promptCount],
  );

  const handleCopyPrompt = async () => {
    playTapSound();
    hapticTap();
    const ok = await copyText(antigravityPrompt);
    if (ok) {
      setCopiedPrompt(true);
      playCorrectSound();
      hapticSuccess();
      pushToast('Antigravity 用の教材作成プロンプトをコピーしました', 'success');
      window.setTimeout(() => setCopiedPrompt(false), 2600);
    } else {
      setShowPromptText(true);
      pushToast('コピーに失敗したため、下のテキスト欄から手動コピーしてください', 'warning');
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
            使い方ガイド
          </h1>
          <p className="text-[11px] text-ink-muted truncate">
            教材づくり・学習のコツ・スマホ同期・Q&amp;Aをまとめて確認
          </p>
        </div>
      </header>

      {/* 5-Chapter Navigation Pills (Mobile 2+3 wrap grid / Desktop 5-col, all 44px+) */}
      <div
        role="tablist"
        aria-label="使い方ガイドの章"
        className="grid grid-cols-2 sm:grid-cols-5 gap-2"
      >
        {CHAPTERS.map((ch, idx) => {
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
              className={`min-h-[44px] px-2.5 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
                idx === CHAPTERS.length - 1 ? 'col-span-2 sm:col-span-1' : ''
              } ${
                active
                  ? 'bg-brand text-white border-brand shadow-xs'
                  : 'bg-surface border-border text-ink-muted hover:text-ink hover:border-border-strong'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">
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
              <div className="inline-flex items-center gap-1.5 text-xs font-bold text-brand">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>いちばん安全で迷わない基本フロー</span>
              </div>
              <h2 className="text-base sm:text-lg font-bold text-ink">
                第1章：教材の作り方・入れ方
              </h2>
              <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
                PC の Antigravity で高品質な教材データ（JSON）を作成・独立査読し、アプリから取り込んで同期するだけで、スマホでもすぐに学習できます。
              </p>
            </div>

            <ol className="space-y-3">
              {[
                {
                  step: '1',
                  title: 'PC の incoming_units/ に資料や画像を置く',
                  body: '教科書・参考書のページ写真やテキストメモを incoming_units/ フォルダに入れます。このフォルダは公開リポジトリから除外されているため安心です。',
                },
                {
                  step: '2',
                  title: '下の定型プロンプトをコピーして Antigravity に送る',
                  body: 'Antigravity が自動で「講義＆作問 → 機械チェック（100点合格）→ 独立ブラインド査読（5項目検証）」を実行し、完成ファイルを output_units/ に保存します。',
                },
                {
                  step: '3',
                  title: 'PC 版アプリの「教材を追加」からファイルを取り込む',
                  body: 'output_units/ の JSON ファイルを選ぶと、品質チェック済みバッジを確認して本棚に追加できます。複数ファイルの一括取り込みにも対応しています。',
                },
                {
                  step: '4',
                  title: '設定画面で「今すぐ同期」を押してスマホへ配信',
                  body: '非公開リポジトリ経由でスマホへ安全に届きます。スマホ版を開けばそのままオフラインでも学習スタートできます。',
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
                    <div className="text-xs sm:text-sm font-bold text-ink">{item.title}</div>
                    <p className="text-xs text-ink-muted leading-relaxed">{item.body}</p>
                  </div>
                </li>
              ))}
            </ol>

            <div className="rounded-xl border border-success/30 bg-success-soft/70 p-3 flex items-start gap-2.5 text-xs text-success">
              <Lock className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <p className="leading-relaxed">
                <strong>プライバシー保護：</strong>
                <code className="font-mono">incoming_units/</code> と{' '}
                <code className="font-mono">output_units/</code> は公開リポジトリに追跡されない設定になっています。教材データは非公開の同期先だけに安全に保管されます。
              </p>
            </div>
          </section>

          {/* Built-in 1-Tap Copyable Antigravity Request Prompt Card */}
          <section className="card-editorial rounded-2xl p-4 sm:p-5 space-y-4 border-brand/30">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-brand shrink-0" aria-hidden="true" />
                <h3 className="text-sm sm:text-base font-bold text-ink">
                  Antigravity 教材作成・定型依頼プロンプト
                </h3>
              </div>
              <p className="text-xs text-ink-muted leading-relaxed">
                そのままコピーして Antigravity に送るだけで、独立査読まで含めた高品質な教材が完成します（書籍名・単元名を入れてからコピーすることもできます）。
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <label className="space-y-1">
                <span className="text-[11px] font-bold text-ink-muted">書籍名（任意）</span>
                <input
                  type="text"
                  value={promptBookName}
                  onChange={(e) => setPromptBookName(e.target.value)}
                  placeholder="例：有機化学の基礎"
                  className="w-full min-h-[44px] px-3 rounded-xl border border-border bg-elevated text-xs text-ink placeholder:text-ink-subtle focus:outline-none focus:border-brand"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] font-bold text-ink-muted">単元・ページ（任意）</span>
                <input
                  type="text"
                  value={promptUnitName}
                  onChange={(e) => setPromptUnitName(e.target.value)}
                  placeholder="例：第2章 2.1 p.34-42"
                  className="w-full min-h-[44px] px-3 rounded-xl border border-border bg-elevated text-xs text-ink placeholder:text-ink-subtle focus:outline-none focus:border-brand"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] font-bold text-ink-muted">問題数の目安</span>
                <input
                  type="number"
                  min={5}
                  max={30}
                  value={promptCount}
                  onChange={(e) => setPromptCount(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-border bg-elevated text-xs text-ink tabular-nums focus:outline-none focus:border-brand"
                />
              </label>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => void handleCopyPrompt()}
                className="min-h-[48px] px-5 rounded-xl bg-brand hover:bg-brand-hover text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 shadow-xs transition-colors"
              >
                {copiedPrompt ? (
                  <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <Copy className="h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span>
                  {copiedPrompt ? 'コピーしました！' : '依頼プロンプトを1タップコピー'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  playTapSound();
                  setShowPromptText((v) => !v);
                }}
                className="min-h-[48px] px-3.5 rounded-xl border border-border bg-elevated hover:border-border-strong text-xs font-semibold text-ink-muted hover:text-ink inline-flex items-center gap-1.5"
              >
                <span>{showPromptText ? '本文を閉じる' : 'プロンプト本文を確認'}</span>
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
                aria-label="Antigravity 教材作成依頼プロンプト"
                className="w-full rounded-xl border border-border bg-elevated p-3 text-[11px] font-mono text-ink leading-relaxed focus:outline-none"
              />
            )}

            <div className="pt-2 border-t border-border flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs text-ink-muted">
                完成した JSON ファイルがお手元にありますか？
              </span>
              <button
                type="button"
                onClick={() => {
                  playTapSound();
                  openWorkflow('import');
                }}
                className="min-h-[44px] px-4 rounded-xl bg-brand-soft hover:bg-brand/15 border border-brand/30 text-brand text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>教材を追加画面を開く</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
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
            <h2 className="text-base sm:text-lg font-bold text-ink">
              第2章：毎日の学習・復習のコツ
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl border border-border bg-elevated p-4 space-y-1.5">
                <div className="text-xs font-bold text-brand">1. アクティブ講義で理解を固める</div>
                <p className="text-xs text-ink-muted leading-relaxed">
                  「暗記シート」をオンにすると重要語句が隠れ、タップで1つずつ確認できます。移動中は音声読み上げ機能で耳から復習するのも効果的です。
                </p>
              </div>

              <div className="rounded-xl border border-border bg-elevated p-4 space-y-1.5">
                <div className="text-xs font-bold text-brand">2. 正解時の手応えを正直に選ぶ</div>
                <p className="text-xs text-ink-muted leading-relaxed">
                  解説シート下部の「迷った / できた / 楽勝」を選ぶと、あなたの記憶の定着に合わせて最適な復習タイミングが自動計算されます。
                </p>
              </div>

              <div className="rounded-xl border border-border bg-elevated p-4 space-y-1.5">
                <div className="text-xs font-bold text-brand">3. 復習が溜まっても「リハビリ優先」で安心</div>
                <p className="text-xs text-ink-muted leading-relaxed">
                  1回の復習を10問に区切り、「思い出しやすい問題」から先に消化するリハビリ優先方式を採用しています。無理なく毎日続けられます。
                </p>
              </div>

              <div className="rounded-xl border border-border bg-elevated p-4 space-y-1.5">
                <div className="text-xs font-bold text-brand">4. 努力と実力の2軸でモチベーション維持</div>
                <p className="text-xs text-ink-muted leading-relaxed">
                  連続学習日数（7日ごとに自動で「フリーズ」を最大2個付与）と、通常演習では絶対に下がらない 0〜1000 点スコア＋8段階ランクで成長が見えます。
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-border bg-surface p-3.5 text-xs text-ink-muted space-y-1">
              <div className="font-bold text-ink">裏側で動いている学習科学エンジン</div>
              <p className="leading-relaxed">
                復習スケジューリングには最新の記憶モデル <strong>FSRS v5</strong>（目標定着率の調整可）を、書籍詳細の「実力判定テスト」には正誤に応じて問題難易度を適応選定する{' '}
                <strong>IRT-CAT（項目反応理論ベース適応テスト）</strong> を採用しています。
              </p>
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
            <h2 className="text-base sm:text-lg font-bold text-ink">
              第3章：PC ⇄ スマホの同期と引き継ぎ
            </h2>
            <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
              あなた専用の GitHub 非公開リポジトリを使うことで、維持費ゼロ・7日失効なしで PC とスマホの教材・学習履歴を安全に双方向同期できます。
            </p>

            <ol className="space-y-2.5 text-xs text-ink-muted">
              <li className="rounded-xl border border-border bg-elevated p-3.5 space-y-1">
                <div className="font-bold text-ink">① 最初の1台（PC またはスマホ）で同期を設定</div>
                <p className="leading-relaxed">
                  GitHub で非公開（Private）リポジトリを1つ作成し、そのリポジトリの読み書き権限だけのアクセストークンを発行して、設定画面の「同期・データ」タブに入力・保存します。
                </p>
              </li>
              <li className="rounded-xl border border-border bg-elevated p-3.5 space-y-1">
                <div className="font-bold text-ink">② もう1台の端末へ暗号化コード／QR で簡単引き継ぎ</div>
                <p className="leading-relaxed">
                  設定画面の「スマホ ⇄ PC 同期設定の引き継ぎ」で任意の合言葉（4文字以上）を入れてコード・QRコードを作成します。もう1台の端末で読み取って同じ合言葉を入れるだけで、長いトークンを手打ちせずに設定完了です。
                </p>
              </li>
              <li className="rounded-xl border border-border bg-elevated p-3.5 space-y-1">
                <div className="font-bold text-ink">③ 自動マージで両方の学習履歴を安全に統合</div>
                <p className="leading-relaxed">
                  通勤中にスマホで解いた記録と、帰宅後に PC で取り込んだ新教材は、起動時や演習完了時に自動で統合されます（手動で「今すぐ同期」もいつでも実行可能です）。
                </p>
              </li>
            </ol>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  playTapSound();
                  openSettings('sync');
                }}
                className="min-h-[44px] px-4 rounded-xl bg-brand hover:bg-brand-hover text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Settings className="h-4 w-4" aria-hidden="true" />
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
            <h2 className="text-base sm:text-lg font-bold text-ink">
              第4章：データを守るバックアップと復元
            </h2>
            <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
              大切な学習履歴が消えないよう、端末内保存・自動スナップショット・完全バックアップファイルの3重の安全網を備えています。
            </p>

            <div className="space-y-2.5 text-xs">
              <div className="rounded-xl border border-border bg-elevated p-3.5 space-y-1">
                <div className="font-bold text-ink flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-success shrink-0" aria-hidden="true" />
                  <span>自動スナップショット（直近3世代）</span>
                </div>
                <p className="text-ink-muted leading-relaxed">
                  演習完了や日次タイミングで端末内に直近3世代の復元ポイントを自動保存します。万一誤操作しても「設定 → 同期・データ」から1タップで戻せます。
                </p>
              </div>

              <div className="rounded-xl border border-border bg-elevated p-3.5 space-y-1">
                <div className="font-bold text-ink flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-brand shrink-0" aria-hidden="true" />
                  <span>完全バックアップ書き出し（秘密トークン除外）</span>
                </div>
                <p className="text-ink-muted leading-relaxed">
                  全教材・復習履歴・スコアを改ざん検知チェック付きの1ファイル（<code className="font-mono">.studyshelf.json</code>）として保存できます。GitHub アクセストークン等の秘密情報は一切含まれないため、Google Drive や iCloud へ安心して退避できます。
                </p>
              </div>

              <div className="rounded-xl border border-border bg-elevated p-3.5 space-y-1">
                <div className="font-bold text-ink flex items-center gap-1.5">
                  <Database className="h-4 w-4 text-brand shrink-0" aria-hidden="true" />
                  <span>旧版（v2.0.0）データからの無損失移行</span>
                </div>
                <p className="text-ink-muted leading-relaxed">
                  従来の StudyShelf（v2.0.0）で書き出したバックアップ JSON や単元 JSON も、「バックアップから復元」や「教材を追加」からそのまま無損失で移行できます。
                </p>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  playTapSound();
                  openSettings('sync');
                }}
                className="min-h-[44px] px-4 rounded-xl border border-border bg-elevated hover:border-brand/50 text-ink text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Database className="h-4 w-4 text-brand" aria-hidden="true" />
                <span>バックアップ・復元画面を開く</span>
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
            <h2 className="text-base sm:text-lg font-bold text-ink">
              第5章：よくある質問（Q&amp;A）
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
                      <span className="text-xs sm:text-sm font-bold text-ink leading-snug">
                        Q. {item.q}
                      </span>
                      {open ? (
                        <ChevronUp className="h-4 w-4 text-ink-muted shrink-0" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-4 w-4 text-ink-muted shrink-0" aria-hidden="true" />
                      )}
                    </button>
                    {open && (
                      <div className="px-3.5 pb-3.5 pt-1 text-xs text-ink-muted leading-relaxed border-t border-border/70 bg-surface/50">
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
