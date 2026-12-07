"""定点調査の地点：作る・直す・記録を入れる・外す・消す。持ち主しか見られないことも確かめる。

Flask を入れた環境で、`python3 -m unittest discover -s tests` で実行する。一時フォルダのデータだけを使う。
"""
import base64
import gc
import hashlib
import hmac
import importlib.util
import json
import os
from pathlib import Path
import sys
import tempfile
import time
import unittest

SECRET = "test-secret"


def identity(account_code, login_name, read_only=False):
    claims = {"accountId": account_code, "loginName": login_name, "displayName": login_name, "message": "",
              "registeredAt": 1, "communityMember": True, "expiresAt": int(time.time()) + 60}
    if read_only:
        claims["readOnly"] = True
    payload = base64.urlsafe_b64encode(json.dumps(claims).encode()).rstrip(b"=").decode()
    signature = base64.urlsafe_b64encode(
        hmac.new(SECRET.encode(), payload.encode(), hashlib.sha256).digest()).rstrip(b"=").decode()
    return {"X-Biodiary-Identity": payload + "." + signature}


ALICE = ("BD-CCCCCCCC0001", "alice-survey")
BOB = ("BD-CCCCCCCC0002", "bob-survey")


class SurveySpotsTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.directory = tempfile.TemporaryDirectory(prefix=".survey-test-", dir=Path(__file__).resolve().parent)
        os.environ["BIODIARY_DATA_DIR"] = cls.directory.name
        os.environ["BIODIARY_CLOUDFLARE_IDENTITY_SECRET"] = SECRET
        os.environ["BIODIARY_CLOUDFLARE_AUTH_ONLY"] = "1"
        source = Path(__file__).resolve().parents[1] / "biodiary_api.py"
        spec = importlib.util.spec_from_file_location("survey_test_api", source)
        cls.api = importlib.util.module_from_spec(spec)
        sys.modules[spec.name] = cls.api
        spec.loader.exec_module(cls.api)
        cls.api.app.config["TESTING"] = True
        cls.client = cls.api.app.test_client()

    @classmethod
    def tearDownClass(cls):
        gc.collect()
        cls.directory.cleanup()

    def call(self, method, path, who=ALICE, body=None, **kwargs):
        return self.client.open(path, method=method, json=body, headers=identity(*who, **kwargs))

    def test_create_add_records_and_delete(self):
        created = self.call("POST", "/api/v1/survey-spots", body={"id": "spot-1", "name": " 裏山の池 ", "latitude": 35.6, "longitude": 139.3})
        self.assertEqual(created.status_code, 201, created.get_json())
        self.assertEqual(created.get_json()["spot"]["name"], "裏山の池")
        self.assertEqual(created.get_json()["spot"]["visibility"], "private")
        for record in ("rec-b", "rec-a", "rec-b"):
            response = self.call("PUT", f"/api/v1/survey-spots/spot-1/records/{record}")
            self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json()["spot"]["observationIds"], ["rec-b", "rec-a"])
        removed = self.call("DELETE", "/api/v1/survey-spots/spot-1/records/rec-b")
        self.assertEqual(removed.get_json()["spot"]["observationIds"], ["rec-a"])
        renamed = self.call("PATCH", "/api/v1/survey-spots/spot-1", body={"name": "池", "memo": "毎月1日"})
        self.assertEqual((renamed.get_json()["spot"]["name"], renamed.get_json()["spot"]["memo"]), ("池", "毎月1日"))
        self.assertEqual(renamed.get_json()["spot"]["latitude"], 35.6)
        listed = self.call("GET", "/api/v1/survey-spots").get_json()["spots"]
        self.assertEqual([spot["id"] for spot in listed], ["spot-1"])
        self.assertEqual(self.call("DELETE", "/api/v1/survey-spots/spot-1").status_code, 200)
        self.assertEqual(self.call("GET", "/api/v1/survey-spots").get_json()["spots"], [])
        count = self.api.connect_db().execute("SELECT COUNT(*) FROM survey_spot_records WHERE spot_id = 'spot-1'").fetchone()[0]
        self.assertEqual(count, 0)

    def test_others_cannot_see_or_change(self):
        self.assertEqual(self.call("POST", "/api/v1/survey-spots", body={"id": "alice-only", "name": "庭"}).status_code, 201)
        self.assertEqual(self.call("GET", "/api/v1/survey-spots", who=BOB).get_json()["spots"], [])
        self.assertEqual(self.call("PATCH", "/api/v1/survey-spots/alice-only", who=BOB, body={"name": "x"}).status_code, 404)
        self.assertEqual(self.call("PUT", "/api/v1/survey-spots/alice-only/records/r1", who=BOB).status_code, 404)
        self.assertEqual(self.call("DELETE", "/api/v1/survey-spots/alice-only", who=BOB).status_code, 404)
        self.assertEqual(self.call("POST", "/api/v1/survey-spots", who=BOB, body={"id": "alice-only", "name": "同じID"}).status_code, 409)

    def test_rejects_bad_values(self):
        for body in ({"name": ""}, {"name": "あ" * 41}, {"name": "池", "memo": 3}, {"name": "池", "latitude": 91, "longitude": 0},
                     {"name": "池", "latitude": True, "longitude": 0}, {"name": "池", "latitude": 35}, {"name": "池", "id": "a/b"}):
            self.assertEqual(self.call("POST", "/api/v1/survey-spots", body=body).status_code, 400, body)

    def test_read_only_account_cannot_write(self):
        self.assertEqual(self.call("POST", "/api/v1/survey-spots", read_only=True, body={"name": "見学"}).status_code, 403)
        self.assertEqual(self.call("GET", "/api/v1/survey-spots", read_only=True).status_code, 200)


if __name__ == "__main__":
    unittest.main()
