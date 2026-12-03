"""見学専用アカウント（readOnly）が閲覧だけでき、書き込みは断られることを確かめる。

Flask と Pillow を入れた環境で、`python3 -m unittest discover -s tests` で実行する。一時フォルダのデータだけを使う。
"""
import base64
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

from PIL import Image

SECRET = "test-secret"


def identity(account_code, login_name, read_only=None):
    claims = {"accountId": account_code, "loginName": login_name, "displayName": login_name, "message": "",
              "registeredAt": 1, "communityMember": True, "communityId": "default",
              "expiresAt": int(time.time()) + 60}
    if read_only is not None:
        claims["readOnly"] = read_only
    payload = base64.urlsafe_b64encode(json.dumps(claims).encode()).rstrip(b"=").decode()
    signature = base64.urlsafe_b64encode(
        hmac.new(SECRET.encode(), payload.encode(), hashlib.sha256).digest()).rstrip(b"=").decode()
    return {"X-Biodiary-Identity": payload + "." + signature}


MEMBER = identity("BD-AAAAAAAA0001", "member")
GUEST = identity("BD-CCCCCCCC0001", "guest", read_only=True)


class ReadOnlyAccountTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.directory = tempfile.TemporaryDirectory(prefix=".readonly-test-", dir=Path(__file__).resolve().parent)
        os.environ["BIODIARY_DATA_DIR"] = cls.directory.name
        os.environ["BIODIARY_CLOUDFLARE_IDENTITY_SECRET"] = SECRET
        os.environ["BIODIARY_CLOUDFLARE_AUTH_ONLY"] = "1"
        source = Path(__file__).resolve().parents[1] / "biodiary_api.py"
        spec = importlib.util.spec_from_file_location("readonly_test_api", source)
        cls.api = importlib.util.module_from_spec(spec)
        sys.modules[spec.name] = cls.api
        spec.loader.exec_module(cls.api)
        cls.api.app.config["TESTING"] = True
        cls.client = cls.api.app.test_client()
        stream = io.BytesIO()
        Image.new("RGB", (16, 12), "green").save(stream, "JPEG")
        cls.jpeg = stream.getvalue()
        response = cls.post_as(MEMBER, "member-post")
        assert response.status_code == 201, response.get_json()

    @classmethod
    def tearDownClass(cls):
        gc.collect()
        cls.directory.cleanup()

    @classmethod
    def post_as(cls, headers, identifier):
        metadata = dict(id=identifier, name="カワセミ", dateMillis=1000, latitude=35, longitude=139,
                        category="BIRD", shared=True, photoCount=1)
        data = {"metadata": json.dumps(metadata), "photo": (io.BytesIO(cls.jpeg), "a.jpg", "image/jpeg")}
        return cls.client.post("/api/v1/observations", data=data, headers=headers, content_type="multipart/form-data")

    def test_guest_can_view(self):
        response = self.client.get("/api/v1/observations?since=0", headers=GUEST)
        self.assertEqual(set(response.get_json()["visibleIds"]), {"member-post"})
        for path in ("/api/v1/observations/member-post", "/api/v1/observations/member-post/photo",
                     "/api/v1/observations/member-post/comments", "/api/v1/community/members",
                     "/api/v1/observations/reactions/summary", "/api/v1/notifications"):
            self.assertEqual(self.client.get(path, headers=GUEST).status_code, 200, path)

    def test_guest_cannot_write(self):
        self.assertEqual(self.post_as(GUEST, "guest-post").status_code, 403)
        attempts = [
            ("put", "/api/v1/observations/member-post/likes", None),
            ("post", "/api/v1/observations/member-post/comments", {"body": "こんにちは"}),
            ("put", "/api/v1/tag-groups", {"groups": []}),
            ("patch", "/api/v1/account/me", {"displayName": "x", "message": ""}),
            ("delete", "/api/v1/observations/member-post", None),
        ]
        for method, path, body in attempts:
            response = getattr(self.client, method)(path, json=body, headers=GUEST)
            self.assertEqual(response.status_code, 403, (method, path))
        self.assertEqual(self.client.get("/api/v1/observations/member-post/comments", headers=MEMBER)
                         .get_json()["comments"], [])

    def test_guest_can_mark_notifications_read(self):
        response = self.client.patch("/api/v1/notifications/read", json={"all": True, "throughId": 0}, headers=GUEST)
        self.assertEqual(response.status_code, 200)

    def test_member_still_can_write(self):
        self.assertEqual(self.post_as(MEMBER, "member-post-2").status_code, 201)
        old_worker = identity("BD-AAAAAAAA0002", "member2")  # readOnly なし＝通常のアカウント
        self.assertEqual(self.client.put("/api/v1/observations/member-post/likes", headers=old_worker).status_code, 200)

    def test_bad_read_only_value_is_rejected(self):
        bad = identity("BD-CCCCCCCC0002", "guest2", read_only="yes")
        self.assertEqual(self.client.get("/api/v1/observations", headers=bad).status_code, 401)


if __name__ == "__main__":
    unittest.main()
