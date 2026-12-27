# SPEC.md — StudyShelf Studio（スタディサプリ型・次世代アダプティブ学習プラットフォーム）設計仕様書 v3.1（確定版）

> **確定履歴**: Pre-Flight 1A〜1B（v2.0 確定）および Phase 0〜15（v3.0）を経て、全面監査に基づく **①全画面UI/UXデザイン憲法適用＆自然な日本語統一（v3.1）**、**②実力判定動的コース・未着手チェックリスト修正・ページ表記＆テーマ粒度3層対策**、**③教材制作の「問題数自動最適化（おまかせモード）」**、**④PWA 自動更新＆バージョン確認・安全キャッシュ更新** を統合した v3.1 確定仕様書です。

## 0. プロダクトビジョンと確定設計方針
従来の単一HTML版（`StudyShelf.html` v2.0.0）の課題をすべて解消し、**スマホ片手操作での圧倒的な学習快感**・**科学的な定着効率（FSRS v5）**・**Antigravity の3段階独立査読パイプラインで商用試験品質の教材を安全に量産できるワークフロー**・**データ消失ゼロのGitHub分割同期＆ローカル保護**を商用レベルで統合する **Local-First PWA（GitHub Pages 最適化＋将来の Capacitor 拡張対応）**。

| 領域 | 確定仕様（v3.0） |
| :--- | :--- |
| **ビジュアル＆操作感** | **スタディサプリ × Notion × Linear 系**（知的モダン・エディトリアル、4タブ常設ナビ、ライト/ダーク手動＆OS切替、KaTeX数式、構造化チャート、シームレス解説ボトムシート、TTS音声読み上げ、ハプティクス＆効果音、一般学習者向けの自然な日本語UI・WCAG AA準拠コントラスト・日本語禁則保護） |
| **継続×実力の2軸分離** | ①**継続記録**（デイリーリング・ストリーク＆フリーズ最大2個・XP・単元冠バッジ）＋②**書籍スコア**（通常演習で下がらない0〜1000スコア＋統一ランク **`未判定 → Bronze → Silver → Gold → Platinum → Diamond → Master → Grandmaster`** ＋透明な昇格条件＋総問題数に応じた動的コース実力判定テスト） |
| **復習エンジン** | **FSRS v5**（19パラメータ完全実装）＋片手テンポ重視の日本語評価（中央大ボタン「できた」／左右「迷った」「楽勝」／不正解自動「次へ進む・再復習」）＋**「思い出しやすい順」キュー＆1回10/20問上限** |
| **Antigravity 単一教材工場** | **公式スキル `.agent/skills/create-studyshelf-unit/SKILL.md`** による3段階プロトコル（**問題数おまかせ自動最適化〔軽め6〜9問 / 標準10〜14問 / 濃密15〜18問、講義4〜8枚〕**・Stage 1 根拠メモ付き作問 → Stage 2 強化版 `validate_unit.mjs` 0件合格 → Stage 3 作問履歴を見ない独立ブラインド解答テスト＆5チェック敵対的査読→`quality_audit`記録→`--require-audit`合格）。アプリ側「教材を追加」画面はファイル読込＆貼付に一本化し、取り込み時に「独立査読・品質チェック済み（5/5）」を表示 |
| **アプリ内ガイド＆整理された設定** | **専用 `GuideScreen`（5章＋Q&A＋第1章に「おまかせ」既定の1タップコピー定型プロンプト内蔵）** を3入口（各画面右上`?`・分析タブのカード・ホーム初回案内バナー）から即表示。**設定画面は3カテゴリタブ（学習・表示／同期・データ／教材管理）**＋接続設定＆技術詳細の折りたたみ＋**スマホ⇄PC双方向引き継ぎ**＋最下部に**アプリバージョン表示＆データ非破壊キャッシュ更新ボタン** |
| **3-2-1 データ保護＆PWA更新** | Tier 1: Dexie + `persist()` + ローカル3世代自動保存履歴 ／ Tier 2: **GitHub Private Repo（ファイル分割同期）＆ Secret Gist 同期**＋スマホ⇄PC双方向暗号引き継ぎコード/オフラインQR ／ Tier 3: 整合性チェック付き完全バックアップ（秘密鍵除外）＋実測済み v2.0.0 無損失インポーター。PWA は `registerType: 'autoUpdate'` + `skipWaiting` + `clientsClaim` + `cleanupOutdatedCaches` に加え、起動・フォアグラウンド復帰時の自動SW更新確認と設定画面からの安全キャッシュ更新に対応 |

---

## 1. 商用グレードUI/UX ＆ 画面アーキテクチャ（4タブ＋フルスクリーン学習）

### 1.1 デザインシステム（`src/index.css` & `src/ui/`）
- **ビジュアルトーン**: 「知的で洗練されたモダン・エディトリアル（スタディサプリ ENGLISH × Notion × Linear）」
  - **ライトモード**: スノーグレー背景 `#F5F7FB`・純白カード `#FFFFFF`・繊細ボーダー `#E2E8F0`・コバルトブルー主軸 `#1D4ED8`・エメラルド正答 `#059669`・コーラル誤答 `#E11D48`・アンバー注意 `#D97706`。
  - **ダークモード**: ディープスレート `#0B1120`・サーフェス `#111827`・エレベート `#1E293B`・Tailwind v4 `@custom-variant dark (&:where(.dark, .dark *));` による **システム追従 / ライト / ダークの完全手動切替**。
- **タイポグラフィ ＆ 数式**:
  - 日本語可読性重視（`Inter`, `Noto Sans JP`, `Hiragino Sans`, `Yu Gothic UI`）、数字は `tabular-nums`。
  - 数式・化学式（`$\text{SiO}_2$`, `$\text{TO}_{4/2}$`, `$\Delta H$` 等）はコア **`katex`** 直接呼び出し＋ローカル `.woff2` フォント同梱で完全オフライン・ネイティブ品質描画。
  - **3段階安全描画パイプライン（`MathText.tsx`）**: `① $$...$$ / $...$ トークン退避 → ② 純粋TSホワイトリストHTMLサニタイズ → ③ katex.renderToString 復帰`。不等号（`$` 内の `<`, `>`）を壊さず XSS を完全に遮断する。
- **操作感（Mobile-First）**:
  - すべての主要タップ領域は **44×44px 以上**、親指ゾーン（画面下部）に主要CTAを固定。
  - **`motion`（`motion/react`）** による60fpsの自然なバネ物理遷移・正誤フィードバック・ドラッグ展開可能ボトムシート。
  - `src/platform/` 経由のハプティクス（`navigator.vibrate`）＆ 洗練 Web Audio API サウンド（マリンバ/ベル系、ON/OFF・音量調整可）。

### 1.2 4タブ常設ボトムナビゲーション
1. **ホーム（Today）**:
   - **今日のミッションカード**：デイリー目標リング（既定10問・5〜30問で変更可）・連続学習ストリーク炎アイコン＆残りフリーズ数（最大2個）。
   - **ワンタップ再開ボタン**：「前回の続きから（書籍名・単元名）」を1秒で再開。
   - **今日のスマート復習カード**：FSRSが算出した「今すぐ復習すべき問題数」＋1セッション（10/20問）即スタートボタン。
   - **今週の学習アクティビティ（7日間バー）**＆クイックアクセス。
2. **本棚（Library）**:
   - 登録書籍のプレミアムカバーカード（テーマカラー・実力スコア 0〜1000・統一ティアエンブレム・進捗バー・最終学習日）。
   - **書籍詳細＝学習ロードマップ画面**（スタディサプリ型）：
     - 書籍実力スコア（0〜1000）＆統一ティア（`Unranked`〜`Grandmaster`）・**透明な昇格チェックリスト（次ティアまでの3指標＋プログレスバー）**・**実力判定テスト（IRT-CAT 10/20/30問）**。
     - 4構造（`flat` / `chapter_only` / `chapter_unit` / `part_chapter_unit`）対応のビジュアル単元ロードマップ（未着手→講義済→演習中→マスター冠の4段階状態）。
   - 右上「＋教材を追加」から **インポート＆品質検品スタジオ** へ即アクセス。
3. **復習（Review Hub）**:
   - **FSRS統合スマート復習**（最優先の「今日の復習キュー」を1タップ開始、1セッション上限設定＆溜まりすぎ時の**リハビリ優先モード**切替可）。
   - クイックフィルタ：「今日期限（想起率低下）」「直近ミス」「高難度（Lv.75+）」「書籍別」「概念タグ別」。
   - 各問題カードに **現在の予測記憶率（例：`記憶率 64%`）** と次回予定日を表示（手動リセット／マスター除外も1タップ）。
4. **分析 ＆ ツール（Analytics / Studio）**:
   - **3つのクイックアクセスカード**：「教材を追加」「設定・同期」「使い方ガイド」。
   - **学習カレンダーヒートマップ**（GitHub草スタイルで継続を可視化）。
   - **概念タグ別・書籍別 弱点チャート**（苦手な分野をタップしてそのまま集中演習へ）。
5. **専用 使い方ガイド画面（`GuideScreen`）**:
   - **5章構成**（第1章：教材の作り方・入れ方／第2章：毎日の学習・復習のコツ／第3章：PC ⇄ スマホの同期と引き継ぎ／第4章：データを守るバックアップと復元／第5章：よくある質問 Q&A）。
   - **第1章内蔵の定型依頼プロンプト**：書籍名・単元・問題数を任意調整でき、1タップコピーでそのまま Antigravity へ教材制作＆独立査読を依頼可能。
   - **3入口導線**：①各画面右上の `?` ボタン（コンテキスト直行） ②分析タブの「使い方ガイド」カード ③ホーム画面の初回案内バナー（閉じる記憶付き）。
6. **設定画面（`SettingsScreen`・3カテゴリタブ）**:
   - **学習・表示タブ**：外観テーマ・効果音・振動・読み上げ速度・1日の目標問題数・復習の目標定着率。
   - **同期・データタブ**：クラウド同期サマリー＆「今すぐ同期」＋**接続設定の折りたたみ**、**スマホ ⇄ PC 双方向引き継ぎ（暗号コード＆オフラインQR）**、完全バックアップ書き出し・復元＆直近3回分自動保存履歴、**端末ストレージ・技術情報の折りたたみ**。
   - **教材管理タブ**：教材追加ショートカット・登録教材のタイトル/略称/テーマカラー編集・論理削除。

### 1.3 アクティブ講義モード（スタディサプリ型「受動→能動」変換）
- 全講義カードに以下を搭載：
  - **タップ伏せ字（Cloze Mask）**：重要キーワード（`<mark>` タグまたは `cloze_terms`）をタップでめくる暗記シートモード切替。
  - **構造化図解＆比較表**：KaTeX数式・構造化チャート（タップ拡大ライトボックス）・比較表を美しく表示。
  - **カード内ミニ確認（Micro-Check）**：各カード末尾に任意設定の1タップ○×／2択ミニ確認を挟み、能動想起で記憶定着を促進。
  - **音声読み上げ（TTS・Web Speech API）**：再生/一時停止・速度調整（`0.8x / 1.0x / 1.25x / 1.5x / 1.75x`）・自動次カード読み上げ対応で移動中の耳学習をサポート。
  - 左右スワイプ・下部親指ボタン・キーボード矢印で軽快に操作可能。

### 1.4 ストレスゼロ高速演習＆シームレス解説体験
- **全7出題形式を完全実装**：
  1. `single_choice`（単一選択・4択等）
  2. `multi_select`（複数選択・選択数明示）
  3. `true_false`（根拠・訂正付き○×）
  4. `cloze_choice`（文脈穴埋めタップ `[[1]]` 形式）
  5. `ordering`（タップ積上げ並び替え）
  6. `matching`（左右ペア結び）
  7. `short_recall`（自己採点フラッシュ型：用語・数式・反応式を思い浮かべてめくる上級モード）
- **図表表示ルール（位置ズレ完全根絶）**：
  - 必ず `prompt_html`（問題文）が上、`stimulus`（図表）がその下に描画される。
  - `stimulus` は以下の統一4タイプをサポート（チャットAIの1発合格率を最大化するため簡素かつ表現力豊かに集約）：
    - `xy_plot`: **統一座標チャート**（`line` / `curve` / `scatter` / `energy_diagram` を共通の軸設定・複数系列 `points`・水平/垂直参照線・テキスト注釈 `annotations` で表現し、アプリが商用レスポンシブSVGで自動描画＋タップ拡大）
    - `bar`: **構造化棒グラフ**（カテゴリ比較・グループ比較・値ラベル・タップ拡大）
    - `table`: モバイル最適化比較表（KaTeX対応）
    - `svg`: サニタイズ済みSVG（既存v2.0.0完全互換＋特殊模式図用）
- **シームレス解答＆解説フロー（片手テンポ最優先）**：
  - 解答した瞬間、**問題と選択肢の正誤ハイライトを上部に残したまま、下部から滑らかな「解説ボトムシート（ドラッグで全画面展開可）」がせり上がる**。
  - 解説シート内には **①結論・根拠（`core`） ②誤答の反証（`distractor_analysis`） ③類題の判断軸（`takeaway`） ④出典ページ（`source_page`）** を整理表示。
  - 下部アクションバーに **片手テンポ重視の FSRS 明示評価ボタン** を配置（各ボタンにFSRS算出の次回間隔目安を小さく併記）：
    - **正解時**: 左に控えめな **「迷った (Hard)」**、中央メイン大ボタン **「できた (Good)」**、右に控えめな **「楽勝 (Easy)」**（親指1タップで即次へ進行・誤爆ゼロ）。
    - **不正解時**: 中央メイン大ボタン **「次へ・再復習 (Again)」** で自動的にFSRS再学習キューへ。

---

## 2. 科学的な学習エンジン（`src/domain/`）

### 2.1 FSRS v5 間隔反復スケジューラ（`src/domain/fsrs.ts`）
- **FSRS v5（19パラメータ）** を純粋 TypeScript で厳密実装（`State: New / Learning / Review / Relearning`、`Stability S`、`Difficulty D`、`Retrievability R(t, S) = (1 + F * t / S)^C`、目標記憶率デフォルト `0.90`・設定変更可）。
- **Anki地獄防止（リハビリ優先キュー＆セッション分割）**:
  - 1セッションの標準上限（既定 `10問` / `20問` 切替可）で心理的負荷を抑える。
  - 期限到達カードが溜まった場合（例：20問超）、忘却が進みすぎた死蔵カードで詰まらないよう **「リハビリ優先順（予測記憶率 `R` が `0.70〜0.89` の“今救えば戻るカード”優先 → 期限超過順）」** と「記憶率最低順（徹底復習）」を1タップ切替可能。
- 「苦手問題」と「復習リスト」を統合し、`R < targetRetention`・`lapses >= 1`・`difficulty >= 7.0` を一貫フィルタ管理。

### 2.2 2軸分離「継続 × 実力」モデル（`src/domain/ranking.ts` & `gamification.ts`）
1. **努力軸（絶対に下がらない・毎日続ける快感）**:
   - **デイリー目標**：1日あたりの目標問題数（既定10問、5〜30問で変更可）。達成でデイリーリング完成＋祝福演出。
   - **ストリーク ＆ フリーズ**：連続学習日数を記録。7日継続ごとに「ストリークフリーズ（最大2個保持）」を自動付与し、1日抜けても自動消費してストリークを保護。
   - **XP ＆ 単元マスタリー冠**：解答・講義完了・コンボ・パーフェクトでXP獲得＆レベルアップ。各単元に `未着手 / 学習中 / クリア（80%+） / マスター冠（全問FSRS定着）` を表示。
2. **実力軸（通常演習で絶対不減・透明な統一ティア＆1000点スコア）**:
   - **統一ティア（初回 `Unranked` ＋ 7段階＝計8ステージ）**:
     - **`Unranked`**（判定待ち）
     - **`Bronze`**（0〜249pt）
     - **`Silver`**（250〜399pt）
     - **`Gold`**（400〜549pt）
     - **`Platinum`**（550〜699pt）
     - **`Diamond`**（700〜829pt）
     - **`Master`**（830〜929pt）
     - **`Grandmaster`**（930〜1000pt）
   - **ミスを恐れず挑戦できるスコア設計**:
     - **通常単元演習・FSRS復習では実力スコアを絶対に下げない**（正解・定着による上昇および単元網羅率・FSRS定着率への貢献のみ反映）。
     - 実力スコアの本格的な引き上げ・精密測定は **「実力判定テスト（IRT-CAT 適応出題）」** と **単元網羅率・高難度正答率・FSRS定着率** の透明な複合条件で行う（判定テストでも極端な暴落を防ぎつつ、実力上昇を気持ちよく反映）。
   - **透明な昇格チェックリスト**: 書籍詳細画面に、次ティア昇格に必要な **3条件（例：実力スコア到達・単元網羅率・FSRS定着率/高難度正答率）** をプログレスバー付きで常時可視化。

---

## 3. Antigravity 単一パイプライン ＆ 独立・敵対的査読プロトコル（`src/workflow/` & `.agent/skills/`）

アプリ側の操作をシンプルにしつつ、教材品質を商用試験レベルへ引き上げるため、**教材制作は Antigravity の公式単一パイプラインへ一本化**し、アプリ側は **「ファイル読み込み＆テキスト貼り付け・品質チェック確認」** に特化する。

### 3.1 標準・安全な教材制作＆配信フロー（公開リポジトリ誤混入ゼロ）
1. **作業フォルダの厳格隔離（`.gitignore`）**:
   - `incoming_units/`（教科書画像・PDF・メモ）および `output_units/`（完成単元 JSON）・`reference/` はすべて `.gitignore` で除外し、公開リポジトリ（`StudyShelfStudio`）へ絶対に追跡・push されないようにする。
2. **公式3段階プロトコル（`.agent/skills/create-studyshelf-unit/SKILL.md`）**:
   - **Stage 1（根拠メモ付き講義・作問・悪問絶対禁止憲法）**: `incoming_units/` の資料から事実・数式・単位・前提条件を抽出し、KaTeX・伏せ字(`<mark>` / `cloze_terms`)・高品質2択 `micro_check`・統一図表（`xy_plot` / `bar` / `table` / `svg`）・3層解説付き v3.0.0 JSON を `output_units/` に生成。新規作成する出題形式は **完全自動採点可能な全6形式（`single_choice` / `multi_select` / `true_false` / `cloze_choice` / `ordering` / `matching`）** へ統一し、`short_recall` の新規作成を廃止（既存レンダラー・スキーマの後方互換は維持）。`true_false` は絶対語・メタ否定による誤文を禁止し具体的すり替え＆2問以上での `true`/`false` 分散を義務化。同一 `book_id` 内の `book.structure_type` 一貫性も強制する。
   - **Stage 2（強化版機械検品）**: `node scripts/validate_unit.mjs output_units/<file>.json` を実行し、既存ルールに加え新規9種の悪問根絶ルール（**`disallowed_short_recall`・`meta_negation_distractor`・`negation_asymmetry`・`hedge_asymmetry`・`choice_convergence_bias`・`correct_choice_length_bias`・`true_false_polarity_bias`・`ordering_linguistic_cue`・`card_verbatim_overlap`**）を含む全項目でエラー0・警告0・100点合格を達成。
   - **Stage 3（実測式・敵対的当て推量攻撃＋独立ブラインド査読 — 形骸化防止）**: 履歴遮断した独立サブエージェントにより、**Phase A-1（実測式・知識ゼロテスト勘攻撃）**（元ページ・正答・解説なしで文面のクセ・多数決・図表目視・接続語・クロスネタバレ・`micro_check` 突飛誤答だけで本気予想し、的中・2択以上消去・正誤文体的中が1問でもあれば無条件 MAJOR 全面リライト）→ **Phase A-2（元ページ参照の完全ブラインド解答＋化学的前提・絶対難易度・`structure_type` 一貫性監査）** → **Phase B（リライト後の再攻撃＋全JSON開封照合）** を実施し、全5チェック合格後に `quality_audit`（`auditor_mode: "independent_blind"`）を記録して **`node scripts/validate_unit.mjs output_units/<file>.json --require-audit`** で `[PASS]` を確認して完了。
3. **アプリ取込 ＆ スマホ配信**:
   - PC 版アプリの **「教材を追加」** 画面（`MaterialWorkflowScreen.tsx`）から `output_units/` の JSON をファイル選択／ドラッグ＆ドロップ（または貼付）で取り込む。
   - 取り込み確認モーダル（`ImportConfirmModal.tsx`）に **「独立査読・品質チェック済み（5 / 5 合格）」** バッジと5項目詳細を表示（未修復の指摘がある場合は1タップ自動修復・修正プロンプト＆パッチ自動差し替えも利用可能）。
   - 取り込み後、設定画面で **「今すぐ同期」** を押すだけで非公開リポジトリ経由でスマホへ安全に反映される。

---

## 4. 絶対にデータが途絶えない「3-2-1 鉄壁バックアップ＆同期」設計（`src/storage/`）

### 4.1 Tier 1：端末ローカル永続化（完全オフライン動作・唯一の正）
- **Dexie.js（IndexedDB）** に正規化テーブル（`books`, `units`, `reviewCards`, `studyLogs`, `dailyStats`, `snapshots`, `syncMeta`, `settings`）を格納。UIは `dexie-react-hooks` (`useLiveQuery`) でリアクティブ購読し、Zustand との二重管理を排する。
- 起動時に `navigator.storage.persist()` を自動要求し、ストレージ使用量と永続化ステータスを設定画面に表示。
- **ローカル3世代自動スナップショット**：セッション完了時または1日1回、整合性チェック済みスナップショットを直近3世代保持し1タップ復元可能。

### 4.2 Tier 2：GitHub 双方向自動同期（サーバー維持費ゼロ・7日失効なし）
Google Drive OAuth の煩雑なGCP構築・7日失効リスクを排し、最も堅牢で保守ゼロな **GitHub 同期の2モード** を完璧に作り込む：
1. **GitHub Private Repo 分割同期（最推奨・Antigravity教材自動配信対応）**:
   - Fine-grained PAT（単一プライベートリポジトリの Contents 読み書き権限のみ）と `owner/repo` を設定。
   - リポジトリ内を軽量にファイル分割保存：
     - `manifest.json`（書籍一覧・バージョン・デバイス最終同期時刻）
     - `books/<book_id>.json`（書籍メタデータ＋全単元JSON。変更時のみ更新。Antigravity教材工場から直接 `git push` してスマホへ配信可能！）
     - `progress/<device_id>.json`（端末ごとの `reviewCards`, `studyLogs`, `dailyStats`, `completedLectures`, `bookScores` — 超軽量・409競合ゼロ！）
   - 起動時・セッション完了時・オンライン復帰時に全 `progress/*.json` と `books/*.json` を読み込んで競合安全マージし、自端末の差分のみコミット。
2. **GitHub Secret Gist 同期（リポジトリ作成すら省きたい場合の超軽量モード）**:
   - Gist トークンと Gist ID だけで全データを双方向同期。
- **競合安全マージルール（`syncEngine.ts`）**:
  - `books` / `units`: `updatedAt` 新規優先＋論理削除（`deletedAt` Tombstone）伝播。
  - `studyLogs` / `dailyStats`: イベントUUIDベース **和集合マージ**（スマホとPCで別々に解いた履歴が両方残る）。
  - `reviewCards (FSRS)`: 最新 `lastReviewedAt` 優先、同一時刻なら `reps` が多い方を採用。
  - `completedLectures`: 最早/最新のタイムスタンプを保持し未完了へ戻さない。
- **PC→スマホ同期設定引き継ぎ**:
  - 同期設定（PAT・リポジトリ情報）をユーザー指定の短いパスフレーズで AES-GCM 暗号化した引き継ぎコード（およびQR表示）を生成でき、スマホで長い PAT を手打ちせずに安全設定可能。

### 4.3 Tier 3：完全ポータブルバックアップ ＆ 実測済み v2.0.0 無損失マイグレーション
- **ワンタップ完全書き出し（`.studyshelf.json`）**：SHA-256チェックサム付き（**GitHub PAT等の秘密情報は厳格に除外**）。スマホ標準のファイル保存／共有から Google Drive や iCloud 等への手動退避も自在。
- **バックアップリマインダー**：クラウド同期未設定かつ最終エクスポートから7日超で控えめな通知バッジ表示。
- **既存 v2.0.0 完全インポーター（`v2Migration.ts`）**:
  - 実ファイル解析済みの `backup_version: "2.0.0"`（`state.books[book_id].units[idx]`, `state.progress.{history, abilities, completedLectures}`）および単元JSON（`schema_version: "2.0.0"`）を 100% 無損失で v3.0.0 へ変換（旧SRS履歴 → FSRS初期 `S/D/reps/due` へ安全変換、`theta` → 1000点スコア＆統一ティアへ変換）。

---

## 5. ディレクトリ構成（完全DAG）

```text
StudyShelfStudio/
├── .gitignore                                // node_modules, dist, reference/, incoming_units/, output_units/, qa_screenshots/ 等
├── .agent/skills/create-studyshelf-unit/
│   └── SKILL.md                              // 公式 3段階教材制作・独立ブラインド査読プロトコル
├── .github/workflows/deploy.yml              // GitHub Pages 自動デプロイ
├── GEMINI.md                                 // v2.0 確定版
├── SPEC.md                                   // v3.0 確定版
├── PROGRESS.md                               // 進捗台帳・品質ゲート記録・凍結契約
├── package.json
├── tsconfig.json
├── vite.config.ts                            // React 19, Tailwind v4, PWA (GitHub Pages base & KaTeX .woff2)
├── vitest.config.ts
├── playwright.config.ts
├── capacitor.config.ts                       // 将来のAndroid APK化用・軽量任意設定
├── index.html
├── scripts/
│   ├── validate_unit.mjs                     // Antigravity/PC用：単元JSONスキーマ＆悪問リンターCLI
│   └── run_visual_qa.mjs                     // Playwright 3解像度レイアウト監査＋12画面スクショ撮影
├── src/
│   ├── main.tsx
│   ├── App.tsx
│   ├── index.css                             // Tailwind v4 (@custom-variant dark) + KaTeX + デザインシステム変数
│   ├── domain/                               // [完全純粋TS・DOM/React非依存]
│   │   ├── schema.ts                         // v3.0.0 & v2.0.0 Zodスキーマ＋型定義
│   │   ├── sanitize.ts                       // 純粋TSホワイトリストHTML/SVGサニタイザ＋数式トークン保護
│   │   ├── questionLinter.ts                 // 悪問検出リンター＆ワンタップ自動修復
│   │   ├── v2Migration.ts                    // StudyShelf v2.0.0 → v3.0.0 無損失マイグレータ
│   │   ├── fsrs.ts                           // FSRS v5（19パラメータ）＋リハビリ優先キュー算出
│   │   ├── ranking.ts                        // Unranked〜Grandmaster統一ティア・1000点スコア（通常不減）・IRT-CAT
│   │   └── gamification.ts                   // デイリーリング・ストリーク＆フリーズ・XP・単元冠バッジ
│   ├── storage/                              // [Dexie唯一の正・同期・バックアップ]
│   │   ├── db.ts                             // Dexie DB定義＋persist要求＋ローカル3世代スナップショット
│   │   ├── repository.ts                     // トランザクション操作・リアクティブクエリ
│   │   ├── backup.ts                         // SHA-256検証付き完全エクスポート/インポート（秘密鍵除外）
│   │   ├── syncEngine.ts                     // 和集合＆Tombstone競合安全マージ・自動同期スケジューラ
│   │   ├── syncCrypto.ts                     // PC→スマホ設定引き継ぎ用 Web Crypto AES-GCM 暗号化/復号
│   │   ├── providers/
│   │   │   ├── githubRepoSync.ts             // GitHub Private Repo ファイル分割同期
│   │   │   └── githubGistSync.ts             // GitHub Secret Gist 同期
│   │   └── sampleBook.ts                     // KaTeX数式＋xy_plot/barチャート＋全7形式の商用サンプル書籍
│   ├── workflow/                             // [API不要：チャット＆Antigravity教材ワークフロー]
│   │   ├── jsonCleaner.ts                    // AI出力クレンジング
│   │   ├── repairPrompt.ts                   // ピンポイント修正プロンプト生成＆パッチJSON自動差し替え
│   │   ├── unitMerger.ts                     // 分割生成JSONの1タップ結合
│   │   └── skillBuilder.ts                   // v3.0.0 書籍スキルビルダー（標準1発／分割濃密モード）
│   ├── platform/                             // [PWA / Capacitor 抽象化]
│   │   ├── sound.ts                          // 洗練Web Audio API サウンドエンジン
│   │   ├── haptics.ts                        // 振動フィードバック
│   │   └── tts.ts                            // Web Speech API 音声読み上げ（速度・連続再生）
│   ├── store/
│   │   └── useAppStore.ts                    // Zustand（揮発UI状態・現在セッション状態専用）
│   └── ui/
│       ├── components/
│       │   ├── BottomNav.tsx                 // 4タブボトムナビ
│       │   ├── TierBadge.tsx                 // Unranked〜Grandmaster プレミアムエンブレム
│       │   ├── MathText.tsx                  // 3段階安全パイプライン（数式退避→サニタイズ→KaTeX）
│       │   ├── StimulusRenderer.tsx          // xy_plot / bar / table / svg + ライトボックス拡大
│       │   ├── StreakRing.tsx                // デイリー目標リング＆ストリーク表示
│       │   └── SyncStatusBadge.tsx           // 同期・保存状態インジケータ
│       ├── screens/
│       │   ├── HomeScreen.tsx                // 今日のミッション・再開・スマート復習
│       │   ├── LibraryScreen.tsx             // 本棚
│       │   ├── BookDetailScreen.tsx          // ロードマップ・昇格チェック・実力判定テスト
│       │   ├── LectureScreen.tsx             // アクティブ講義（伏せ字・ミニ確認・TTS・スワイプ）
│       │   ├── QuizScreen.tsx                // 全7形式演習＋シームレス解説シート＋片手FSRS評価
│       │   ├── ResultScreen.tsx              // 祝福演出・XP/ストリーク/スコア推移・弱点一覧
│       │   ├── ReviewHubScreen.tsx           // FSRS統合スマート復習ハブ（リハビリ優先切替）
│       │   ├── AnalyticsScreen.tsx           // ヒートマップ・概念タグ弱点チャート
│       │   ├── MaterialWorkflowScreen.tsx    // 単一パイプライン「教材を追加」（ファイル読込・貼付）
│       │   ├── GuideScreen.tsx               // 専用 使い方ガイド（5章＋Q&A＋Antigravity定型プロンプト）
│       │   └── SettingsScreen.tsx            // 3カテゴリタブ（学習・表示／同期・データ／教材管理）＋折りたたみ整理
│       └── modals/
│           ├── ImportConfirmModal.tsx        // 品質スコア・自動修復・修正プロンプトコピー・パッチ自動差し替え
│           └── QuestionEditorModal.tsx       // 取り込み後の問題文・選択肢・解説インライン編集
├── tests/
│   ├── domain.test.ts                        // 層1：FSRS・ランク・ストリーク・リンター・サニタイズ・v2実データ移行
│   ├── storage_sync.test.ts                  // 層1：SHA-256バックアップ・GitHub分割同期マージ・暗号引き継ぎ・スナップショット
│   ├── workflow_linter.test.ts               // 層2：クレンジング・自動修復・パッチ自動差し替え・分割結合・CLI検証
│   └── e2e/
│       ├── visual_qa.spec.ts                 // 層3・層4：3解像度レイアウト監査＆12画面スクショ撮影
│       └── full_journey.spec.ts              // 層5：v2移行→講義→7形式演習→オフライン→復元E2E
└── DEPLOY_AND_USAGE_GUIDE.md                 // GitHub Pages無料公開・スマホPWA導入・GitHub分割同期・Antigravity教材工場ガイド
```

---

## 6. 全15フェーズ実装ロードマップ（確定版・5層品質ゲート込み）

- **Pre-Flight（Step 1A → 1B）**: 完了（環境実測・設計監査・ユーザー希望反映・確定版 v2.0 初回コミット）。
- **Phase 0**: Vite（安定ライン）+ React 19 + TypeScript + Tailwind v4 (`@custom-variant dark`) + `motion` + KaTeX + Dexie + Zod + `vite-plugin-pwa` + Vitest + Playwright プロジェクト雛形構築＆初回ビルド確認。
- **Phase 1**: `domain/schema.ts`, `sanitize.ts`（純粋TS＋数式保護）, `questionLinter.ts`（自動修復含む）, `v2Migration.ts`。
- **Phase 2**: `domain/fsrs.ts`（FSRS v5＋リハビリ優先）, `ranking.ts`（`Unranked`〜`Grandmaster`・通常不減スコア・IRT-CAT）, `gamification.ts`。
- **Phase 3（★品質ゲート1：層1ドメイン数理＆移行実証）**: `tests/domain.test.ts` 全合格（FSRS不変条件・v2.0.0実測構造移行・XSS＆数式不等号共存・悪問リンター＆自動修復）。
- **Phase 4**: `storage/db.ts`, `repository.ts`, `backup.ts`, `sampleBook.ts`。
- **Phase 5**: `storage/syncEngine.ts`, `syncCrypto.ts`, `providers/githubRepoSync.ts`, `providers/githubGistSync.ts` ＋ `tests/storage_sync.test.ts` 全合格。
- **Phase 6（★品質ゲート2：層2教材ワークフロー＆CLI検品実証）**: `workflow/jsonCleaner.ts`, `repairPrompt.ts`（パッチ自動差し替え含む）, `unitMerger.ts`, `skillBuilder.ts`, `scripts/validate_unit.mjs` ＋ `tests/workflow_linter.test.ts` 全合格。
- **Phase 7**: `platform/`（SoundFX・Haptics・TTS）・`store/useAppStore.ts`・`ui/components/`（デザインシステム・3段階 `MathText`・統一 `StimulusRenderer`・`TierBadge`・`StreakRing`・`BottomNav`）。
- **Phase 8**: `HomeScreen.tsx`, `LibraryScreen.tsx`, `BookDetailScreen.tsx`（スタディサプリ型ロードマップ＆透明昇格チェック）。
- **Phase 9**: `LectureScreen.tsx`（伏せ字・ミニ確認・TTS・スワイプ）, `QuizScreen.tsx`（全7形式＋シームレス解説ボトムシート＋片手FSRS評価）, `ResultScreen.tsx`。
- **Phase 10**: `ReviewHubScreen.tsx`（リハビリ優先＆セッション上限）, `AnalyticsScreen.tsx`。
- **Phase 11**: `MaterialWorkflowScreen.tsx`, `ImportConfirmModal.tsx`（パッチ自動差し替え含む）, `QuestionEditorModal.tsx`, `SettingsScreen.tsx`（GitHub分割同期・設定引き継ぎコード/QR含む）。
- **Phase 12（★品質ゲート3：層3・層4 Playwright 3解像度レイアウト監査＆12画面視覚ルーブリック監査）**: `tests/e2e/visual_qa.spec.ts` 実行 → Antigravity が全スクショを目視採点（5項目×5点・全項目4点以上・合計21/25点以上・最大3サイクル上限）＆デザイン徹底磨き上げ。
- **Phase 13（★品質ゲート4：層5 E2E通し＆オフラインPWA＆耐障害実証）**: `tests/e2e/full_journey.spec.ts` 全合格（v2.0.0移行→講義→全7形式演習→リロード永続化→オフライン動作→エクスポート＆消去＆完全復元）。
- **Phase 14**: GitHub Pages 自動デプロイ設定（`.github/workflows/deploy.yml`）・軽量 `capacitor.config.ts`・`DEPLOY_AND_USAGE_GUIDE.md` 完成・プロダクションビルド最終検証＆最終 `git commit`。
- **Phase 15（v3.0）**: Antigravity 単一教材制作パイプライン統合（3段階独立ブラインド査読 `quality_audit`）・専用 `GuideScreen`（5章＋定型プロンプト）・設定画面3カテゴリタブ化・自然な日本語化。
- **Phase 16（v3.1）**: 全面UI/UX品質監査改修（`p.p.` 根絶・動的実力判定コース・ゴースト復習カード根絶・問題数「おまかせ」自動最適化・PWAバージョン表示＆安全キャッシュ更新・4解像度×3規模Visual QA 125画面全0違反）。
- **Phase 17（v3.2 静かで整然としたUI引き算 ＆ 学習記録のみリセット）**:
  - **学習記録のみリセット（教材・同期設定完全保持）**: `repository.ts` の `resetLearningProgress()` と `progressResetAt` マーカーを `AppSettings`・`RemoteManifest`・`RemoteDeviceProgress` へ導入。設定「同期・データ」の2段階確認ダイアログから安全実行でき、リセット前自動スナップショット（`pre_reset`）を退避しつつ、以降のクラウド同期（GitHub Repo / Gist 複数端末）でもリセット前の解答履歴・復習カード・講義完了・同日日別集計・スコアが復活しない設計を確立。
  - **UI引き算・表記統一・途切れゼロ・両端揃え**: ホーム「今日のミッション」を「今日の問題数（進捗）」と「継続日数」へ大幅シンプル化、略称（`shortTitle`）UI表示・編集欄の全面廃止と教材タイトル一本化、`書籍`→`教材`（単位`件`）完全統一、ランクのカタカナ補足削除、ヘッダー `?` ボタン廃止による全画面ヘッダー整合＆ガイド入口の「分析・設定」集約、演習ヘッダー重複接頭辞除去（`formatCleanQuizSubtitle`）、ロードマップボタン `360px` 無切断化（`講義 (N枚)` / `演習 (N問)`）、復習並び順短縮（`易しい順` / `期限順`）、2行以上本文の両端揃え（`.prose-justify`＋ブロック `.math-content`）を全画面適用。
  - **分析画面の複数教材絞り込み ＆ 多桁KPI耐性（v3.2.2）**: 「テーマ別の弱点」に有効教材2件以上時のみ表示する教材絞り込みプルダウン（`ReviewHubScreen` 統一デザイン・既定 `すべての教材`・削除時 `'all'` 自動フォールバック）を整備し、4枚のKPIカードに `formatKpiCount` / `formatStudyDurationParts`（100時間以上は分省略＋3桁区切り）と `clamp()` 数値/単位タイポグラフィを適用して `360px`〜`1280px` で1行維持・同列高さ一致を機械保証。
- **Phase 18（v3.3 FSRS整合性修正 ＆ 引き算UIの徹底）**:
  - **FSRS 不正解の即時「今日」反映 ＆ 記憶定着率バグ修正**: `src/domain/fsrs.ts` に `isCardUnresolved` / `isCardDue` を新設し、不正解（`Again`）カードは新規・既存問わず `Relearning`（`due = nowMs`, `scheduledDays = 0`）としてセッション終了直後からホーム・ナビバッジ・復習「今日」へ即反映。1回正解（`Hard`/`Good`/`Easy`）で翌日以降へ進んで「今日」から消える。直近不正解（`Relearning`）または未正解（`totalAttempts > 0 && totalCorrect === 0`、旧データ互換含む）の記憶定着率は常に `0%` とし、分析・教材詳細・復習の全画面で「正答 0% なのに定着率 100%」矛盾を根絶。
  - **4タブ役割の純化 ＆ 引き算UI**: 復習タブから重複の `直近ミス` フィルタを削除し4タブ（`今日` / `高難度` / `除外済み` / `すべて`）へ整理。分析タブから `弱点集中演習`・テーマ行の `▶ 演習` ボタンおよび説明文・未使用 `startWeaknessQuiz` を全廃して「見る専用」へ純化。ホーム「今日のミッション」継続日数の炎アイコンを削除し、左隣の「今日の問題数」と左端・ベースライン高さを完全整列。
- **Phase 19（v3.4 引き算UI恒久憲法・解説シート簡潔化・復習マルチテーマ選択・分析⇄復習シームレス連動）**:
  - **恒久UI原則の明文化（`GEMINI.md` v2.1）**: 「余分な情報をそぎ落とした、静かで均一感・統一性のある商用UI」をセクション 1.5 へ恒久憲法として明記。
  - **解説シート不正解ボタンの1行化（`QuizScreen.tsx`）**: 不正解時アクションボタンから重複副題「すぐに再復習」を完全削除し、「次へ進む」のみの均一な1行レイアウトへ整理。
  - **復習タブ マルチテーマ弱点順・条件付き検索付きシート（`src/domain/reviewThemeFilter.ts` / `ReviewHubScreen.tsx`）**: 閉じた状態は教材フィルタと完全統一された1行（`すべてのテーマ (N)` / `テーマ名` / `Nテーマ選択中`）を維持。タップでモバイルはボトムシート・PCはモーダルを開き、弱点順（定着率低い順 → 同率時は正答率低い順 → 未演習は末尾）・複数選択（OR和集合で件数/一覧/復習開始が完全連動）・対象9件以上のみ検索バー表示・教材切替時の選択整合・複数テーマ演習時の簡潔ヘッダー（`テーマ復習 (Nテーマ)`）を実装。
  - **分析「テーマ別の弱点」→ 復習タブ シームレス連動（`AnalyticsScreen.tsx` / `useAppStore.ts`）**: 静かな「見る専用」カードデザインを一切崩さず各テーマ行をタップ可能にし、選択中の教材と該当テーマ1件を復習タブへ引き継いで遷移（`今日` 0件時は自動で `すべて` タブを選択し空画面を防止）。
- **Phase 20（v3.4.1 出題形式6形式統一・悪問根絶リンター強化・実測式テスト勘攻撃査読）**:
  - **出題形式の整理（完全自動採点6形式へ統一）**: `.agent/skills/create-studyshelf-unit/SKILL.md` で `short_recall` の新規作成を完全廃止し、`single_choice` / `multi_select` / `true_false` / `cloze_choice` / `ordering` / `matching` の全6形式へ統一（アプリ本体の `schema.ts`・`QuizScreen.tsx`・`quizEvaluation.ts` は過去データ後方互換を維持）。`true_false` は具体的すり替えによる誤文設計と2問以上での `true`/`false` 分散を義務化。
  - **悪問絶対禁止憲法（9項目）＆ 実測式 Stage 3 査読**: `SKILL.md` に否定反転/悲観語尾・留保非対称・3対1多数決収束・図表/問題文ネタバレ・自己矛盾/クロスネタバレ・対照ペア/文量偏り・接続/語句直結ハック・講義丸写し/`micro_check` 品質監査・化学的前提＆同一 `book_id` の `book.structure_type` 統一を即リジェクト基準として明文化し、Stage 3 を **Phase A-1（知識ゼロテスト勘攻撃）→ Phase A-2（元ページ参照ブラインド解答＋前提・難易度監査）→ Phase B（リライト後再攻撃＋全JSON開封照合）** へアップグレード。
  - **機械検品リンター9ルール強化（`src/domain/questionLinter.ts` / `scripts/validate_unit.mjs`）**: `disallowed_short_recall`・`meta_negation_distractor`（正当な化学性質 `電荷を持たない` / `Alを含まない` は除外）・`negation_asymmetry`・`hedge_asymmetry`・`choice_convergence_bias`・`correct_choice_length_bias`（1.45倍＋20文字差）・`true_false_polarity_bias`・`ordering_linguistic_cue`・`card_verbatim_overlap`（標準以上 Lv.40+ の講義カード連続22文字以上丸写し）を追加し、全86ユニットテスト0エラー合格。
