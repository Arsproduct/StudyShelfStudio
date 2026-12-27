---
name: create-studyshelf-unit
description: StudyShelf Studio v3.0.0 公式教材制作・3段階独立査読プロトコル。incoming_units/ のソースから高品質な単元 JSON を生成し、強化版 validate_unit.mjs と作問履歴を見ない独立ブラインド査読（Stage 3）を経て output_units/ へ安全に出力する。
---

# StudyShelf Studio 教材制作・独立査読プロトコル（v3.0.0 確定版）

本スキルは、StudyShelf Studio 向けの単元 JSON（`schema_version: "3.0.0"`）を **単一パイプライン（Stage 1 → Stage 2 → Stage 3）** で商用試験品質に仕上げるための公式手順書です。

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

### 1.1 講義カード（`lecture_cards`）の品質基準
- 5〜8枚を目安に、概念の因果・構造が1カード1テーマで腹落ちするよう構成する。
- 重要語句は `<mark>...</mark>` で強調し、`cloze_terms` 配列にも登録して暗記シート（タップ伏せ字）を機能させる。
- 可能なカードに 2 択の `micro_check`（能動想起チェック）と `memory_hook`（記憶のフック）を付ける。
- 数式・化学式・反応式はすべて KaTeX（`$...$` / `$$...$$`）で記述し、生の `<sub>`/`<sup>` を多用しない。JSON 内のバックスラッシュは必ず二重エスケープ（`\\text{SiO}_2`, `\\Delta H` 等）する。
- グラフや比較表が理解を助ける場合は統一 `stimulus`（`xy_plot` / `bar` / `table` / `svg`）を活用する。

### 1.2 問題（`questions`）の品質基準
- **出題形式の多様化**: `single_choice`, `multi_select`, `true_false`, `cloze_choice`, `ordering`, `matching`, `short_recall` を内容に応じてバランス良く組み合わせる（1単元あたり 10〜14 問を目安、ユーザー指定があれば従う）。
- **ブルーム分類法重視**: 単なる用語丸暗記・講義文コピペ問題を避け、「理解・適用・分析・グラフ読み取り・因果推論」を問う。
- **図表の位置ルール（厳守）**: UI 上では `prompt_html` が上、`stimulus` が下に描画されるため、**絶対に「上図」「上表」「上記グラフ」と書かない**。必ず「下図」「下表」「下のグラフ」を使う。また、問題文で図表を参照する場合は必ず `stimulus` を設定する。
- **独立完結性**: 「図3.2参照」「p.45参照」「本書では」「前章の通り」などの外部参照を一切含めず、問題と `stimulus` だけで解けるようにする。
- **難易度帯の厳密整合**:
  - `0〜39`: `basic`
  - `40〜70`: `standard`
  - `71〜100`: `advanced`
- **誤答設計と選択肢バランス**:
  - 誤答は「典型的な誤解・符号ミス・単位混同・条件取り違え」から作る。
  - 正解だけ極端に長い／丁寧すぎるネタバレや、誤答だけに「絶対に〜ない」「例外なくすべて」が偏る悪問を禁止する。
  - 正解文面をそのまま問題文中に漏らさない。
- **3層解説（必須）**:
  - `explanation.core`: 結論と明確な数理・理論的根拠
  - `explanation.distractor_analysis`: 誤答がなぜ誤りかの具体的な反証（`short_recall` 以外は必須）
  - `explanation.takeaway`: 類題にも使える判断軸・着眼点
  - `source_page`: 元資料の該当ページ番号

### 1.3 一時保存
- 生成したドラフトを `output_units/<file>.json` に保存する（この時点では `quality_audit` は未記入、または全チェック完了後に記入する）。

---

## Stage 2：強化版 CLI 機械検品（0エラー・0警告・100点合格）

以下を実行し、機械的に検出可能な欠陥を **すべて 0 件（`Score: 100/100`）** にする。

```powershell
node scripts/validate_unit.mjs output_units/<file>.json
```

- 自動修復可能な項目（`上図/上表`、`difficulty_band`、`source_metrics`、危険な HTML/SVG）がある場合は `--fix` を使う：
  ```powershell
  node scripts/validate_unit.mjs output_units/<file>.json --fix
  ```
- 検出される主要ルール：`top_reference_mismatch`, `difficulty_band_mismatch`, `source_metrics_mismatch`, `external_reference`, `choice_length_bias`, `double_negation`, `explanation_missing`, `unclosed_katex`, `answer_integrity`, `duplicate_question_id`, `choice_duplicate_text`, `missing_stimulus_for_ref`, `absolute_word_tell`, `prompt_answer_leak`, `unsafe_html`, `unsafe_svg`。
- **禁止事項**: Stage 2 が `[FAIL]` のまま Stage 3 へ進まないこと。

---

## Stage 3：独立・敵対的査読（形骸化防止ルール — 最重要）

「自分で作った問題を同じ文脈で眺めてOKと言う」自己承認の形骸化を防ぐため、Stage 3 は必ず以下の厳格な手順で実施する。

### 3.1 独立ブラインド査読の実行ルール
1. **履歴遮断（独立コンテキスト）**:
   - 可能であれば **別サブエージェント（`invoke_subagent` / `research` 等）** に、**作問時の思考履歴を一切渡さず**、以下の2点だけを渡して査読させる：
     - ① 解答・解説・`quality_audit` を伏せた問題リスト（`question_id`, `type`, `difficulty`, `prompt_html`, `stimulus`, `payload` のみ）
     - ② `incoming_units/` 内の元ソースファイルパス
   - サブエージェントはまず**正答を見ずに全問を自力で解く（ブラインド解答テスト）**。
   - その後、元の JSON の `answer`・`explanation` と照合し、不一致・別解・曖昧さ・元ソースとの矛盾をすべて列挙する。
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
   5. **`difficulty_calibrated`（難易度・誤答バランス校正）**:
      - `difficulty`（0〜100）が実際の思考ステップ数と合致しているか？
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
  "summary": "独立ブラインド解答テストで全12問の一意正答を確認。元資料の数式・前提条件照合およびQ4・Q9の誤答バランス修正を経て全5チェック合格。"
}
```

最後に、**`--require-audit` オプション付き**で CLI 最終検品を実行し、`[PASS]`（終了コード `0`）を確認してからユーザーへ完了報告する：

```powershell
node scripts/validate_unit.mjs output_units/<file>.json --require-audit
```

---

## 付録：v3.0.0 単元 JSON 必須ルート構造（クイックリファレンス）

- `schema_version`: `"3.0.0"`
- `book`: `{ book_id, title, short_title, theme_color, structure_type ("flat" | "chapter_only" | "chapter_unit" | "part_chapter_unit") }`
- `part`: `null | { part_id, part_number, title, order }`
- `chapter`: `null | { chapter_id, chapter_number, title, order }`
- `unit`: `{ unit_id, unit_number, title, subtitle, order, page_range, estimated_study_minutes, generated_at }`
- `source_metrics`: `{ source_pages, estimated_char_count, key_concepts_count, key_concepts, total_cards, total_questions, difficulty_summary: { min, max, avg, bands: { basic, standard, advanced } }, type_distribution }`
- `lecture_cards`: `[{ card_id, order, tag, title, body_html, key_points, comparison_table, stimulus, memory_hook, cloze_terms?, micro_check? }]`
- `questions`: `[{ question_id, difficulty, difficulty_band, discrimination, type, concept_tag, prompt_html, stimulus, payload, answer, explanation: { core, distractor_analysis, takeaway }, source_page }]`
- `quality_audit`: Stage 3 完了後に記録（`protocol_version`, `audited_at`, `auditor_mode: "independent_blind"`, `checks` 5項目, `blind_solve_accuracy`, `summary`）
