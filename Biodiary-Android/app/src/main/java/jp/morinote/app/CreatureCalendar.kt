package jp.morinote.app

import java.text.Normalizer
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.temporal.ChronoUnit

// 生きものの名前でまとめるための処理と、カレンダー（初見日・出現暦）の計算。Android に頼らない部分だけを置く

// 種（和名）があれば和名、なければ名前。ひらがなとカタカナ、全角と半角、空白の有無は同じものとして扱う
internal fun normalizeCreatureName(value: String): String {
    val folded = Normalizer.normalize(value, Normalizer.Form.NFKC).filterNot { it.isWhitespace() || it == '　' }
    return buildString(folded.length) {
        folded.forEach { c -> append(if (c in 'ァ'..'ヶ') c - 0x60 else c) }
    }.lowercase()
}

internal data class CreatureRecord(val id: String, val label: String, val dateMillis: Long) {
    val key: String = normalizeCreatureName(label)
}

internal class CreatureGroup(val key: String, val label: String, val records: List<CreatureRecord>)

// 同じ生きものの記録をまとめる。見出しには、いちばん多く使われている書き方を出す
internal fun groupByCreature(records: List<CreatureRecord>): List<CreatureGroup> =
    records.filter { it.key.isNotEmpty() }.groupBy { it.key }.map { (key, list) ->
        val label = list.groupingBy { it.label }.eachCount().entries
            .sortedWith(compareByDescending<Map.Entry<String, Int>> { it.value }.thenBy { it.key }).first().key
        CreatureGroup(key, label, list)
    }

internal data class FirstSighting(
    val label: String,
    val current: CreatureRecord?,
    val previous: CreatureRecord?,
    // その年より前に記録がない（初めて見た）
    val isNew: Boolean,
) {
    // 去年と比べて何日早いか（マイナス）・遅いか（プラス）。どちらかの年に記録がなければ null
    val diffDays: Long? get() = if (current != null && previous != null) ChronoUnit.DAYS.between(monthDay(previous.dateMillis), monthDay(current.dateMillis)) else null
}

internal class FirstSightings(val seen: List<FirstSighting>, val notYet: List<FirstSighting>)

private val zone: ZoneId get() = ZoneId.systemDefault()
internal fun localDate(millis: Long): LocalDate = Instant.ofEpochMilli(millis).atZone(zone).toLocalDate()
// 年をまたいで比べるため、月日だけを同じ年（うるう年の2000年）の日付にする
private fun monthDay(millis: Long): LocalDate = localDate(millis).let { LocalDate.of(2000, it.monthValue, it.dayOfMonth) }

internal fun firstSightings(groups: List<CreatureGroup>, year: Int): FirstSightings {
    fun firstIn(group: CreatureGroup, y: Int) = group.records.filter { localDate(it.dateMillis).year == y }.minByOrNull { it.dateMillis }
    val rows = groups.map { group ->
        FirstSighting(group.label, firstIn(group, year), firstIn(group, year - 1), group.records.none { localDate(it.dateMillis).year < year })
    }
    val seen = rows.filter { it.current != null }
        .sortedWith(compareBy<FirstSighting> { monthDay(it.current!!.dateMillis) }.thenBy { it.label })
    val notYet = rows.filter { it.current == null && it.previous != null }
        .sortedWith(compareBy<FirstSighting> { monthDay(it.previous!!.dateMillis) }.thenBy { it.label })
    return FirstSightings(seen, notYet)
}

internal class PhenologyRow(val label: String, val counts: IntArray)

// 出現暦：月ごとの記録の数。year が null ならすべての年をまとめる。出始めの早い順に並べる
internal fun phenology(groups: List<CreatureGroup>, year: Int?): List<PhenologyRow> =
    groups.map { group ->
        val counts = IntArray(12)
        group.records.forEach { record ->
            val date = localDate(record.dateMillis)
            if (year == null || date.year == year) counts[date.monthValue - 1]++
        }
        PhenologyRow(group.label, counts)
    }.filter { row -> row.counts.any { it > 0 } }
        .sortedWith(compareBy<PhenologyRow> { row -> row.counts.indexOfFirst { it > 0 } }.thenByDescending { it.counts.sum() }.thenBy { it.label })

// 見つけた月（0〜11）を「7〜8月」のようにまとめる。12月と1月はつながっているとみなす（「12〜2月」）。全部の月なら「通年」
internal fun monthRangeLabel(months: Set<Int>): String {
    if (months.isEmpty()) return ""
    if (months.size >= 12) return "通年"
    val runs = mutableListOf<IntArray>()
    (0 until 12).filter { it in months }.forEach { m ->
        val last = runs.lastOrNull()
        if (last != null && last[1] == m - 1) last[1] = m else runs.add(intArrayOf(m, m))
    }
    if (runs.size > 1 && runs.first()[0] == 0 && runs.last()[1] == 11) runs.last()[1] = runs.removeAt(0)[1]
    return runs.joinToString("・") { (a, b) -> if (a == b) "${a + 1}月" else "${a + 1}〜${b + 1}月" }
}
