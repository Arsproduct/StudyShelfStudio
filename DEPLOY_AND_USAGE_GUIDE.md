# StudyShelf Studio — デプロイ・運用・教材作成 実践マニュアル

StudyShelf Studio（v3.0.0）を **GitHub Pages で無料公開してスマホ PWA として運用する手順** から、**GitHub ファイル分割同期・既存 v2.0.0 からの無損失移行・日常の Gemini チャット＆休日 Antigravity 教材工場の2刀流運用・将来の任意 Android APK ビルド** までをまとめた完全ガイドです。

---

## 目次
1. [GitHub Pages 無料公開 ＆ スマホ「ホーム画面に追加（PWA）」手順](#1-github-pages-無料公開--スマホホーム画面に追加pwa手順)
2. [GitHub 同期（Private Repo 分割同期 / Secret Gist）＆ PC→スマホ暗号引き継ぎ・QR設定](#2-github-同期private-repo-分割同期--secret-gist--pcスマホ暗号引き継ぎqr設定)
3. [既存 `StudyShelf.html`（v2.0.0）からの無損失データ移行手順](#3-既存-studyshelfhtmlv200からの無損失データ移行手順)
4. [API不要 2刀流教材作成ワークフロー（日常 Gemini チャット ＆ 休日 Antigravity 工場）](#4-api不要-2刀流教材作成ワークフロー日常-gemini-チャット--休日-antigravity-工場)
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

## 2. GitHub 同期（Private Repo 分割同期 / Secret Gist）＆ PC→スマホ暗号引き継ぎ・QR設定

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

### 2.3 PC → スマホ 設定引き継ぎ（AES-256-GCM 暗号コード ＆ 完全オフライン QR）
スマホで長い PAT を手打ちする必要はありません。
1. **PC 側**：設定画面の **「PC → スマホ 同期設定引き継ぎ」→「コード・QRを生成（PC側）」** を開きます。
2. 任意の短いパスフレーズ（4文字以上）を入力し、**「SSYNC1コード＆QRを生成」** を押します（外部サーバー通信なしの完全オフライン生成）。
3. **スマホ側**：
   - 表示された **オフライン QR コード** をスマホのカメラ／QRリーダーで読み取り、読み取った `SSYNC1....` 文字列をコピーします（または自分宛メモ経由でコピー）。
   - スマホ版 StudyShelf Studio の **設定 →「コードから復元（スマホ側）」** に `SSYNC1....` と同じパスフレーズを入力し、**「復号して同期設定を復元」→「今すぐ同期」** をタップすれば完了です。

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

## 4. API不要 2刀流教材作成ワークフロー（日常 Gemini チャット ＆ 休日 Antigravity 工場）

無料 API の回数制限やエラーに悩まされず、**普段の Gemini チャット（高思考モデル）** と **休日の Antigravity ローカル教材工場** の 2 刀流で商用クオリティの v3.0.0 教材を量産できます。

### 4.1 日常運用：スマホ / PC の Gemini チャット（v3.0.0 スキル ＋ パッチ自動差し替え）

#### ステップ 1：書籍専用スキルプロンプトを生成
1. アプリの **「教材ワークフロー」→「v3スキル生成」** タブを開きます。
2. 5 項目（`book_id`, `書籍名`, `略称`, `テーマカラー`, `階層構造`）と生成モードを選択します：
   - **標準 1 発モード**：通常の 1 節・1 単元向け（講義 5〜8 枚＋厳選良問 10〜12 問を 1 回で出力）
   - **分割濃密モード**：長い章や難関専門書向け（Part 1 講義 / Part 2 基礎〜標準 / Part 3 応用・図表の 3 回に分けて濃密出力）
3. **スキルプロンプトをコピー** して Gemini の Gem / カスタム指示（または新規チャット冒頭）へ貼り付け、必要なら **`schema_v3.json` をダウンロード** して添付します。

#### ステップ 2：単元 JSON を生成してアプリへ取り込む
- **標準 1 発モードの場合**：Gemini の出力をコピーし、**「JSON取込」タブ** の **「クリップボードから即読み込み」** またはテキスト欄ペースト（貼付即自動解析）を行います。前後の解説文・Markdown コード枠・LaTeX エスケープ崩れも自動修復されます。
- **分割濃密モードの場合**：**「分割JSON結合」タブ** で Part 1・Part 2・Part 3 を順番に貼り付け、**「1タップ結合して品質検品へ進む」** を押すと自動で 1 つの単元 JSON に統合されます。

#### ステップ 3：内蔵悪問リンター → ワンタップ自動修復 → ピンポイント修正パッチ自動差し替え
1. **取込・品質検品ゲート** が 0〜100 点の品質スコアと悪問指摘を表示します。
2. `上図/上表` ミス・`difficulty_band` ズレ・`source_metrics` 集計ズレなどがある場合は、まず **「ワンタップ自動修復」** をタップします。
3. 外部参照（「図3.2参照」等）や解説不足・選択肢文字数の極端な偏りなどの NG 問題が残った場合：
   - **「NG ○問の修正プロンプトをコピー」** をタップして、そのまま Gemini チャットに返信します。
   - Gemini が返した**修正済み問題配列（パッチ JSON）**をコピーし、モーダル下部の **「修正パッチJSON」欄へ貼って「修正パッチを自動差し替えして再検品」** をタップします。
   - 元の単元 JSON の該当 `question_id` だけが安全に差し替わり、即座に再採点されます。
4. 品質を確認したら **「この内容で本棚へ取り込む」** をタップします（取り込み後も、書籍詳細・復習ハブの **「問題編集」** からいつでもインライン編集＋ライブプレビュー可能です）。

---

### 4.2 休日まとめ作り：Antigravity ローカル教材工場（CLI 自動検品ループ ＆ `git push` 自動配信）

まとまった章・1 冊まるごとを作るときは、PC 上の Antigravity と本リポジトリの CLI 検品ツール `scripts/validate_unit.mjs`（アプリ本体と同一の純粋 TS Zod スキーマ・サニタイザ・悪問リンターを共有）を組み合わせると圧倒的な品質と速度で量産できます。

#### ステップ 1：ローカル作業フォルダへソースを配置
リポジトリ直下の `incoming_units/` フォルダ（`.gitignore` 除外済み）に、教材化したいメモ・抜粋・テキスト等を配置します。

#### ステップ 2：Antigravity で v3.0.0 単元 JSON を生成し CLI 自動検品ループを回す
Antigravity に v3.0.0 単元 JSON を `incoming_units/<unit_id>.json` として出力させ、以下のコマンドで **PASS（エラー0・警告0・スコア100点）** になるまで自動検品・修正させます：

```powershell
# 単一または複数ファイルの検品（終了コード 0 = PASS、非0 = FAIL）
node scripts/validate_unit.mjs incoming_units/ch01-u01.json

# 自動修復可能な項目（上図/上表・difficulty_band・source_metrics・危険HTML/SVG）を一括修復保存
node scripts/validate_unit.mjs incoming_units/ch01-u01.json --fix

# 複数単元をまとめて検品（機械可読 JSON レポート出力も可能）
node scripts/validate_unit.mjs incoming_units/*.json --json
```

#### ステップ 3：GitHub 同期リポジトリへ `git push` してスマホへ自動配信
検品に合格した単元 JSON は、アプリへの複数ファイル一括ドラッグ＆ドロップで取り込めるほか、**GitHub Private Repo 同期リポジトリへ直接 `git push` するだけでスマホ PWA へ自動配信**できます。

1. PC に同期用リポジトリ（例：`studyshelf-sync-data`）をクローンしておきます。
2. `books/` ディレクトリに合格済みの教材 JSON を配置します（アプリは以下の 3 形式すべてを自動認識して安全マージします）：
   - **単一単元 JSON**（`UnitV3` そのまま）：例 `books/<unit_id>.json`
   - **複数単元の配列 JSON**（`UnitV3[]`）：例 `books/<book_id>.json`
   - **標準バンドル形式**（`RemoteBookBundle`）：既存同期ファイルの形式
3. 同期リポジトリからコミット＆プッシュします：

```powershell
cd C:\Projects\studyshelf-sync-data
git add books/
git commit -m "content: add validated v3.0.0 units"
git push origin main
```

4. スマホで StudyShelf Studio を開く（または設定画面で **「今すぐ同期」** をタップする）と、新しい単元が自動で本棚へ反映され、そのままオフライン学習を開始できます。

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
