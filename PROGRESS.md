# PROGRESS.md — StudyShelf Studio 進捗台帳 ＆ 5層品質ゲート実測記録（v3.4）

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
- [x] **Phase 12**: `tests/e2e/visual_qa.spec.ts` ＆ `scripts/run_visual_qa.mjs` **★品質ゲート3（層3レイアウト機械監査 81/81 全0違反 ＋ 層4 12画面＋ダーク4画面 視覚ルーブリック 24/25点）合格**
- [x] **Phase 13**: `tests/e2e/full_journey.spec.ts` ＆ `scripts/run_full_journey.mjs` **★品質ゲート4（層5 E2E・オフラインPWA・データ復元実証）全合格**
- [x] **Phase 14**: GitHub Pages 自動デプロイ設定（`.github/workflows/deploy.yml`）・軽量 `capacitor.config.ts`・`DEPLOY_AND_USAGE_GUIDE.md`・サブパスPWA＆最終ビルド検証＆最終 `git commit` 完了

### 第6部：v3.0 実用UX刷新 ＆ Antigravity 単一パイプライン統合（Phase 15）
- [x] **Phase 15（v3.0 確定刷新）**:
  - **課題1（Antigravity 単一パイプラインへ完全一本化）**: `MaterialWorkflowScreen.tsx` をファイル読込・貼付中心のシンプル「教材を追加」画面へ刷新（重複タブ廃止）。`.gitignore` に `output_units/` を追加し、公式3段階スキル `.agent/skills/create-studyshelf-unit/SKILL.md`（Stage 1 根拠メモ付き作問 → Stage 2 強化版 `validate_unit.mjs` → Stage 3 作問履歴を見ない独立ブラインド解答テスト＆5チェック敵対的査読）を整備。`schema.ts` に `quality_audit`、`questionLinter.ts` に4種の新規悪問検出＆`evaluateQualityAudit`、`validate_unit.mjs` に `--require-audit`、`ImportConfirmModal.tsx` に「独立査読・品質チェック済み（5 / 5 合格）」表示を統合。
  - **課題2（専用 `GuideScreen` ＆ 3入口導線）**: 5章＋Q&A＋第1章内蔵の1タップコピー可能な Antigravity 定型依頼プロンプトを備えた `GuideScreen.tsx` を実装し、①各画面右上 `?` コンテキスト直行 ②分析タブのカード ③ホーム画面初回案内バナー（閉じる記憶付き）の3入口を配線。
  - **課題3（設定画面の3カテゴリタブ化＆整理）**: `SettingsScreen.tsx` を「学習・表示／同期・データ／教材管理」の3タブへ刷新し、接続設定と端末ストレージ・技術情報を折りたたみ化、スマホ ⇄ PC 双方向引き継ぎとして自然な日本語へ整理。
  - **全体横展開（自然な日本語化）**: ホーム・本棚・書籍詳細・復習・分析・演習・リザルト画面から不自然な開発者用語（`IRT-CAT`・`FSRS定着率`・`Tombstone`・`Anki地獄`・英語ラベル等）を一般学習者向け表現へ統一。
  - **最終検証実測ログ（v3.0）**:
    - `npm run typecheck`: **0エラー・0警告**
    - `npm run test`: **62/62 全合格（6ファイル・2.79s・0エラー・0警告）**
    - `npm run build`: **0エラー・0警告（3.83s・PWA precache 69 entries・2421.27 KiB）**
    - `npm run test:e2e:qa`: **3解像度（390×844 / 412×915 / 1280×800）× 全90画面チェック全0違反（横はみ出し0 / 重なり0 / BottomNav被り0 / 44px未満0 / 見切れ0 / KaTeXエラー0 / 壊れSVG0 / console.error・pageerror・unhandledrejection各0）** ＋ 実PNG 37枚中主要画面を直接目視し、390pxでの細微な折り返し・ボタン省略5箇所を修正して再撮影＆再目視合格（25/25点相当）
    - `npm run test:e2e:journey`: **1/1 PASS（27.4s・v2.0.0移行→講義→全7形式演習→リロード→オフラインPWA→SHA-256バックアップ＆全復元・0エラー）**

### 第7部：v3.1 全面UI/UX改修・問題数自動最適化・PWA確実更新（Phase 16）
- [x] **Phase 16（v3.1 全面改修＆恒久回帰ガード）**:
  - **Step A（ドメイン＆教材生成基盤）**: `src/domain/pageRef.ts`（`p.p.` 根絶正規化）・`ranking.ts`（`buildAssessmentCourses` 動的コース生成・`formatQuizHeaderTitle` 略称重複根絶・`Unranked` 未着手 `0/1` 修正）・`fsrs.ts`（`collectActiveQuestionIds` / `filterActiveReviewCards` ゴースト復習カード根絶）・`questionLinter.ts`（`page_ref_format` 自動修復・`concept_tag` 3ルール）・`gamification.ts`（`formatStudyDuration` 秒対応）・`tts.ts`（`formatTtsRate` `1.0x` 桁統一）・`repository.ts`（講義経過時間記録）を実装。
  - **Step B（全面UI/UXデザイン憲法適用＆推奨案A完全反映）**:
    - 全11画面・2モーダル・`index.css`・共通コンポーネントを刷新。`20問 (最大12)` / `30問 (最大12)`・`通常演習・復習ではスコア絶対不減`・`現在、期限到達の復習問題はありません`・`いちばん安全で迷わない基本フロー`・`記憶のフック`・`p.p.`・`概念タグ`・`次ティア`・`Unranked` 英語表示・`Hard/Good/Easy/Again` 英語併記・`リハビリ優先`・`スマート復習`・`アクティブ講義` を完全刷新・削除。
    - `ReviewHubScreen` の3状態空分岐・モバイル横スクロールレール・書籍連動テーマ絞り込み・スリム2ボタンカード（初期10件）、`AnalyticsScreen` のモバイル3分割バー・PC2カラムカレンダー・テーマ別要強化/未演習分離（初期5件＋検索）、`QuestionEditorModal` のアコーディオン化、`SettingsScreen` の360px無切断タブ＆教材管理2段構成、およびダークモード `.bg-brand` WCAG AA（5.17:1）コントラストを実装。
  - **問題数自動最適化（おまかせモード）**: `.agent/skills/create-studyshelf-unit/SKILL.md` を資料密度に応じた自動最適化（軽め6〜9問 / 標準10〜14問 / 濃密15〜18問、講義4〜8枚、選定根拠1行報告）へ改訂し、`GuideScreen.tsx` 第1章プロンプト生成UIの既定値を「おまかせ」＋4択均一セグメントへ更新。
  - **PWA キャッシュ更新確実化**: `vite.config.ts` にビルド時刻入りバージョン定義（`v3.1 (YYYY-MM-DD HH:MM)`）＋チャンク分割最適化（全チャンク < 370kB・ビルド0警告）、`src/platform/pwaUpdate.ts`（起動・フォアグラウンド復帰時 `registration.update()` 自動チェック＆`controllerchange` 更新反映・データ非破壊キャッシュクリア）、および `SettingsScreen.tsx` 最下部へのバージョン表示＆「最新バージョンを確認・再読み込み」ボタンを追加。
  - **最終検証実測ログ（v3.1）**:
    - `npm run typecheck`: **0エラー・0警告**
    - `npm run test`: **69/69 全合格（6ファイル・3.42s・0エラー・0警告）**
    - `npm run build`: **0エラー・0警告（3.58s・全チャンク 370kB未満・PWA precache 71 entries・2442.06 KiB）**
    - `npm run test:e2e:qa`: **5/5 PASS・4解像度（360×800 / 390×844 / 412×915 / 1280×800）× 3データ規模（空／標準／大量150問・40テーマ・36復習）× ライト/ダーク・125画面チェック×13機械ゲート全0違反**（65枚PNG生成）
    - `npm run test:e2e:journey`: **1/1 PASS（36.1s・v2.0.0移行→講義→全7形式演習→リロード→オフラインPWA→バックアップ＆復元→単問復習→ソフト削除ゴースト0確認→バージョン表示確認・0エラー）**

### 第8部：v3.2 UI引き算・表記統一・途切れ解消 ＆ 学習記録のみリセット（Phase 17）
- [x] **Phase 17（v3.2 静かで整然とした商用UI刷新 ＆ 学習記録のみリセット）**:
  - **学習記録のみリセット ＆ 同期復活防止（`progressResetAt`）**: `schema.ts`（`AppSettings.progressResetAt`）・`db.ts`（`pre_reset` スナップショット）・`repository.ts`（`resetLearningProgress()`）・`syncEngine.ts`（`RemoteManifest.progressResetAt` / `RemoteDeviceProgress.progressResetAt` によるリセット前履歴・カード・講義完了・同日 `dailyStats`・スコアのマージ除外＆複数端末へのリセット伝播）・`SettingsScreen.tsx`（同期・データタブの2段階確認ダイアログ＆リセット直後クラウド自動反映）を実装。
  - **全画面UI引き算・統一・途切れ修正・両端揃え**:
    1. `HomeScreen.tsx` & `StreakRing.tsx`: 「今日のミッション」からフリーズ・リング完成・今日解いて継続・累計XP/Lvバー・初回ガイドバナーを削ぎ落とし、「今日の問題数（進捗）」と「継続日数」を主役にした均整レイアウトへ刷新。
    2. 略称（`shortTitle`）UI全面廃止: ホーム・本棚・教材詳細・講義・演習・復習・分析・教材追加・設定（編集欄含む）の全画面で `book.title` に一本化（既存JSON後方互換の内部型は維持）。
    3. 表記・ランク統一: アプリ全体から `書籍` 表記を一掃して `教材`（単位 `件`）へ統一、`TierBadge.tsx` から `（ブロンズ）` 等のカタカナ補足を削除。
    4. ヘッダー整合＆ガイド集約: 各画面ヘッダーの `?` ボタンを削除し、ガイド入口を「分析」ツールメニュー（および設定内リンク）へ集約して全画面のヘッダー高さ・配置を統一。
    5. 文字途切れ解消: `ranking.ts` に `formatCleanQuizSubtitle` を追加して演習ヘッダーの重複接頭辞・略称を排除、`BookDetailScreen.tsx` のロードマップボタンを `360px` でも `講義 (N枚)` / `演習 (N問)` が1行無切断で収まる設計へ刷新、`AnalyticsScreen.tsx` の教材カードも `360px` でタイトル2行フル幅表示へ改善。
    6. 復習並び順短縮＆両端揃え: 復習の並び順を `易しい順` / `期限順` に短縮し、`src/index.css` の `.prose-justify` とブロック `.math-content` に日本語両端揃え（`text-align: justify; line-break: strict`）を適用。
  - **最終検証実測ログ（v3.2）**:
    - `npm run typecheck`: **0エラー・0警告**
    - `npm run test`: **71/71 全合格（6ファイル・0エラー・0警告）**（`resetLearningProgress` 教材/設定保持＆GitHub同期復活防止＆他端末リセット伝播＆リセット後新規学習保持テスト、`formatCleanQuizSubtitle` テスト追加）
    - `npm run build`: **0エラー・0警告（3.67s・全チャンク 370kB未満・PWA precache 71 entries・2441.17 KiB）**
    - `npm run test:e2e:qa`: **5/5 PASS・4解像度（360×800 / 390×844 / 412×915 / 1280×800）× 129画面チェック × 14機械ゲート（`書籍`ゼロ・ランク補足ゼロ・ヘッダー`?`ゼロ・ロードマップボタン省略ゼロ含む）全0違反**＋実PNG目視確認合格
    - `npm run test:e2e:journey`: **1/1 PASS（36.5s・v2.0.0移行→講義→全7形式演習→リロード→オフラインPWA→SHA-256バックアップ＆復元→単問復習→ソフト削除ゴースト0→学習記録のみリセットUI＆教材/設定保持確認・0エラー）**
  - **学習カレンダー（16週ヒートマップ）等間隔＆右端無切断修正（v3.2.1 パッチ）**:
    - `AnalyticsScreen.tsx`: 月ラベルを各週列の固定幅ヘッダ枠内（`relative h-4 w-full overflow-visible`）に絶対配置（最終列のみ `right-0 text-right`、先頭列は週1と月切替が隣接する場合のみ非表示）して列幅から完全分離し、`grid-cols-[repeat(16,14px)]`（`sm:16px` / `xl:18px`）＋`gap-x-[3px]`（`min-[390px]:gap-x-1` / `sm:gap-x-[5px]` / `xl:gap-x-1.5`）で `360px`〜`1280px` の全幅で16列等ピッチ＆右端見切れゼロを実現。
    - `tests/e2e/visual_qa.spec.ts`: 4解像度すべてで16週列の連続水平ピッチ差 `<= 1px`・最右列のカード内無切断・月ラベル非重なり＆カード内収まりを機械検証するゲートを追加し、`typecheck` / `test`（71/71）/ `build` / `test:e2e:qa`（129チェック×15ゲート0違反＋`360px`・`390px`・`1280px` PNG目視合格）/ `test:e2e:journey`（1/1 PASS）すべて0エラー合格。
  - **分析画面 複数教材絞り込み ＆ 多桁KPI耐性強化（v3.2.2 パッチ）**:
    - `AnalyticsScreen.tsx` & `QuizScreen.tsx`: 有効教材が2件以上のときのみ「テーマ別の弱点」に `ReviewHubScreen.tsx` 統一デザインの教材絞り込みプルダウン（`min-h-[44px] rounded-xl`、既定 `すべての教材`、正式 `title` 表記、`360px` で長文タイトル無崩れ）を表示。タブ件数・一覧・折りたたみ自動リセット・検索欄（8件超または検索語入力中）・選択教材削除時 `'all'` フォールバック・特定教材限定の弱点集中演習を完全連動。
    - `src/domain/gamification.ts` & `AnalyticsScreen.tsx`: `formatKpiCount` と `formatStudyDurationParts`（`100時間` 以上は分省略＋1,000時間以上カンマ区切り）を追加し、4枚KPIカードの数値本体と単位を `clamp()`＋`tabular-nums`＋`leading-7` で統一。`12,345問`・`365日`・`Lv.101 / 258,400 XP`・`99時間59分` / `125時間` の多桁状態でも `360px`〜`1280px` で1行維持・横はみ出しゼロ・同列カード高さ一致を実現。
    - `tests/ui_platform.test.ts` & `tests/e2e/visual_qa.spec.ts`: 多桁フォーマット境界テストおよび Playwright 16ゲート目（`kpiViolations`）＋1教材非表示／複数教材表示＆絞り込み演習＆削除フォールバック検証を追加。`typecheck`（0エラー）/ `test`（71/71）/ `build`（0警告）/ `test:e2e:qa`（5/5 PASS・135チェック×16ゲート全0違反・70枚PNG生成＋実PNG目視合格）/ `test:e2e:journey`（1/1 PASS）全合格。

### 第9部：v3.3 FSRS整合性修正・復習整理・分析「見る専用」純化・ホーム整列（Phase 18）
- [x] **Phase 18（v3.3 仕様整理・バグ修正・引き算UI徹底）**:
  - **改修1（FSRS 復習スケジュール ＆ 定着率バグ修正）**: `src/domain/fsrs.ts` に `isCardUnresolved()` / `isCardDue()` を実装。不正解（`Again`）は新規・既存問わず `Relearning`（`due = nowMs`, `scheduledDays = 0`）として即時「今日」へ反映し、1回正解（`Hard`/`Good`/`Easy`）で翌日以降（`>= 1日`）へ進んで「今日」から消える挙動を確立。`Relearning` または未正解（旧IndexedDB/同期データ互換の `totalAttempts > 0 && totalCorrect === 0` 含む）の記憶定着率を必ず `0%` とし、復習・分析・教材詳細の全画面で「正答 0% なのに定着率 100%」矛盾を完全解消。
  - **改修2（復習タブの重複フィルタ整理）**: `ReviewHubScreen.tsx` から `直近ミス` フィルタタブと不要な `studyLogs` 取得を削除し、`今日` / `高難度` / `除外済み` / `すべて` の4タブ最小構成へ引き締め、`isCardDue` / `isCardUnresolved` へ一本化。
  - **改修3（分析タブ「見る専用」純化）**: `AnalyticsScreen.tsx` から教材カードの `弱点集中演習` ボタン、テーマ行の `▶ 演習` ボタンおよび `タップして苦手なテーマだけ演習できます` 説明文を全廃し、`useAppStore.ts` / `App.tsx` / `QuizScreen.tsx` の未使用 `startWeaknessQuiz`・`conceptTag` デッドコードを整理。
  - **改修4（ホーム継続日数の炎アイコン削除＆左詰め整列）**: `StreakRing.tsx` から `Flame` アイコンを削除し、`1日` / `365日` の単位余白を詰めて「今日の問題数」とラベル・数値・補足の左端およびベースライン高さを完全一致させた。
  - **最終検証実測ログ（v3.3）**:
    - `npm run typecheck`: **0エラー・0警告**
    - `npm run test`: **72/72 全合格（6ファイル・0エラー・0警告）**（FSRS即時「今日」・0%定着率・正解後の翌日遷移・旧データ互換・混合バッチ回帰テスト追加）
    - `npm run build`: **0エラー・0警告（全チャンク < 370kB・PWA precache 71 entries・2444.61 KiB）**
    - `npm run test:e2e:qa`: **5/5 PASS・4解像度（360×800 / 390×844 / 412×915 / 1280×800）× 135チェック × 全機械ゲート（分析演習ボタン0・復習`直近ミス`0・ホーム炎アイコン0＆ベースライン整列一致・KPI多桁1行・ヒートマップ等間隔・`書籍`0含む）全0違反**＋`360px` / `1280px` 実PNG目視確認合格
    - `npm run test:e2e:journey`: **1/1 PASS（38.9s・不正解直後の即時「今日」反映＆0%定着率確認・分析「見る専用」確認・オフラインPWA・SHA-256復元・学習記録のみリセット・0エラー）**

### 第10部：v3.4 引き算UI恒久化・解説1行化・復習マルチテーマシート・分析⇄復習連動（Phase 19）
- [x] **Phase 19（v3.4 引き算UI憲法・マルチテーマ復習・分析シームレス連動）**:
  - **恒久UI原則明文化（`GEMINI.md` v2.1）**: セクション 1.5「引き算UI・均一感・統一性の絶対原則」を恒久憲法として追記。
  - **改修1（不正解「次へ進む」1行化）**: `QuizScreen.tsx` の不正解解説シート下部ボタンから重複副題「すぐに再復習」を削除し、「次へ進む」のみの均一な1行ボタンへ整理。
  - **改修2（復習タブ マルチテーマ弱点順・条件付き検索付きシート）**: 純粋TS `src/domain/reviewThemeFilter.ts` を新設し、`ReviewHubScreen.tsx` のテーマ選択を1行トリガー（`すべてのテーマ (N)` / `テーマ名` / `Nテーマ選択中`）＋弱点順（定着率低い順 → 正答率低い順 → 未演習末尾）・複数選択（OR和集合）・9件以上のみ検索バー表示のボトムシート／モーダルへ刷新。教材切替時の自動整合、複数テーマ演習ヘッダー（`テーマ復習 (Nテーマ)`）、Esc/背景タップ安全閉じを実装。
  - **改修3（分析「テーマ別の弱点」→ 復習タブ シームレス連動）**: `AnalyticsScreen.tsx` の静かなカード表現を保ったまま各テーマ行をタップ可能にし、`useAppStore.ts` の `openReviewWithFilter` 経由で選択中教材＋該当テーマ1件を `ReviewHubScreen.tsx` へ引き継ぎ（`今日` 0件時は自動で `すべて` タブを開き空画面を防止）。
  - **最終検証実測ログ（v3.4）**:
    - `npm run typecheck`: **0エラー・0警告**
    - `npm run test`: **76/76 全合格（6ファイル・3.24s・0エラー・0警告）**（弱点順ソート・OR和集合・教材切替整合・8/9検索境界・`openReviewWithFilter` テスト追加）
    - `npm run build`: **0エラー・0警告（PWA precache 71 entries・2451.91 KiB）**
    - `npm run test:e2e:qa`: **5/5 PASS・4解像度（360×800 / 390×844 / 412×915 / 1280×800）× 148チェック × 16機械ゲート（`すぐに再復習`0・マルチテーマ選択・8/9検索境界・分析→復習連動＆自動`すべて`切替・既存全ゲート含む）全0違反**＋実PNG（`360px` / `1280px` ライト＆ダーク）目視合格
    - `npm run test:e2e:journey`: **1/1 PASS（42.6s・不正解ボタン1行確認・分析→復習連動・9テーマ検索表示/6テーマ非表示・オフラインPWA・SHA-256復元・学習記録リセット・0エラー）**

### 第11部：v3.4.1 出題形式6形式統一・悪問根絶リンター9ルール強化・実測式テスト勘攻撃査読（Phase 20）
- [x] **Phase 20（v3.4.1 教材制作プロトコル＆機械検品ゲート恒久強化）**:
  - **改修1（出題形式6形式統一・後方互換維持）**: `.agent/skills/create-studyshelf-unit/SKILL.md` で `short_recall` の新規作成を廃止し、完全自動採点可能な全6形式（`single_choice` / `multi_select` / `true_false` / `cloze_choice` / `ordering` / `matching`）へ統一（アプリ本体の `schema.ts` / `QuizScreen.tsx` / `quizEvaluation.ts` は既存データ互換を維持）。`true_false` は維持しつつ、絶対語・メタ否定による誤文を禁止し具体的すり替え＋2問以上での `true`/`false` 分散を義務化。
  - **改修2（作問憲法・悪問パターン絶対禁止9項目明文化）**: 否定反転・悲観語尾・絶対語禁止、ヘッジ非対称禁止、3対1多数決収束（Convergence Bias）禁止、問題文/付属図表自滅ネタバレ禁止、1文内自己矛盾・選択肢間矛盾・単元内クロスネタバレ禁止、対照ペア実質2択化・常識即死・正答最長バイアス禁止、`ordering`/`matching`/`cloze_choice` の接続・語句直結ハック禁止、講義丸写し禁止＆`micro_check` 切り口分離・品質監査、化学的前提条件明記＆同一 `book_id` 内 `book.structure_type` 統一を `SKILL.md` に明記。
  - **改修3（機械検品リンター9ルール追加：`src/domain/questionLinter.ts` / `scripts/validate_unit.mjs` / `src/workflow/repairPrompt.ts`）**: `disallowed_short_recall`、`meta_negation_distractor`（`電荷を持たない`/`Alを含まない` 等の正当な化学性質は誤検知除外）、`negation_asymmetry`、`hedge_asymmetry`、`choice_convergence_bias`、`correct_choice_length_bias`（1.45倍＋20字差）、`true_false_polarity_bias`、`ordering_linguistic_cue`、`card_verbatim_overlap`（Lv.40+ 連続22文字以上一致）を実装し、`tests/domain.test.ts`・`tests/workflow_linter.test.ts`・`tests/storage_sync.test.ts` に検知あり＋誤検知なしテストを網羅追加。
  - **改修4（Stage 3 実測式・敵対的当て推量攻撃プロトコル）**: `SKILL.md` の Stage 3 を **Phase A-1（元ページ・正答・解説なしの知識ゼロテスト勘攻撃）→ Phase A-2（元ページ参照の完全ブラインド解答＋化学的前提・難易度・`structure_type` 一貫性監査）→ Phase B（リライト後の再攻撃＋全JSON開封照合）** へアップグレード。
  - **既存2単元への読み取り専用診断実測（`validate_unit.mjs`）**:
    - `output_units/zeolite_basics_app_ch00.json`: **Score 75/100（5警告）** — `meta_negation_distractor`×2（q02, q04）, `hedge_asymmetry`（q06）, `card_verbatim_overlap`（q06）, `disallowed_short_recall`（q12）を検出（q08 `電荷を持たない` 誤検知0件）。
    - `output_units/zeolite_basics_app_ch01_01.json`: **Score 40/100（12警告）** — `meta_negation_distractor`×4（q01, q07, q08, q12）, `choice_convergence_bias`×2（q05, q06）, `negation_asymmetry`（q08）, `ordering_linguistic_cue`（q10）, `card_verbatim_overlap`×2（q11, q12）, `disallowed_short_recall`（q13）, `true_false_polarity_bias` を検出。
  - **最終検証実測ログ（v3.4.1）**:
    - `npm run typecheck`: **0エラー・0警告**
    - `npm run test`: **86/86 全合格（6ファイル・3.59s・0エラー・0警告）**
    - `npm run build`: **0エラー・0警告（3.75s・PWA precache 71 entries・2462.78 KiB）**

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
- **実行環境**: Playwright Chromium（プロダクションビルド `dist/` を `vite preview` 配信、`390×844` / `412×915` / `1280×800` の3解像度で全12主要画面＋ダーク4画面を実操作巡回）
- **層3 レイアウト機械監査（Cycle 2 最終実測：全81ビューポート×画面チェック）**: **合格（全指標 0違反）**
  - 横スクロールはみ出し (`horizontalOverflowCount`): **0**
  - 同一レイヤー上ボタン重なり (`buttonOverlapCount`): **0**（Cycle 1 で検出したモーダル内スクロール背後クリップ誤検知を可視ヒットボックス基準へ精密化）
  - 最下部スクロール時の `BottomNav` CTA被り (`bottomNavOcclusionCount`): **0**
  - 44px未満インタラクティブ要素 (`smallTouchTargetCount`): **0**（Cycle 1 の 143件 → 7画面・2モーダルの全ボタン／スウォッチ／トグルを `min-h-[44px] min-w-[44px]` へ引き上げ解消）
  - ビューポート外見切れ (`viewportClippedCount`): **0**
  - `.katex-error` (`katexErrorCount`): **0**
  - 描画サイズ0の壊れたSVG・チャート・QR (`brokenSvgCount`): **0**
  - `console.error` / `pageerror` / 未処理Promise拒否: **各 0**
- **層4 視覚ルーブリック監査（`qa_screenshots/*.png` 全30枚を直接目視採点・2サイクルで合格）**:
  - **Cycle 1（19/25点・未達）→ Cycle 2 修正内容**:
    1. `04_lecture_390.png` / `04b_lecture_chart_390.png`: 暗記シートON時の青色伏せ字 `<mark data-cloze-masked="true">` の `margin-left: -100%` による枠外左はみ出し・文字切れを、`position: relative; overflow: hidden` ＋ `::after` 絶対中央配置（`タップ表示`）で完全解消（`src/index.css`）。
    2. `04b_lecture_chart_390.png`: `xy_plot` の注釈「触媒 Ea = 28 kJ/mol」と点ラベル「低障壁遷移状態」、および点ラベル「生成物」と参照線ラベル「生成物準位 (20)」の重なりを、点ラベル背景ピル＋自動上下/左右オフセット配置で完全解消（`StimulusRenderer.tsx`, `sampleBook.ts`）。
    3. `05_quiz_xy_plot_390.png` / `06_quiz_explanation_sheet_390.png` / `06_quiz_explanation_sheet_1280.png`: グローバルトーストを上部配置（`top-3` / フルスクリーン時 `top-16`）へ移動し、選択肢・解説ボトムシートの「楽勝 (Easy)」ボタン・モーダル下端への被りを完全解消（`App.tsx`）。
    4. `07_result_390.png`: 「最大コンボ」の2行折り返しを `whitespace-nowrap` 調整で1行化（`ResultScreen.tsx`）。
    5. `11b_question_editor_390.png`: モーダル見出し「問題…」の極端な省略を解消し、「編集フォーム／ライブプレビュー」を44px+セグメント行へ整理（`QuestionEditorModal.tsx`）。
    6. `09_analytics_1280.png` 等: デスクトップ左サイドレール下部に同期バッジがあるため、右上ヘッダの重複バッジを `md:hidden` で整理（`ReviewHubScreen.tsx`, `AnalyticsScreen.tsx`, `MaterialWorkflowScreen.tsx`）。
    7. 全画面の44px未満ボタン・トグル・スウォッチをすべて `44px+` 化（`BookDetailScreen.tsx`, `LectureScreen.tsx`, `AnalyticsScreen.tsx`, `MaterialWorkflowScreen.tsx`, `ImportConfirmModal.tsx`, `QuestionEditorModal.tsx`, `SettingsScreen.tsx`, `App.tsx`）。
  - **Cycle 2 最終採点表（合格基準：全項目4点以上・合計21/25点以上）**:
    | 評価項目 | Cycle 1 | Cycle 2 | 主な参照画像と根拠 |
    | :--- | :---: | :---: | :--- |
    | (1) 知的モダンな洗練度・余白・コントラスト（ライト/ダーク） | 3.5 | **5 / 5** | `01_home_390.png`, `01_home_1280.png`, `14_dark_home_390.png`, `14_dark_home_1280.png`, `15_dark_book_detail_390.png`, `16_dark_quiz_sheet_390.png` — エディトリアル余白・ダーク視認性・全画面の視覚ノイズ解消を確認 |
    | (2) スマホ片手親指操作・4タブボトムナビ（PCサイドレール）・CTA | 3.5 | **5 / 5** | `01_home_390.png`, `01_home_1280.png`, `04_lecture_390.png`, `06_quiz_explanation_sheet_390.png`, `08b_review_hub_cards_390.png` — 全81画面チェックで44px未満違反0・ボトムナビ被り0・PC左レール切替良好 |
    | (3) KaTeX数式・統一チャート・比較表・オフラインQR・日本語組版 | 3.5 | **5 / 5** | `04_lecture_390.png`, `04b_lecture_chart_390.png`, `05_quiz_xy_plot_390.png`, `05b_quiz_bar_390.png`, `12_settings_qr_390.png`, `13_dark_settings_qr_390.png` — KaTeXエラー0・`xy_plot`衝突解消・`bar`鮮明・オフラインQR(Version 15)白クワイエットゾーン保持 |
    | (4) 演習→解説ボトムシート→祝福リザルトの視線誘導と演出 | 4.0 | **5 / 5** | `05_quiz_xy_plot_390.png`, `06_quiz_explanation_sheet_390.png`, `06_quiz_explanation_sheet_1280.png`, `16_dark_quiz_sheet_390.png`, `07_result_390.png` — トースト非干渉・Hard/Good/Easy次回間隔表示・TIER UP!演出と1行KPIタイルが明快 |
    | (5) ロードマップ・8ステージ昇格・リハビリ復習・パッチワークフロー設計 | 4.5 | **4 / 5** | `03_book_detail_390.png`, `03b_book_detail_roadmap_390.png`, `08_review_hub_390.png`, `08b_review_hub_cards_390.png`, `09_analytics_390.png`, `11a_import_modal_390.png`, `11a2_import_modal_patch_390.png` — 全情報階層が明快（復習ハブのフィルタ群が充実しておりカード一覧は軽微なスクロール先に表示される点を厳格評価） |
    | **合計** | **19 / 25** | **24 / 25** | **合格（全5項目 4点以上・合計 24/25点）** |
- **修正後の最終回帰確認**:
  - `npm run typecheck` (`tsc --noEmit`): **合格（0エラー・0警告）**
  - `npm run test` (`vitest run`): **61/61 全合格（6ファイル・2.25s・0エラー・0警告）**
  - `npm run build` (`tsc --noEmit && vite build`): **合格（3.65s・PWA precache 69 entries・2427.64 KiB・0エラー・0警告）**

### 品質ゲート4（Phase 13〜14：層5 E2E・オフラインPWA・配布）
- **層5 フルジャーニー E2E（`npm run test:e2e:journey` / `tests/e2e/full_journey.spec.ts`）**: **合格（1/1 PASS / 27.3s / `dist/` を `vite preview` 配信・Chromium実ブラウザ・`console.error` 0件 / `pageerror` 0件 / `unhandledrejection` 0件）**
  - (a) **v2.0.0 無損失移行**: 単元JSON（`教材ワークフロー → JSON取込`）およびバックアップJSON（`設定 → バックアップファイルから復元` 統合モード）を実UIから取り込み、書籍・単元・問題・SVG・FSRS履歴・スコア・講義完了の0欠落移行を実証済み
  - (b) **アクティブ講義完走**: 暗記シートONでの個別 `<mark>` 伏せ字タップ開示・全3カードの `micro_check`・最終カード完了を通し、書籍詳細ロードマップ上の「講義済」バッジ表示を実証済み
  - (c) **全7出題形式の演習完走**: `single_choice / multi_select / true_false / cloze_choice / ordering / matching / short_recall` の全7形式を実UI操作で完走し、シームレス解説ボトムシート・片手FSRS評価（Hard/Good/Easy・意図的誤答のAgain）・通常演習での実力スコア不減・ストリーク＆XP増加・リザルト表示を実証済み
  - (d) **リロード永続化**: ページリロード後も移行データ・講義完了・演習結果・FSRSカードが Dexie に完全保持されることを実証済み
  - (e) **完全オフラインPWA動作**: `navigator.serviceWorker.ready` ＆ controller確立・Workboxキャッシュ確認後に `context.setOffline(true)` でネットワーク完全遮断→オフラインリロード正常起動→KaTeX描画（`.katex-error` 0件）＆FSRS復習演習完走を実証済み
  - (f) **SHA-256 完全バックアップ＆秘密鍵非含有＆全消去復元**: 設定画面にダミー GitHub PAT を保存した状態で `.studyshelf.json` を書き出し、PAT文字列の非含有と64桁SHA-256チェックサムを確認→IndexedDB＆localStorage完全初期化＆リロード→UIから完全復元＆リロード後の100%一致を実証済み
- **プロダクションビルド ＆ GitHub Pages サブパス PWA 検証**:
  - サブパス想定ビルド（`VITE_BASE_PATH=/StudyShelfStudio/ npm run build`）: **合格（0エラー・0警告 / 3.62s / PWA precache 69 entries・2429.03 KiB）** — `dist/index.html`（`/StudyShelfStudio/assets/...`・`manifest.webmanifest`・`registerSW.js`）・`dist/manifest.webmanifest`（`start_url`/`scope`: `/StudyShelfStudio/`, `icons`: `icon.svg`）・`dist/registerSW.js`（`scope: '/StudyShelfStudio/'`）・`dist/sw.js`（全20種の KaTeX `.woff2` フォント precache ＆ `NavigationRoute("index.html")`）のパス整合を実測確認済み
  - 通常ビルド復元（`npm run build`）: **合格（0エラー・0警告 / 3.65s / PWA precache 69 entries・2427.92 KiB）**
- **最終回帰確認（Phase 14 成果物 `.github/workflows/deploy.yml`・`capacitor.config.ts`・`DEPLOY_AND_USAGE_GUIDE.md` 含む）**:
  - `npm run typecheck` (`tsc --noEmit`, `capacitor.config.ts` 含む): **合格（0エラー・0警告）**
  - `npm run test` (`vitest run`): **61/61 全合格（6ファイル・2.30s・0エラー・0警告）**
  - `node scripts/run_full_journey.mjs --skip-build`: **合格（1/1 PASS・27.3s・0エラー・0警告）**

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

## 中断メモ / 最終完了ステータス
- **現在の状態**: **v3.4.1 出題形式6形式統一・悪問根絶リンター9ルール強化・実測式テスト勘攻撃 Stage 3 プロトコルまで全品質ゲート（`typecheck` / `test` 86/86 / `build` 0警告）全合格完了**。
- **標準教材制作フロー**: `incoming_units/` に資料配置 → 使い方ガイド第1章の定型プロンプト（既定：問題数「おまかせ」）で Antigravity に 3段階制作＆独立ブラインド査読を実行（`output_units/` に保存）→ PC 版アプリ「教材を追加」から取り込み → 設定「同期・データ」で「今すぐ同期」。
