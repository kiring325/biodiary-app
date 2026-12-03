# 共通定義（shared/）

Web版・Android版・Piサーバーで共通に使う定義の**正本**です。値を変えるときはここだけを編集してください。

| ファイル | 内容 |
|---|---|
| `categories.json` | ジャンル（植物・鳥類など）の id・表示名・色・並び順 |
| `seasons.json` | 季節の月と色 |
| `time-bands.json` | 時間帯（朝・昼・夕方・夜）の時刻と色 |
| `theme.json` | 背景・パネル・ナビなどの基本色 |
| `prefectures.json` | 都道府県と県庁所在地の座標 |
| `release-history.json` | 更新履歴（アプリ内の「更新履歴」に表示） |

## 編集したら

リポジトリのルートで実行します。

```bash
python3 scripts/sync_shared.py
```

次のファイルが書き出されます。これらは直接編集しないでください。

- Web版: `Biodiary-Web/shared-config.js`、`release-history.json`、`manifest.webmanifest` と `index.html` のテーマ色
- Android版: `Biodiary-Android/app/src/main/java/jp/morinote/app/SharedConfig.kt`、`Biodiary-Android/app/src/main/assets/release-history.json`
- Piサーバー: `Biodiary-Android/server/shared_config.json`

そのあと、Web版はCloudflare Pagesへ再デプロイ、Android版はAPKを作り直し、Piには `biodiary_api.py` と `shared_config.json` を送って再起動します。

生成ファイルが最新かどうかだけ確かめるときは `python3 scripts/sync_shared.py --check` を使います。

## ジャンルを追加するとき

`categories.json` の `items` に1行足します（並び順がそのまま画面の順番になります）。

```json
{ "id": "CRUSTACEAN", "label": "甲殻類", "color": "#C97B63" }
```

- `id` は英大文字・数字・`_` だけ。記録の保存や通信に使うので、**一度使ったら変えない**でください。
- 表示名を変えたいときは `label` だけを変え、古い表示名を `aliases` に残すと、以前の記録も同じジャンルとして読めます。
- 選択肢から外したいが古い記録は残したいときは、削除せずに `"selectable": false` にします。

古いAPK・古いPiサーバーは新しいジャンルを知らないので、追加したらWeb・Android・Piをそろえて更新してください（Piが古いままだと、新しいジャンルの共有記録を受け付けません）。
