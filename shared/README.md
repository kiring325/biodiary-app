# 共通定義

Android アプリ・ブラウザ版・写真サーバー（Raspberry Pi）で共通して使う定義を、[`definitions.mjs`](definitions.mjs) の 1 か所で管理しています。

| 項目 | 内容 |
|---|---|
| `version` / `versionCode` | アプリのバージョン |
| `categories` | ジャンル（内部名・表示名・色・昔の名前） |
| `seasons` | 季節（月の区切り・色） |
| `timeBands` | 時間帯（時刻の区切り・色） |
| `prefectureCapitals` | 場所を非公開にした記録を表示する、都道府県庁所在地の座標 |
| `releases` | 更新履歴 |

## 変更のしかた

1. `definitions.mjs` を直します。
2. リポジトリのいちばん上のフォルダで、次を実行します。

   ```sh
   node shared/sync.mjs
   ```

3. 変更された各アプリのファイルを、`definitions.mjs` と一緒にコミットします。

`node shared/sync.mjs --check` を実行すると、反映し忘れがないかを確認できます。GitHub に送ったときにも自動で確認します。

## 反映先

| ファイル | 反映される内容 |
|---|---|
| `Biodiary-Android/app/src/main/java/.../Observation.kt` | 季節・ジャンル・時間帯の定義 |
| `Biodiary-Android/app/src/main/java/.../MainActivity.kt` | ジャンル・季節・時間帯の色 |
| `Biodiary-Android/app/src/main/java/.../PrefectureCapitals.kt` | 都道府県庁所在地 |
| `Biodiary-Android/app/build.gradle.kts` | バージョン |
| `Biodiary-Android/app/src/main/assets/release-history.json` | アプリ内の更新履歴 |
| `Biodiary-Android/server/biodiary_api.py` | 受け付けるジャンル・都道府県庁所在地 |
| `Biodiary-Web/shared-definitions.js` | ブラウザ版の定義一式 |
| `Biodiary-Web/release-history.json` | ブラウザ版の更新履歴 |
| `CHANGELOG.md` | 更新履歴 |

Kotlin と Python のファイルでは、「`<<< 自動生成`」と「`>>> 自動生成ここまで`」の行の間だけが書き換わります。この範囲は直接編集しないでください。
