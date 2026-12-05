"""運営からのお知らせが、送り先のコミュニティのメンバーだけに届き、既読にできることを確かめる。

Flask と Pillow を入れた環境で、`python3 -m unittest discover -s tests` で実行する。一時フォルダのデータだけを使う。
"""
import base64
import contextlib
import gc
import hashlib
import hmac
import importlib.util
import io
import json
import os
from pathlib import Path
import sys
import tempfile
import time
import unittest

SECRET = "test-secret"


def identity(account_code, login_name, community_id, read_only=False):
    claims = {"accountId": account_code, "loginName": login_name, "displayName": login_name, "message": "",
              "registeredAt": 1, "communityMember": True, "communityId": community_id,
              "expiresAt": int(time.time()) + 60}
    if read_only:
        claims["readOnly"] = True
    payload = base64.urlsafe_b64encode(json.dumps(claims).encode()).rstrip(b"=").decode()
    signature = base64.urlsafe_b64encode(
        hmac.new(SECRET.encode(), payload.encode(), hashlib.sha256).digest()).rstrip(b"=").decode()
    return {"X-Biodiary-Identity": payload + "." + signature}


ALICE = identity("BD-CCCCCCCC0001", "alice", "default")
BOB = identity("BD-CCCCCCCC0002", "bob", "default")
CAROL = identity("BD-DDDDDDDD0001", "carol", "interview")
GUEST = identity("BD-EEEEEEEE0001", "guest", "default", read_only=True)


class AnnouncementsTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.directory = tempfile.TemporaryDirectory(prefix=".announce-test-", dir=Path(__file__).resolve().parent)
        os.environ["BIODIARY_DATA_DIR"] = cls.directory.name
        os.environ["BIODIARY_CLOUDFLARE_IDENTITY_SECRET"] = SECRET
        os.environ["BIODIARY_CLOUDFLARE_AUTH_ONLY"] = "1"
        server = Path(__file__).resolve().parents[1]
        spec = importlib.util.spec_from_file_location("announce_test_api", server / "biodiary_api.py")
        cls.api = importlib.util.module_from_spec(spec)
        sys.modules[spec.name] = cls.api
        spec.loader.exec_module(cls.api)
        cls.api.app.config["TESTING"] = True
        cls.client = cls.api.app.test_client()
        # manage.py は biodiary_api を名前で読み込むので、テスト用に読み込んだものを渡す
        sys.modules["biodiary_api"] = cls.api
        spec = importlib.util.spec_from_file_location("announce_test_manage", server / "manage.py")
        cls.manage = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(cls.manage)
        for who in (ALICE, BOB, CAROL, GUEST):
            cls.client.get("/api/v1/notifications", headers=who)

    @classmethod
    def tearDownClass(cls):
        sys.modules.pop("biodiary_api", None)
        gc.collect()
        cls.directory.cleanup()

    def announce(self, title, body, community=None, send=True):
        with contextlib.redirect_stdout(io.StringIO()):
            self.manage.announce(title, body, community, send)

    def fetch(self, who):
        response = self.client.get("/api/v1/notifications", headers=who)
        self.assertEqual(response.status_code, 200, response.get_json())
        return response.get_json()

    def test_1_dry_run_does_not_send(self):
        self.announce("確認だけ", "本文", send=False)
        self.assertEqual(self.fetch(ALICE)["announcements"], [])

    def test_2_everyone_and_community_only(self):
        self.announce("全員へ", "1行目\n2行目")
        self.announce("面接用だけ", "本文", community="interview")
        alice = self.fetch(ALICE)
        self.assertEqual([a["title"] for a in alice["announcements"]], ["全員へ"])
        self.assertEqual(alice["announcements"][0]["body"], "1行目\n2行目")
        self.assertFalse(alice["announcements"][0]["read"])
        self.assertEqual(alice["announcementUnreadCount"], 1)
        self.assertEqual(alice["unreadCount"], 0)  # 古いアプリが数えるいいね・コメントの件数には混ぜない
        carol = self.fetch(CAROL)
        self.assertEqual([a["title"] for a in carol["announcements"]], ["面接用だけ", "全員へ"])
        self.assertEqual(carol["announcementUnreadCount"], 2)

    def test_3_mark_read_by_id_is_per_account(self):
        target = self.fetch(ALICE)["announcements"][0]["id"]
        response = self.client.patch("/api/v1/notifications/read", json={"announcementIds": [target]}, headers=ALICE)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json()["announcementUnreadCount"], 0)
        self.assertTrue(self.fetch(ALICE)["announcements"][0]["read"])
        self.assertEqual(self.fetch(BOB)["announcementUnreadCount"], 1)

    def test_4_cannot_mark_other_community_announcement(self):
        hidden = self.fetch(CAROL)["announcements"][0]["id"]
        self.client.patch("/api/v1/notifications/read", json={"announcementIds": [hidden]}, headers=BOB)
        self.assertEqual(self.fetch(CAROL)["announcementUnreadCount"], 2)

    def test_5_mark_all_read_includes_announcements(self):
        response = self.client.patch("/api/v1/notifications/read", json={"all": True, "throughId": 0}, headers=CAROL)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json()["announcementUnreadCount"], 0)

    def test_6_guest_sees_and_can_mark_read(self):
        guest = self.fetch(GUEST)
        self.assertEqual(guest["announcementUnreadCount"], 1)
        response = self.client.patch("/api/v1/notifications/read",
                                     json={"announcementIds": [guest["announcements"][0]["id"]]}, headers=GUEST)
        self.assertEqual(response.status_code, 200)

    def test_7_invalid_read_requests(self):
        for payload in ({}, {"announcementIds": []}, {"announcementIds": ["1"]}, {"ids": [1], "announcementIds": [0]}):
            response = self.client.patch("/api/v1/notifications/read", json=payload, headers=BOB)
            self.assertEqual(response.status_code, 400, payload)

    def test_8_older_pages_do_not_repeat_announcements(self):
        self.assertNotIn("announcements", self.client.get("/api/v1/notifications?before=1", headers=BOB).get_json())


if __name__ == "__main__":
    unittest.main()
