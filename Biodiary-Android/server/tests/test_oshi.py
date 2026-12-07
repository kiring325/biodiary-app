"""推し写真：持ち主だけが付け外しでき、記録・いいね・まとめの応答に出ることを確かめる。

Flask と Pillow を入れた環境で、`python3 -m unittest discover -s tests` で実行する。一時フォルダのデータだけを使う。
"""
import gc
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


class OshiTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.directory = tempfile.TemporaryDirectory(prefix=".oshi-test-", dir=Path(__file__).resolve().parent)
        os.environ["BIODIARY_DATA_DIR"] = cls.directory.name
        os.environ["BIODIARY_CLOUDFLARE_AUTH_ONLY"] = "0"
        source = Path(__file__).resolve().parents[1] / "biodiary_api.py"
        spec = importlib.util.spec_from_file_location("oshi_test_api", source)
        cls.api = importlib.util.module_from_spec(spec)
        sys.modules[spec.name] = cls.api
        spec.loader.exec_module(cls.api)
        cls.api.app.config["TESTING"] = True
        cls.client = cls.api.app.test_client()
        with cls.api.connect_db() as connection:
            for account in ("owner", "other"):
                connection.execute("INSERT INTO accounts(id,account_code,login_name,password_hash,display_name,registered_at) VALUES(?,?,?,?,?,?)",
                                   (account, account, account, "unused", account, 1))
                connection.execute("INSERT INTO sessions VALUES(?,?,?,?)",
                                   (cls.api.hash_secret(account), account, 1, int(time.time()) + 3600))
        stream = io.BytesIO()
        Image.new("RGB", (16, 12), "green").save(stream, "JPEG")
        cls.jpeg = stream.getvalue()

    @classmethod
    def tearDownClass(cls):
        gc.collect()
        cls.directory.cleanup()

    def headers(self, who):
        return {"Authorization": "Bearer " + who}

    def upload(self, identifier, method="POST", **extra):
        metadata = dict(id=identifier, name="アオサギ", dateMillis=1000, latitude=35, longitude=139,
                        category="BIRD", shared=True, photoCount=1, **extra)
        data = {"metadata": json.dumps(metadata), "photo": (io.BytesIO(self.jpeg), "photo.jpg")}
        path = "/api/v1/observations" + ("/" + identifier if method == "PUT" else "")
        return self.client.open(path, method=method, data=data, headers=self.headers("owner"))

    def test_owner_toggles_oshi_and_others_see_it(self):
        record = self.upload("toggle").json["observation"]
        self.assertFalse(record["oshi"])
        response = self.client.put("/api/v1/observations/toggle/oshi", headers=self.headers("owner"))
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json["reaction"]["oshi"])
        self.assertEqual(response.json["reaction"]["likeCount"], 0)
        seen = self.client.get("/api/v1/observations/toggle", headers=self.headers("other")).json["observation"]
        self.assertTrue(seen["oshi"])
        summary = self.client.get("/api/v1/observations/reactions/summary", headers=self.headers("other")).json["reactions"]
        self.assertTrue(next(item for item in summary if item["id"] == "toggle")["oshi"])
        self.assertFalse(self.client.delete("/api/v1/observations/toggle/oshi", headers=self.headers("owner")).json["reaction"]["oshi"])

    def test_only_owner_can_set_oshi(self):
        self.upload("guarded")
        self.assertEqual(self.client.put("/api/v1/observations/guarded/oshi", headers=self.headers("other")).status_code, 403)
        self.assertEqual(self.client.put("/api/v1/observations/missing/oshi", headers=self.headers("owner")).status_code, 404)
        self.assertFalse(self.client.get("/api/v1/observations/guarded", headers=self.headers("owner")).json["observation"]["oshi"])

    def test_upload_carries_oshi_and_old_clients_keep_it(self):
        self.assertTrue(self.upload("carried", oshi=True).json["observation"]["oshi"])
        # 推しを送ってこない（古いアプリの）編集では、推しをそのまま残す
        self.assertTrue(self.upload("carried", "PUT").json["observation"]["oshi"])
        self.assertFalse(self.upload("carried", "PUT", oshi=False).json["observation"]["oshi"])
        self.assertEqual(self.upload("bad", oshi="yes").status_code, 400)


if __name__ == "__main__":
    unittest.main()
