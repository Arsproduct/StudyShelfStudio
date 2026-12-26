# PROGRESS.md — StudyShelf Studio 進捗台帳 ＆ 5層品質ゲート実測記録（v2.0）

> **運用ルール**:
> - 新規セッション開始時は必ず本ファイルを確認し、未完了の最初のフェーズから着手する。
> - `SPEC.md` は Living Spec であり、ユーザー希望に合わせて Antigravity 内でいつでも改訂可能。改訂時は本ファイルのフェーズ構成も同期更新する。
> - テスト・ビルド合格時のみ `git commit` し、劣化時は即 `git reset --hard HEAD` で巻き戻す。
> - クォータ上限が迫ったらモデルを落とさず、末尾「中断メモ」へ正確な状態を書き出して停止する。

---

## フェーズ別チェックリスト

### 準備：対話的ブラッシュアップ ＆ 環境実測（Step 1）
- [x] **Pre-Flight 1A（環境実測＆設計監査＆希望ヒアリング）**: Node `v26.14.0` / npm `11.21.3` / Git `2.49.0` / Chrome・Edge 実測、設計レッドチーム監査、ユーザー6問合意、`reference/` の v2.0.0 実データ解析完了
- [x] **Pre-Flight 1B（希望反映＆計画確定 v2.0）**: ユーザー回答・監査改善点・凍結契約を3文書へ反映、`.gitignore` 作成、初回 `git commit`

### 第1部：ドメイン科学エンジン ＆ 無損失移行（`src/domain/`）
- [ ] **Phase 0**: プロジェクト雛形構築（Vite 安定版 + React 19 + TS + Tailwind v4 + `motion` + KaTeX + Dexie + Zod + PWA + Vitest + Playwright）
- [ ] **Phase 1**: `schema.ts`, `sanitize.ts`（純粋TS＋数式保護）, `questionLinter.ts`（自動修復含む）, `v2Migration.ts`
- [ ] **Phase 2**: `fsrs.ts` (FSRS v5＋リハビリ優先), `ranking.ts` (`Unranked`〜`Grandmaster` ＆ 通常不減1000点スコア), `gamification.ts` (デイリーリング・ストリーク＆フリーズ)
- [ ] **Phase 3**: `tests/domain.test.ts` **★品質ゲート1（層1：数理・移行・XSS・リンター実証）**

### 第2部：3-2-1 鉄壁ストレージ ＆ GitHub分割同期（`src/storage/`）
- [ ] **Phase 4**: `db.ts` (Dexie + persist + 3世代スナップショット), `repository.ts`, `backup.ts` (SHA-256), `sampleBook.ts`
- [ ] **Phase 5**: `syncEngine.ts`, `syncCrypto.ts`, `githubRepoSync.ts`（ファイル分割同期）, `githubGistSync.ts`, `tests/storage_sync.test.ts`

### 第3部：API不要・高品質チャット＆Antigravity教材ワークフロー（`src/workflow/`）
- [ ] **Phase 6**: `jsonCleaner.ts`, `repairPrompt.ts`（修正パッチJSON自動差し替え含む）, `unitMerger.ts`, `skillBuilder.ts`（標準1発／分割濃密モード）, `scripts/validate_unit.mjs`, `tests/workflow_linter.test.ts` **★品質ゲート2（層2実証）**

### 第4部：商用級 Mobile-First UI/UX（`src/ui/`）
- [ ] **Phase 7**: `platform/` (Sound/Haptics/TTS), `useAppStore.ts`（揮発UI状態専用）, `ui/components/` (3段階`MathText`・統一`StimulusRenderer`・`TierBadge`・`StreakRing`・`BottomNav`)
- [ ] **Phase 8**: `HomeScreen.tsx`, `LibraryScreen.tsx`, `BookDetailScreen.tsx`
- [ ] **Phase 9**: `LectureScreen.tsx`（伏せ字・ミニ確認・TTS・スワイプ）, `QuizScreen.tsx`（全7形式＋シームレス解説シート＋片手FSRS評価）, `ResultScreen.tsx`
- [ ] **Phase 10**: `ReviewHubScreen.tsx`（リハビリ優先＆セッション上限）, `AnalyticsScreen.tsx`
- [ ] **Phase 11**: `MaterialWorkflowScreen.tsx`, `ImportConfirmModal.tsx`（パッチ自動差し替え含む）, `QuestionEditorModal.tsx`, `SettingsScreen.tsx`（GitHub分割同期＆暗号引き継ぎ）

### 第5部：Playwright 実機 Visual QA・E2E・デプロイ完結
- [ ] **Phase 12**: `tests/e2e/visual_qa.spec.ts` **★品質ゲート3（層3レイアウト機械監査＋層4 12画面視覚ルーブリック監査）**
- [ ] **Phase 13**: `tests/e2e/full_journey.spec.ts` **★品質ゲート4（層5 E2E・オフラインPWA・データ復元実証）**
- [ ] **Phase 14**: GitHub Pages 自動デプロイ設定（`.github/workflows/deploy.yml`）・軽量 `capacitor.config.ts`・`DEPLOY_AND_USAGE_GUIDE.md`・最終ビルド＆`git commit`

---

## 5層品質ゲート実測ログ

### 品質ゲート1（Phase 3：層1 ドメイン数理＆移行）
- `npm run test` (`tests/domain.test.ts`): 未実施
- FSRS v5 記憶率/安定度テスト・v2.0.0無損失変換・XSS＆数式共存・悪問リンター＆自動修復: 未実施

### 品質ゲート2（Phase 5〜6：ストレージ同期＆層2 教材ワークフロー）
- `tests/storage_sync.test.ts`（SHA-256バックアップ・GitHub分割同期マージ・暗号引き継ぎ・スナップショット復旧）: 未実施
- `tests/workflow_linter.test.ts`（クレンジング・自動修復・ピンポイント修正プロンプト＆パッチ自動差し替え・分割結合・CLI検品）: 未実施

### 品質ゲート3（Phase 12：層3・層4 Visual QA）
- 層3 レイアウト機械監査（`390x844` / `412x915` / `1280x800`・横はみ出し0・重なり0・44px準拠・エラー0）: 未実施
- 層4 12画面視覚ルーブリック採点（基準：全5項目4点以上・合計21/25点以上）: 未実施

### 品質ゲート4（Phase 13〜14：層5 E2E・オフラインPWA・配布）
- `full_journey.spec.ts`（v2移行→講義→全7形式演習→オフライン→エクスポート＆復元）: 未実施
- プロダクションビルド＆PWA Service Worker検証: 未実施

---

## 凍結契約メモ（Pre-Flight 1B 実測確定済みスキーマ・設計契約）

### 1. 確定ユーザー合意事項
- **デザイン**: スタディサプリ × Notion × Linear 系（知的モダン・エディトリアル、ライト/ダーク手動＆OS切替）
- **ティア体系**: `Unranked` → `Bronze` → `Silver` → `Gold` → `Platinum` → `Diamond` → `Master` → `Grandmaster`（通常演習・復習ではスコア絶対不減）
- **解説シート操作**: 正解時＝中央大ボタン「できた (Good)」＋左右「迷った (Hard)」「楽勝 (Easy)」、不正解時＝「次へ (Again)」
- **クラウド同期**: GitHub Private Repo（ファイル分割同期：`manifest.json`, `books/<book_id>.json`, `progress/<device_id>.json`）＋ Secret Gist 同期（Google Drive OAuth は廃止）
- **スコープ**: 全7出題形式・アクティブ講義TTS実装・GitHub Pages PWA 最優先最適化・`capacitor.config.ts` は任意/軽量構成

### 2. 実測済み v2.0.0 互換契約（`reference/studyshelf-backup-2026-12-20.json` 解析結果）
- **バックアップJSONトップレベル**: `{ backup_version: "2.0.0", exported_at: string, state: { storageVersion: "2.0.0", updatedAt: number, books: Record<book_id, BookV2>, progress: { history, abilities, completedLectures } } }`
- **BookV2**: `{ book_id, title, short_title, theme_color, structure_type, createdAt, updatedAt, units: Record<string, UnitV2> }`
- **UnitV2**: `{ schema_version: "2.0.0", book, part, chapter, unit, source_metrics, lecture_cards, questions }`
- **QuestionV2 (6種)**:
  - `single_choice`: `payload.choices[{id, text_html}]`, `answer: string`
  - `multi_select`: `payload.{select_count, choices[]}`, `answer: string[]`
  - `true_false`: `payload.{statement_html, correction_html}`, `answer: boolean`
  - `cloze_choice`: `payload.{template_html, blanks[{index, options[]}]}`, `answer: string[]`
  - `ordering`: `payload.{instruction, items[{id, text_html}]}`, `answer: string[]`
  - `matching`: `payload.pairs[{left_id, left_html, right_id, right_html}]`, `answer: Record<left_id, right_id>`
- **Explanation**: `{ core, distractor_analysis, takeaway }`
- **StimulusV2**: `null | { type: "table", caption, headers, rows } | { type: "svg", caption, svg_html }`
- **ProgressV2**:
  - `history[question_id]`: `{ attempts, correctCount, streak, lastResult, isUnsure, nextReviewAt, lastAnsweredAt }`
  - `abilities["book:<id>" | "chapter:<id>:<cid>" | "unit:<id>:<uid>"]`: `{ theta, rd, answeredCount, uniqueSolvedIds }`
  - `completedLectures[unit_id]`: `number` (epoch ms)

### 3. v3.0.0 拡張契約
- **出題形式**: v2 の 6 形式 + `short_recall`（`payload: { prompt_hint?, model_answer_html, key_terms? }`, `answer: string`）
- **構造化図表 (`stimulus`)**: `xy_plot`（軸・複数系列 `points`・`refLines`・`annotations`）＋ `bar`（カテゴリ・系列・値ラベル）＋ `table` ＋ `svg`
- **講義カード (`lecture_cards`)**: v2 フィールド完全維持 + 任意 `cloze_terms?: string[]` + 任意 `micro_check?: { question_html, options: [string, string], answer_index: 0 | 1, feedback_html }`
- **状態管理境界**: Dexie + `useLiveQuery` が永続データの唯一の正。Zustand は揮発UI・演習セッション状態専用。

---

## 中断メモ / 次セッション開始点
- **現在の状態**: Pre-Flight 1A・1B 完了（確定版 v2.0 3文書＋`.gitignore` コミット済み）。
- **次にやること**: **Phase 0（プロジェクト雛形構築＆初回ビルド・Playwright確認）** から実装を開始する。
