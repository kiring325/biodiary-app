"""亜種のチェックが保存・検証されることを確かめる（サーバーの起動は不要）。"""
import importlib.util
import os
from pathlib import Path
import sys
import tempfile
import unittest


class SubspeciesTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.directory = tempfile.TemporaryDirectory(prefix=".subspecies-test-")
        os.environ["BIODIARY_DATA_DIR"] = cls.directory.name
        source = Path(__file__).resolve().parents[1] / "biodiary_api.py"
        spec = importlib.util.spec_from_file_location("subspecies_test_api", source)
        cls.api = importlib.util.module_from_spec(spec)
        sys.modules[spec.name] = cls.api
        spec.loader.exec_module(cls.api)

    @classmethod
    def tearDownClass(cls):
        cls.directory.cleanup()

    def validate(self, **extra):
        payload = dict(name="ホンドタヌキ", dateMillis=1000, latitude=35, longitude=139, category="MAMMAL", **extra)
        return self.api.validate_observation(payload)

    def test_checked(self):
        self.assertIs(self.validate(isSubspecies=True)["isSubspecies"], True)

    def test_old_apps_without_the_field(self):
        self.assertIs(self.validate()["isSubspecies"], False)

    def test_rejects_non_boolean(self):
        self.assertIsNone(self.validate(isSubspecies="yes"))


if __name__ == "__main__":
    unittest.main()
