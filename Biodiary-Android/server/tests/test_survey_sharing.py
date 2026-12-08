"""定点調査の地点の共有：作った人がメンバーを招待し、メンバーは自分の共有記録を入れられる。

Flask を入れた環境で、`python3 -m unittest discover -s tests` で実行する。一時フォルダのデータだけを使う。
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


def identity(account_code, login_name, community_id="default", read_only=False):
    claims = {"accountId": account_code, "loginName": login_name, "displayName": login_name, "message": "",
              "registeredAt": 1, "communityMember": True, "communityId": community_id, "expiresAt": int(time.time()) + 60}
    if read_only:
        claims["readOnly"] = True
    payload = base64.urlsafe_b64encode(json.dumps(claims).encode()).rstrip(b"=").decode()
    signature = base64.urlsafe_b64encode(
        hmac.new(SECRET.encode(), payload.encode(), hashlib.sha256).digest()).rstrip(b"=").decode()
    return {"X-Biodiary-Identity": payload + "." + signature}


OWNER = ("BD-DDDDDDDD0001", "owner-share", "default")
MEMBER = ("BD-DDDDDDDD0002", "member-share", "default")
OUTSIDER = ("BD-DDDDDDDD0003", "outsider-share", "default")
OTHER_COMMUNITY = ("BD-EEEEEEEE0001", "other-share", "interview")


class SurveySharingTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.directory = tempfile.TemporaryDirectory(prefix=".survey-share-test-", dir=Path(__file__).resolve().parent)
        os.environ["BIODIARY_DATA_DIR"] = cls.directory.name
        os.environ["BIODIARY_CLOUDFLARE_IDENTITY_SECRET"] = SECRET
        os.environ["BIODIARY_CLOUDFLARE_AUTH_ONLY"] = "1"
        source = Path(__file__).resolve().parents[1] / "biodiary_api.py"
        spec = importlib.util.spec_from_file_location("survey_share_test_api", source)
        cls.api = importlib.util.module_from_spec(spec)
        sys.modules[spec.name] = cls.api
        spec.loader.exec_module(cls.api)
        cls.api.app.config["TESTING"] = True
        cls.client = cls.api.app.test_client()
        stream = io.BytesIO()
        Image.new("RGB", (16, 12), "green").save(stream, "JPEG")
        cls.jpeg = stream.getvalue()
        # アカウントを作っておく（署名付きの本人情報で初めて来たときに作られる）
        for who in (OWNER, MEMBER, OUTSIDER, OTHER_COMMUNITY):
            assert cls.call_as(who, "GET", "/api/v1/survey-spots").status_code == 200
        cls.post(OWNER, "owner-shared", shared=True)
        cls.post(MEMBER, "member-shared", shared=True)
        cls.post(MEMBER, "member-private", shared=False)
        cls.post(OUTSIDER, "outsider-shared", shared=True)

    @classmethod
    def tearDownClass(cls):
        gc.collect()
        cls.directory.cleanup()

    @classmethod
    def call_as(cls, who, method, path, body=None, **kwargs):
        return cls.client.open(path, method=method, json=body, headers=identity(*who, **kwargs))

    def call(self, who, method, path, body=None, **kwargs):
        return self.call_as(who, method, path, body, **kwargs)

    @classmethod
    def post(cls, who, identifier, shared):
        metadata = dict(id=identifier, name="アオサギ", dateMillis=1000, latitude=35, longitude=139,
                        category="BIRD", shared=shared, photoCount=1)
        data = {"metadata": json.dumps(metadata), "photo": (io.BytesIO(cls.jpeg), "a.jpg", "image/jpeg")}
        response = cls.client.post("/api/v1/observations", data=data, headers=identity(*who),
                                   content_type="multipart/form-data")
        assert response.status_code == 201, response.get_json()

    def make_spot(self, spot_id):
        self.assertEqual(self.call(OWNER, "POST", "/api/v1/survey-spots", {"id": spot_id, "name": "裏山"}).status_code, 201)
        response = self.call(OWNER, "PUT", f"/api/v1/survey-spots/{spot_id}/members/{MEMBER[0]}")
        self.assertEqual(response.status_code, 200, response.get_json())
        return response.get_json()["spot"]

    def spot_ids(self, who):
        return [spot["id"] for spot in self.call(who, "GET", "/api/v1/survey-spots").get_json()["spots"]]

    def test_invite_shows_spot_to_member_only(self):
        spot = self.make_spot("share-1")
        self.assertEqual(spot["visibility"], "members")
        self.assertEqual([m["accountId"] for m in spot["members"]], [MEMBER[0]])
        self.assertTrue(spot["isOwner"])
        self.assertIn("share-1", self.spot_ids(MEMBER))
        self.assertNotIn("share-1", self.spot_ids(OUTSIDER))
        seen = next(s for s in self.call(MEMBER, "GET", "/api/v1/survey-spots").get_json()["spots"] if s["id"] == "share-1")
        self.assertFalse(seen["isOwner"])
        self.assertEqual(seen["owner"]["accountId"], OWNER[0])

    def test_member_adds_own_shared_records_only(self):
        self.make_spot("share-2")
        added = self.call(MEMBER, "PUT", "/api/v1/survey-spots/share-2/records/member-shared")
        self.assertEqual(added.status_code, 200, added.get_json())
        self.assertEqual(added.get_json()["spot"]["addedBy"], {"member-shared": MEMBER[0]})
        # 共有していない記録・ほかの人の記録・サーバーにない記録は入れられない
        for record in ("member-private", "outsider-shared", "only-on-device"):
            self.assertEqual(self.call(MEMBER, "PUT", f"/api/v1/survey-spots/share-2/records/{record}").status_code, 400, record)
        # 作った人も、メンバーのいる地点には共有した記録だけ
        self.assertEqual(self.call(OWNER, "PUT", "/api/v1/survey-spots/share-2/records/only-on-device").status_code, 400)
        self.assertEqual(self.call(OWNER, "PUT", "/api/v1/survey-spots/share-2/records/owner-shared").status_code, 200)
        # メンバーは自分の入れた記録だけ外せる。作った人はどれでも外せる
        self.assertEqual(self.call(MEMBER, "DELETE", "/api/v1/survey-spots/share-2/records/owner-shared").status_code, 403)
        self.assertEqual(self.call(MEMBER, "DELETE", "/api/v1/survey-spots/share-2/records/member-shared").status_code, 200)
        self.assertEqual(self.call(MEMBER, "PUT", "/api/v1/survey-spots/share-2/records/member-shared").status_code, 200)
        removed = self.call(OWNER, "DELETE", "/api/v1/survey-spots/share-2/records/member-shared")
        self.assertEqual(removed.get_json()["spot"]["observationIds"], ["owner-shared"])

    def test_member_cannot_edit_delete_or_invite(self):
        self.make_spot("share-3")
        self.assertEqual(self.call(MEMBER, "PATCH", "/api/v1/survey-spots/share-3", {"name": "x"}).status_code, 403)
        self.assertEqual(self.call(MEMBER, "DELETE", "/api/v1/survey-spots/share-3").status_code, 403)
        self.assertEqual(self.call(MEMBER, "PUT", f"/api/v1/survey-spots/share-3/members/{OUTSIDER[0]}").status_code, 403)
        self.assertEqual(self.call(OUTSIDER, "PUT", "/api/v1/survey-spots/share-3/records/outsider-shared").status_code, 404)

    def test_cannot_invite_other_community_or_self(self):
        self.make_spot("share-4")
        self.assertEqual(self.call(OWNER, "PUT", f"/api/v1/survey-spots/share-4/members/{OTHER_COMMUNITY[0]}").status_code, 404)
        self.assertEqual(self.call(OWNER, "PUT", f"/api/v1/survey-spots/share-4/members/{OWNER[0]}").status_code, 400)
        self.assertEqual(self.call(OWNER, "PUT", "/api/v1/survey-spots/share-4/members/BD-FFFFFFFF0009").status_code, 404)

    def test_member_leaves_and_owner_removes(self):
        self.make_spot("share-5")
        self.assertEqual(self.call(MEMBER, "PUT", "/api/v1/survey-spots/share-5/records/member-shared").status_code, 200)
        self.assertEqual(self.call(MEMBER, "DELETE", f"/api/v1/survey-spots/share-5/members/{OWNER[0]}").status_code, 403)
        self.assertEqual(self.call(MEMBER, "DELETE", f"/api/v1/survey-spots/share-5/members/{MEMBER[0]}").get_json(), {"left": True})
        self.assertNotIn("share-5", self.spot_ids(MEMBER))
        spot = next(s for s in self.call(OWNER, "GET", "/api/v1/survey-spots").get_json()["spots"] if s["id"] == "share-5")
        self.assertEqual((spot["members"], spot["visibility"]), ([], "private"))
        # 抜けた人の入れた記録は地点から外れる（記録そのものは残る）
        self.assertEqual(spot["observationIds"], [])
        self.assertEqual(self.call(MEMBER, "GET", "/api/v1/observations/member-shared").status_code, 200)
        self.make_spot("share-6")
        self.assertEqual(self.call(OWNER, "PUT", "/api/v1/survey-spots/share-6/records/owner-shared").status_code, 200)
        self.assertEqual(self.call(MEMBER, "PUT", "/api/v1/survey-spots/share-6/records/member-shared").status_code, 200)
        removed = self.call(OWNER, "DELETE", f"/api/v1/survey-spots/share-6/members/{MEMBER[0]}")
        self.assertEqual(removed.get_json()["spot"]["members"], [])
        # 外された人の記録だけが外れ、作った人の記録は残る
        self.assertEqual(removed.get_json()["spot"]["observationIds"], ["owner-shared"])
        self.assertNotIn("share-6", self.spot_ids(MEMBER))
        # 作った人は抜けられない
        self.assertEqual(self.call(OWNER, "DELETE", f"/api/v1/survey-spots/share-6/members/{OWNER[0]}").status_code, 400)

    def test_deleting_spot_removes_it_for_members(self):
        self.make_spot("share-7")
        self.assertEqual(self.call(OWNER, "DELETE", "/api/v1/survey-spots/share-7").status_code, 200)
        self.assertNotIn("share-7", self.spot_ids(MEMBER))
        count = self.api.connect_db().execute("SELECT COUNT(*) FROM survey_spot_members WHERE spot_id = 'share-7'").fetchone()[0]
        self.assertEqual(count, 0)

    def invites(self, who):
        return self.call(who, "GET", "/api/v1/notifications").get_json()

    def test_invite_notification(self):
        self.make_spot("share-9")
        body = self.invites(MEMBER)
        invite = next(item for item in body["surveyInvites"] if item["spotId"] == "share-9")
        self.assertEqual((invite["kind"], invite["spotName"], invite["read"]), ("survey_invite", "裏山", False))
        self.assertEqual(invite["actor"]["accountId"], OWNER[0])
        self.assertGreaterEqual(body["surveyInviteUnreadCount"], 1)
        # 作った人や、ほかの人には出ない
        self.assertFalse(any(item["spotId"] == "share-9" for item in self.invites(OWNER)["surveyInvites"]))
        self.assertFalse(any(item["spotId"] == "share-9" for item in self.invites(OUTSIDER)["surveyInvites"]))
        # 既読にできる（ほかの人の通知のIDを指定しても変わらない）
        before = body["surveyInviteUnreadCount"]
        self.call(OUTSIDER, "PATCH", "/api/v1/notifications/read", {"surveyInviteIds": [invite["id"]]})
        self.assertEqual(self.invites(MEMBER)["surveyInviteUnreadCount"], before)
        read = self.call(MEMBER, "PATCH", "/api/v1/notifications/read", {"surveyInviteIds": [invite["id"]]})
        self.assertEqual(read.get_json()["surveyInviteUnreadCount"], before - 1)
        # 同じ人をもう一度招待しても、通知は増えない
        self.call(OWNER, "PUT", f"/api/v1/survey-spots/share-9/members/{MEMBER[0]}")
        self.assertEqual(self.invites(MEMBER)["surveyInviteUnreadCount"], before - 1)
        # 外されたら通知も消え、もう一度招待されたら未読の通知が出る
        self.call(OWNER, "DELETE", f"/api/v1/survey-spots/share-9/members/{MEMBER[0]}")
        self.assertFalse(any(item["spotId"] == "share-9" for item in self.invites(MEMBER)["surveyInvites"]))
        self.call(OWNER, "PUT", f"/api/v1/survey-spots/share-9/members/{MEMBER[0]}")
        again = next(item for item in self.invites(MEMBER)["surveyInvites"] if item["spotId"] == "share-9")
        self.assertFalse(again["read"])
        # すべて既読にすると、招待の通知も既読になる
        self.call(MEMBER, "PATCH", "/api/v1/notifications/read", {"all": True, "throughId": 0})
        self.assertEqual(self.invites(MEMBER)["surveyInviteUnreadCount"], 0)
        # 地点を消したら通知も消える
        self.call(OWNER, "DELETE", "/api/v1/survey-spots/share-9")
        self.assertFalse(any(item["spotId"] == "share-9" for item in self.invites(MEMBER)["surveyInvites"]))

    def test_read_only_member_cannot_add(self):
        self.make_spot("share-8")
        self.assertEqual(self.call(MEMBER, "PUT", "/api/v1/survey-spots/share-8/records/member-shared", read_only=True).status_code, 403)


if __name__ == "__main__":
    unittest.main()
