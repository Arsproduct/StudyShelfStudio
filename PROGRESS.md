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
- [x] **Phase 0**: プロジェクト雛形構築（Vite 6.4.6 + React 19 + TS strict + Tailwind v4 `@custom-variant dark` + `motion` + KaTeX ローカル `.woff2` + Dexie + Zod + `vite-plugin-pwa` + Vitest + Playwright Chromium 導入済み・初回ビルド＆型チェック0警告合格）
- [x] **Phase 1**: `schema.ts`, `sanitize.ts`（純粋TS＋数式保護）, `questionLinter.ts`（自動修復含む）, `v2Migration.ts`
- [x] **Phase 2**: `fsrs.ts` (FSRS v5 19パラメータ＋リハビリ優先キュー), `ranking.ts` (`Unranked`〜`Grandmaster` 8ステージ・通常不減1000点スコア・3指標昇格チェック・IRT-CAT), `gamification.ts` (デイリーリング・7日自動付与フリーズ最大2個・1日抜け自動保護・XP・単元冠バッジ)
- [x] **Phase 3**: `tests/domain.test.ts` **★品質ゲート1（層1：数理・移行・XSS・リンター実証）合格**

### 第2部：3-2-1 鉄壁ストレージ ＆ GitHub分割同期（`src/storage/`）
- [x] **Phase 4**: `db.ts` (Dexie + `navigator.storage.persist()`監視 + SHA-256付きローカル3世代自動スナップショット), `repository.ts`, `backup.ts` (SHA-256検証付き完全バックアップ・秘密鍵除外・v2.0.0無損失取込), `sampleBook.ts` (KaTeX・全4図表・伏せ字＆ミニ確認・全7形式・リンター100点)
- [x] **Phase 5**: `syncEngine.ts` (和集合＆FSRS最新優先＆Tombstone競合安全マージ・自動同期スケジューラ), `syncCrypto.ts` (PBKDF2+AES-GCM設定引き継ぎ), `providers/githubRepoSync.ts`（UTF-8 Base64・404/409自動リトライ・Antigravity `git push` 配信対応）, `providers/githubGistSync.ts`（Secret Gist同期・409自動リトライ）, `tests/storage_sync.test.ts` **全合格**

### 第3部：API不要・高品質チャット＆Antigravity教材ワークフロー（`src/workflow/`）
- [x] **Phase 6**: `jsonCleaner.ts`, `repairPrompt.ts`（修正パッチJSON自動差し替え含む）, `unitMerger.ts`, `skillBuilder.ts`（標準1発／分割濃密モード）, `scripts/validate_unit.mjs`, `tests/workflow_linter.test.ts` **★品質ゲート2（層2実証）合格**

### 第4部：商用級 Mobile-First UI/UX（`src/ui/`）
- [x] **Phase 7**: `src/index.css` デザインシステム, `platform/` (Sound/Haptics/TTS), `useAppStore.ts`（揮発UI状態専用）, `ui/components/` (3段階`MathText`・統一`StimulusRenderer`＋ライトボックス・`TierBadge`・`StreakRing`・`SyncStatusBadge`・`BottomNav`)
- [x] **Phase 8**: `HomeScreen.tsx`, `LibraryScreen.tsx`, `BookDetailScreen.tsx`（4構造ロードマップ・透明3指標昇格チェック・IRT-CATパネル）＆ `App.tsx` シェル統合
- [x] **Phase 9**: `LectureScreen.tsx`（伏せ字・ミニ確認・TTS・スワイプ）, `QuizScreen.tsx`（全7形式＋シームレス解説シート＋片手FSRS評価）, `ResultScreen.tsx`（祝福演出・XP/ストリーク/スコア推移・弱点再挑戦）＋ `src/domain/quizEvaluation.ts` ＆ `App.tsx` 完全配線
- [x] **Phase 10**: `ReviewHubScreen.tsx`（FSRS統合スマート復習ハブ・リハビリ優先切替・セッション上限10/20問・クイックフィルタ・予測記憶率＆次回予定日・1タップ記憶リセット/マスター除外/問題編集）, `AnalyticsScreen.tsx`（GitHub草スタイル16週ヒートマップ・概念タグ別＆書籍別弱点チャート→弱点集中演習・教材ワークフロー＆設定1タップ導線）
- [x] **Phase 11**: `MaterialWorkflowScreen.tsx`（3入口JSON取込・分割JSON結合・v3.0.0スキルビルダー・Antigravityローカル工場ガイド）, `ImportConfirmModal.tsx`（v2/v3自動判別・品質スコア＆悪問リンター・1タップ自動修復・ピンポイント修正プロンプトコピー・パッチJSON自動差し替え再検品・重複単元/書籍ガード）, `QuestionEditorModal.tsx`（全7形式インライン編集＆`MathText`/`StimulusRenderer`ライブプレビュー・`BookDetailScreen`/`ReviewHubScreen`配線）, `SettingsScreen.tsx`（GitHub Private Repo分割同期＆Secret Gist同期・PBKDF2+AES-GCM引き継ぎ＆完全オフラインSVG QRコード・永続ストレージ＆3世代スナップショット＆SHA-256バックアップ・アプリ設定＆書籍管理）, `App.tsx` 全画面・全モーダル・`AutoSyncScheduler` 完全統合

### 第5部：Playwright 実機 Visual QA・E2E・デプロイ完結
- [ ] **Phase 12**: `tests/e2e/visual_qa.spec.ts` **★品質ゲート3（層3レイアウト機械監査＋層4 12画面視覚ルーブリック監査）**
- [ ] **Phase 13**: `tests/e2e/full_journey.spec.ts` **★品質ゲート4（層5 E2E・オフラインPWA・データ復元実証）**
- [ ] **Phase 14**: GitHub Pages 自動デプロイ設定（`.github/workflows/deploy.yml`）・軽量 `capacitor.config.ts`・`DEPLOY_AND_USAGE_GUIDE.md`・最終ビルド＆`git commit`

---

## 5層品質ゲート実測ログ

### 品質ゲート1（Phase 3：層1 ドメイン数理＆移行）
- `npm run build` (`tsc --noEmit && vite build`): **合格（0警告・0エラー / 3.02s / PWA precache 67 entries・1430.51 KiB・KaTeX `.woff2` 同梱）**
- `npm run test` (`tests/domain.test.ts`): **13/13 全合格（0警告・0エラー / 669ms）**
  - FSRS v5: `R(S,S)=0.90` 厳密一致、Again/Hard/Good/Easy 4評価の安定度・難易度・次回間隔単調整合、50回連続混合レビューで NaN/負値/Infinity ゼロ、リハビリ優先キュー（`0.70〜0.89` 優先 vs `lowest_retention`）およびセッション上限検証済み
  - 2軸設計: 通常演習/復習での連続誤答によるスコア/ティア不減不変条件、8ステージ統一ティア＆透明3指標昇格チェック、IRT-CAT出題選定、7日毎ストリークフリーズ付与（最大2個）＆1日抜け自動保護検証済み
  - v2.0.0 無損失移行: リポジトリ内フィクスチャ（全6形式・SVG・履歴・能力値）＋実測バックアップ `reference/studyshelf-backup-2026-12-20.json`（1書籍・18単元・257問・99履歴・10講義完了・`zeolite_01` 877pt Master）の0件欠落移行を実証済み
  - 悪問リンター＆純粋TSサニタイザ: `上図/上表`・`difficulty_band`・`source_metrics` の検知＆1タップ自動修復、外部参照・選択肢文字数偏り・二重否定・解説欠落・未閉鎖KaTeX・生`<sub>`/`<sup>`検知、XSS 100%無害化と `$x < y > z$` 不等号保護の両立を実証済み
  - `src/domain/*.ts` の DOM / React / Dexie / Zustand 非依存（純粋TS）を確認済み
- Playwright: CLI `1.66.1`・Chromium (`chromium-1260` + `chromium_headless_shell-1260`) 導入済み（`PW_USE_CHROME=1` で `channel: 'chrome'` フォールバック対応）

### 品質ゲート2（Phase 5〜6：ストレージ同期＆層2 教材ワークフロー）
- `tests/storage_sync.test.ts`（`fake-indexeddb`実Dexieトランザクション・SHA-256バックアップ＆v2.0.0実測データ無損失取込・3世代スナップショット復旧・GitHub分割同期/Gist同期＆409リトライ＆UTF-8 Base64＆秘密鍵非含有・PBKDF2+AES-GCM引き継ぎ・`sampleBook.ts` リンター100点・DAG純粋性検査）: **10/10 全合格**
- `tests/workflow_linter.test.ts`（層2：AI出力クレンジング＆LaTeX未エスケープ修復・1タップ自動修復→残存NGピンポイント修正プロンプト→配列/`{questions}`パッチ自動差し替え再リンター0件合格＆非破壊エラー・3分割濃密結合＆ID重複検知/解決＆再集計・標準1発/分割濃密スキルビルダー＆`schema_v3.json`・`node scripts/validate_unit.mjs` 子プロセス実測 `[PASS]`終了0 / 悪問非ゼロ / `--fix`自動修復保存 / v2.0.0自動移行検品・DAG純粋性検査）: **16/16 全合格（全スイート 39/39 合格・0警告・0エラー / 2.47s）**
- `npm run typecheck` (`tsc --noEmit`): **合格（0警告・0エラー）**
- `npm run build` (`tsc --noEmit && vite build`): **合格（0警告・0エラー / 2.78s / PWA precache 67 entries・1430.55 KiB）**

### Phase 7〜8 ビルド＆単体検証実測ログ
- `npm run typecheck` (`tsc --noEmit`): **合格（0エラー・0警告）**
- `npm run test` (`vitest run`): **45/45 全合格（0エラー・0警告 / 2.13s）**（既存39テスト＋新規 `tests/ui_platform.test.ts` 6テスト：`MathText` 3段階パイプラインのKaTeX＆不等号＆XSS検証、`sound.ts`/`haptics.ts`/`tts.ts` 非対応環境安全動作、`useAppStore` ルート/履歴/トースト状態遷移）
- `npm run build` (`tsc --noEmit && vite build`): **合格（0エラー・0警告 / 3.33s / PWA precache 69 entries・2037.71 KiB・KaTeX `.woff2` 同梱）**

### Phase 9 ビルド＆単体検証実測ログ
- `npm run typecheck` (`tsc --noEmit`): **合格（0エラー・0警告）**
- `npm run test` (`vitest run`): **56/56 全合格（0エラー・0警告 / 2.18s）**（既存45テスト＋新規 `tests/quiz_evaluation.test.ts` 11テスト：全7形式 `single_choice / multi_select / true_false / cloze_choice / ordering / matching / short_recall` の正答・誤答・エッジケース、`parseClozeTemplate`、`deterministicShuffle`、`injectClozeTermsIntoHtml`、および `src/domain/` 純粋性・DAG整合検証）
- `npm run build` (`tsc --noEmit && vite build`): **合格（0エラー・0警告 / 3.50s / PWA precache 69 entries・2168.89 KiB・KaTeX `.woff2` 同梱）**

### Phase 10〜11 ビルド＆単体検証実測ログ
- `npm run typecheck` (`tsc --noEmit`): **合格（0エラー・0警告）**
- `npm run test` (`vitest run`): **61/61 全合格（0エラー・0警告 / 2.27s）**（既存56テスト＋新規 `tests/phase10_11.test.ts` 5テスト：純粋TS ISO/IEC 18004 オフラインSVG QRコード生成＆実 `SSYNC1.*` AES-256-GCM 引き継ぎコードエンコード検証・容量超過ガード、`updateBookMetadata` トランザクション整合、`AutoSyncScheduler` `autoSyncEnabled=false` 制御）
- `npm run build` (`tsc --noEmit && vite build`): **合格（0エラー・0警告 / 3.74s / `index-D3-R-iPl.js` 495.40 kB / PWA precache 69 entries・2426.06 KiB・KaTeX `.woff2` 同梱）**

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
- **現在の状態**: **Phase 0〜11 完了（全4タブ画面・全学習フルスクリーン画面・`ReviewHubScreen` / `AnalyticsScreen` / `MaterialWorkflowScreen` / `SettingsScreen`・`ImportConfirmModal` / `QuestionEditorModal`・オフラインSVG QR引き継ぎ・`App.tsx` 全ルート＆`AutoSyncScheduler` 完全統合完了、テスト61/61全合格・型チェック＆PWAビルド0エラー0警告・コミット済み）**。
- **次にやること**: **Phase 12（★品質ゲート3：層3・層4 Playwright Visual QA — `tests/e2e/visual_qa.spec.ts` ＆ `scripts/run_visual_qa.mjs` による `390×844` / `412×915` / `1280×800` 3解像度レイアウト機械監査＋主要12画面ライト/ダーク自動スクショ撮影＆5項目×5点視覚ルーブリック監査・磨き上げ）** を開始する。
