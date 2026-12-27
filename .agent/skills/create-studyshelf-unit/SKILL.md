---
name: create-studyshelf-unit
description: StudyShelf Studio v3.0.0 公式教材制作・3段階独立査読プロトコル。incoming_units/ のソースから高品質な単元 JSON を生成し、完全自動採点6形式・悪問絶対禁止憲法・書籍共通の絶対難易度ルーブリック・強化版 validate_unit.mjs・実測式知識ゼロテスト勘攻撃を含む独立ブラインド査読（Stage 3）を経て output_units/ へ安全に出力する。
---

# StudyShelf Studio 教材制作・独立査読プロトコル（v3.0.0 改訂版・悪問根絶強化）

本スキルは、StudyShelf Studio 向けの単元 JSON（`schema_version: "3.0.0"`）を **単一パイプライン（Stage 1 → Stage 2 → Stage 3）** で商用試験品質に仕上げ、さらに複数章の蓄積後に書籍横断で難易度を校正するための公式手順書です。

---

## 0. セキュリティ・公開リポジトリ誤混入防止（絶対遵守）

1. **入力元フォルダ**: `incoming_units/`（`.gitignore` 除外済み）— 教科書・参考書の画像、PDF、テキストメモを配置する場所。
2. **出力先フォルダ**: `output_units/`（`.gitignore` 除外済み）— 完成した単元 JSON（例：`output_units/<book_id>_<unit_id>.json`）を保存する場所。
3. **公開リポジトリ保護**:
   - `StudyShelfStudio` リポジトリは GitHub Pages 公開用のため、**`incoming_units/`・`output_units/`・`reference/` のファイルは絶対に `git add` / `git commit` / `git push` しないこと**。
4. **ユーザーへの標準配信フロー**:
   - ① `incoming_units/` に画像・資料を配置
   - ② Antigravity が本プロトコル（Stage 1 → 2 → 3）で `output_units/<unit_id>.json` を生成
   - ③ ユーザーが **PC 版 StudyShelf Studio の「教材を追加」画面** から `output_units/` の JSON を読み込み、取り込み後に設定画面の **「今すぐ同期」** を実行してスマホへ配信する。

---

## Stage 1：根拠メモ付き講義・作問（ドラフト生成）

`incoming_units/` 内の指定ソースを精読し、まず内部で「事実・数式・単位・適用条件・ページ番号の根拠メモ」を整理してから v3.0.0 JSON を生成する。

### 1.0 2単元目以降の「アンカー問題参照」および書籍メタデータ統一（必須手順）
実力判定テスト（IRT-CAT）が章を跨いで正確に機能し、かつ同一書籍の階層構造が崩れないよう、**同一書籍の既存単元が `output_units/` 内に1つ以上存在する場合、作問着手前に必ず以下を行う**こと。

1. `output_units/` 内の同一 `book_id` の既存単元 JSON を走査し、`book.title` / `book.short_title` / `book.theme_color` / **`book.structure_type`** を確認し、**全単元で `book.structure_type` を完全に一貫させること**（途中で `chapter_only` と `chapter_unit` が混在する等を禁止）。
2. 既存単元の確定済み問題群から難易度の基準となる **アンカー問題** を 3〜4 問抽出する（目安：**Lv.25 相当**・**Lv.45 相当**・**Lv.70 相当**、該当があれば **Lv.85 相当**）。
3. 抽出したアンカー問題の「問題文・思考ステップ数・確定 `difficulty`」を基準メモとして整理する。
4. 新規単元の各問題に `difficulty` を付与する際は、**必ずこれらアンカー問題と相対比較**し、「アンカー Lv.45 より明確に易しいか／同等か／難しいか」で値を決めること。
5. 1単元目の場合は、下記 **1.4 書籍共通5段階絶対ルーブリック** のみに厳密に従って初期アンカーとなる基準値を設定する。

### 1.1 講義カード（`lecture_cards`）および `micro_check` の品質基準
- **枚数の自動最適化（デフォルト）**: ユーザーから明示指定がない限り、資料の文章量・概念数・図表密度に応じて **4〜8枚** の範囲で自律決定する（水増しゼロ・取りこぼしゼロ）。1カード1テーマで概念の因果・構造が腹落ちするよう構成する。
- 重要語句は `<mark>...</mark>` で強調し、`cloze_terms` 配列にも登録して暗記シート（タップ伏せ字）を機能させる。
- 可能なカードに 2 択の `micro_check`（ミニ確認）と `memory_hook`（**覚え方のコツ**）を付ける。
- **`micro_check` の厳格品質基準（査読対象）**:
  - `micro_check` は「基本用語・定義の入口確認」に徹し、本演習（`questions`）と**同じ論点・同じ切り口の答えを先出し重複させない**こと。
  - 2択の誤答に「超臨界二酸化炭素」「通常の2倍濃度」「8-ring が 10-ring へ骨格変換」のような**突飛な即死誤答を絶対に置かず**、実際に初学者が迷うもっともらしい2択にすること。
- 数式・化学式・反応式はすべて KaTeX（`$...$` / `$$...$$`）で記述し、生の `<sub>`/`<sup>` を多用しない。JSON 内のバックスラッシュは必ず二重エスケープ（`\\text{SiO}_2`, `\\Delta H` 等）する。
- グラフや比較表が理解を助ける場合は統一 `stimulus`（`xy_plot` / `bar` / `table` / `svg`）を活用する。

### 1.2 出題形式ルール（完全自動採点6形式へ統一・`short_recall` 新規作成廃止）
- **使用可能な出題形式（全6形式のみ）**:
  1. `single_choice`（単一選択・原則4択）
  2. `multi_select`（複数選択・選択数明示）
  3. `true_false`（正誤問題・根拠および誤文時の訂正付き）
  4. `cloze_choice`（文脈穴埋め選択 `[[1]]` 形式）
  5. `ordering`（因果・過程・大小の並べ替え）
  6. `matching`（概念・特性・手法の対応付け）
- **`short_recall`（自己採点記述問題）の新規作成を完全廃止**:
  - 新規教材では **`short_recall` を一切作成してはならない**（Stage 2 の `disallowed_short_recall` ルールで自動ブロックされる）。
  - ※アプリ本体（`schema.ts`・`QuizScreen.tsx` 等）の既存レンダラーは過去データ後方互換のため維持されるが、新規制作では全問を完全自動採点可能な上記6形式のみで設計する。
- **`true_false`（正誤問題）の維持と高品質化ルール（厳守）**:
  - `true_false` は廃止せず標準6形式の1つとして維持する。
  - **誤文作成ルール**: 絶対語やメタ否定（「必須であり」「〜知られていない」「〜存在しない」「すでに詳細に解明されている」等）で誤文を作ることを禁止する。誤文は必ず **「実在する別の条件・数値・物質・機構・方向性への具体的なすり替え」** で構成すること。
  - **正誤極性の分散（必須）**: 単元内に `true_false` を2問以上配置する場合は、必ず **`true` と `false` を分散させる** こと（全問 `true` または全問 `false` は Stage 2 `true_false_polarity_bias` で即ブロック）。

### 1.3 問題数自動最適化・テーマ（`concept_tag`）・ページ表記・悪問絶対禁止憲法

#### (A) 問題数・基本仕様
- **問題数の自動最適化（デフォルト・おまかせモード）**:
  - ユーザーから問題数の明示指定がない限り、資料の文章量・主要論点数・図表や数式の密度から最適な問題数を自律判断する（水増しゼロ・取りこぼしゼロ）。
  - **安全枠の目安**:
    - 軽めの節（導入・定義中心・1〜2ページ相当）: **6〜9問**
    - 標準的な節（主要原理＋適用・3〜5ページ相当）: **10〜14問**
    - 濃密な節（複数法則・図表や計算が多い・6ページ以上相当）: **15〜18問**
    - **18問超相当の分量**がある場合は、1単元へ無理に詰め込まず **単元分割を提案** すること。
  - ユーザーから問題数の指定がある場合のみ、指定された目安数を優先する。
  - **選定根拠の報告義務**: 制作完了報告に、**選定した問題数と講義カード枚数の根拠を1行で明記**すること（例：`分量・論点密度（主要4論点・図表2点）に基づき、講義6枚・問題12問を選定`）。
- **ブルーム分類法重視**: 単なる用語丸暗記・講義文コピペ問題を避け、「理解・適用・分析・グラフ読み取り・因果推論」を問う。
- **図表の位置ルール（厳守）**: UI 上では `prompt_html` が上、`stimulus` が下に描画されるため、**絶対に「上図」「上表」「上記グラフ」と書かない**。必ず「下図」「下表」「下のグラフ」を使う。また、問題文で図表を参照する場合は必ず `stimulus` を設定する。
- **独立完結性**: 「図3.2参照」「p.45参照」「本書では」「前章の通り」などの外部参照を一切含めず、問題と `stimulus` だけで解けるようにする。
- **概念タグ（`concept_tag` / UI表示：テーマ）規約（厳守）**:
  - **種類数上限**: 1単元あたり原則 **2〜5種類以内**（15問以上の大型単元でも最大6種類）。講義カードの大テーマと対応づける。
  - **集約原則**: 1タグあたり原則 **2問以上** を紐づけ、1問1タグの単発乱立を禁止する（全5問以下の小型単元を除く）。
  - **文字数上限**: **12文字以内目安・上限16文字** の簡潔な名詞句とする（例：`反応速度式`、`活性化エネルギー`、`化学平衡`）。説明文調の長文タグ（17文字以上）はリンター警告となる。
  - **表記統一**: 同一書籍・単元内で表記揺れを禁止し、`source_metrics.key_concepts` と一致させる。
- **ページ表記規約（`unit.page_range` / `source_page`・厳守）**:
  - **`p.`・`pp.`・`P.`・`ページ`・`頁` を絶対に付けない**（UI側が単一の `p.` を自動付与するため）。
  - 半角数字と半角ハイフンのみで記載する（例：`"12-20"`, `"15"`）。全角数字・波ダッシュ（`〜`）も禁止する（`"付録A"` 等の非数値ラベルのみそのまま記載可）。
- **3層解説（全6形式で必須）**:
  - `explanation.core`: 結論と明確な数理・理論的根拠
  - `explanation.distractor_analysis`: 誤答がなぜ誤りかの具体的な反証（全6形式で必須）
  - `explanation.takeaway`: 類題にも使える判断軸・解法のコツ
  - `source_page`: 元資料の該当ページ番号（`p.` なしの半角数字のみ、例 `"15"`）

#### (B) 作問憲法：全悪問パターンの絶対禁止（即リジェクト対象・MAJOR以上）
以下の9項目に1つでも該当する問題・`micro_check` は **即リジェクト（MAJOR以上）** とし、作問段階で回避設計を義務づける。

1. **否定反転・悲観語尾・絶対語の禁止（全形式対象）**:
   - 事実の記述の末尾を「〜は報告されていない / 知られていない / 確認されていない / 認められていない / 見出されていない / 観測されていない / 存在しない / 起こらない / 生じない / 関与しない / 経由せず / できない / 難しい / 困難である / 不要である / すでに詳細に解明されている / 必須であり」等で打ち消す・極端化するだけの誤答・誤文を禁止する。
   - ※例外：「電荷を持たない」「Alを含まない」等の本質的な化学性質を**全選択肢の対称軸**として使う場合のみ許容する。
2. **ヘッジ（留保表現）非対称の禁止**:
   - 正答だけに「一般に」「比較的」「場合もある」「ことが多い」「傾向がある」「〜など」と慎重な留保が付き、誤答だけ「単一の」「常に」「必ず」「同時に最大化」「1対1で対応」と断定的になる偏りを禁止する。**全選択肢の断定度・文体・粒度を揃えること**。
3. **多数決収束（Convergence Bias / 3対1投票ハック）の絶対禁止**:
   - 複数属性を組み合わせる4択で「各属性の多数派（3票）だけを集めると正答になる」設計を禁止する。
   - 複数属性を問う4択は必ず **「2軸×2値の完全2×2対称マトリクス（各要素2票ずつ）」** または **「互いに独立した4つのもっともらしい肯定仮説」** で構成すること。
4. **問題文・付属図表の自滅ネタバレ（Stem / Stimulus Leak）の禁止**:
   - 問題文の前提と直接矛盾して国語だけで消去できる誤答を禁止する。
   - 付属の表・グラフ・SVG の単純目視・比例計算・図中注釈・キャプションだけで専門知識ゼロのまま正答または誤答2個以上が透ける設計を禁止する（図表を使うなら物理化学的意味・具体物質・機序との対応を問うこと）。
5. **1文内自己矛盾・選択肢間矛盾・単元内クロス問題ネタバレの禁止**:
   - 1選択肢内で目的と手段が矛盾する誤答、同一問題内の別選択肢と論理的に矛盾する誤答、および同じ単元内の別問題どうしで答えを漏らし合う重複出題を禁止する。
6. **対照ペア実質2択化・常識即死誤答・正答最長バイアスの禁止**:
   - 4択のうち2択だけが完全な反対ペアになり残り2択が浮く設計、基礎科学常識で即消去できる誤答、正答だけ不自然に長く丁寧な設計（`single_choice` で誤答平均の 1.45 倍以上かつ差20文字以上は機械ブロック）を禁止する。
7. **並べ替え・マッチング・穴埋めの「日本語接続・語句直結ハック」禁止**:
   - `ordering` で「存在する → 〜をつくる → その内部で → 〜へ至る」「まず → その後 → 最終的に」のように接続・包含・時系列語だけで順序が確定する文面を禁止し、**各項目を独立した観測イベント・現象表現**にすること。
   - `matching` で「時間分解↔経時変化」「シリカ↔SiO2」「メタロ↔金属」のような語句直結・直訳ヒントを禁止すること。
   - `cloze_choice` で直前・直後の言い換え語から国語だけで空欄が確定する設計を禁止すること。
8. **講義カード・`micro_check` との先出しネタバレ／丸写し禁止 ＆ `micro_check` の品質監査**:
   - 講義カード本文のフレーズ丸写し（連続22文字以上の一致等）で短期記憶照合だけで解ける標準以上（Lv.40+）の問題を禁止する。
   - 講義カードの `micro_check` と本演習で同じ論点・同じ切り口の答えを先出し重複させないこと（`micro_check` は「基本用語・定義の入口確認」、本演習は「条件適用・比較・推論」へ切り口を分ける）。
   - `micro_check` の2択自体も査読対象とし、突飛な即死誤答を禁止して、もっともらしい2択にすること。
9. **化学的前提条件の明記 ＆ 同一 `book_id` 内の `book.structure_type` 統一**:
   - 比較や傾向を問う問題では、反例を生まない必要十分な化学的・物理的前提条件（系・対象範囲・温度/圧力/組成条件等）を明記すること。
   - 同一書籍の既存単元が `output_units/` に存在する場合、全単元で `book.structure_type` を完全に一貫させること。

### 1.4 書籍共通「絶対難易度ルーブリック（1〜100）」（CAT 精度の要）
**単元内均等配分ノルマは廃止する。**
1つの単元内に `basic` / `standard` / `advanced` を無理やり均等配分してはならない。`difficulty`（1〜100）は単元内の相対評価ではなく、**書籍全体で共通の絶対モノサシ**で採点すること。

- **章の性質による自然な偏りを正当分布として認める**：
  - 導入章・基礎章が **Lv.15〜55 中心（`advanced` が 0 問）** になることは正当である。
  - 専門章・発展章が **Lv.45〜95 中心（`basic` が 0 問）** になることは正当である。
  - 導入章の単なる定義問題に無理やり Lv.80 を付けたり、専門章の複数概念統合問題に無理やり Lv.25 を付けたりしてはならない（章を跨ぐ IRT-CAT の能力推定 $\theta$ が破綻する）。

| 絶対難易度レンジ | 認知処理の深さ・前提知識層・複合度の基準 | 典型的な問題像 |
| :--- | :--- | :--- |
| **Lv.1–30** | **単一定義・基本概念** | 専門用語・基本記号・単一法則の正確な定義や意味の識別。前提知識は最小限で、1ステップの認知処理で判断できる。 |
| **Lv.31–50** | **単一原理の直接適用** | 1つの基本原理・公式・法則を具体的な現象・数値・単純な図表へ直接適用する。典型的な 1〜2 ステップ推論。 |
| **Lv.51–70** | **複数条件比較・図表読解・例外区別** | 2つ以上の条件や系の比較、グラフ・表からの定性的/定量的傾向の読み取り、典型的な例外・適用限界の区別を要する。 |
| **Lv.71–85** | **複数概念統合・条件変化予測・定量推論** | 複数の原理・数式を統合し、条件変化に対する系の応答予測や多段階の定量推論・変換を行う。 |
| **Lv.86–100** | **章横断の複合系・診断・高度反例** | 複数章の知識を統合した複合系の原因診断、境界条件の厳密な吟味、高度な反例やトレードオフ判断を要する。 |

- **`difficulty_band` の機械整合（厳守）**:
  - `0〜39`: `"basic"`
  - `40〜70`: `"standard"`
  - `71〜100`: `"advanced"`
  （※ これは絶対難易度 `difficulty` から一意に決まる表示ラベルであり、各帯の均等配分義務ではない。）

### 1.5 一時保存
- 生成したドラフトを `output_units/<file>.json` に保存する（この時点では `quality_audit` は未記入、または全チェック完了後に記入する）。

---

## Stage 2：強化版 CLI 機械検品（0エラー・0警告・100点合格）

以下を実行し、機械的に検出可能な欠陥を **すべて 0 件（`Score: 100/100`）** にする。

```powershell
node scripts/validate_unit.mjs output_units/<file>.json
```

- 自動修復可能な項目（`上図/上表`、`page_range/source_page`、`difficulty_band`、`source_metrics`、危険な HTML/SVG）がある場合は `--fix` を使う：
  ```powershell
  node scripts/validate_unit.mjs output_units/<file>.json --fix
  ```
- 検出される主要ルール：
  - 基本整合・表記：`top_reference_mismatch`, `page_ref_format`, `concept_tag_missing`, `concept_tag_too_long`, `concept_tag_proliferation`, `difficulty_band_mismatch`, `source_metrics_mismatch`, `external_reference`, `double_negation`, `explanation_missing`, `unclosed_katex`, `answer_integrity`, `duplicate_question_id`, `choice_duplicate_text`, `missing_stimulus_for_ref`, `prompt_answer_leak`, `unsafe_html`, `unsafe_svg`
  - **悪問根絶ゲート（新規強化ルール）**：
    - `disallowed_short_recall`（`short_recall` 新規作成ブロック）
    - `meta_negation_distractor`（否定反転・悲観語尾・絶対語テスト勘フラグ）
    - `negation_asymmetry`（正答肯定 vs 誤答否定の偏り）
    - `hedge_asymmetry`（正答留保 vs 誤答断定の非対称）
    - `choice_convergence_bias`（4択の3対1多数決収束ハック）
    - `correct_choice_length_bias` / `choice_length_bias`（`single_choice` 1.45倍＋20文字差以上の正答最長バイアス）
    - `true_false_polarity_bias`（2問以上の `true_false` が全 `true` または全 `false`）
    - `ordering_linguistic_cue`（`ordering` 項目の接続・時系列語露出）
    - `card_verbatim_overlap`（標準以上問題の講義カード本文丸写し）
    - `absolute_word_tell`（極端な断定語の誤答集中）
- **注意**: リンターは単元内難易度分布の均等配分を強制しないため、導入章（Lv.15〜55 中心）や専門章（Lv.45〜95 中心）でも 100/100 PASS となる。
- **禁止事項**: Stage 2 が `[FAIL]` のまま Stage 3 へ進まないこと。

---

## Stage 3：独立ブラインド査読「実測式・敵対的当て推量攻撃」（形骸化防止 — 最重要）

「自分で作った問題を同じ文脈で眺めてOKと言う」自己承認、および「机上のチェックリスト読み流し」を完全に根絶するため、Stage 3 は必ず **履歴遮断した独立サブエージェント（`invoke_subagent` / `research` 等）** による以下の **3フェーズ（Phase A-1 → Phase A-2 → Phase B）** で実施する。

### 3.1 Phase A-1：実測式・知識ゼロテスト勘攻撃（Test-wiseness Attack）
1. **渡す情報（厳格に最小化）**:
   - **元ページ画像なし・正答（`answer`）なし・解説（`explanation`）なし・作問履歴なし**。
   - 渡してよいのは **「全問題の問題文（`prompt_html`）＋付属図表（`stimulus`）＋選択肢（`payload`）＋全講義カードの `micro_check`（`question_html`・`options` のみ、`answer_index`/`feedback_html` は伏せる）」のみ**。
2. **サブエージェントへの攻撃指示**:
   - 対象分野の専門知識（例：ゼオライト科学・物理化学等の専門知識）を使わず、**文面のクセ・国語力・テスト勘だけ**で本気で全問の正答予想と誤答消去を実行させ、全問・全 `micro_check` について根拠付きログを出力させる：
     - 否定語尾・悲観語尾・絶対語
     - 留保表現（ヘッジ）と断定語の非対称
     - 文量差・丁寧さ差
     - 3対1多数決収束（Convergence Bias）
     - 1文内自己矛盾・選択肢間矛盾・問題文との矛盾
     - 付属図表の目視・比例計算・注釈ネタバレ
     - `ordering` の接続・時系列語、`matching` の語句直結、`cloze_choice` の直前直後言い換え
     - 単元内の別問題どうし、または `micro_check` と本演習のクロスネタバレ
     - `micro_check` の突飛すぎる即死誤答
3. **無条件 MAJOR リジェクト基準**:
   - テスト勘攻撃の結果と実際の正答を照合し、以下のいずれかが **1問でも** 発生した場合は **無条件で MAJOR 指摘・全面リライト必須** とする：
     - テスト勘の根拠で **正答予想が的中した**
     - 4択のうち **誤答2個以上をテスト勘だけで確実に消去できた**
     - `true_false` の **正誤が文体・絶対語・メタ否定だけで的中した**
     - `micro_check` の誤答が **突飛すぎて専門知識なしで即消去できた**

### 3.2 Phase A-2：元ページ参照の完全ブラインド解答 ＋ 化学的前提・難易度・一貫性監査
Phase A-1 とは別コンテキスト（または A-1 の結果確定後、解答・解説を伏せたまま元ソースを開示する独立サブエージェント）に、①解答・解説・`quality_audit` を伏せた全問題リスト ②`incoming_units/` 内の元ソースファイルパス ③同一 `book_id` 既存単元から抽出したアンカー問題リストおよび既存 `book.structure_type` を渡し、以下を検証する：

1. **`blind_solve_passed`（独立ブラインド解答テスト）**:
   - 正答・解説を見ずに全問を自力で解き、制作者の意図した正答と **100%一意に一致** するか？
   - 別解が成立しないか？問題文の解釈が2通り以上に割れないか？
2. **`source_fact_verified`（元ソース事実・数式・一貫性照合）**:
   - 元画像・資料の数値、単位、符号、化学式、定義、グラフの軸・傾向と1点も矛盾していないか？
   - 元資料に書かれていない憶測を事実として混ぜていないか？
   - 同一 `book_id` の既存単元と `book.structure_type` が一致しているか？
3. **`premise_attack_passed`（化学的前提条件・例外攻撃）**:
   - 「理想気体」「定温・定圧」「対象とする系・組成範囲」「水和状態」「可逆過程」などの必要十分な前提条件が明記されており、反例が成立しないか？
4. **`cognitive_level_passed`（認知レベル・非丸写し・`micro_check` 非重複審査）**:
   - 講義カード本文の丸写しで解ける問題や、`micro_check` と本演習で同じ論点・切り口の答えを先出し重複させている問題がないか？
   - Phase A-1（知識ゼロテスト勘攻撃）の MAJOR 該当が 0 件か？
5. **`difficulty_calibrated`（絶対難易度校正・アンカー整合・誤答バランス）**:
   - `difficulty`（1〜100）が **書籍共通5段階絶対ルーブリック**（1.4）と合致しているか？
   - 2単元目以降では、`output_units/` 既存単元の **アンカー問題** と相対比較して章間逆転が起きていないか？
   - すべての誤答（および `micro_check` の2択）がもっともらしいか？

### 3.3 Phase B：リライト後の再攻撃 ＋ 全 JSON 開封照合（差し戻しループ）
Phase A-1 / A-2 で 1問でも欠陥が見つかった場合、以下を欠陥 0 件になるまで必ず実行する：
1. 該当する問題・`micro_check`・講義カードを根本からリライトする（言い訳・小手先修正で通さない）。
2. **Stage 2（`node scripts/validate_unit.mjs output_units/<file>.json`）を再実行**し、0エラー・0警告・`Score: 100/100` を確認する。
3. **Phase B（再攻撃＋全JSON開封照合）** を実行する：
   - 修正した問題・`micro_check`（および影響し得る周辺問題）に対し、**Phase A-1 の知識ゼロテスト勘攻撃を再実行**して突破ゼロを確認する。
   - 全講義カード・全 `micro_check`・全問題・全 `answer`・全3層解説（`core` / `distractor_analysis` / `takeaway`）・全 `source_page` を開封照合し、事実・整合性・品質欠陥が **完全に 0 件** であることを確認する。

### 3.4 `quality_audit` の記録と最終ゲート合格
Phase A-1 / A-2 / Phase B の全検証に合格したら、単元 JSON のルートに以下の `quality_audit` オブジェクトを記録する（`summary` に Phase A-1 テスト勘攻撃・Phase A-2 ブラインド解答・Phase B 再検証の結果を簡潔に明記する）：

```json
"quality_audit": {
  "protocol_version": "3.0.0",
  "audited_at": "2026-12-28T09:00:00+09:00",
  "auditor_mode": "independent_blind",
  "checks": {
    "blind_solve_passed": true,
    "source_fact_verified": true,
    "premise_attack_passed": true,
    "cognitive_level_passed": true,
    "difficulty_calibrated": true
  },
  "blind_solve_accuracy": 100,
  "summary": "Phase A-1 知識ゼロテスト勘攻撃および Phase A-2 独立ブラインド解答（12/12・100%一致）を実施。指摘された2問とmicro_check 1件をリライト後、Phase B 再攻撃と全JSON開封照合にて欠陥0件・全5チェック合格を確認。"
}
```

最後に、**`--require-audit` オプション付き**で CLI 最終検品を実行し、`[PASS]`（終了コード `0`・`Score: 100/100`）を確認してから、**選定した問題数・講義カード枚数の根拠を1行添えて**ユーザーへ完了報告する：

```powershell
node scripts/validate_unit.mjs output_units/<file>.json --require-audit
```

---

## Stage 4（保守プロトコル）：書籍横断「難易度一括再採点」手順

書籍の単元が複数章まとまった段階（目安：3〜5章ごと、または全章完成時）に、章を跨いだ IRT-CAT の測定精度を最高水準に保つための**書籍横断キャリブレーション手順**を実施する。

### 4.1 絶対不変条件（学習履歴保護のため厳守）
再採点作業では、既存の FSRS 復習カード・学習ログ・講義完了記録との紐付けを 100% 維持するため、以下を厳守する：
- **絶対に変更してはいけないフィールド**: `book.book_id`, `unit.unit_id`, **`question_id`**, `prompt_html`, `stimulus`, `payload`, `answer`, `explanation`, `lecture_cards`
- **変更してよいフィールドのみ**:
  1. 各問題の `difficulty`（1〜100）
  2. 各問題の `difficulty_band`（`--fix` で `difficulty` から自動再同期）
  3. `source_metrics.difficulty_summary`（`--fix` で自動再集計）
  4. `quality_audit.audited_at` および `quality_audit.summary`（再採点実施の追記）

### 4.2 一括再採点の実行ステップ
1. **全問題インベントリ抽出**: `output_units/` 内の対象 `book_id` に属する全単元 JSON を読み込み、全問題の `(unit_id, question_id, difficulty, difficulty_band, concept_tag, prompt_html)` を `difficulty` 昇順で一覧化する。
2. **書籍横断アンカー選定**: 全単元を通覧し、書籍全体の基準となる 5〜6 問のアンカー（Lv.20 / Lv.35 / Lv.50 / Lv.65 / Lv.80 / Lv.90 付近）を 1.4 絶対ルーブリックに基づき確定する。
3. **相対逆転の検出と一括再採点**:
   - 独立サブエージェントへ一覧とアンカーのみを渡し、章を跨いだ相対逆転（「実質的に易しい発展章の問題 > 実質的に難しい導入章の問題」、同一負荷なのに章間で 15〜20pt 以上乖離している問題）を検出する。
   - 該当問題の `difficulty` のみを校正し、書籍全体で単調な難易度順序（相対逆転ゼロ）に揃える。
4. **機械同期 ＆ 最終ゲート検証**:
   - 更新した全単元 JSON に対して一括で `--fix` を実行し、`difficulty_band` と `source_metrics` を自動同期する：
     ```powershell
     node scripts/validate_unit.mjs output_units/<book_id>_*.json --fix
     ```
   - 続けて `--require-audit` で全ファイルが `100/100 [PASS]` であることを確認する：
     ```powershell
     node scripts/validate_unit.mjs output_units/<book_id>_*.json --require-audit
     ```
5. **差分報告 ＆ アプリ反映案内**:
   - 変更問題数・最大移動幅・章別の新難易度レンジ（min〜max / avg）を一覧報告する。
   - ユーザーが PC 版アプリ「教材を追加」から更新後 JSON を再取り込み（同一 `unit_id` 上書き）し、「今すぐ同期」を実行すれば、`question_id` が不変のため学習履歴・FSRS記憶データを1件も失わずに最新難易度が反映される。

---

## 付録：v3.0.0 単元 JSON 必須ルート構造（クイックリファレンス）

- `schema_version`: `"3.0.0"`
- `book`: `{ book_id, title, short_title, theme_color, structure_type ("flat" | "chapter_only" | "chapter_unit" | "part_chapter_unit") }`（同一 `book_id` で `structure_type` を全単元統一）
- `part`: `null | { part_id, part_number, title, order }`
- `chapter`: `null | { chapter_id, chapter_number, title, order }`
- `unit`: `{ unit_id, unit_number, title, subtitle, order, page_range ("12-20" 等の数値範囲のみ), estimated_study_minutes, generated_at }`
- `source_metrics`: `{ source_pages, estimated_char_count, key_concepts_count, key_concepts, total_cards, total_questions, difficulty_summary: { min, max, avg, bands: { basic, standard, advanced } }, type_distribution }`
- `lecture_cards`: `[{ card_id, order, tag, title, body_html, key_points, comparison_table, stimulus, memory_hook ("覚え方のコツ"), cloze_terms?, micro_check? }]`
- `questions`: `[{ question_id, difficulty, difficulty_band, discrimination, type ("single_choice" | "multi_select" | "true_false" | "cloze_choice" | "ordering" | "matching"), concept_tag (16字以内・1単元2〜5種), prompt_html, stimulus, payload, answer, explanation: { core, distractor_analysis, takeaway }, source_page ("15" 等の数値のみ) }]`
- `quality_audit`: Stage 3 完了後に記録（`protocol_version`, `audited_at`, `auditor_mode: "independent_blind"`, `checks` 5項目, `blind_solve_accuracy`, `summary`）
