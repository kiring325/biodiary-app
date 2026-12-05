"""Local administrator commands. Invite codes are generated on the Pi and shown once."""

from __future__ import annotations

import argparse
import secrets
import time

from biodiary_api import connect_db, hash_secret


def create_invites(count: int, expires_days: int) -> None:
    now = int(time.time())
    connection = connect_db()
    codes = []
    for _ in range(count):
        code = secrets.token_urlsafe(18)
        connection.execute(
            "INSERT INTO invites(code_hash, created_at, expires_at) VALUES (?, ?, ?)",
            (hash_secret(code), now, now + expires_days * 86400),
        )
        codes.append(code)
    connection.commit()
    connection.close()
    for code in codes:
        print(code)


def announce(title: str, body: str, community: str | None, send: bool) -> None:
    title, body = title.strip(), body.strip()
    if not 1 <= len(title) <= 80:
        raise SystemExit("件名は1〜80文字にしてください")
    if not 1 <= len(body) <= 2000:
        raise SystemExit("本文は1〜2000文字にしてください")
    connection = connect_db()
    if community:
        recipients = connection.execute(
            "SELECT COUNT(*) FROM accounts WHERE community_joined = 1 AND community_id = ?", (community,)).fetchone()[0]
    else:
        recipients = connection.execute("SELECT COUNT(*) FROM accounts WHERE community_joined = 1").fetchone()[0]
    print("送り先：" + (f"コミュニティ {community}" if community else "全コミュニティ") + f"（現在のメンバー {recipients} 人）")
    print("件名：" + title)
    print("本文：")
    print(body)
    if not send:
        print("\n確認だけで、まだ送っていません。送るときは --send を付けて実行してください。")
        connection.close()
        return
    connection.execute("INSERT INTO announcements(title, body, community_id, created_at) VALUES (?, ?, ?, ?)",
                       (title, body, community, int(time.time() * 1000)))
    connection.commit()
    connection.close()
    print("\nお知らせを送りました。")


def main() -> None:
    parser = argparse.ArgumentParser(description="Biodiary APIの管理コマンド")
    subparsers = parser.add_subparsers(dest="command", required=True)
    subparsers.add_parser("init", help="データベースと写真保存先を初期化")
    invite_parser = subparsers.add_parser("invite", help="一度だけ使える招待コードを作成")
    invite_parser.add_argument("--count", type=int, default=1)
    invite_parser.add_argument("--expires-days", type=int, default=30)
    announce_parser = subparsers.add_parser("announce", help="全員（またはコミュニティ）にお知らせを送る")
    announce_parser.add_argument("--title", required=True, help="件名")
    body_group = announce_parser.add_mutually_exclusive_group(required=True)
    body_group.add_argument("--body", help="本文")
    body_group.add_argument("--body-file", help="本文を書いたテキストファイル（UTF-8）")
    announce_parser.add_argument("--community", help="送り先のコミュニティ ID（省略すると全コミュニティ）")
    announce_parser.add_argument("--send", action="store_true", help="付けると実際に送る（付けないと内容の確認だけ）")
    args = parser.parse_args()
    if args.command == "init":
        print("Biodiary APIのデータベースと写真保存先を準備しました。")
    elif args.command == "invite":
        if not 1 <= args.count <= 10 or not 1 <= args.expires_days <= 365:
            parser.error("countは1〜10、expires-daysは1〜365で指定してください")
        create_invites(args.count, args.expires_days)
    elif args.command == "announce":
        body = args.body
        if args.body_file:
            with open(args.body_file, encoding="utf-8") as file:
                body = file.read()
        announce(args.title, body, args.community, args.send)


if __name__ == "__main__":
    main()
