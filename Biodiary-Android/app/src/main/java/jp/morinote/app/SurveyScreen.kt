package jp.morinote.app

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import kotlinx.coroutines.launch
import java.io.File
import java.text.SimpleDateFormat
import java.time.LocalDate
import java.util.Date
import java.util.Locale

private val SurveyGold = Color(0xFFD9D917)
private val SurveyCard = Color(0xFF181A14)
private val SurveyMuted = Color(0xFFE0E8D9)

// 地図で位置を選ぶ部品。地図は MainActivity の OsmMap を使うので、呼ぶ側から渡してもらう
// center は地図を始める場所（開いたときだけ使う）、selected は選んだ位置（ピンを出す）
internal typealias SurveyLocationPicker = @Composable (center: Pair<Double, Double>?, selected: Pair<Double, Double>?, onPick: (Double, Double) -> Unit) -> Unit

internal fun Observation.ownedBy(accountId: String) = accountId.isNotBlank() && ownerAccountId.ifBlank { localAccountId } == accountId

private fun surveyDate(millis: Long) = SimpleDateFormat("yyyy年M月d日", Locale.JAPAN).format(Date(millis))
private fun shortSurveyDate(millis: Long) = SimpleDateFormat("M/d", Locale.JAPAN).format(Date(millis))
private fun slashSurveyDate(millis: Long) = SimpleDateFormat("yyyy/M/d", Locale.JAPAN).format(Date(millis))
private fun surveyDateTime(millis: Long) = SimpleDateFormat("yyyy年M月d日 HH:mm", Locale.JAPAN).format(Date(millis))

// 調査（定点調査）：地点の一覧と、地点ごとの年×月の写真の表
@Composable
internal fun SurveyScreen(
    state: SurveyState,
    observations: List<Observation>,
    ownAccountId: String,
    onOpen: (String) -> Unit,
    onShowOnMap: (SurveySpot) -> Unit,
    locationPicker: SurveyLocationPicker,
    // 地図の地点のまとめから「地点のページを開く」を押したとき、その地点を開く
    openRequest: String? = null,
    onOpenRequestHandled: () -> Unit = {},
) {
    LaunchedEffect(state) { if (!state.loaded) state.refresh() }
    var openId by rememberSaveable(state) { mutableStateOf<String?>(null) }
    LaunchedEffect(openRequest) { if (openRequest != null) { openId = openRequest; onOpenRequestHandled() } }
    var editing by remember { mutableStateOf<SurveySpot?>(null) }
    var creating by remember { mutableStateOf(false) }
    var picking by remember { mutableStateOf<SurveySpot?>(null) }
    var monthRecords by remember { mutableStateOf<Pair<String, List<Observation>>?>(null) }
    var showMembers by remember { mutableStateOf(false) }
    val open = state.spots.firstOrNull { it.id == openId }
    BackHandler(open != null) { openId = null }
    val byId = remember(observations) { observations.associateBy { it.id } }
    fun recordsOf(spot: SurveySpot) = spot.observationIds.mapNotNull { byId[it] }.sortedBy { it.dateMillis }

    if (open == null) {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("SURVEY", style = MaterialTheme.typography.labelSmall, color = SurveyMuted)
                    Text("調査", style = MaterialTheme.typography.headlineSmall, color = Color.White, fontWeight = FontWeight.Bold)
                }
                Button(colors = readableButtonColors(), onClick = { creating = true }) { Text("＋ 地点を作る") }
            }
            Text(
                "同じ場所で続けて記録する「定点調査」の地点です。地点を作って記録を入れると、年と月の表で移り変わりを見られます。記録の詳細の「調査の地点に入れる」からも入れられます。コミュニティのメンバーを地点に招待すると、いっしょに記録できます。",
                style = MaterialTheme.typography.bodySmall, color = Color.White, modifier = Modifier.padding(vertical = 10.dp),
            )
            if (state.error.isNotBlank()) {
                Text("${state.error}（端末に残っている地点を出しています）", style = MaterialTheme.typography.bodySmall, color = Color(0xFFFFC9A6),
                    modifier = Modifier.padding(bottom = 8.dp))
            }
            if (state.spots.isEmpty()) {
                Text(if (state.loading) "地点を読み込んでいます…" else "まだ地点がありません。「＋ 地点を作る」から始めましょう。",
                    color = Color.White, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(vertical = 40.dp))
            }
            state.spots.forEach { spot ->
                val records = recordsOf(spot)
                val last = records.lastOrNull()
                Surface(color = SurveyCard, shape = RoundedCornerShape(15.dp), border = BorderStroke(1.dp, Color.White.copy(alpha = .15f)),
                    modifier = Modifier.fillMaxWidth().padding(bottom = 9.dp).clip(RoundedCornerShape(15.dp)).clickable { openId = spot.id }) {
                    Row(Modifier.padding(10.dp), verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.size(64.dp).clip(RoundedCornerShape(11.dp)).background(Color(0xFF29301A)), contentAlignment = Alignment.Center) {
                            if (last != null) AsyncImage(model = File(last.photoPath), contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
                            else Text("◎", color = SurveyGold, fontSize = 24.sp)
                        }
                        Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
                            Text(spot.name, color = SurveyGold, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                            Text("${records.size}件の記録" + (last?.let { " · 最新 ${surveyDate(it.dateMillis)}" } ?: ""), fontSize = 11.sp, color = SurveyMuted)
                            if (spot.shared) Text(spot.shareLine, fontSize = 11.sp, color = SurveyGold)
                            if (spot.memo.isNotBlank()) Text(spot.memo, fontSize = 11.sp, color = SurveyMuted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                        Text("›", color = SurveyMuted, fontSize = 24.sp)
                    }
                }
            }
        }
    } else {
        val index = state.spots.indexOf(open)
        val prev = state.spots.getOrNull(index - 1)
        val next = state.spots.getOrNull(index + 1)
        val records = recordsOf(open)
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp)) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                OutlinedButton(colors = readableOutlinedButtonColors(), onClick = { openId = null }) { Text("‹ 地点の一覧") }
                Spacer(Modifier.weight(1f))
                TextButton(onClick = { prev?.let { openId = it.id } }, enabled = prev != null, modifier = Modifier.semantics { contentDescription = "前の地点" }) {
                    Text("‹", fontSize = 22.sp, color = if (prev != null) Color.White else Color.White.copy(alpha = .3f))
                }
                Text("${index + 1} / ${state.spots.size}", color = Color.White, fontSize = 12.sp)
                TextButton(onClick = { next?.let { openId = it.id } }, enabled = next != null, modifier = Modifier.semantics { contentDescription = "次の地点" }) {
                    Text("›", fontSize = 22.sp, color = if (next != null) Color.White else Color.White.copy(alpha = .3f))
                }
            }
            Row(Modifier.fillMaxWidth().padding(top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("SURVEY SPOT", style = MaterialTheme.typography.labelSmall, color = SurveyMuted)
                    Text(open.name, style = MaterialTheme.typography.headlineSmall, color = Color.White, fontWeight = FontWeight.Bold)
                }
                if (open.isOwner) OutlinedButton(colors = readableOutlinedButtonColors(), onClick = { editing = open }) { Text("編集") }
            }
            if (open.memo.isNotBlank()) Text(open.memo, style = MaterialTheme.typography.bodySmall, color = Color.White, modifier = Modifier.padding(top = 6.dp))
            SurveyMembersStrip(state, open) { showMembers = true }
            Row(Modifier.padding(vertical = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(colors = readableButtonColors(), onClick = { picking = open }) { Text("＋ 記録を入れる") }
                if (open.latitude != null && open.longitude != null) {
                    OutlinedButton(colors = readableOutlinedButtonColors(), onClick = { onShowOnMap(open) }) { Text("地図で見る") }
                }
            }
            Text("${records.size}件の記録。行が年、列が月です。写真を押すと、その月の記録を開きます。", style = MaterialTheme.typography.bodySmall, color = Color.White)
            Spacer(Modifier.height(8.dp))
            SpotGrid(open, records, onCell = { label, items -> if (items.size == 1) onOpen(items.first().id) else monthRecords = label to items })
            SpotSpecies(open, records, onRow = { label, items -> if (items.size == 1) onOpen(items.first().id) else monthRecords = label to items.reversed() })
        }
    }

    if (creating) SurveySpotEditor(state, null, null, observations.filter { it.ownedBy(ownAccountId) }, locationPicker,
        onDone = { spot -> creating = false; if (spot != null) openId = spot.id }, onDismiss = { creating = false })
    editing?.let { spot ->
        SurveySpotEditor(state, spot, null, observations.filter { it.ownedBy(ownAccountId) }, locationPicker,
            onDone = { saved -> editing = null; if (saved == null) openId = null }, onDismiss = { editing = null })
    }
    picking?.let { spot ->
        SurveyPickerDialog(state, spot, observations.filter { it.ownedBy(ownAccountId) && it.id !in spot.observationIds }) { picking = null }
    }
    if (showMembers && open != null) SurveyMembersDialog(state, open, observations, onLeft = { showMembers = false; openId = null }) { showMembers = false }
    monthRecords?.let { (label, items) ->
        AlertDialog(
            onDismissRequest = { monthRecords = null },
            title = { Text(label) },
            text = {
                Column(Modifier.heightIn(max = 420.dp).verticalScroll(rememberScrollState())) {
                    items.forEach { record ->
                        RecordRow(record, subtitle = surveyDateTime(record.dateMillis) + recorderSuffix(state, record)) { monthRecords = null; onOpen(record.id) }
                    }
                }
            },
            confirmButton = { TextButton(colors = readableTextButtonColors(), onClick = { monthRecords = null }) { Text("閉じる") } },
        )
    }
}

// 地図で地点を押したとき：記録の数・最新の日・最近の写真と、地点のページへのボタン
@Composable
internal fun SurveySpotSummaryDialog(
    state: SurveyState,
    spot: SurveySpot,
    observations: List<Observation>,
    ownAccountId: String,
    onOpenRecord: (String) -> Unit,
    onOpenSpot: () -> Unit,
    onDismiss: () -> Unit,
) {
    var picking by remember { mutableStateOf(false) }
    val byId = remember(observations) { observations.associateBy { it.id } }
    val records = spot.observationIds.mapNotNull { byId[it] }.sortedBy { it.dateMillis }
    val last = records.lastOrNull()
    if (picking) {
        SurveyPickerDialog(state, spot, observations.filter { it.ownedBy(ownAccountId) && it.id !in spot.observationIds }) { picking = false }
        return
    }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(spot.name) },
        text = {
            Column(Modifier.heightIn(max = 460.dp).verticalScroll(rememberScrollState())) {
                Text("調査の地点 · ${records.size}件の記録" + (last?.let { " · 最新 ${surveyDate(it.dateMillis)}" } ?: "") + (if (spot.shared) " · ${spot.shareLine}" else ""),
                    style = MaterialTheme.typography.bodySmall)
                if (spot.memo.isNotBlank()) Text(spot.memo, style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(top = 6.dp))
                Spacer(Modifier.height(10.dp))
                if (records.isEmpty()) Text("まだ記録が入っていません。", style = MaterialTheme.typography.bodySmall)
                // 最近の写真（新しい順に8枚まで）。4枚ずつ並べる
                records.takeLast(8).reversed().chunked(4).forEach { row ->
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth().padding(bottom = 6.dp)) {
                        row.forEach { record ->
                            Box(Modifier.weight(1f).aspectRatio(1f).clip(RoundedCornerShape(10.dp)).background(Color(0xFF29301A))
                                .clickable { onOpenRecord(record.id) }
                                .semantics { contentDescription = "${record.displayName}（${surveyDate(record.dateMillis)}）を開く" }) {
                                AsyncImage(model = File(record.photoPath), contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
                                Text(shortSurveyDate(record.dateMillis), color = Color.White, fontSize = 10.sp,
                                    modifier = Modifier.align(Alignment.BottomStart).padding(3.dp)
                                        .background(Color(0xCC181A14), RoundedCornerShape(7.dp)).padding(horizontal = 5.dp))
                            }
                        }
                        repeat(4 - row.size) { Spacer(Modifier.weight(1f)) }
                    }
                }
                OutlinedButton(colors = readableOutlinedButtonColors(), onClick = { picking = true }, modifier = Modifier.fillMaxWidth().padding(top = 4.dp)) {
                    Text("＋ 記録を入れる")
                }
            }
        },
        confirmButton = { Button(colors = readableButtonColors(), onClick = onOpenSpot) { Text("地点のページを開く") } },
        dismissButton = { TextButton(colors = readableTextButtonColors(), onClick = onDismiss) { Text("閉じる") } },
    )
}

// 行が年・列が月の表。年の欄は左に止めて、月だけ横に送る。最初は今の月が見えるところまで送っておく
@Composable
private fun SpotGrid(spot: SurveySpot, records: List<Observation>, onCell: (String, List<Observation>) -> Unit) {
    val today = LocalDate.now()
    val years = (records.map { localDate(it.dateMillis).year } + today.year).distinct().sortedDescending()
    val cells = records.groupBy { localDate(it.dateMillis).let { date -> date.year to date.monthValue - 1 } }
    val cellSize = 44.dp
    val gap = 4.dp
    val scroll = rememberScrollState()
    val density = LocalDensity.current
    Surface(color = SurveyCard, shape = RoundedCornerShape(12.dp), border = BorderStroke(1.dp, Color.White.copy(alpha = .11f))) {
        BoxWithConstraints(Modifier.fillMaxWidth().padding(vertical = 8.dp)) {
            val viewport = with(density) { (maxWidth - 52.dp).toPx() }
            LaunchedEffect(spot.id, scroll.maxValue) {
                val end = with(density) { ((cellSize + gap) * (today.monthValue)).toPx() }
                scroll.scrollTo((end - viewport + with(density) { 8.dp.toPx() }).toInt().coerceIn(0, scroll.maxValue))
            }
            Row {
                Column(Modifier.width(52.dp)) {
                    Spacer(Modifier.height(18.dp + gap))
                    years.forEach { year ->
                        Box(Modifier.height(cellSize + gap).fillMaxWidth(), contentAlignment = Alignment.Center) {
                            Text("$year", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                        }
                    }
                }
                Column(Modifier.horizontalScroll(scroll).padding(end = 8.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(gap), modifier = Modifier.height(18.dp + gap)) {
                        (0 until 12).forEach { month ->
                            val now = month == today.monthValue - 1
                            Text("${month + 1}月", fontSize = 10.sp, color = if (now) SurveyGold else Color(0xFFDFE6D6), textAlign = TextAlign.Center,
                                fontWeight = if (now) FontWeight.Bold else FontWeight.Normal, modifier = Modifier.width(cellSize))
                        }
                    }
                    years.forEach { year ->
                        Row(horizontalArrangement = Arrangement.spacedBy(gap), modifier = Modifier.padding(bottom = gap)) {
                            (0 until 12).forEach { month ->
                                val items = cells[year to month].orEmpty()
                                val now = year == today.year && month == today.monthValue - 1
                                val future = year > today.year || (year == today.year && month > today.monthValue - 1)
                                val shape = RoundedCornerShape(8.dp)
                                Box(
                                    Modifier.size(cellSize).clip(shape)
                                        .background(if (future && items.isEmpty()) Color.Transparent else Color.White.copy(alpha = .05f))
                                        .then(if (now) Modifier.border(2.dp, SurveyGold, shape) else if (future && items.isEmpty()) Modifier.border(1.dp, Color.White.copy(alpha = .1f), shape) else Modifier)
                                        .then(if (items.isNotEmpty()) Modifier.clickable { onCell("${spot.name}・${year}年${month + 1}月", items) } else Modifier)
                                        .semantics { contentDescription = "${year}年${month + 1}月 ${items.size}件" },
                                ) {
                                    items.lastOrNull()?.let { latest ->
                                        AsyncImage(model = File(latest.photoPath), contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
                                    }
                                    if (items.size > 1) {
                                        Text("${items.size}", color = Color(0xFF20250E), fontSize = 10.sp, fontWeight = FontWeight.ExtraBold, textAlign = TextAlign.Center,
                                            modifier = Modifier.align(Alignment.BottomEnd).padding(2.dp).background(SurveyGold, RoundedCornerShape(8.dp)).padding(horizontal = 4.dp))
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

// 地点で見つけた生きものの一覧の1行。まとめ方は図鑑と同じ（和名→名前→学名。ひらがなとカタカナは同じ）
private class SpotSpeciesRow(val key: String, val label: String, val records: List<Observation>) {
    // 同じ日の記録は1回と数える
    val count = records.map { localDate(it.dateMillis) }.distinct().size
    val season = monthRangeLabel(records.map { localDate(it.dateMillis).monthValue - 1 }.toSet())
    val first = records.first()
    val last = records.last()
}

private fun spotSpeciesRows(records: List<Observation>): List<SpotSpeciesRow> =
    records.filter { it.creatureKey().isNotEmpty() }.groupBy { it.creatureKey() }.map { (key, list) ->
        val label = list.groupingBy { it.bookLabel() }.eachCount().entries
            .sortedWith(compareByDescending<Map.Entry<String, Int>> { it.value }.thenBy { it.key }).first().key
        SpotSpeciesRow(key, label, list.sortedBy { it.dateMillis })
    }

private enum class SpotSpeciesSort(val label: String) { Name("名前"), Count("発見回数"), Season("時期"), First("初回発見日") }

// 見つけた生きもの：名前・発見回数・時期・初回発見日の表。名前で探せて、見出しを押すと並べ替える
@Composable
private fun SpotSpecies(spot: SurveySpot, records: List<Observation>, onRow: (String, List<Observation>) -> Unit) {
    var query by rememberSaveable(spot.id) { mutableStateOf("") }
    var sort by rememberSaveable { mutableStateOf(SpotSpeciesSort.Count) }
    val rows = remember(records) { spotSpeciesRows(records) }
    val collator = remember { java.text.Collator.getInstance(Locale.JAPANESE) }
    val byName = Comparator<SpotSpeciesRow> { a, b -> collator.compare(a.label, b.label) }
    val q = normalizeCreatureName(query)
    val shown = rows.filter { row -> q.isEmpty() || row.key.contains(q) || row.records.any { it.matchesCreatureQuery(q) } }
        .sortedWith(when (sort) {
            SpotSpeciesSort.Name -> byName
            SpotSpeciesSort.Count -> compareByDescending<SpotSpeciesRow> { it.count }.then(byName)
            SpotSpeciesSort.Season -> compareBy<SpotSpeciesRow> { localDate(it.first.dateMillis).let { d -> d.monthValue * 100 + d.dayOfMonth } }.then(byName)
            SpotSpeciesSort.First -> compareBy<SpotSpeciesRow> { it.first.dateMillis }.then(byName)
        })
    val nameWeight = 1f
    val countWidth = 54.dp
    val seasonWidth = 74.dp
    val firstWidth = 78.dp
    Row(Modifier.padding(top = 22.dp, bottom = 6.dp), verticalAlignment = Alignment.Bottom) {
        Text("見つけた生きもの", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 17.sp)
        Text("${rows.size}種", color = SurveyMuted, fontSize = 12.sp, modifier = Modifier.padding(start = 6.dp, bottom = 2.dp))
    }
    Text("同じ日の記録は1回と数えます。時期は、年を問わず見つけた月です。見出しを押すと並べ替え、行を押すとその生きものの記録を開きます。",
        style = MaterialTheme.typography.bodySmall, color = Color.White)
    if (rows.isEmpty()) {
        Text("名前の入った記録がまだありません。", style = MaterialTheme.typography.bodySmall, color = SurveyMuted, modifier = Modifier.padding(vertical = 12.dp))
        return
    }
    OutlinedTextField(query, { query = it }, label = { Text("名前・種・学名で探す") }, singleLine = true,
        colors = readableOutlinedTextFieldColors(), modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp))
    Surface(color = SurveyCard, shape = RoundedCornerShape(12.dp), border = BorderStroke(1.dp, Color.White.copy(alpha = .11f))) {
        Column {
            Row(Modifier.fillMaxWidth().background(Color.White.copy(alpha = .03f)).padding(horizontal = 10.dp, vertical = 4.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                SpotSpeciesSort.entries.forEach { option ->
                    val on = option == sort
                    val modifier = when (option) {
                        SpotSpeciesSort.Name -> Modifier.weight(nameWeight)
                        SpotSpeciesSort.Count -> Modifier.width(countWidth)
                        SpotSpeciesSort.Season -> Modifier.width(seasonWidth)
                        SpotSpeciesSort.First -> Modifier.width(firstWidth)
                    }
                    Text(option.label + if (on) " ▾" else "", color = if (on) SurveyGold else Color(0xFFDFE6D6), fontSize = 11.sp,
                        fontWeight = if (on) FontWeight.Bold else FontWeight.Normal, maxLines = 1,
                        modifier = modifier.clip(RoundedCornerShape(6.dp)).clickable { sort = option }.padding(vertical = 8.dp)
                            .semantics { contentDescription = "${option.label}で並べ替える" + if (on) "（選択中）" else "" })
                }
            }
            if (shown.isEmpty()) {
                Text("「$query」に当てはまる生きものはいません。", color = SurveyMuted, fontSize = 12.sp, modifier = Modifier.padding(12.dp))
            }
            shown.forEach { row ->
                Row(Modifier.fillMaxWidth().clickable { onRow("${spot.name}・${row.label}", row.records) }
                    .padding(horizontal = 10.dp, vertical = 7.dp)
                    .semantics { contentDescription = "${row.label}、${row.count}回、${row.season}、初回 ${surveyDate(row.first.dateMillis)}" },
                    horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                    Row(Modifier.weight(nameWeight), verticalAlignment = Alignment.CenterVertically) {
                        AsyncImage(model = File(row.last.photoPath), contentDescription = null, contentScale = ContentScale.Crop,
                            modifier = Modifier.size(32.dp).clip(RoundedCornerShape(8.dp)).background(Color(0xFF29301A)))
                        Text(row.label, color = SurveyGold, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.padding(start = 8.dp))
                    }
                    Text("${row.count}回", color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold, modifier = Modifier.width(countWidth))
                    Text(row.season, color = Color.White, fontSize = 12.sp, modifier = Modifier.width(seasonWidth))
                    Text(slashSurveyDate(row.first.dateMillis), color = Color.White, fontSize = 12.sp, modifier = Modifier.width(firstWidth))
                }
            }
        }
    }
}

@Composable
private fun RecordRow(record: Observation, subtitle: String, leading: (@Composable () -> Unit)? = null, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().padding(vertical = 3.dp).clip(RoundedCornerShape(12.dp)).background(Color.White.copy(alpha = .04f))
            .clickable(onClick = onClick).padding(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        leading?.invoke()
        AsyncImage(model = File(record.photoPath), contentDescription = null, contentScale = ContentScale.Crop,
            modifier = Modifier.size(48.dp).clip(RoundedCornerShape(9.dp)).background(Color(0xFF29301A)))
        Column(Modifier.padding(start = 10.dp).weight(1f)) {
            Text(record.displayName, color = SurveyGold, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(subtitle, color = SurveyMuted, fontSize = 11.sp)
        }
    }
}

// 記録を入れる：地点に位置があれば近い順、なければ新しい順。自分の記録だけ
@Composable
private fun SurveyPickerDialog(state: SurveyState, spot: SurveySpot, allCandidates: List<Observation>, onDismiss: () -> Unit) {
    val scope = rememberCoroutineScope()
    // メンバーのいる地点には共有できる記録だけ（インスタント投稿は共有できないので出さない）
    val candidates = if (spot.shared) allCandidates.filterNot { it.instant } else allCandidates
    var confirmShare by remember { mutableStateOf<List<Observation>?>(null) }
    var query by remember { mutableStateOf("") }
    var chosen by remember { mutableStateOf(setOf<String>()) }
    var busy by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf("") }
    // share は先にコミュニティに共有する記録（メンバーのいる地点に入れるとき）
    fun addChosen(share: List<Observation>) {
        busy = true
        scope.launch {
            var current = spot
            try {
                if (share.isNotEmpty()) state.shareRecords(share)
                chosen.forEach { id -> current = state.setRecord(current, id, add = true) }
                onDismiss()
            } catch (failure: Exception) {
                message = failure.message ?: "記録を入れられませんでした"
            } finally { busy = false }
        }
    }
    val sorted = remember(candidates, spot) {
        val lat = spot.latitude
        val lng = spot.longitude
        candidates.map { record ->
            val point = record.mapPoint()
            record to if (lat != null && lng != null) distanceKm(lat, lng, point.latitude, point.longitude) else null
        }.sortedWith(if (lat != null) compareBy<Pair<Observation, Double?>> { it.second }.thenByDescending { it.first.dateMillis }
            else compareByDescending<Pair<Observation, Double?>> { it.first.dateMillis })
    }
    val filtered = normalizeCreatureName(query).let { q ->
        if (q.isEmpty()) sorted else sorted.filter { normalizeCreatureName(it.first.displayName + it.first.species).contains(q) }
    }
    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text("記録を入れる") },
        text = {
            Column {
                Text((if (spot.latitude != null) "地点から近い順に並べています。" else "新しい順に並べています。") +
                    if (spot.shared) "メンバーと共有している地点なので、まだ共有していない記録は、入れるときにコミュニティに共有します。" else "",
                    style = MaterialTheme.typography.bodySmall)
                OutlinedTextField(query, { query = it }, label = { Text("名前で絞り込む") }, singleLine = true,
                    colors = readableOutlinedTextFieldColors(), modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp))
                if (message.isNotBlank()) Text(message, color = Color(0xFFFFC9A6), style = MaterialTheme.typography.bodySmall)
                if (filtered.isEmpty()) Text("入れられる記録がありません。", style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(vertical = 12.dp))
                LazyColumn(Modifier.heightIn(max = 360.dp)) {
                    items(filtered, key = { it.first.id }) { (record, km) ->
                        val on = record.id in chosen
                        RecordRow(record, surveyDateTime(record.dateMillis) + (km?.let { " · ${distanceLabel(it)}" } ?: "") +
                            if (spot.shared && !record.isShared) " · 未共有" else "",
                            leading = { Checkbox(checked = on, onCheckedChange = null, colors = readableCheckboxColors()) }) {
                            chosen = if (on) chosen - record.id else chosen + record.id
                        }
                    }
                }
            }
        },
        confirmButton = {
            Button(colors = readableButtonColors(), enabled = chosen.isNotEmpty() && !busy, onClick = {
                val unshared = candidates.filter { it.id in chosen && !it.isShared }
                if (spot.shared && unshared.isNotEmpty()) confirmShare = unshared else addChosen(emptyList())
            }) { Text(if (busy) "入れています…" else if (chosen.isEmpty()) "選んだ記録を入れる" else "${chosen.size}件を入れる") }
        },
        dismissButton = { TextButton(colors = readableTextButtonColors(), enabled = !busy, onClick = onDismiss) { Text("やめる") } },
    )
    confirmShare?.let { list ->
        ShareForSurveyDialog(spot, list.size, onConfirm = { confirmShare = null; addChosen(list) }, onDismiss = { confirmShare = null })
    }
}

// メンバーのいる地点に、まだ共有していない記録を入れる前の確認
@Composable
private fun ShareForSurveyDialog(spot: SurveySpot, count: Int, onConfirm: () -> Unit, onDismiss: () -> Unit) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("共有して入れる") },
        text = { Text("「${spot.name}」はメンバーと共有している地点です。まだ共有していない記録が${count}件あります。コミュニティに共有してから入れますか？") },
        confirmButton = { Button(colors = readableButtonColors(), onClick = onConfirm) { Text("共有して入れる") } },
        dismissButton = { TextButton(colors = readableTextButtonColors(), onClick = onDismiss) { Text("やめる") } },
    )
}

// 地点の記録の下に添える、記録した人の名前（ほかのメンバーの記録だけ）
private fun recorderSuffix(state: SurveyState, record: Observation): String {
    if (!record.isShared || record.ownerAccountId.isBlank() || record.ownerAccountId == state.accountId) return ""
    val member = state.communityMembers.firstOrNull { it.accountId == record.ownerAccountId }
    val name = member?.let { it.displayName.ifBlank { it.loginName } }.orEmpty().ifBlank { record.ownerLoginName }
    return if (name.isBlank()) "" else " · $name"
}

// 地点のページのメンバーの列：アイコンと「共有中 · 3人」。押すとメンバーの一覧を開く
@Composable
private fun SurveyMembersStrip(state: SurveyState, spot: SurveySpot, onClick: () -> Unit) {
    val people = listOf(spot.owner ?: SurveyPerson(state.accountId, "", "")) + spot.members
    Surface(color = SurveyCard, shape = RoundedCornerShape(12.dp), border = BorderStroke(1.dp, Color.White.copy(alpha = .15f)),
        modifier = Modifier.fillMaxWidth().padding(top = 10.dp).clip(RoundedCornerShape(12.dp)).clickable(onClick = onClick)) {
        Row(Modifier.padding(horizontal = 12.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Row(horizontalArrangement = Arrangement.spacedBy((-8).dp)) {
                people.take(6).forEach { person -> SurveyAvatar(state, person, 28.dp, onClick) }
            }
            Text(if (spot.shared) spot.shareLine else "自分だけの地点", color = Color.White, fontSize = 12.sp,
                modifier = Modifier.weight(1f).padding(start = 10.dp), maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(if (spot.isOwner) "メンバーを招待 ›" else "メンバー ›", color = SurveyGold, fontSize = 12.sp, fontWeight = FontWeight.Bold)
        }
    }
}

@Composable
private fun SurveyAvatar(state: SurveyState, person: SurveyPerson, size: androidx.compose.ui.unit.Dp, onClick: () -> Unit = {}) {
    val member = state.communityMembers.firstOrNull { it.accountId == person.accountId }
        ?: CommunityMember(person.accountId, person.loginName, "", displayName = person.displayName)
    ProfileAvatar(member, onClick = onClick, size = size)
}

// 地点のメンバー：作った人は招待・外す、メンバーは見る・抜ける
@Composable
private fun SurveyMembersDialog(state: SurveyState, spot: SurveySpot, observations: List<Observation>, onLeft: () -> Unit, onDismiss: () -> Unit) {
    val scope = rememberCoroutineScope()
    var busyId by remember { mutableStateOf<String?>(null) }
    var message by remember { mutableStateOf("") }
    var confirmLeave by remember { mutableStateOf(false) }
    var removing by remember { mutableStateOf<SurveyPerson?>(null) }
    val inSpot = (listOfNotNull(spot.owner?.accountId) + spot.members.map { it.accountId }).toSet()
    val candidates = if (spot.isOwner) state.communityMembers.filter { it.accountId.isNotBlank() && it.accountId != state.accountId && it.accountId !in inSpot } else emptyList()
    val byId = remember(observations) { observations.associateBy { it.id } }
    val unshared = if (spot.isOwner && spot.members.isNotEmpty())
        spot.observationIds.mapNotNull { byId[it] }.filter { it.ownedBy(state.accountId) && !it.isShared && !it.instant } else emptyList()
    fun perform(id: String, action: suspend () -> Unit) {
        busyId = id
        scope.launch {
            try { action(); message = "" } catch (failure: Exception) { message = failure.message ?: "変更できませんでした" } finally { busyId = null }
        }
    }
    // actionLabel があれば右にボタンを出す
    @Composable
    fun PersonRow(person: SurveyPerson, label: String, actionLabel: String? = null, onAction: () -> Unit = {}) {
        Row(Modifier.fillMaxWidth().padding(top = 6.dp).clip(RoundedCornerShape(12.dp)).background(Color.White.copy(alpha = .04f))
            .border(1.dp, Color.White.copy(alpha = .12f), RoundedCornerShape(12.dp)).padding(8.dp), verticalAlignment = Alignment.CenterVertically) {
            SurveyAvatar(state, person, 36.dp)
            Column(Modifier.weight(1f).padding(horizontal = 10.dp)) {
                Text(state.communityMembers.firstOrNull { it.accountId == person.accountId }?.let { it.displayName.ifBlank { it.loginName } }?.ifBlank { null } ?: person.name,
                    color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                if (label.isNotBlank()) Text(label, color = SurveyMuted, fontSize = 11.sp)
            }
            if (actionLabel != null) OutlinedButton(colors = readableOutlinedButtonColors(), enabled = busyId == null, onClick = onAction) { Text(actionLabel) }
        }
    }
    AlertDialog(
        onDismissRequest = { if (busyId == null) onDismiss() },
        title = { Text("地点のメンバー") },
        text = {
            Column(Modifier.heightIn(max = 480.dp).verticalScroll(rememberScrollState())) {
                Text(if (spot.isOwner) "招待したメンバーは、この地点の表と一覧を見て、自分の記録を入れられます。地点の名前・位置の変更と削除は、作った人だけができます。"
                    else "この地点は${spot.ownerName}さんが作りました。メンバーは自分の記録を入れられます。", style = MaterialTheme.typography.bodySmall)
                if (message.isNotBlank()) Text(message, color = Color(0xFFFFC9A6), style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(top = 6.dp))
                PersonRow(spot.owner ?: SurveyPerson(state.accountId, "", ""), "作った人")
                spot.members.forEach { member ->
                    PersonRow(member, if (member.accountId == state.accountId) "自分" else "",
                        actionLabel = if (!spot.isOwner) null else if (busyId == member.accountId) "外しています…" else "外す",
                        onAction = { removing = member })
                }
                if (unshared.isNotEmpty()) {
                    Text("共有していない記録が${unshared.size}件あり、メンバーには見えません。", color = Color(0xFFFFE9A6), style = MaterialTheme.typography.bodySmall,
                        modifier = Modifier.padding(top = 12.dp))
                    OutlinedButton(colors = readableOutlinedButtonColors(), enabled = busyId == null, onClick = { perform("share") { state.shareRecords(unshared) } }) {
                        Text(if (busyId == "share") "共有しています…" else "まとめて共有する")
                    }
                }
                if (spot.isOwner) {
                    Text("招待する", color = SurveyGold, fontWeight = FontWeight.Bold, fontSize = 14.sp, modifier = Modifier.padding(top = 16.dp))
                    if (candidates.isEmpty()) Text("招待できるメンバーがいません。", style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(top = 6.dp))
                    candidates.forEach { member ->
                        val person = SurveyPerson(member.accountId, member.displayName, member.loginName)
                        PersonRow(person, "", actionLabel = if (busyId == member.accountId) "招待しています…" else "招待",
                            onAction = { perform(member.accountId) { state.invite(spot, member.accountId) } })
                    }
                } else {
                    TextButton(enabled = busyId == null, onClick = { confirmLeave = true }, modifier = Modifier.padding(top = 12.dp)) {
                        Text(if (busyId == "leave") "抜けています…" else "この地点から抜ける", color = Color(0xFFFF9B9B))
                    }
                }
            }
        },
        confirmButton = { TextButton(colors = readableTextButtonColors(), enabled = busyId == null, onClick = onDismiss) { Text("閉じる") } },
    )
    removing?.let { member ->
        AlertDialog(
            onDismissRequest = { removing = null },
            title = { Text("メンバーから外す") },
            text = { Text("${member.name}さんをこの地点のメンバーから外しますか？その人が入れた記録も地点から外れます（記録そのものは消えません）。") },
            confirmButton = { Button(colors = readableButtonColors(), onClick = { removing = null; perform(member.accountId) { state.removeMember(spot, member.accountId) } }) { Text("外す") } },
            dismissButton = { TextButton(colors = readableTextButtonColors(), onClick = { removing = null }) { Text("やめる") } },
        )
    }
    if (confirmLeave) {
        AlertDialog(
            onDismissRequest = { confirmLeave = false },
            title = { Text("地点から抜ける") },
            text = { Text("「${spot.name}」から抜けますか？自分が入れた記録も地点から外れます（記録そのものは消えません）。") },
            confirmButton = { Button(colors = readableButtonColors(), onClick = { confirmLeave = false; perform("leave") { state.leave(spot); onLeft() } }) { Text("抜ける") } },
            dismissButton = { TextButton(colors = readableTextButtonColors(), onClick = { confirmLeave = false }) { Text("やめる") } },
        )
    }
}

// 地点を作る・直す。位置は地図を押して決める（なくてもよい）。withRecord があれば、作ったあとにその記録を入れる
@Composable
internal fun SurveySpotEditor(
    state: SurveyState,
    spot: SurveySpot?,
    withRecord: Observation?,
    ownRecords: List<Observation>,
    locationPicker: SurveyLocationPicker,
    onDone: (SurveySpot?) -> Unit,
    onDismiss: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    var name by remember { mutableStateOf(spot?.name.orEmpty()) }
    var memo by remember { mutableStateOf(spot?.memo.orEmpty()) }
    var point by remember {
        mutableStateOf(
            if (spot?.latitude != null && spot.longitude != null) spot.latitude to spot.longitude
            else withRecord?.mapPoint()?.let { it.latitude to it.longitude },
        )
    }
    // 位置がまだなければ、いちばん新しい自分の記録のあたりから地図を始める。押すたびに地図が動かないよう、最初の値のままにする
    val mapCenter = remember { point ?: ownRecords.maxByOrNull { it.dateMillis }?.mapPoint()?.let { it.latitude to it.longitude } }
    var busy by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf("") }
    var confirmDelete by remember { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text(if (spot != null) "地点を編集" else "地点を作る") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                OutlinedTextField(name, { if (it.length <= 40) name = it }, label = { Text("地点の名前") }, placeholder = { Text("例：裏山の池") },
                    singleLine = true, colors = readableOutlinedTextFieldColors(), modifier = Modifier.fillMaxWidth())
                OutlinedTextField(memo, { if (it.length <= 500) memo = it }, label = { Text("メモ（調べ方・回る順番など）") }, minLines = 2,
                    colors = readableOutlinedTextFieldColors(), modifier = Modifier.fillMaxWidth().padding(top = 6.dp))
                Text("位置（地図を押して決めます。なくてもかまいません）", style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(top = 10.dp, bottom = 4.dp))
                Box(Modifier.fillMaxWidth().height(200.dp).clip(RoundedCornerShape(12.dp))) {
                    locationPicker(mapCenter, point) { lat, lng -> point = lat to lng }
                }
                Text(point?.let { "位置：%.5f, %.5f".format(Locale.US, it.first, it.second) } ?: "位置：なし",
                    style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(top = 4.dp))
                if (point != null) TextButton(colors = readableTextButtonColors(), onClick = { point = null }) { Text("位置をなしにする") }
                if (spot != null) {
                    TextButton(onClick = { confirmDelete = true }, enabled = !busy) { Text("この地点を削除", color = Color(0xFFFF9B9B)) }
                }
                if (message.isNotBlank()) Text(message, color = Color(0xFFFFC9A6), style = MaterialTheme.typography.bodySmall)
            }
        },
        confirmButton = {
            Button(colors = readableButtonColors(), enabled = name.isNotBlank() && !busy, onClick = {
                busy = true
                scope.launch {
                    try {
                        val saved = if (spot != null) state.update(spot, name.trim(), memo.trim(), point?.first, point?.second)
                        else state.create(name.trim(), memo.trim(), point?.first, point?.second)
                        val result = if (withRecord != null) state.setRecord(saved, withRecord.id, add = true) else saved
                        onDone(result)
                    } catch (failure: Exception) {
                        message = failure.message ?: "保存できませんでした"
                    } finally { busy = false }
                }
            }) { Text(if (busy) "保存しています…" else if (spot != null) "保存" else if (withRecord != null) "作って記録を入れる" else "作る") }
        },
        dismissButton = { TextButton(colors = readableTextButtonColors(), enabled = !busy, onClick = onDismiss) { Text("やめる") } },
    )
    if (confirmDelete && spot != null) {
        AlertDialog(
            onDismissRequest = { confirmDelete = false },
            title = { Text("地点を削除しますか？") },
            text = { Text("「${spot.name}」を削除します。入れた記録そのものは消えません。") },
            confirmButton = {
                TextButton(onClick = {
                    confirmDelete = false
                    busy = true
                    scope.launch {
                        try { state.delete(spot); onDone(null) } catch (failure: Exception) { message = failure.message ?: "削除できませんでした" } finally { busy = false }
                    }
                }) { Text("削除", color = Color(0xFFFF9B9B)) }
            },
            dismissButton = { TextButton(colors = readableTextButtonColors(), onClick = { confirmDelete = false }) { Text("やめる") } },
        )
    }
}

// 記録の詳細から：どの地点に入れるかを選ぶ（押すたびに入れる・外す）
@Composable
internal fun SurveyChooseDialog(state: SurveyState, observation: Observation, ownRecords: List<Observation>, locationPicker: SurveyLocationPicker, onDismiss: () -> Unit) {
    val scope = rememberCoroutineScope()
    LaunchedEffect(state) { if (!state.loaded) state.refresh() }
    var busyId by remember { mutableStateOf<String?>(null) }
    var message by remember { mutableStateOf("") }
    var creating by remember { mutableStateOf(false) }
    var confirmShareSpot by remember { mutableStateOf<SurveySpot?>(null) }
    val point = observation.mapPoint()
    fun toggle(spot: SurveySpot, on: Boolean, share: Boolean) {
        busyId = spot.id
        scope.launch {
            try { if (share) state.shareRecords(listOf(observation)); state.setRecord(spot, observation.id, add = !on); message = "" }
            catch (failure: Exception) { message = failure.message ?: "変更できませんでした" }
            finally { busyId = null }
        }
    }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("調査の地点に入れる") },
        text = {
            Column(Modifier.heightIn(max = 460.dp).verticalScroll(rememberScrollState())) {
                Text("${observation.displayName}（${surveyDate(observation.dateMillis)}）を入れる地点を選んでください。もう一度押すと外します。", style = MaterialTheme.typography.bodySmall)
                if (message.isNotBlank()) Text(message, color = Color(0xFFFFC9A6), style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(top = 6.dp))
                if (state.spots.isEmpty()) Text(if (state.loading) "地点を読み込んでいます…" else "まだ地点がありません。", style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(vertical = 12.dp))
                state.spots.forEach { spot ->
                    val on = observation.id in spot.observationIds
                    val locked = on && !spot.canRemove(observation.id, state.accountId)
                    val km = if (spot.latitude != null && spot.longitude != null) distanceKm(point.latitude, point.longitude, spot.latitude, spot.longitude) else null
                    Row(
                        Modifier.fillMaxWidth().padding(top = 6.dp).clip(RoundedCornerShape(12.dp))
                            .background(if (on) Color(0xFF323A16) else Color.White.copy(alpha = .04f))
                            .border(1.dp, if (on) SurveyGold else Color.White.copy(alpha = .12f), RoundedCornerShape(12.dp))
                            .clickable(enabled = busyId == null && !locked) {
                                when {
                                    on -> toggle(spot, on = true, share = false)
                                    spot.shared && observation.instant -> message = "インスタント投稿は共有できないため、メンバーのいる地点には入れられません。「編集」で名前とジャンルを入力して保存してください。"
                                    spot.shared && !observation.isShared -> confirmShareSpot = spot
                                    else -> toggle(spot, on = false, share = false)
                                }
                            }.padding(10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Box(Modifier.size(26.dp).clip(CircleShape).background(if (on) SurveyGold else Color.Transparent)
                            .border(2.dp, if (on) SurveyGold else Color.White.copy(alpha = .4f), CircleShape), contentAlignment = Alignment.Center) {
                            if (on) Text("✓", color = Color(0xFF20250E), fontWeight = FontWeight.ExtraBold)
                        }
                        Column(Modifier.padding(start = 10.dp)) {
                            Text(spot.name, color = SurveyGold, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                            Text("${spot.observationIds.size}件" + (km?.let { " · ここから${distanceLabel(it)}" } ?: "") +
                                (if (spot.shared) " · ${spot.shareLine}" else "") + if (busyId == spot.id) " · 変更しています…" else "",
                                color = SurveyMuted, fontSize = 11.sp)
                        }
                    }
                }
                OutlinedButton(colors = readableOutlinedButtonColors(), onClick = { creating = true }, modifier = Modifier.fillMaxWidth().padding(top = 12.dp)) {
                    Text("＋ 新しい地点を作って入れる")
                }
            }
        },
        confirmButton = { TextButton(colors = readableTextButtonColors(), onClick = onDismiss) { Text("閉じる") } },
    )
    if (creating) SurveySpotEditor(state, null, observation, ownRecords, locationPicker, onDone = { creating = false }, onDismiss = { creating = false })
    confirmShareSpot?.let { spot ->
        ShareForSurveyDialog(spot, 1, onConfirm = { confirmShareSpot = null; toggle(spot, on = false, share = true) }, onDismiss = { confirmShareSpot = null })
    }
}
