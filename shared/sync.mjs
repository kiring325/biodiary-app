// shared/definitions.mjs の内容を、Android・ブラウザ版・Raspberry Pi・CHANGELOG.md に反映する。
//
//   node shared/sync.mjs          … 反映する
//   node shared/sync.mjs --check  … 反映し忘れがないか確かめる（ずれているファイルがあれば一覧を出して終了コード 1）
//
// 反映先は 2 種類ある。
//   ・ファイル全体を作るもの（Web の shared-definitions.js、更新履歴の JSON、CHANGELOG.md）
//   ・ファイルの一部だけを書き換えるもの。「<<< 自動生成: 名前」と「>>> 自動生成ここまで: 名前」の行の間を置き換える
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const defs = (await import(pathToFileURL(join(root, 'shared', 'definitions.mjs')).href)).default;
const checkOnly = process.argv.includes('--check');

// ---------- 内容の確認 ----------
function validate() {
  const errors = [];
  const hex = /^#[0-9A-Fa-f]{6}$/;
  const codeRule = /^[A-Z][A-Z0-9_]*$/;
  if (!/^\d+\.\d+\.\d+$/.test(defs.version)) errors.push('version は 0.1.3 のような形にしてください');
  if (!Number.isInteger(defs.versionCode) || defs.versionCode < 1) errors.push('versionCode は 1 以上の整数にしてください');
  const seen = new Set();
  for (const c of defs.categories) {
    if (!codeRule.test(c.code)) errors.push(`ジャンル ${c.code}: code は英大文字・数字・_ で書いてください`);
    if (!c.label) errors.push(`ジャンル ${c.code}: label がありません`);
    if (!hex.test(c.color)) errors.push(`ジャンル ${c.code}: color は #RRGGBB で書いてください`);
    for (const name of [c.code, c.label, ...(c.aliases || [])]) {
      if (seen.has(name)) errors.push(`ジャンルの名前「${name}」が重複しています`);
      seen.add(name);
    }
  }
  const relationNames = new Set();
  for (const r of defs.speciesRelations) {
    if (!codeRule.test(r.code) || !r.label) errors.push(`種との関係 ${r.code}: code・label を確認してください`);
    for (const name of [r.code, r.label]) {
      if (relationNames.has(name)) errors.push(`種との関係の名前「${name}」が重複しています`);
      relationNames.add(name);
    }
  }
  if (!defs.categories.some(c => c.code === defs.fallbackCategory)) errors.push('fallbackCategory がジャンルの code にありません');
  const months = defs.seasons.flatMap(s => s.months).sort((a, b) => a - b);
  if (months.join() !== '1,2,3,4,5,6,7,8,9,10,11,12') errors.push('季節の months は 1〜12 月を一度ずつ含めてください');
  for (const s of [...defs.seasons, ...defs.timeBands]) {
    if (!codeRule.test(s.code) || !s.label || !hex.test(s.color)) errors.push(`${s.code}: code・label・color を確認してください`);
  }
  defs.timeBands.slice(0, -1).forEach(t => {
    if (!(Number.isInteger(t.from) && Number.isInteger(t.to) && 0 <= t.from && t.from <= t.to && t.to <= 23))
      errors.push(`時間帯 ${t.code}: from・to は 0〜23 の整数で書いてください`);
  });
  if (defs.prefectureCapitals.length !== 47) errors.push('都道府県は 47 件にしてください');
  for (const r of defs.releases) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date)) errors.push(`更新履歴 ${r.version || r.title}: date は 2026-12-05 の形にしてください`);
    if (!r.version && !r.title) errors.push(`更新履歴 ${r.date}: version か title が必要です`);
    if (!Array.isArray(r.changes) || !r.changes.length) errors.push(`更新履歴 ${r.version || r.title}: changes が空です`);
  }
  const appReleases = defs.releases.filter(r => r.version);
  if (appReleases[0]?.version !== defs.version) errors.push('更新履歴のいちばん新しい version と、version が一致していません');
  if (errors.length) {
    console.error('shared/definitions.mjs に問題があります:\n' + errors.map(e => '  ・' + e).join('\n'));
    process.exit(1);
  }
}

// ---------- 生成する中身 ----------
const q = value => JSON.stringify(value);
const kotlinColor = hex => `Color(0xFF${hex.slice(1).toUpperCase()})`;
const camel = code => code.toLowerCase().replace(/(^|_)([a-z])/g, (_, __, c) => c.toUpperCase());
const appReleases = () => defs.releases.filter(r => r.version).map(({ version, date, changes }) => ({ version, date, changes }));
const shortDate = date => date.slice(5).split('-').map(Number).join('/');

function kotlinWhenRanges(items, valueOf) {
  return items.map((item, index) => {
    if (index === items.length - 1) return `else -> ${item.code}`;
    const values = valueOf(item);
    const contiguous = values.every((v, i) => i === 0 || v === values[i - 1] + 1);
    return `${contiguous ? `in ${values[0]}..${values[values.length - 1]}` : values.join(', ')} -> ${item.code}`;
  });
}

const kotlin = {
  seasonEnum() {
    const entries = defs.seasons.map(s =>
      `${s.code}(${q(s.label)}, ${q(`${s.months[0]}–${s.months[s.months.length - 1]}月`)})`).join(', ');
    return [
      'enum class Season(val label: String, val range: String) {',
      `    ${entries};`,
      '',
      '    companion object {',
      '        fun fromDate(timeMillis: Long): Season {',
      '            val month = Calendar.getInstance().apply { timeInMillis = timeMillis }.get(Calendar.MONTH) + 1',
      '            return when (month) {',
      ...kotlinWhenRanges(defs.seasons, s => s.months).map(line => '                ' + line),
      '            }',
      '        }',
      '    }',
      '}',
    ];
  },
  categoryEnum() {
    const selectable = defs.categories.filter(c => c.selectable !== false);
    const hidden = defs.categories.filter(c => c.selectable === false);
    const lines = [];
    for (let i = 0; i < selectable.length; i += 5)
      lines.push(selectable.slice(i, i + 5).map(c => `${c.code}(${q(c.label)})`).join(', '));
    hidden.forEach(c => lines.push(`${c.code}(${q(c.label)})`));
    const body = lines.map((line, i) => `    ${line}${i === lines.length - 1 ? ';' : ','}`);
    const filter = hidden.length === 0 ? 'entries'
      : hidden.length === 1 ? `entries.filterNot { it == ${hidden[0].code} }`
        : `entries.filterNot { it in setOf(${hidden.map(c => c.code).join(', ')}) }`;
    const aliases = defs.categories.flatMap(c => (c.aliases || []).map(a => `            ${q(a)} -> ${c.code}`));
    return [
      'enum class LifeCategory(val label: String) {',
      ...body,
      '',
      '    companion object {',
      '        val selectableEntries: List<LifeCategory>',
      `            get() = ${filter}`,
      '',
      '        fun fromStorage(value: String): LifeCategory = when (value) {',
      ...aliases,
      `            else -> entries.firstOrNull { it.name == value || it.label == value } ?: ${defs.fallbackCategory}`,
      '        }',
      '    }',
      '}',
    ];
  },
  speciesRelationEnum() {
    return [
      'enum class SpeciesRelation(val label: String) {',
      `    ${defs.speciesRelations.map(r => `${r.code}(${q(r.label)})`).join(', ')};`,
      '',
      '    companion object {',
      '        // 空や知らない値は「なし」（null）',
      '        fun fromStorage(value: String): SpeciesRelation? = entries.firstOrNull { it.name == value }',
      '    }',
      '}',
    ];
  },
  timeBandEnum() {
    return [
      'enum class TimeBand(val label: String) {',
      `    ${defs.timeBands.map(t => `${t.code}(${q(t.label)})`).join(', ')};`,
      '',
      '    companion object {',
      '        fun fromDate(timeMillis: Long): TimeBand {',
      '            val hour = Calendar.getInstance().apply { timeInMillis = timeMillis }.get(Calendar.HOUR_OF_DAY)',
      '            return when (hour) {',
      ...kotlinWhenRanges(defs.timeBands, t => Array.from({ length: t.to - t.from + 1 }, (_, i) => t.from + i)).map(line => '                ' + line),
      '            }',
      '        }',
      '    }',
      '}',
    ];
  },
  colors() {
    return [
      'internal val LifeCategory.colorHex: String',
      '    get() = when (this) {',
      ...defs.categories.map(c => `        LifeCategory.${c.code} -> ${q(c.color.toUpperCase())}`),
      '    }',
      '',
      'internal val LifeCategory.color: Color',
      '    get() = tagColor(colorHex)',
      '',
      'private val Season.color: Color',
      '    get() = when (this) {',
      ...defs.seasons.map(s => `        Season.${s.code} -> ${kotlinColor(s.color)}`),
      '    }',
      '',
      'private val TimeBand.color: Color',
      '    get() = when (this) {',
      ...defs.timeBands.map(t => `        TimeBand.${t.code} -> ${kotlinColor(t.color)}`),
      '    }',
    ];
  },
  prefectures() {
    const items = defs.prefectureCapitals.map(([p, lat, lng]) => `PrefectureCapital(${q(p)}, ${lat.toFixed(4)}, ${lng.toFixed(4)})`);
    const lines = [];
    for (let i = 0; i < items.length; i += 2) lines.push('        ' + items.slice(i, i + 2).join(', ') + ',');
    return ['    val all = listOf(', ...lines, '    )'];
  },
  version() {
    return [`        versionCode = ${defs.versionCode}`, `        versionName = ${q(defs.version)}`];
  },
};

const python = {
  prefectures() {
    const items = defs.prefectureCapitals.map(([p, lat, lng]) => `(${q(p)}, (${lat.toFixed(4)}, ${lng.toFixed(4)}))`);
    const lines = [];
    for (let i = 0; i < items.length; i += 3) lines.push('    ' + items.slice(i, i + 3).join(', ') + ',');
    return ['PREFECTURE_CAPITALS = dict([', ...lines, '])'];
  },
  categories() {
    const names = defs.categories.flatMap(c => [c.code, c.label, ...(c.aliases || [])]);
    const lines = [];
    for (let i = 0; i < names.length; i += 6) lines.push('    ' + names.slice(i, i + 6).map(q).join(', ') + ',');
    return ['# サーバーが受け付けるジャンル（内部名・表示名・昔の名前）', 'OBSERVATION_CATEGORIES = frozenset({', ...lines, '})'];
  },
  speciesRelations() {
    return ['# 種との関係（空文字は「なし」）', `SPECIES_RELATIONS = frozenset({${defs.speciesRelations.map(r => q(r.code)).join(', ')}})`];
  },
};

function webDefinitions() {
  const data = {
    version: defs.version,
    categories: defs.categories.map(({ code, label, color, aliases = [], selectable = true }) => ({ code, label, color, aliases, selectable })),
    fallbackCategory: defs.fallbackCategory,
    speciesRelations: defs.speciesRelations.map(({ code, label }) => ({ code, label })),
    // ブラウザ版の Date#getMonth() に合わせて 0〜11 月に直す
    seasons: defs.seasons.map(({ code, label, color, months }) => ({ code, name: label, color, months: months.map(m => m - 1) })),
    timeBands: defs.timeBands.map(({ code, label, color, from = null, to = null }) => ({ code, label, color, from, to })),
    prefectureCapitals: defs.prefectureCapitals,
  };
  return '// 自動生成ファイル。直接編集しないこと（shared/definitions.mjs を直して node shared/sync.mjs を実行する）\n' +
    `window.BIODIARY_SHARED = ${JSON.stringify(data, null, 2)};\n`;
}

function changelog() {
  const sections = defs.releases.map(r => {
    const head = r.version ? `ver${r.version}（${shortDate(r.date)}）` : `${r.title}（${shortDate(r.date)}）`;
    return `## ${head}\n\n${r.changes.map(c => `- ${c}`).join('\n')}`;
  });
  return `# Biodiary 更新履歴\n\n<!-- 自動生成ファイル。shared/definitions.mjs の releases を直して node shared/sync.mjs を実行する -->\n\n${sections.join('\n\n')}\n`;
}

// ---------- 反映先 ----------
const A = 'Biodiary-Android/app/src/main/java/jp/morinote/app';
const targets = [
  { file: `${A}/Observation.kt`, regions: { 'season': kotlin.seasonEnum, 'category': kotlin.categoryEnum, 'time-band': kotlin.timeBandEnum, 'species-relation': kotlin.speciesRelationEnum } },
  { file: `${A}/MainActivity.kt`, regions: { 'colors': kotlin.colors } },
  { file: `${A}/PrefectureCapitals.kt`, regions: { 'prefectures': kotlin.prefectures } },
  { file: 'Biodiary-Android/app/build.gradle.kts', regions: { 'version': kotlin.version } },
  { file: 'Biodiary-Android/app/src/main/assets/release-history.json', whole: () => JSON.stringify(appReleases(), null, 2) + '\n' },
  { file: 'Biodiary-Android/server/biodiary_api.py', regions: { 'prefectures': python.prefectures, 'categories': python.categories, 'species-relation': python.speciesRelations } },
  { file: 'Biodiary-Web/shared-definitions.js', whole: webDefinitions },
  { file: 'Biodiary-Web/release-history.json', whole: () => JSON.stringify(appReleases(), null, 2) + '\n' },
  // Android版が新しい版を確かめるためのファイル（公開サイトの Biodiary-latest.apk と一緒に置く）
  { file: 'Biodiary-Web/app-version.json', whole: () => JSON.stringify({ version: defs.version, versionCode: defs.versionCode, apk: 'Biodiary-latest.apk', changes: appReleases()[0]?.changes ?? [] }, null, 2) + '\n' },
  { file: 'CHANGELOG.md', whole: changelog },
];

function replaceRegions(text, regions, file) {
  for (const [name, make] of Object.entries(regions)) {
    const start = new RegExp(`^([ \\t]*)(//|#) <<< 自動生成: ${name}\\b.*$`, 'm');
    const match = start.exec(text);
    const endMarker = `>>> 自動生成ここまで: ${name}`;
    const endIndex = match ? text.indexOf(endMarker, match.index) : -1;
    if (!match || endIndex < 0) throw new Error(`${file} に「${name}」の自動生成の印が見つかりません`);
    const bodyStart = match.index + match[0].length + 1;
    const endLineStart = text.lastIndexOf('\n', endIndex) + 1;
    text = text.slice(0, bodyStart) + make().join('\n') + '\n' + text.slice(endLineStart);
  }
  return text;
}

validate();
const changed = [];
for (const target of targets) {
  const path = join(root, target.file);
  const before = existsSync(path) ? readFileSync(path, 'utf8') : '';
  const after = target.whole ? target.whole() : replaceRegions(before, target.regions, target.file);
  if (after !== before) {
    changed.push(relative(root, path));
    if (!checkOnly) writeFileSync(path, after);
  }
}
if (checkOnly) {
  if (changed.length) {
    console.error('shared/definitions.mjs の内容が反映されていないファイルがあります。node shared/sync.mjs を実行してください:\n' +
      changed.map(f => '  ・' + f).join('\n'));
    process.exit(1);
  }
  console.log('すべてのファイルが shared/definitions.mjs と一致しています。');
} else {
  console.log(changed.length ? '反映したファイル:\n' + changed.map(f => '  ・' + f).join('\n') : '変更はありませんでした。');
}
