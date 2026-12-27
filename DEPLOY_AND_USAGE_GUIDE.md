# StudyShelf Studio — デプロイ・運用・教材作成 実践マニュアル

StudyShelf Studio（v3.0.0）を **GitHub Pages で無料公開してスマホ PWA として運用する手順** から、**GitHub ファイル分割同期・スマホ ⇄ PC 双方向引き継ぎ・既存 v2.0.0 からの無損失移行・Antigravity 単一パイプライン（独立査読付き）での高品質教材作成・将来の任意 Android APK ビルド** までをまとめた完全ガイドです。

---

## 目次
1. [GitHub Pages 無料公開 ＆ スマホ「ホーム画面に追加（PWA）」手順](#1-github-pages-無料公開--スマホホーム画面に追加pwa手順)
2. [GitHub 同期（非公開リポジトリ分割同期 / 非公開 Gist）＆ スマホ ⇄ PC 双方向引き継ぎ・QR設定](#2-github-同期非公開リポジトリ分割同期--非公開-gist--スマホ--pc-双方向引き継ぎqr設定)
3. [既存 `StudyShelf.html`（v2.0.0）からの無損失データ移行手順](#3-既存-studyshelfhtmlv200からの無損失データ移行手順)
4. [Antigravity 単一パイプラインによる高品質教材作成 ＆ 安全な配信フロー](#4-antigravity-単一パイプラインによる高品質教材作成--安全な配信フロー)
5. [将来の任意 Android APK ビルド手順（`capacitor.config.ts` 利用）](#5-将来の任意-android-apk-ビルド手順capacitorconfigts-利用)

---

## 1. GitHub Pages 無料公開 ＆ スマホ「ホーム画面に追加（PWA）」手順

本リポジトリには `.github/workflows/deploy.yml` が同梱されており、`main` ブランチへ `git push` するだけで **型チェック → 全ユニットテスト → サブパス対応 PWA ビルド → GitHub Pages 公開** までが自動実行されます。

### 1.1 GitHub リポジトリ作成と初回プッシュ
1. GitHub で新しいリポジトリ（例：`StudyShelfStudio`）を作成します（**GitHub Pages 無料枠を使う場合は Public リポジトリ**を選択してください。アプリ本体のみ公開され、学習データや教材は一切リポジトリに含まれません）。
2. ローカルの `StudyShelfStudio` ディレクトリで以下を実行します：

```powershell
# リモートリポジトリを登録して main ブランチを push
git remote add origin https://github.com/<あなたのGitHubユーザー名>/StudyShelfStudio.git
git branch -M main
git push -u origin main
```

### 1.2 GitHub Pages を有効化
1. GitHub リポジトリの **Settings → Pages** を開きます。
2. **Build and deployment → Source** で **`GitHub Actions`** を選択します。
3. **Actions** タブを開き、`Deploy StudyShelf Studio to GitHub Pages` ワークフローが緑のチェックで完了するのを待ちます（手動実行したい場合は `Run workflow` を押します）。
4. 完了後、以下の URL で公開されます：
   ```text
   https://<あなたのGitHubユーザー名>.github.io/StudyShelfStudio/
   ```
   > **ポイント**：ワークフローが `VITE_BASE_PATH="/${{ github.event.repository.name }}/"` を自動設定するため、リポジトリ名を変更しても `manifest.webmanifest`・`sw.js`・KaTeX `.woff2` フォントのパスはすべて自動で整合します。

### 1.3 スマホの「ホーム画面に追加（PWA インストール）」

#### Android（Chrome 推奨）
1. Chrome で公開された GitHub Pages の URL を開きます。
2. 右上のメニュー（`⋮`）→ **「アプリをインストール」** または **「ホーム画面に追加」** をタップします。
3. 確認ダイアログで **「インストール」** をタップすると、ホーム画面にアイコンが追加され、アドレスバーなしのネイティブアプリ感覚・完全オフラインで動作します。

#### iPhone / iPad（Safari 推奨）
1. Safari で公開された GitHub Pages の URL を開きます。
2. 画面下部中央の **共有アイコン（四角から上矢印）** をタップします。
3. メニューをスクロールして **「ホーム画面に追加」** → 右上 **「追加」** をタップします。
4. ホーム画面の StudyShelf アイコンから起動すると、フルスクリーンかつオフライン対応（KaTeX数式・SVGチャート含む）で動作します。

---

## 2. GitHub 同期（非公開リポジトリ分割同期 / 非公開 Gist）＆ スマホ ⇄ PC 双方向引き継ぎ・QR設定

StudyShelf Studio は **サーバー維持費ゼロ・7日失効なし** で PC とスマホの教材・学習進捗を双方向マージ同期できます。教材データと学習進捗は**あなた専用の非公開リポジトリ（または Secret Gist）**にのみ保存されます。

### 2.1 おすすめ：GitHub Private Repo ファイル分割同期
リポジトリ内に以下のように分割保存されるため、教材サイズが増えても高速かつ409競合に強く、Antigravity ローカル工場からの `git push` 配信にも対応します。

```text
<sync-repo>/
├── manifest.json            # 書籍一覧・端末別最終同期時刻
├── books/
│   └── <book_id>.json       # 書籍メタデータ＋全単元JSON（変更時のみ更新）
└── progress/
    └── <device_id>.json     # 端末別のFSRSカード・学習ログ・スコア・講義完了
```

#### 手順 A：同期専用の Private リポジトリを作成
1. GitHub で新しいリポジトリ（例：`studyshelf-sync-data`）を作成します。
2. 公開範囲を必ず **`Private`** にし、**「Add a README file」にチェックを入れて**作成します（初期ブランチ `main` を確定させるため）。

#### 手順 B：最小権限の Fine-grained PAT を発行
1. GitHub 右上アイコン → **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token** を開きます。
2. 以下のように**必要最小限の権限のみ**を設定します：
   - **Token name**: `StudyShelf Studio Sync`
   - **Expiration**: 任意（例：90日または1年）
   - **Repository access**: **`Only select repositories`** → 手順 A で作成した `studyshelf-sync-data` のみ選択
   - **Permissions → Repository permissions → Contents**: **`Read and write`**（その他はすべて `No access`）
3. **Generate token** を押し、表示された `github_pat_...` をコピーします。

#### 手順 C：PC 側アプリに設定して初回同期
1. アプリ下部の **「分析・ツール」タブ → 「同期・バックアップ・設定」** を開きます。
2. **Tier 2：GitHub 双方向クラウド同期** で **「Private Repo 分割同期」** を選択します。
3. 以下を入力します：
   - **GitHub Fine-grained PAT**: 手順 B でコピーした `github_pat_...`
   - **Owner（ユーザー名）**: あなたの GitHub ユーザー名
   - **Repository**: `studyshelf-sync-data`
   - **Branch**: `main`
   - **自動同期（推奨）**: ON
4. **「接続テスト」** で成功を確認し、**「設定を保存」→「今すぐ同期」** を押します。

> **セキュリティ仕様**：入力した PAT は端末ブラウザの `localStorage` のみに隔離保存され、エクスポートバックアップ（`.studyshelf.json`）や GitHub 同期ファイルへ出力されることは一切ありません。いつでも画面上の **「トークン削除」** ボタンで消去できます。

### 2.2 超軽量モード：GitHub Secret Gist 同期
同期用リポジトリを作らずに始めたい場合は、**Secret Gist 同期** を利用できます。
1. GitHub の **Settings → Developer settings → Personal access tokens → Tokens (classic)** から `gist` スコープのみのトークンを作成します。
2. アプリの **同期・バックアップ・設定 → 「Secret Gist 同期」** を選び、トークンを入力します（**Gist ID は空欄のまま**で初回同期すると自動で Secret Gist が作成され、ID が保存されます）。

### 2.3 スマホ ⇄ PC 双方向 同期設定引き継ぎ（暗号化コード ＆ 完全オフライン QR）
もう1台の端末で長いアクセストークンを手打ちする必要はありません（PC → スマホ、スマホ → PC のどちらの向きでも使えます）。
1. **送り側の端末**：設定の **「同期・データ」タブ →「スマホ ⇄ PC 同期設定の引き継ぎ」→「コード・QRを作る（送り側）」** を開きます。
2. お好きな合言葉（4文字以上）を入力し、**「引き継ぎコード＆QRを作成」** を押します（外部サーバー通信なしの完全オフライン生成）。
3. **受け側の端末**：
   - 表示された **オフライン QR コード** をカメラ／QRリーダーで読み取るか、引き継ぎコードをコピーします。
   - 受け側アプリの **設定 →「同期・データ」→「コードで受け取る（受け側）」** に引き継ぎコードと同じ合言葉を入力し、**「復号して同期設定を反映」→「今すぐ同期」** をタップすれば完了です。

---

## 3. 既存 `StudyShelf.html`（v2.0.0）からの無損失データ移行手順

従来の単一 HTML 版 `StudyShelf.html`（`backup_version: "2.0.0"` および `schema_version: "2.0.0"` 単元 JSON）の資産は、書籍・単元・問題・SVG 図解・学習履歴・実力値（`theta`）・講義完了フラグまで **1 件も落とさず v3.0.0 へ自動移行**できます。

### 3.1 バックアップ全体を一括移行する（おすすめ）
1. 既存の `StudyShelf.html` を開き、バックアップ機能から全データ JSON（例：`studyshelf-backup-YYYY-MM-DD.json`）を書き出します。
2. StudyShelf Studio を開き、**「分析・ツール」タブ → 「同期・バックアップ・設定」** へ移動します。
3. **Tier 1 ＆ Tier 3：完全バックアップ** の **「バックアップファイルから復元」** をタップし、手順 1 の v2.0.0 JSON ファイルを選択します。
4. **取込・品質検品ゲート** が自動で `StudyShelf v2.0.0 バックアップ（無損失移行）` と判定し、書籍数・単元数・復習カード数・完了講義数のプレビューを表示します。
5. 復元方式を選択して確定します：
   - **「既存データへ追加・統合」**：内蔵サンプル教材を残したまま v2.0.0 資産を追加（推奨）
   - **「完全復元（既存データ置換え）」**：v2.0.0 資産のみへ切り替え（直前の状態はローカル3世代スナップショットへ自動退避されます）
6. 移行が完了すると、旧 SRS 履歴は **FSRS v5 復習カード** へ、旧 `theta` は **0〜1000点スコア ＆ 統一ティア** へ自動変換されます。

### 3.2 単元 JSON（`schema_version: "2.0.0"`）を個別に移行する
1. **「分析・ツール」タブ → 「教材ワークフロー」→「JSON取込」** を開きます。
2. ファイル選択または貼り付けを行うと、`v2.0.0 → v3.0.0 自動移行済` として品質検品モーダルが開き、そのまま取り込めます。

---

## 4. Antigravity 単一パイプラインによる高品質教材作成 ＆ 安全な配信フロー

StudyShelf Studio v3.0 では、教材の品質を商用試験レベルに安定させ、公開リポジトリへの誤混入を完全に防ぐため、**Antigravity による単一パイプライン（Stage 1 → Stage 2 → Stage 3 独立査読）** を公式の標準フローとしています。アプリ内の **「使い方ガイド（第1章）」** にも 1 タップでコピーできる定型依頼プロンプトを内蔵しています。

### 4.1 公開リポジトリ誤混入防止のフォルダ分離
本リポジトリ（`StudyShelfStudio`）の `.gitignore` には以下の3フォルダが登録されており、教科書の画像や完成した教材 JSON が公開リポジトリへ追跡・push されることはありません：
- `incoming_units/`：教科書・参考書の画像、PDF、メモなど元資料の配置場所（ローカル専用）
- `output_units/`：Antigravity が作成・独立査読を完了した単元 JSON の出力先（ローカル専用）
- `reference/`：個人バックアップ等の参照資料（ローカル専用）

### 4.2 いちばん安全で迷わない標準配信フロー（4ステップ）
1. **資料配置**：PC 上の `incoming_units/` フォルダに、教材化したい教科書ページ画像やメモを配置します。
2. **Antigravity で 3 段階制作＆独立査読を実行**：
   - アプリ内 **「使い方ガイド → 第1章」** の **「依頼プロンプトを1タップコピー」** で定型プロンプトをコピーし、Antigravity へ送信します。
   - Antigravity は公式スキル `.agent/skills/create-studyshelf-unit/SKILL.md` に従い、以下を自動でやり切ります：
     - **Stage 1（根拠メモ付き講義・作問）**：元資料の事実・数式・条件に基づき v3.0.0 単元 JSON を `output_units/` に生成
     - **Stage 2（強化版機械検品）**：`node scripts/validate_unit.mjs output_units/<file>.json` でエラー0・警告0・100点を達成
     - **Stage 3（独立・敵対的査読）**：作問履歴を見ない独立コンテキストで **ブラインド解答テスト・元ソース事実照合・前提条件攻撃・認知レベル審査・難易度校正** の5チェックを実施し、合格後に `quality_audit` を記録 → `node scripts/validate_unit.mjs output_units/<file>.json --require-audit` で `[PASS]` を確認
3. **PC 版アプリへ取り込む**：
   - PC 版 StudyShelf Studio の **「教材を追加」** 画面から `output_units/` の JSON ファイルを選択（またはドラッグ＆ドロップ）します。
   - 取り込み確認モーダルで **「独立査読・品質チェック済み（5 / 5 合格）」** バッジを確認し、本棚へ取り込みます（複数ファイルの一括取り込みにも対応）。
4. **「今すぐ同期」でスマホへ配信**：
   - 設定の **「同期・データ」タブ** で **「今すぐ同期」** を押すと、あなた専用の非公開リポジトリ経由でスマホ PWA へ安全に反映されます。

### 4.3 CLI 検品コマンド リファレンス
```powershell
# 単一または複数ファイルの機械検品（終了コード 0 = PASS、非0 = FAIL）
node scripts/validate_unit.mjs output_units/ch01-u01.json

# 自動修復可能な項目（上図/上表・difficulty_band・source_metrics・危険HTML/SVG）を一括修復保存
node scripts/validate_unit.mjs output_units/ch01-u01.json --fix

# Stage 3 の独立ブラインド査読（5/5 合格）まで必須検証する厳格ゲート
node scripts/validate_unit.mjs output_units/ch01-u01.json --require-audit

# 機械可読 JSON レポート出力
node scripts/validate_unit.mjs output_units/*.json --require-audit --json
```

---

## 5. 将来の任意 Android APK ビルド手順（`capacitor.config.ts` 利用）

StudyShelf Studio は GitHub Pages PWA として完結して動作しますが、将来的に Android 端末へネイティブ APK として直接インストールしたくなった場合は、同梱の `capacitor.config.ts` と `src/platform/` 抽象化層を利用して最小手順で APK 化できます。

### 前提環境
- Node.js 22 LTS 以上
- Android Studio（Android SDK / JDK 17 以上）

### ビルド手順
```powershell
# 1. Capacitor コアと Android プラットフォームを導入（任意・必要時のみ）
npm install @capacitor/core
npm install -D @capacitor/cli
npm install @capacitor/android

# 2. ルートパス（/）でプロダクションビルドを生成（dist/ 出力）
npm run build

# 3. Android ネイティブプロジェクトを初回生成（capacitor.config.ts を自動参照）
npx cap add android

# 4. 最新ビルドを Android プロジェクトへ同期
npx cap sync android

# 5. Android Studio を開いて APK / App Bundle をビルド
npx cap open android
```

Android Studio が起動したら、上部メニューの **Build → Build Bundle(s) / APK(s) → Build APK(s)** を実行すると、`android/app/build/outputs/apk/debug/app-debug.apk` が生成されます。

> **ヒント**：PWA モードへ戻る場合や通常運用では Capacitor パッケージは不要です。`capacitor.config.ts` は純粋 TypeScript 定義のみで構成されているため、未導入のままでも `npm run typecheck`・`npm run test`・`npm run build` はすべて 0 エラーで動作します。
