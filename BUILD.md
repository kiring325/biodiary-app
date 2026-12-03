# ビルドと公開の手順

Biodiaryは次の3つで構成されています。変更内容に応じて、必要なものだけ更新してください。

| 対象 | フォルダ | 公開先 |
|---|---|---|
| Android版 | `Biodiary-Android` | APK（公開時に `Biodiary-Web/Biodiary-latest.apk` として置いて配布。Gitには入れない） |
| Web版 | `Biodiary-Web` | Cloudflare Pages（`biodiary-album`） |
| 写真サーバー | `Biodiary-Android/server` | Raspberry Pi |
| 認証API | `Biodiary-Cloudflare` | Cloudflare Workers・D1（手順は [Biodiary-Cloudflare/README.md](Biodiary-Cloudflare/README.md)） |

コマンドはWindowsのPowerShellで、リポジトリのルートから実行する前提です。

接続先のURLなど環境ごとの値はリポジトリに含めていません。初回は次の3つを手元に用意します（どれも `.gitignore` 済み）。

| ファイル | 中身 | 見本・説明 |
|---|---|---|
| `Biodiary-Android/local.properties` | `biodiary.apiUrl=<WorkerのURL>`（Android Studioが作るSDKの場所の行に追記） | [Biodiary-Android/README.md](Biodiary-Android/README.md) |
| `Biodiary-Web/config.js` | WorkerのURL | `Biodiary-Web/config.example.js` |
| `Biodiary-Cloudflare/wrangler.toml` | WorkerとD1の設定 | `Biodiary-Cloudflare/wrangler.example.toml` |

## 0. 準備（初回のみ）

- **Android Studio**（最新版）。JDK 17以上が同梱されています。
- **Python 3**。`python` で動かない場合は `py` に読み替えてください。
- Web版をコマンドで公開する場合は **Node.js**（`npx` を使います）。

## 1. 共通定義を書き出す（毎回最初に）

`shared/` のJSON（ジャンル・季節・色・都道府県・更新履歴）を変えたときは、ビルドの前に必ず実行します。

```powershell
python scripts/sync_shared.py
```

変えていなくても、次のコマンドで生成ファイルが最新か確かめられます。「生成ファイルは最新です。」と出ればOKです。

```powershell
python scripts/sync_shared.py --check
```

## 2. Android版（APK）

### バージョンを上げる

`Biodiary-Android/app/build.gradle.kts` の2か所を変更します。

```kotlin
versionCode = 5        // 前より大きい整数にする（上げないと上書きインストールできない）
versionName = "0.1.4"  // 画面に出るバージョン名
```

更新履歴は `shared/release-history.json` に追記し、手順1を実行します。

### ビルドする

詳しい手順（署名に使う鍵の設定を含む）は [Biodiary-Android/BUILD.md](Biodiary-Android/BUILD.md) を見てください。鍵と `keystore.properties` を用意したあとは、次のコマンドで製品版APKができます。

```powershell
cd Biodiary-Android
.\gradlew.bat assembleRelease
```

できたAPKは `app/build/outputs/apk/release/app-release.apk` です。

> **署名について**
> 配布中のAPKはビルド用PCの `debug.keystore` で署名されています。`keystore.properties` でこの鍵を指定してビルドすれば、アンインストールなしで上書き更新できます。`debug.keystore` は必ず別の場所にバックアップしてください（詳しくは Android の BUILD.md の「署名に使う鍵」）。

### 配布用に置く

```powershell
Copy-Item Biodiary-Android/app/build/outputs/apk/release/app-release.apk Biodiary-Web/Biodiary-latest.apk
```

APKはGitには入りません（`.gitignore` 済み）。このあと手順3でWeb版を公開すると、ダウンロードできるAPKも新しくなります。

## 3. Web版（Cloudflare Pages）

### 公開前の確認

`Biodiary-Web/config.js` があることを確かめます（無いと接続先が空になります）。

ブラウザで表示を確かめたいときは、ローカルで配信します。

```powershell
cd Biodiary-Web
python -m http.server 8000
```

ブラウザで `http://localhost:8000` を開きます（`index.html` を直接開くと、地図や写真が動かないことがあります）。

`app.js` や `styles.css` を変えたときは、`Biodiary-Web/sw.js` 1行目の数字を1つ上げてください。上げないと、利用者のブラウザに古い画面が残ることがあります。

```js
const CACHE='biodiary-shell-v43';  // → v44 のように上げる
```

### 公開する

「再デプロイ」とは、手元の `Biodiary-Web` フォルダの中身を Cloudflare Pages にアップロードし直して、`https://biodiary-album.pages.dev` の中身を新しくすることです。GitHubにpushしただけでは公開ページは変わりません（PagesプロジェクトをGitHubと連携している場合を除く）。

方法は次のどちらかです。

> `biodiary-album` を開いて **Create deployment** ボタンが無く、GitHubリポジトリ名が表示されている場合は、GitHubと連携した設定です。その場合は、設定された本番ブランチにpush（またはプルリクエストをマージ）すると自動で公開されるので、下のA・Bは不要です。

**A. Cloudflareのダッシュボードから（ブラウザだけでできる）**

1. https://dash.cloudflare.com にログインし、左メニューの **Workers & Pages** を開きます。
2. 一覧から **`biodiary-album`** を選びます。
3. **Create deployment**（新しいデプロイを作成）を押します。
4. 環境は **Production**（本番）を選びます。
5. `Biodiary-Web` フォルダをドラッグ＆ドロップします（フォルダごと、またはフォルダの中身をZIPにしたもの）。
6. **Save and Deploy** を押し、完了するまで待ちます。

**B. コマンドから**

初回だけ Cloudflare にログインします（ブラウザが開くので許可します）。

```powershell
npx wrangler login
```

リポジトリのルートで次を実行します。

```powershell
npx wrangler pages deploy Biodiary-Web --project-name biodiary-album --branch main
```

`Deployment complete!` と出れば公開完了です。

> 本番のブランチ名が `main` 以外の設定になっている場合は、`--branch` をその名前に変えてください（ダッシュボードの `biodiary-album` → Settings で確認できます）。違う名前を指定すると、本番ではなくプレビュー用URLに公開されます。

### 公開後の確認

`https://biodiary-album.pages.dev` を開いて表示を確かめます。古い画面のままなら、再読み込みするか、一度タブを閉じて開き直してください（`sw.js` の数字を上げていれば、次に開いたときに新しい画面へ切り替わります）。

## 4. 写真サーバー（Raspberry Pi）

`biodiary_api.py` と `shared_config.json` の2つを送り、サービスを再起動します。**`shared_config.json` を送り忘れるとサーバーが起動しません。**

```powershell
cd Biodiary-Android
scp .\server\biodiary_api.py .\server\shared_config.json <ユーザー名>@<Piのホスト名>:<配置先フォルダ>/
```

```powershell
ssh -t <ユーザー名>@<Piのホスト名> 'sudo systemctl restart biodiary-api && systemctl is-active biodiary-api'
```

`<ユーザー名>`・`<Piのホスト名>`・`<配置先フォルダ>` は自分の環境のものに置き換えます（配置先は `biodiary-api.service` の `WorkingDirectory`）。`active` と表示されれば成功です。初めて配置する場合やサービス登録の方法は `Biodiary-Android/server/README.md` を参照してください。

## 公開の順番

ジャンルの追加など、3つすべてに関わる変更をしたときは、この順番で公開します。

1. `python scripts/sync_shared.py`
2. **Pi**を更新（新しいジャンルの記録を受け付けられるようにするため、最初に行う）
3. **Android版**をビルドし、APKを `Biodiary-Web/Biodiary-latest.apk` にコピー
4. **Web版**を公開（新しいAPKも一緒に配布される）
5. 変更をコミットしてpush
