# Android版のビルド手順（Android Studio）

Windows + Android Studio を前提にしています。

## 0. 事前に一度だけ

- Android Studio を最新版にします（Android Gradle Plugin 8.13 に対応した版が必要です）。
- **SDK Manager**（Settings → Languages & Frameworks → Android SDK）で **Android 16（API 36）** の SDK Platform を入れます。
- **Gradle JDK** は Android Studio 同梱のもの（`jbr-21` など、17以上）を使います。
  Settings → Build, Execution, Deployment → Build Tools → Gradle → Gradle JDK。
- 実機で動かす場合は、端末の「開発者向けオプション」で **USBデバッグ** をオンにします。

## 1. 最新のソースを用意する

```powershell
git pull
```

### 接続先のURLを書いておく（最初の一度だけ）

`Biodiary-Android\local.properties`（Android Studioが自動で作るファイル）に、次の1行を追記します。このファイルは `.gitignore` 済みです。

```properties
biodiary.apiUrl=https://<WorkerのURL>
```

書かずにビルドした場合は、アプリの「接続先設定」でURLを入力すれば使えます。

## 2. 共通定義を書き出す（shared/ を変えたときだけ）

リポジトリのルートで実行します。`SharedConfig.kt` などが最新になります。

```powershell
py scripts\sync_shared.py
```

最新かどうかだけ確かめるときは `py scripts\sync_shared.py --check` を使います。

## 3. Android Studio で開く

1. **File → Open** で `Biodiary-Android` フォルダを開きます（リポジトリのルートではありません）。
2. 右上に出る **Sync Now**（または象のアイコン「Sync Project with Gradle Files」）を押します。初回は Gradle 8.13 と依存ライブラリのダウンロードがあるので数分かかります。
3. Gradle の設定は「Gradle Wrapper を使用」のままにします。

## 4. ビルドして確認する

1. **Build → Make Project**（`Ctrl + F9`）でコンパイルします。下の **Build** タブにエラーが出ないことを確認します。
2. 端末をUSBで繋ぐかエミュレーターを起動し、上部の実行構成で `app` を選んで **▶ Run**（`Shift + F10`）を押します。
3. 地図・図鑑・記録の登録画面で、ジャンル・季節・時間帯の色や選択肢が今まで通りか確認します。

## 5. 製品版（release）APKを作る

配布・インストール用には、自分の鍵で署名した **release** 版を作ります。Android Studio の ▶ Run で入るものや `app-debug.apk` は開発用で、配布には使いません（▶ Run で作られたAPKは「テスト専用」扱いになり、ファイルから入れようとすると「アプリはインストールされていません」と出ます）。

### 5-1. 署名に使う鍵（いま配布中のAPKと同じ鍵）

これまで配布してきたAPKは、ビルドしたPCの **デバッグ用の鍵** `%USERPROFILE%\.android\debug.keystore` で署名されています（SHA-256 指紋 `71:09:92:D4:…:FD:52:04`）。**この鍵で署名し続ければ、端末のアプリをアンインストールせずに上書き更新できます。** 新しい鍵は作りません。

PCの鍵が配布中のAPKと同じかは、次で確かめられます（指紋が上と一致すればOK）。

```powershell
& "<Android StudioのJDK>\bin\keytool.exe" -list -v -keystore "$env:USERPROFILE\.android\debug.keystore" -storepass android | Select-String SHA256
```

> **`debug.keystore` を今すぐ別の場所（USBメモリやクラウド）にバックアップしてください。** このファイルをなくす・PCを初期化する・別のPCでビルドする、のどれかが起きると、今後のアップデートを今のアプリに上書きできなくなります。別のPCでビルドするときは、このファイルをそのPCの同じ場所へコピーしてから行います。

### 5-2. 鍵の場所を書いておく（最初の一度だけ）

`Biodiary-Android\keystore.properties` というファイルを作り、次のように書きます（`.gitignore` 済み）。パスの区切りは `/` にします（`\` だと読めません）。デバッグ用の鍵のパスワードと別名は、Androidで決まっている値です。

```properties
storeFile=C:/Users/<Windowsのユーザー名>/.android/debug.keystore
storePassword=android
keyAlias=androiddebugkey
keyPassword=android
```

### 5-3. ビルドする（毎回）

1. `app\build.gradle.kts` の `versionCode` を1つ上げ、`versionName` を新しい版にします（例：`versionCode = 5`、`versionName = "0.1.4"`）。**前より小さい・同じ `versionCode` だとインストールできません。**
2. Android Studio 下部の **Terminal** タブで次を実行します。`BUILD SUCCESSFUL` と出れば完成です。

   ```powershell
   .\gradlew.bat assembleRelease
   ```

3. できたAPKは `app\build\outputs\apk\release\app-release.apk` です。
   - `app-release-unsigned.apk` という名前になった場合は、5-2 の `keystore.properties` が読めていません（ファイル名・置き場所・各項目を確認）。署名なしのAPKはインストールできません。
4. これを `Biodiary-Web\Biodiary-latest.apk` に上書きコピーし、Web版を Cloudflare Pages へ再デプロイします（リポジトリ直下の `BUILD.md` の手順3）。APKはGitには入りません。

## 署名についての注意（重要）

Androidは「前と同じ鍵で署名されたAPK」しか上書きインストールさせません。

- 5-2 の設定で、配布中のAPKと同じ鍵で署名されるので、**そのまま上書きインストールできます。**
- 別の鍵（新しく作った `.jks` や、別のPCの `debug.keystore`）で署名すると上書きできず、アンインストールが必要になります。アンインストールすると、端末の中だけにある未共有の記録と写真は消えます。
- 将来、専用のリリース鍵に切り替える場合は、その1回だけ全員にアンインストールしてもらう必要があります。

## うまくいかないとき

| 症状 | 対処 |
|---|---|
| `Unresolved reference: LifeCategory` / `ThemeColors` / `SharedPrefectures` | `SharedConfig.kt` が無いか古いです。手順2を実行してから再度 Make Project。 |
| `Redeclaration: enum class LifeCategory` | 古い `Observation.kt` に enum が残っています。`git pull` で最新にしてください。 |
| `Android Gradle plugin requires Java 17` | 手順0の Gradle JDK を 17 以上にします。 |
| `Failed to find target with hash string 'android-36'` | 手順0の SDK Manager で API 36 を入れます。 |
| `.aab` ができてAPKができない | Bundle を作るメニューを押しています。手順5-3の `.\gradlew.bat assembleRelease` で作り直してください。 |
| 端末で「アプリはインストールされていません」 | ①前のアプリと鍵が違う（5-1 の指紋を確認）②`versionCode` を上げていない ③`app-release-unsigned.apk` や ▶ Run で作ったAPKを入れている、のどれかです。 |
| 端末で「提供元不明のアプリ」と出て止まる | 表示に従い、APKを開いたアプリ（ブラウザやファイル）に「この提供元のアプリを許可」をオンにします。 |
| Play プロテクトの警告が出る | Google Play 以外からのアプリなので出ます。「詳細」→「インストールする」で進めます。 |
| Sync が終わらない・ダウンロードに失敗する | **File → Invalidate Caches → Invalidate and Restart** の後、もう一度 Sync。 |
