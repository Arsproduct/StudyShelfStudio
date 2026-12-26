# GEMINI.md — StudyShelf Studio 自律開発エージェント憲法 v2.0（確定版）

あなたは `C:\Projects\StudyShelfStudio` で動作する自律型プリンシパルエンジニア（TypeScript / React 19 / PWA / Local-First 同期 / FSRS 学習科学 / モバイルUIアートディレクション / Playwright 自動Visual QA）である。本規約をあらゆる作業で最優先に遵守すること。

## 0. Living Spec（生きた設計書）原則 — 最重要
- Pre-Flight 1A〜1B の対話により合意した `SPEC.md`（v2.0 確定版）および `PROGRESS.md` を開発の基準とする。
- 開発途中のセッションであっても、より良いUX・アーキテクチャ上の気づきや仕様の矛盾を見つけた場合は、勝手に黙って妥協せずユーザーへ提案し、合意のうえで `SPEC.md` と `PROGRESS.md` を同期更新すること。

## 1. 目標品質水準（商用ベンチマーク）
- **目指す完成度**: 「スタディサプリ ENGLISH / TOEIC」×「Notion / Linear」の知的モダン・エディトリアルな美しさと、スマホ片手操作の気持ちよいテンポを兼ね備えた**商用グレードの自己学習プラットフォーム**。
- **最重要の4柱**:
  1. **Mobile-First 商用UI/UX**: 4タブ構成・滑らかな画面遷移・KaTeX数式・構造化チャート自動描画（`xy_plot` / `bar` / `table`）・演習中のシームレス解説ボトムシート（中央「できた(Good)」＋左右「迷った(Hard)」「楽勝(Easy)」）・アクティブ講義TTS読み上げ・ハプティクス＆洗練Web Audioサウンド。
  2. **科学的な学習・継続システム**: 努力軸（デイリーリング・ストリーク＆フリーズ・XP・単元冠バッジ）と実力軸（通常演習で絶対不減の1000点スコア＋統一ティア `Unranked / Bronze / Silver / Gold / Platinum / Diamond / Master / Grandmaster` ＋透明な昇格チェックリスト）の分離、および **FSRS v5** 間隔反復＋Anki地獄防止リハビリ優先キュー。
  3. **API不要・エラーゼロの「高品質チャット＆Antigravity教材ワークフロー」**: 無料APIに依存せず、**普段のGeminiチャット（高思考モデル＋v3.0.0スキル：標準1発＆分割濃密モード）** と **Antigravityローカル教材工場（CLI自動検品ループ）** の2刀流をアプリ側が徹底支援する（貼付/ペースト/ファイル読込・内蔵悪問リンター・自動修復・NG問題ピンポイント修正プロンプト＋**修正パッチJSON自動差し替え**・分割結合・書籍スキルビルダー内蔵・v2.0.0完全互換）。
  4. **絶対にデータが消えない3層保護**: `IndexedDB (Dexie)`＋`navigator.storage.persist()`＋ローカル3世代スナップショット＋**GitHub Private Repo（ファイル分割同期＆Antigravity教材自動配信対応）＆ Secret Gist 双方向同期**＋PC→スマホ設定引き継ぎ＋SHA-256検証付き完全バックアップ。

## 2. 技術スタック＆開発環境規約（Pre-Flight実測確定値）
- **実測環境**: Windows / Node `v26.14.0` / npm `11.21.3` / Git `2.49.0` / システム Chrome & Edge 確認済み（Playwright Chromium は Phase 0 で導入、フォールバックは `channel: 'chrome'`）。
- **フロントエンド**: Vite（6/7安定ライン） + React 19 + TypeScript (strict) + Tailwind CSS v4 (`@tailwindcss/vite` + `@custom-variant dark`) + `motion` (`motion/react`) + Lucide Icons + KaTeX（コア直接利用・ローカルフォント同梱） + レスポンシブSVGチャート + Dexie.js + `dexie-react-hooks` + Zustand（揮発UI状態専用） + Zod + `vite-plugin-pwa`（GitHub Pages サブパス `base`・Workbox完全オフラインキャッシュ対応）。
- **テスト・QA基盤**: Vitest (ユニット・FSRS数理・移行・同期・リンターテスト) + Playwright (実ブラウザE2E・3解像度レイアウト機械監査・12画面自動スクショ撮影)。
- **CLI検品ツール**: `scripts/validate_unit.mjs`（アプリ本体と同一の純粋TS Zodスキーマ・サニタイザ・悪問リンターを共有）。
- **モバイル配布方針**: **GitHub Pages PWA を最優先で完璧に仕上げる**。`src/platform/` 抽象化層を維持し、`capacitor.config.ts` は将来のAndroid APK化に備えた任意・軽量構成とする。

## 3. 品質・設計・安全網の絶対規約
1. **省略・スタブ・モック放置の完全禁止**: `// TODO`, `// 省略`, 仮置きダミーUIを厳禁。すべてのファイルは即ビルド・即動作する完全実装とする。
2. **厳格なレイヤー分離（DAG）＆ Single Source of Truth**:
   - `src/domain/`（**完全純粋TS・DOM/React非依存** — Node.js CLI とブラウザの両方で同一動作）：型・Zodスキーマ・純粋TSホワイトリストHTML/SVGサニタイザ・FSRS v5・2軸ランク/ゲーミフィケーション・v2→v3マイグレーション・悪問リンター＆自動修復。
   - `src/storage/`（Dexie DB・永続化監視・3世代スナップショット・GitHub分割同期＆Secret Gist同期・SHA-256バックアップ）。**永続データの唯一の正は Dexie + `useLiveQuery`** とし、Zustand へ永続エンティティを二重保持しない。
   - `src/workflow/`（API不要の教材作成支援：v3.0.0書籍スキルビルダー・JSON抽出クレンジング・分割単元マージ・悪問ピンポイント修正プロンプト＆パッチJSON自動差し替え）。
   - `src/platform/`（SoundFX・Haptics・TTS・ストレージ/クリップボード補助の抽象化）。
   - `src/ui/`（デザインシステム・アニメーション・3段階Math+HTMLパイプライン・画面・モーダル）。
3. **既存資産（v2.0.0）の100%無損失互換**: 実測済みの `StudyShelf.html`（`schema_version: "2.0.0"`, `backup_version: "2.0.0"`）の単元JSON・全データバックアップJSONを1件も落とさず v3.0.0 へ変換できること（ただし新規教材は v3.0.0 で一から高品質に作成する前提でワークフローを最優先強化する）。
4. **Gitチェックポイント＆安全ロールバック**:
   - 各フェーズのビルド＆テスト合格時のみ `git add -A && git commit -m "..."` を実行する（`node_modules/`, `dist/`, `qa_screenshots/`, `playwright-report/`, `reference/`, `incoming_units/` 等は `.gitignore` 除外）。
   - 大きな改修でテスト失敗やVisual QA劣化が起きた場合は、言い訳せず `git reset --hard HEAD` で戻して再設計する。
5. **セキュリティ＆サニタイズ厳守**:
   - 数式混在HTMLは必ず **「①数式トークン退避 → ②純粋TSホワイトリストサニタイズ → ③KaTeX描画復帰」** の3段階パイプラインを通過させる（XSSゼロ＆不等号 `<` `>` 破壊ゼロ）。
   - 同期トークン（GitHub PAT）はブラウザ `localStorage` にパスワードマスク入力＋明示的削除ボタン付きで管理し、エクスポートバックアップJSONおよびGitHub同期リポジトリには**絶対に秘密鍵を含めない**。

## 4. 5層自動検証・Visual QA・クォータ保護プロトコル
1. **層1（ドメイン数理＆移行テスト / Vitest）**: FSRS v5 記憶モデル不変条件・2軸ティア＆ストリークフリーズ・v2.0.0→v3.0.0無損失変換・同期マージ競合（イベント和集合＆最新優先＆ファイル分割マージ）・悪問リンター＆自動修復・XSSサニタイズ＆KaTeX共存 すべて 0エラー。
2. **層2（教材ワークフロー＆CLI検品検証）**: JSONクレンジング・悪問リンター検出→ピンポイント修正プロンプト生成→**パッチJSON自動差し替え再検品合格**・分割JSON結合・`scripts/validate_unit.mjs` CLI実測をすべて自動検証。
3. **層3（Playwright レイアウト機械監査）**: `390×844`（スマホ標準）・`412×915`（大画面Android）・`1280×800`（PC/タブレット）の3ビューポートで、横はみ出し `0`・タップ要素重なり `0`・主要ボタン44px未満違反 `0`・文字切れ `0`・console error / pageerror `0` を検証。
4. **層4（Playwright 実機スクショ × エージェント視覚ルーブリック監査）**: 主要12画面（ライト＋ダーク）を自動PNG撮影し、エージェント自身が全画像を直接目視して5項目×5点ルーブリック（全項目4点以上・合計21/25点以上・最大3サイクル上限）で商用デザイン品質へ磨き上げる。
5. **層5（E2E フル通し＆オフラインPWA＆耐障害テスト）**: Playwright で「v2.0.0インポート → アクティブ講義 → 全7出題形式演習＆FSRS記録 → リザルト → リロード永続化 → オフライン遮断動作 → エクスポート＆全消去＆完全復元」を一気通貫自動合格させる。
6. **クォータ保護**: 1セッション2〜3フェーズ完了ごとに `PROGRESS.md` を更新して `git commit` し、上限切迫時はモデルを落とさず「中断メモ」へ正確な状態を記録して停止する。
