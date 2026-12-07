package jp.morinote.app

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.time.LocalDate

private val CalGold = Color(0xFFD9D917)
private val CalCard = Color(0xFF29301A)
private val CalMuted = Color(0xFFDFE6D6)
private val CalEarly = Color(0xFF9FE0A8)
private val CalLate = Color(0xFFF0B07A)

// 図鑑と「同じ生きもの」の名前：カレンダーと同じく和名→名前。どちらもなければ学名
internal fun Observation.bookLabel(): String = species.trim().ifEmpty { name.trim() }.ifEmpty { speciesScientificName.trim() }
internal fun Observation.creatureKey(): String = normalizeCreatureName(bookLabel())
// 生きものの名前で探す：名前・種（和名）・学名・属・科を、ひらがなとカタカナ・全角と半角の違いなしで比べる。query は normalizeCreatureName 済み
internal fun Observation.matchesCreatureQuery(query: String): Boolean =
    query.isEmpty() || normalizeCreatureName(name + species + speciesScientificName + genus + family).contains(query)

// 記録をカレンダーで使う形にする。インスタント投稿と名前のない記録は入れない
internal fun Observation.creatureRecord(): CreatureRecord? {
    if (instant || dateMillis <= 0) return null
    val label = species.trim().ifEmpty { name.trim() }
    return CreatureRecord(id, label, dateMillis).takeIf { it.key.isNotEmpty() }
}

// カレンダー：初見日（その年に初めて見た日、去年との比べ）と出現暦（どの月に見られるか）
@Composable
internal fun CalendarScreen(observations: List<Observation>, ownAccountId: String, onOpen: (String) -> Unit) {
    val thisYear = LocalDate.now().year
    var community by rememberSaveable { mutableStateOf(false) }
    var year by rememberSaveable { mutableIntStateOf(thisYear) }
    var gridAllYears by rememberSaveable { mutableStateOf(true) }
    var search by rememberSaveable { mutableStateOf("") }
    val query = normalizeCreatureName(search)
    val allRecords = remember(observations, ownAccountId, community) {
        observations.filter { record ->
            if (community) record.isShared else record.ownerAccountId.ifBlank { record.localAccountId } == ownAccountId
        }
    }
    val anyRecords = remember(allRecords) { allRecords.any { it.creatureRecord() != null } }
    // 名前で探しているときは、合う記録のある生きものだけにする（まとめ方はそのまま）
    val groups = remember(allRecords, query) {
        val matchingKeys = allRecords.filter { it.matchesCreatureQuery(query) }.mapNotNull { it.creatureRecord()?.key }.toSet()
        groupByCreature(allRecords.mapNotNull { it.creatureRecord() }).filter { query.isEmpty() || it.key in matchingKeys }
    }
    val sightings = remember(groups, year) { firstSightings(groups, year) }
    val grid = remember(groups, year, gridAllYears) { phenology(groups, if (gridAllYears) null else year) }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
        Text("CALENDAR", style = MaterialTheme.typography.labelSmall, color = CalMuted)
        Text("カレンダー", style = MaterialTheme.typography.headlineSmall, color = Color.White, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(12.dp))
        // 狭い画面でもはみ出さないよう、切り替えと年は別の行にする
        Segmented(listOf("自分の記録", "コミュニティの記録"), if (community) 1 else 0) { community = it == 1 }
        Row(Modifier.fillMaxWidth().padding(top = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                TextButton(onClick = { year-- }, modifier = Modifier.semantics { contentDescription = "前の年" }) { Text("‹", color = Color.White, fontSize = 22.sp) }
                Text("${year}年", color = Color.White, fontWeight = FontWeight.Bold)
                TextButton(onClick = { if (year < thisYear) year++ }, enabled = year < thisYear,
                    modifier = Modifier.semantics { contentDescription = "次の年" }) {
                    Text("›", color = if (year < thisYear) Color.White else Color.White.copy(alpha = .3f), fontSize = 22.sp)
                }
            }
        }
        Text(
            "種（和名）が入っている記録は和名で、入っていない記録は名前でまとめます。ひらがなとカタカナは同じものとして扱います。インスタント投稿は入りません。",
            style = MaterialTheme.typography.bodySmall, color = Color.White, modifier = Modifier.padding(vertical = 8.dp),
        )
        OutlinedTextField(search, { search = it }, singleLine = true, label = { Text("生きものの名前で探す（ひらがなでも可）") },
            colors = readableOutlinedTextFieldColors(), modifier = Modifier.fillMaxWidth().padding(bottom = 8.dp))
        if (groups.isEmpty() && anyRecords && query.isNotEmpty()) {
            Text("その名前の生きものは見つかりませんでした。", color = Color.White, textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth().padding(vertical = 40.dp))
            return@Column
        }
        if (groups.isEmpty()) {
            Text(if (community) "共有された記録がまだありません。" else "名前の入った自分の記録がまだありません。",
                color = Color.White, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(vertical = 40.dp))
            return@Column
        }
        CalendarCard {
            Text("初見日", style = MaterialTheme.typography.titleMedium, color = Color.White, fontWeight = FontWeight.Bold)
            Text("その年に初めて記録した日です。押すとその記録を開きます。", style = MaterialTheme.typography.bodySmall, color = Color.White,
                modifier = Modifier.padding(top = 2.dp, bottom = 8.dp))
            if (sightings.seen.isEmpty()) {
                Text("${year}年の記録はまだありません。", style = MaterialTheme.typography.bodySmall, color = Color.White)
            } else {
                SightingRow("生きもの", "${year}年", "${year - 1}年", null, header = true)
                sightings.seen.forEach { row -> SightingRow(row) { onOpen(row.current!!.id) } }
            }
            if (sightings.notYet.isNotEmpty()) {
                Text("去年は見られて、${year}年はまだ", style = MaterialTheme.typography.labelLarge, color = Color.White,
                    modifier = Modifier.padding(top = 16.dp, bottom = 4.dp))
                sightings.notYet.forEach { row -> SightingRow(row) { onOpen(row.previous!!.id) } }
            }
        }
        Spacer(Modifier.height(12.dp))
        CalendarCard {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                Text("出現暦", style = MaterialTheme.typography.titleMedium, color = Color.White, fontWeight = FontWeight.Bold)
                Segmented(listOf("すべての年", "${year}年"), if (gridAllYears) 0 else 1, small = true) { gridAllYears = it == 0 }
            }
            Text("記録のあった月に色を付けています。色が濃いほど記録が多い月です。", style = MaterialTheme.typography.bodySmall, color = Color.White,
                modifier = Modifier.padding(top = 4.dp, bottom = 8.dp))
            if (grid.isEmpty()) {
                Text("${year}年の記録はまだありません。", style = MaterialTheme.typography.bodySmall, color = Color.White)
            } else {
                val nowMonth = if (gridAllYears || year == thisYear) LocalDate.now().monthValue - 1 else -1
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("生きもの", fontSize = 10.sp, color = CalMuted, modifier = Modifier.width(84.dp))
                    (1..12).forEach { month ->
                        Text("$month", fontSize = 10.sp, textAlign = TextAlign.Center, modifier = Modifier.weight(1f),
                            color = if (month - 1 == nowMonth) CalGold else CalMuted,
                            fontWeight = if (month - 1 == nowMonth) FontWeight.Bold else FontWeight.Normal)
                    }
                }
                grid.forEach { row ->
                    Row(Modifier.padding(vertical = 1.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(row.label, fontSize = 12.sp, color = Color.White, maxLines = 1, overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.width(84.dp).padding(end = 6.dp))
                        row.counts.forEachIndexed { month, count ->
                            val alpha = when { count == 0 -> 0f; count == 1 -> .33f; count <= 3 -> .66f; else -> 1f }
                            Box(
                                Modifier.weight(1f).padding(horizontal = 1.dp).height(18.dp)
                                    .background(if (count == 0) Color.White.copy(alpha = .07f) else CalGold.copy(alpha = alpha), RoundedCornerShape(4.dp))
                                    .then(if (month == nowMonth) Modifier.border(1.dp, Color.White.copy(alpha = .45f), RoundedCornerShape(4.dp)) else Modifier)
                                    .semantics { contentDescription = "${month + 1}月 ${count}件" },
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun CalendarCard(content: @Composable () -> Unit) {
    Surface(color = CalCard, shape = RoundedCornerShape(17.dp), border = BorderStroke(1.dp, Color.White.copy(alpha = .15f)), modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp)) { content() }
    }
}

@Composable
private fun Segmented(labels: List<String>, selected: Int, small: Boolean = false, onSelect: (Int) -> Unit) {
    Row(
        Modifier.background(Color(0xFF181A14), RoundedCornerShape(50)).border(1.dp, Color.White.copy(alpha = .27f), RoundedCornerShape(50)).padding(3.dp),
    ) {
        labels.forEachIndexed { index, label ->
            val on = index == selected
            Text(
                label, fontSize = if (small) 11.sp else 12.sp, maxLines = 1,
                color = if (on) Color(0xFF20250E) else Color.White, fontWeight = if (on) FontWeight.Bold else FontWeight.Normal,
                modifier = Modifier.background(if (on) CalGold else Color.Transparent, RoundedCornerShape(50))
                    .clickable { onSelect(index) }
                    .padding(horizontal = if (small) 9.dp else 12.dp, vertical = if (small) 5.dp else 7.dp),
            )
        }
    }
}

@Composable
private fun SightingRow(row: FirstSighting, onClick: () -> Unit) {
    val diff = row.diffDays
    val (text, color) = when {
        diff != null && diff == 0L -> "去年と同じ日" to Color.White
        diff != null && diff < 0 -> "${-diff}日早い" to CalEarly
        diff != null -> "${diff}日遅い" to CalLate
        row.current != null && row.isNew -> "初めての記録" to CalGold
        row.current != null -> "去年は記録なし" to CalMuted
        else -> "今年はまだ" to CalMuted
    }
    SightingRow(row.label, row.current?.let { shortDate(it.dateMillis) } ?: "—", row.previous?.let { shortDate(it.dateMillis) } ?: "—",
        text to color, header = false, onClick = onClick)
}

@Composable
private fun SightingRow(name: String, current: String, previous: String, compare: Pair<String, Color>?, header: Boolean, onClick: (() -> Unit)? = null) {
    if (!header) HorizontalDivider(color = Color.White.copy(alpha = .11f))
    Row(
        Modifier.fillMaxWidth().then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier).padding(vertical = if (header) 2.dp else 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        val size = if (header) 10.sp else 13.sp
        Text(name, fontSize = size, color = if (header) CalMuted else CalGold, maxLines = 1, overflow = TextOverflow.Ellipsis,
            fontWeight = if (header) FontWeight.Normal else FontWeight.SemiBold, modifier = Modifier.weight(1f))
        Text(current, fontSize = size, color = if (header) CalMuted else Color.White, textAlign = TextAlign.Center, modifier = Modifier.width(50.dp))
        Text(previous, fontSize = size, color = CalMuted, textAlign = TextAlign.Center, modifier = Modifier.width(50.dp))
        Text(compare?.first ?: "去年と比べて", fontSize = if (header) 10.sp else 11.sp, color = compare?.second ?: CalMuted,
            textAlign = TextAlign.End, modifier = Modifier.width(84.dp))
    }
}

private fun shortDate(millis: Long): String = localDate(millis).let { "${it.monthValue}/${it.dayOfMonth}" }
