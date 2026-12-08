# Biodiary 写真・共有 API（Raspberry Pi）

コミュニティに共有された観察記録・写真・アイコン画像と、コメント・いいね・通知を保存する API です。Python（Flask + Waitress）と SQLite で動作し、Raspberry Pi 上で運用しています。外部からは Tailscale Funnel を通して接続します。

## 認証のしくみ

アカウントとログインは Cloudflare Worker（[`Biodiary-Cloudflare`](../../Biodiary-Cloudflare/README.md)）が管理します。この API はパスワードを持たず、端末が送ってくる **Cloudflare の署名付き本人情報**を検証して、利用者と所属コミュニティを判断します。

1. 端末は Cloudflare Worker から、アカウント ID・コミュニティ ID などを含む 60 秒間有効の署名（HMAC-SHA256）を受け取る
2. 端末はその署名を `X-Biodiary-Identity` ヘッダーに付けて、この API に直接接続する
3. API は共有の秘密鍵で署名と有効期限を検証し、アカウント情報の写しを更新してから処理する

## 公開範囲の制御

- 新しい記録は非公開で作られ、所有者が共有した場合だけ同じコミュニティのメンバーに表示されます。
- 共有記録・メンバー・コメント・いいね・通知は、**閲覧者と同じコミュニティの投稿者のもの**だけを返します。この条件は SQL の共通部品として、一覧・詳細・写真・コメント・いいね・通知のすべてに適用しています。
- 署名にコミュニティ ID を含まない旧版の Worker からの要求は `default` コミュニティとして扱い、段階的に更新できるようにしています。
- 署名に「見学専用」（`readOnly`）が含まれる場合は、閲覧と通知の既読以外の要求を拒否します。写真は端末から直接届くため、Worker と同じ制限をここでも行います。
- 場所を非公開にした記録は、座標を県庁所在地に置き換え、写真に含まれる位置情報（EXIF）を除去します。

## 写真の扱い

- 1 件の記録に 1〜4 枚（各 8MB 以下）を保存できます。
- 画像は先頭のバイト列で形式（JPEG・PNG・WebP）を確認してから保存します。
- 写真は閲覧権限を確認したうえで返します。2 枚目以降にも 1 枚目と同じ条件を適用します。
- データベースの列の追加（複数写真・複数コミュニティなど）は起動時に自動で行い、既存のデータは消去しません。

## API の概要

| メソッド・パス | 内容 |
|---|---|
| `GET /api/v1/status` | 状態確認 |
| `GET` / `PATCH /api/v1/account/me` | 自分のプロフィール |
| `PUT /api/v1/account/me/avatar` | アイコン画像の登録 |
| `GET /api/v1/community/members` | 同じコミュニティのメンバー一覧 |
| `GET /api/v1/community/members/{id}/avatar` | メンバーのアイコン画像 |
| `GET /api/v1/community/members/{id}/observations` | メンバーの共有投稿 |
| `GET` / `PUT /api/v1/tag-groups` | タググループ |
| `GET` / `POST /api/v1/observations` | 記録の取得（差分同期に対応）と登録 |
| `GET` / `PUT` / `DELETE /api/v1/observations/{id}` | 閲覧・編集・削除（編集と削除は所有者のみ） |
| `GET /api/v1/observations/{id}/photo/{1-4}` | 写真 |
| `GET` / `POST /api/v1/observations/{id}/comments` | コメント・返信 |
| `PATCH` / `DELETE /api/v1/observations/{id}/comments/{commentId}` | 自分のコメントの編集・削除 |
| `GET` / `PUT` / `DELETE /api/v1/observations/{id}/likes` | いいね |
| `PUT` / `DELETE /api/v1/observations/{id}/oshi` | 推し写真（持ち主だけ。通知は出さない） |
| `GET /api/v1/observations/reactions/summary` | 共有投稿のいいね数と推しの一覧 |
| `GET /api/v1/notifications`、`PATCH /api/v1/notifications/read` | 通知（運営からのお知らせと、調査の地点への招待 `surveyInvites` を含む）の取得と既読。招待は `surveyInviteIds` で既読にする |
| `GET` / `POST /api/v1/survey-spots` | 定点調査の地点の一覧と登録（自分の地点と、招待された地点） |
| `PATCH` / `DELETE /api/v1/survey-spots/{id}` | 地点の名前・メモ・位置の変更と削除（作った人だけ） |
| `PUT` / `DELETE /api/v1/survey-spots/{id}/records/{observationId}` | 地点に記録を入れる・外す（メンバーのいる地点には共有した自分の記録だけ。メンバーが外せるのは自分の入れた記録だけ） |
| `PUT` / `DELETE /api/v1/survey-spots/{id}/members/{accountId}` | 同じコミュニティのメンバーを地点に招待する・外す（作った人だけ）。自分のアカウントIDで `DELETE` するとメンバーが抜ける。招待すると相手に通知が届き、抜けた・外した人が入れた記録は地点から外れる |

差分同期（`since` 指定）では、更新された記録に加えて現在閲覧できる記録 ID の一覧を返し、端末は一覧にない共有記録を削除します。

定点調査の地点は、記録の ID だけを持ちます（共有していない記録は端末にしかないため）。今は持ち主だけが見られます。あとでコミュニティと共有できるよう、地点には `visibility`（今は `private` だけ）、記録には入れた人（`added_by`）を残しています。

## 運営からのお知らせ

アップデートの案内などを、メンバー全員（またはコミュニティ単位）の通知に表示できます。Pi の上で `manage.py` から送ります。

```sh
# 内容と送り先の人数を確認する（まだ送らない）
python3 manage.py announce --title "件名" --body-file announcements/本文.txt
# 確認できたら --send を付けて送る
python3 manage.py announce --title "件名" --body-file announcements/本文.txt --send
```

- `--community <ID>` を付けると、そのコミュニティのメンバーだけに送ります。省略すると全コミュニティに送ります。
- お知らせは通知の一番上に表示され、メンバーごとに既読を記録します。「すべて既読にする」でお知らせも既読になります。
- 未読の件数は `announcementUnreadCount` として、いいね・コメントの `unreadCount` とは別に返します。お知らせに対応していない古いアプリで、消せない未読が残らないようにするためです。
- 送ったお知らせを取り消すときは、`announcements` テーブルの該当行を削除します（既読の記録も一緒に消えます）。

## テスト

Flask と Pillow を入れた環境で実行します。データはテスト用の一時フォルダにだけ作成します。

```sh
pip install flask waitress pillow
python3 -m unittest discover -s tests
```

| テスト | 確認内容 |
|---|---|
| `tests/test_multi_photos.py` | 複数写真の保存・差し替え・位置情報の除去 |
| `tests/test_communities.py` | コミュニティ間で投稿・メンバー・いいね・通知が分離されること |
| `tests/test_read_only.py` | 見学専用アカウントが閲覧だけでき、書き込みは拒否されること |
| `tests/test_announcements.py` | お知らせが送り先のメンバーだけに届き、メンバーごとに既読にできること |
| `tests/test_survey_spots.py` | 定点調査の地点の作成・変更・記録の出し入れ・削除と、持ち主以外から見えないこと |
| `tests/test_survey_sharing.py` | 定点調査の地点の共有：招待・抜ける・外す、メンバーが入れられる記録と外せる記録、抜けた人の記録が外れること、招待の通知、ほかのコミュニティの人は招待できないこと |
| `tests/test_oshi.py` | 推し写真を持ち主だけが付け外しでき、記録・いいね・まとめの応答に出ること |

## 構成ファイル

| ファイル | 内容 |
|---|---|
| `biodiary_api.py` | API 本体 |
| `biodiary-api.service`、`cloudflare-systemd.conf` | systemd の設定の見本 |
| `export_cloudflare_accounts.py` など | 旧方式（Pi でアカウントを管理していた頃）から Cloudflare へ移行する際に使ったスクリプト |
