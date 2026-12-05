"""種との関係（亜種・近縁種）が検証・保存されることを確かめる（サーバーの起動は不要）。"""
import importlib.util
import os
from pathlib import Path
import sys
import tempfile
import unittest


class SpeciesRelationTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.directory = tempfile.TemporaryDirectory(prefix=".species-relation-test-")
        os.environ["BIODIARY_DATA_DIR"] = cls.directory.name
        source = Path(__file__).resolve().parents[1] / "biodiary_api.py"
        spec = importlib.util.spec_from_file_location("species_relation_test_api", source)
        cls.api = importlib.util.module_from_spec(spec)
        sys.modules[spec.name] = cls.api
        spec.loader.exec_module(cls.api)

    @classmethod
    def tearDownClass(cls):
        cls.directory.cleanup()

    def validate(self, **extra):
        payload = dict(name="ホンドタヌキ", dateMillis=1000, latitude=35, longitude=139, category="MAMMAL", **extra)
        return self.api.validate_observation(payload)

    def test_each_relation(self):
        for code in ("SUBSPECIES", "RELATED", "HYBRID", "SIMILAR"):
            self.assertEqual(self.validate(speciesRelation=code)["speciesRelation"], code)

    def test_none_and_old_apps(self):
        self.assertEqual(self.validate(speciesRelation="")["speciesRelation"], "")
        self.assertEqual(self.validate()["speciesRelation"], "")

    def test_rejects_unknown(self):
        self.assertIsNone(self.validate(speciesRelation="亜種"))
        self.assertIsNone(self.validate(speciesRelation=True))


if __name__ == "__main__":
    unittest.main()
