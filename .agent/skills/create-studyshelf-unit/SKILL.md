---
name: create-studyshelf-unit
description: StudyShelf Studio v3.0.0 公式教材制作・3段階独立査読プロトコル。incoming_units/ のソースから高品質な単元 JSON を生成し、書籍共通の絶対難易度ルーブリック・アンカー参照・強化版 validate_unit.mjs・作問履歴を見ない独立ブラインド査読（Stage 3）を経て output_units/ へ安全に出力する。
---

# StudyShelf Studio 教材制作・独立査読プロトコル（v3.0.0 改訂版）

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

### 1.0 2単元目以降の「アンカー問題参照」（必須手順）
実力判定テスト（IRT-CAT）が章を跨いで正確に機能するよう、**同一書籍の既存単元が `output_units/` 内に1つ以上存在する場合、作問着手前に必ずアンカー参照を行う**こと。

1. `output_units/` 内の同一 `book_id` の既存単元 JSON を走査し、確定済みの問題群から難易度の基準となる **アンカー問題** を 3〜4 問抽出する（目安：**Lv.25 相当**・**Lv.45 相当**・**Lv.70 相当**、該当があれば **Lv.85 相当**）。
2. 抽出したアンカー問題の「問題文・思考ステップ数・確定 `difficulty`」を基準メモとして整理する。
3. 新規単元の各問題に `difficulty` を付与する際は、**必ずこれらアンカー問題と相対比較**し、「アンカー Lv.45 より明確に易しいか／同等か／難しいか」で値を決めること。
4. 1単元目の場合は、下記 **1.3 書籍共通5段階絶対ルーブリック** のみに厳密に従って初期アンカーとなる基準値を設定する。

### 1.1 講義カード（`lecture_cards`）の品質基準
- **枚数の自動最適化（デフォルト）**: ユーザーから明示指定がない限り、資料の文章量・概念数・図表密度に応じて **4〜8枚** の範囲で自律決定する（水増しゼロ・取りこぼしゼロ）。1カード1テーマで概念の因果・構造が腹落ちするよう構成する。
- 重要語句は `<mark>...</mark>` で強調し、`cloze_terms` 配列にも登録して暗記シート（タップ伏せ字）を機能させる。
- 可能なカードに 2 択の `micro_check`（ミニ確認）と `memory_hook`（**覚え方のコツ**）を付ける。
- 数式・化学式・反応式はすべて KaTeX（`$...$` / `$$...$$`）で記述し、生の `<sub>`/`<sup>` を多用しない。JSON 内のバックスラッシュは必ず二重エスケープ（`\\text{SiO}_2`, `\\Delta H` 等）する。
- グラフや比較表が理解を助ける場合は統一 `stimulus`（`xy_plot` / `bar` / `table` / `svg`）を活用する。

### 1.2 問題（`questions`）・問題数の自動最適化・テーマ（`concept_tag`）・ページ表記の品質基準
- **問題数の自動最適化（デフォルト・おまかせモード）**:
  - ユーザーから問題数の明示指定がない限り、固定問題数で縛らず、**読み込んだ資料の文章量・主要論点数・図表や数式の密度から最適な問題数を自律判断する（水増しゼロ・取りこぼしゼロ）**。
  - **安全枠の目安**:
    - 軽めの節（導入・定義中心・1〜2ページ相当）: **6〜9問**
    - 標準的な節（主要原理＋適用・3〜5ページ相当）: **10〜14問**
    - 濃密な節（複数法則・図表や計算が多い・6ページ以上相当）: **15〜18問**
    - **18問超相当の分量**がある場合は、1単元へ無理に詰め込まず **単元分割を提案** すること。
  - ユーザーから問題数の指定がある場合のみ、指定された目安数を優先する。
  - **選定根拠の報告義務**: 制作完了報告に、**選定した問題数と講義カード枚数の根拠を1行で明記**すること（例：`分量・論点密度（主要4論点・図表2点）に基づき、講義6枚・問題12問を選定`）。
- **出題形式の多様化**: `single_choice`, `multi_select`, `true_false`, `cloze_choice`, `ordering`, `matching`, `short_recall` を内容に応じてバランス良く組み合わせる。
- **ブルーム分類法重視**: 単なる用語丸暗記・講義文コピペ問題を避け、「理解・適用・分析・グラフ読み取り・因果推論」を問う。
- **図表の位置ルール（厳守）**: UI 上では `prompt_html` が上、`stimulus` が下に描画されるため、**絶対に「上図」「上表」「上記グラフ」と書かない**。必ず「下図」「下表」「下のグラフ」を使う。また、問題文で図表を参照する場合は必ず `stimulus` を設定する。
- **独立完結性**: 「図3.2参照」「p.45参照」「本書では」「前章の通り」などの外部参照を一切含めず、問題と `stimulus` だけで解けるようにする。
- **概念タグ（`concept_tag` / UI表示：テーマ）規約（厳守）**:
  - **種類数上限**: 1単元あたり原則 **2〜5種類以内**（15問以上の大型単元でも最大6種類）。講義カードの大テーマと対応づける。
  - **集約原則**: 1タグあたり原則 **2問以上** を紐づけ、1問1タグの単発乱立を禁止する（全5問以下の小型単元を除く）。
  - **文字数上限**: **12文字以内目安・上限16文字** の簡潔な名詞句とする（例：`反応速度式`、`活性化エネルギー`、`化学平衡`）。説明文調の長文タグ（17文字以上）はリンター警告となる。
  - **表記統一**: 同一書籍・単元内で表記揺れを禁止し、`source_metrics.key_concepts` と一致させる。
- **ページ表記規約（`unit.page_range` / `source_page`・厳守）**:
  - **`p.`・`pp.`・`P.`・`ページ`・`頁` を絶対に付けない**（UI側が単一の `p.` を自動付与するため、`p.1-6` と書くと `p.p.1-6` 二重表記の原因になる）。
  - 半角数字と半角ハイフンのみで記載する（例：`"12-20"`, `"15"`）。全角数字・波ダッシュ（`〜`）も禁止する（`"付録A"` 等の非数値ラベルのみそのまま記載可）。
- **誤答設計と選択肢バランス**:
  - 誤答は「典型的な誤解・符号ミス・単位混同・条件取り違え」から作る。
  - 正解だけ極端に長い／丁寧すぎるネタバレや、誤答だけに「絶対に〜ない」「例外なくすべて」が偏る悪問を禁止する。
  - 正解文面をそのまま問題文中に漏らさない。
- **3層解説（必須）**:
  - `explanation.core`: 結論と明確な数理・理論的根拠
  - `explanation.distractor_analysis`: 誤答がなぜ誤りかの具体的な反証（`short_recall` 以外は必須）
  - `explanation.takeaway`: 類題にも使える判断軸・解法のコツ
  - `source_page`: 元資料の該当ページ番号（`p.` なしの半角数字のみ、例 `"15"`）

### 1.3 書籍共通「絶対難易度ルーブリック（1〜100）」（CAT 精度の要）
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

### 1.4 一時保存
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
- 検出される主要ルール：`top_reference_mismatch`, `page_ref_format`, `concept_tag_missing`, `concept_tag_too_long`, `concept_tag_proliferation`, `difficulty_band_mismatch`, `source_metrics_mismatch`, `external_reference`, `choice_length_bias`, `double_negation`, `explanation_missing`, `unclosed_katex`, `answer_integrity`, `duplicate_question_id`, `choice_duplicate_text`, `missing_stimulus_for_ref`, `absolute_word_tell`, `prompt_answer_leak`, `unsafe_html`, `unsafe_svg`。
- **注意**: リンターは単元内難易度分布の均等配分を強制しないため、導入章（Lv.15〜55 中心）や専門章（Lv.45〜95 中心）でも 100/100 PASS となる。
- **禁止事項**: Stage 2 が `[FAIL]` のまま Stage 3 へ進まないこと。

---

## Stage 3：独立・敵対的査読（形骸化防止ルール — 最重要）

「自分で作った問題を同じ文脈で眺めてOKと言う」自己承認の形骸化を防ぐため、Stage 3 は必ず以下の厳格な手順で実施する。

### 3.1 独立ブラインド査読の実行ルール
1. **履歴遮断（独立コンテキスト）**:
   - 可能であれば **別サブエージェント（`invoke_subagent` / `research` 等）** に、**作問時の思考履歴を一切渡さず**、以下の3点だけを渡して査読させる：
     - ① 解答・解説・`quality_audit` を伏せた問題リスト（`question_id`, `type`, `difficulty`, `concept_tag`, `prompt_html`, `stimulus`, `payload` のみ）
     - ② `incoming_units/` 内の元ソースファイルパス
     - ③ **同一書籍の既存単元（`output_units/` 内）から抽出したアンカー問題リスト**（例：Lv.25 / Lv.45 / Lv.70 / Lv.85 相当の `question_id`・`difficulty`・`prompt_html` のみ、2単元目以降は必須）
   - サブエージェントはまず**正答を見ずに全問を自力で解く（ブラインド解答テスト）**。
   - その後、元の JSON の `answer`・`explanation` と照合し、不一致・別解・曖昧さ・元ソースとの矛盾・アンカー問題との難易度逆転をすべて列挙する。
2. **5つの必須敵対的チェック（1問ずつ審査）**:
   1. **`blind_solve_passed`（独立ブラインド解答テスト）**:
      - 正答・解説を見ずに解いて、制作者の意図した正答に一意に辿り着けるか？
      - 別解が成立しないか？問題文の解釈が2通り以上に割れないか？
   2. **`source_fact_verified`（元ソース事実・数式照合）**:
      - 元画像・資料の数値、単位、符号、化学式、定義、グラフの軸・傾向と1点も矛盾していないか？
      - 元資料に書かれていない憶測を事実として混ぜていないか？
   3. **`premise_attack_passed`（前提条件・例外攻撃）**:
      - 「理想気体」「定温・定圧」「希薄溶液」「標準状態」「可逆過程」「対象とする範囲」などの前提条件が欠けていて、厳密には反例が成立する問題になっていないか？
   4. **`cognitive_level_passed`（認知レベル審査）**:
      - 講義カードの文章をそのまま穴抜きしただけの丸暗記問題や、専門知識がなくても日本語の常識だけで解けてしまう問題になっていないか？
   5. **`difficulty_calibrated`（絶対難易度校正・アンカー整合・誤答バランス）**:
      - `difficulty`（1〜100）が **書籍共通5段階絶対ルーブリック**（1.3）と合致しているか？
      - 2単元目以降では、`output_units/` 既存単元の **アンカー問題** と相対比較して章間逆転が起きていないか？（無理に単元内で 20〜90 へ引き伸ばしていないか？）
      - 誤答がもっともらしいか（あからさまな捨て選択肢がないか）？

### 3.2 不合格時の差し戻しループ
- 5項目のうち1問でも欠陥が見つかった場合：
  1. 該当問題を具体的に修正する（誤魔化し・言い訳で通さない）。
  2. **Stage 2（`node scripts/validate_unit.mjs output_units/<file>.json`）を再実行**して 100点を確認する。
  3. 修正した問題について **Stage 3 を再査読**する。

### 3.3 `quality_audit` の記録と最終ゲート合格
全5チェックに合格したら、単元 JSON のルートに以下の `quality_audit` オブジェクトを記録する：

```json
"quality_audit": {
  "protocol_version": "3.0.0",
  "audited_at": "2026-12-27T15:30:00+09:00",
  "auditor_mode": "independent_blind",
  "checks": {
    "blind_solve_passed": true,
    "source_fact_verified": true,
    "premise_attack_passed": true,
    "cognitive_level_passed": true,
    "difficulty_calibrated": true
  },
  "blind_solve_accuracy": 100,
  "summary": "独立ブラインド解答テストで全12問の一意正答を確認。元資料の数式・前提条件照合、既存単元アンカー（Lv.25/45/70）との絶対難易度整合およびQ4・Q9の誤答バランス修正を経て全5チェック合格。"
}
```

最後に、**`--require-audit` オプション付き**で CLI 最終検品を実行し、`[PASS]`（終了コード `0`）を確認してから、**選定した問題数・講義カード枚数の根拠を1行添えて**ユーザーへ完了報告する：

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
2. **書籍横断アンカー選定**: 全単元を通覧し、書籍全体の基準となる 5〜6 問のアンカー（Lv.20 / Lv.35 / Lv.50 / Lv.65 / Lv.80 / Lv.90 付近）を 1.3 絶対ルーブリックに基づき確定する。
3. **相対逆転の検出と一括再採点**:
   - 可能であれば独立サブエージェントへ一覧とアンカーのみを渡し、章を跨いだ相対逆転（「実質的に易しい発展章の問題 > 実質的に難しい導入章の問題」、同一負荷なのに章間で 15〜20pt 以上乖離している問題）を検出する。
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
- `book`: `{ book_id, title, short_title, theme_color, structure_type ("flat" | "chapter_only" | "chapter_unit" | "part_chapter_unit") }`
- `part`: `null | { part_id, part_number, title, order }`
- `chapter`: `null | { chapter_id, chapter_number, title, order }`
- `unit`: `{ unit_id, unit_number, title, subtitle, order, page_range ("12-20" 等の数値範囲のみ), estimated_study_minutes, generated_at }`
- `source_metrics`: `{ source_pages, estimated_char_count, key_concepts_count, key_concepts, total_cards, total_questions, difficulty_summary: { min, max, avg, bands: { basic, standard, advanced } }, type_distribution }`
- `lecture_cards`: `[{ card_id, order, tag, title, body_html, key_points, comparison_table, stimulus, memory_hook ("覚え方のコツ"), cloze_terms?, micro_check? }]`
- `questions`: `[{ question_id, difficulty, difficulty_band, discrimination, type, concept_tag (16字以内・1単元2〜5種), prompt_html, stimulus, payload, answer, explanation: { core, distractor_analysis, takeaway }, source_page ("15" 等の数値のみ) }]`
- `quality_audit`: Stage 3 完了後に記録（`protocol_version`, `audited_at`, `auditor_mode: "independent_blind"`, `checks` 5項目, `blind_solve_accuracy`, `summary`）
