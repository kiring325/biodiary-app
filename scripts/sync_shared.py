#!/usr/bin/env python3
"""shared/ の共通定義を Web版・Android版・Piサーバーへ書き出す。

使い方:
    python3 scripts/sync_shared.py          # 生成ファイルを更新する
    python3 scripts/sync_shared.py --check  # 生成ファイルが最新か確認するだけ（古ければ終了コード1）

shared/*.json が唯一の正本です。生成されたファイルは直接編集しないでください。
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SHARED = ROOT / "shared"
WEB = ROOT / "Biodiary-Web"
ANDROID_APP = ROOT / "Biodiary-Android" / "app" / "src" / "main"
ANDROID_KT = ANDROID_APP / "java" / "jp" / "morinote" / "app" / "SharedConfig.kt"
SERVER = ROOT / "Biodiary-Android" / "server"

NOTICE = "自動生成ファイル: shared/*.json を編集して python3 scripts/sync_shared.py を実行してください。直接編集しないでください。"
HEX = re.compile(r"^#[0-9A-Fa-f]{6}$")
IDENT = re.compile(r"^[A-Z][A-Z0-9_]*$")


def load(name: str):
    return json.loads((SHARED / name).read_text(encoding="utf-8"))


def fail(message: str):
    raise SystemExit(f"shared/ の定義エラー: {message}")


def check_items(name: str, items: list[dict], extra: tuple[str, ...]):
    seen = set()
    for item in items:
        for key in ("id", "label", "color", *extra):
            if key not in item:
                fail(f"{name}: {item} に {key} がありません")
        if not IDENT.match(item["id"]):
            fail(f"{name}: id {item['id']!r} は英大文字・数字・_ だけにしてください")
        if not HEX.match(item["color"]):
            fail(f"{name}: {item['id']} の color は #RRGGBB 形式にしてください")
        if item["id"] in seen:
            fail(f"{name}: id {item['id']} が重複しています")
        seen.add(item["id"])


def load_all() -> dict:
    categories = load("categories.json")
    check_items("categories.json", categories["items"], ())
    if categories["default"] not in {c["id"] for c in categories["items"]}:
        fail("categories.json: default が items の中にありません")
    seasons = load("seasons.json")
    check_items("seasons.json", seasons["items"], ("range", "months"))
    if sorted(m for s in seasons["items"] for m in s["months"]) != list(range(1, 13)):
        fail("seasons.json: months は 1〜12 月をちょうど1回ずつ含めてください")
    time_bands = load("time-bands.json")
    check_items("time-bands.json", time_bands["items"], ("hours",))
    theme = {k: v for k, v in load("theme.json").items() if not k.startswith("_")}
    for key, value in theme.items():
        if not HEX.match(value):
            fail(f"theme.json: {key} は #RRGGBB 形式にしてください")
    prefectures = load("prefectures.json")["items"]
    release_history = (SHARED / "release-history.json").read_text(encoding="utf-8")
    json.loads(release_history)
    return {
        "categories": categories,
        "seasons": seasons["items"],
        "timeBands": time_bands["items"],
        "theme": theme,
        "prefectures": prefectures,
        "releaseHistory": release_history,
    }


def strip_notes(value):
    if isinstance(value, dict):
        return {k: strip_notes(v) for k, v in value.items() if not k.startswith("_")}
    if isinstance(value, list):
        return [strip_notes(v) for v in value]
    return value


# ---------- Web ----------

def web_config(cfg: dict) -> str:
    data = strip_notes({
        "categories": cfg["categories"],
        "seasons": cfg["seasons"],
        "timeBands": cfg["timeBands"],
        "theme": cfg["theme"],
        "prefectures": cfg["prefectures"],
    })
    body = json.dumps(data, ensure_ascii=False, indent=1)
    return f"""// {NOTICE}
window.BIODIARY_SHARED = Object.freeze({body});
(() => {{
  const t = window.BIODIARY_SHARED.theme, root = document.documentElement.style;
  const vars = {{'--bg': t.background, '--panel': t.panel, '--olive': t.navigation, '--ink': t.surfaceDark, '--gold': t.accent}};
  for (const s of window.BIODIARY_SHARED.seasons) vars['--' + s.id.toLowerCase()] = s.color;
  for (const [k, v] of Object.entries(vars)) root.setProperty(k, v);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t.navigation);
}})();
"""


def web_manifest(cfg: dict) -> str:
    path = WEB / "manifest.webmanifest"
    manifest = json.loads(path.read_text(encoding="utf-8"))
    manifest["background_color"] = cfg["theme"]["background"].lower()
    manifest["theme_color"] = cfg["theme"]["navigation"].lower()
    return json.dumps(manifest, ensure_ascii=False, indent=2) + "\n"


def web_index(cfg: dict) -> str:
    path = WEB / "index.html"
    html = path.read_text(encoding="utf-8")
    return re.sub(r'(<meta name="theme-color" content=")[^"]*(">)',
                  lambda m: m.group(1) + cfg["theme"]["navigation"].lower() + m.group(2), html)


# ---------- Android (Kotlin) ----------

def kt_str(value: str) -> str:
    return json.dumps(value, ensure_ascii=False).replace("$", "\\$")


def kt_color(value: str) -> str:
    return "0xFF" + value[1:].upper()


def kt_list(values, render=lambda v: str(v)) -> str:
    return "listOf(" + ", ".join(render(v) for v in values) + ")"


def android_config(cfg: dict) -> str:
    cats = cfg["categories"]
    cat_rows = ",\n".join(
        f"    {c['id']}({kt_str(c['label'])}, {kt_str(c['color'].upper())}, {str(c.get('selectable', True)).lower()}, "
        f"{kt_list(c.get('aliases', []), kt_str)})"
        for c in cats["items"])
    season_rows = ",\n".join(
        f"    {s['id']}({kt_str(s['label'])}, {kt_str(s['range'])}, {kt_list(s['months'])}, {kt_color(s['color'])})"
        for s in cfg["seasons"])
    band_rows = ",\n".join(
        f"    {b['id']}({kt_str(b['label'])}, {kt_list(b['hours'])}, {kt_color(b['color'])})"
        for b in cfg["timeBands"])
    theme_rows = "\n".join(
        f"    const val {re.sub(r'(?<!^)(?=[A-Z])', '_', k).upper()}: Long = {kt_color(v)}"
        for k, v in cfg["theme"].items())
    pref_rows = ",\n".join(
        f"        PrefectureCapital({kt_str(p['name'])}, {p['lat']}, {p['lng']})" for p in cfg["prefectures"])
    last_band = cfg["timeBands"][-1]["id"]
    return f"""// {NOTICE}
package jp.morinote.app

import java.util.Calendar

enum class LifeCategory(val label: String, val colorHex: String, val selectable: Boolean, val aliases: List<String>) {{
{cat_rows};

    companion object {{
        val DEFAULT: LifeCategory get() = {cats['default']}

        val selectableEntries: List<LifeCategory>
            get() = entries.filter {{ it.selectable }}

        fun fromStorage(value: String): LifeCategory =
            entries.firstOrNull {{ it.name == value || it.label == value || value in it.aliases }} ?: DEFAULT
    }}
}}

enum class Season(val label: String, val range: String, val months: List<Int>, val colorArgb: Long) {{
{season_rows};

    companion object {{
        fun fromDate(timeMillis: Long): Season {{
            val month = Calendar.getInstance().apply {{ timeInMillis = timeMillis }}.get(Calendar.MONTH) + 1
            return entries.first {{ month in it.months }}
        }}
    }}
}}

enum class TimeBand(val label: String, val hours: List<Int>, val colorArgb: Long) {{
{band_rows};

    companion object {{
        fun fromDate(timeMillis: Long): TimeBand {{
            val hour = Calendar.getInstance().apply {{ timeInMillis = timeMillis }}.get(Calendar.HOUR_OF_DAY)
            return entries.firstOrNull {{ hour in it.hours }} ?: {last_band}
        }}
    }}
}}

object ThemeColors {{
{theme_rows}
}}

object SharedPrefectures {{
    val all: List<PrefectureCapital> = listOf(
{pref_rows},
    )
}}
"""


# ---------- Pi server ----------

def server_config(cfg: dict) -> str:
    accepted = []
    for c in cfg["categories"]["items"]:
        accepted += [c["id"], c["label"], *c.get("aliases", [])]
    data = {
        "_説明": NOTICE,
        "acceptedCategories": accepted,
        "prefectureCapitals": {p["name"]: [p["lat"], p["lng"]] for p in cfg["prefectures"]},
    }
    return json.dumps(data, ensure_ascii=False, indent=2) + "\n"


def outputs(cfg: dict) -> dict[Path, str]:
    return {
        WEB / "shared-config.js": web_config(cfg),
        WEB / "manifest.webmanifest": web_manifest(cfg),
        WEB / "index.html": web_index(cfg),
        WEB / "release-history.json": cfg["releaseHistory"],
        ANDROID_KT: android_config(cfg),
        ANDROID_APP / "assets" / "release-history.json": cfg["releaseHistory"],
        SERVER / "shared_config.json": server_config(cfg),
    }


def main() -> int:
    check = "--check" in sys.argv[1:]
    stale = []
    for path, content in outputs(load_all()).items():
        current = path.read_text(encoding="utf-8") if path.exists() else None
        if current == content:
            continue
        stale.append(path.relative_to(ROOT))
        if not check:
            path.write_text(content, encoding="utf-8")
    if check:
        if stale:
            print("古い生成ファイルがあります。python3 scripts/sync_shared.py を実行してください:")
            for path in stale:
                print(f"  {path}")
            return 1
        print("生成ファイルは最新です。")
        return 0
    print("更新しました:" if stale else "変更はありません。")
    for path in stale:
        print(f"  {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
