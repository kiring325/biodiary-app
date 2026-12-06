package jp.morinote.app

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Card
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.max

// 地名検索の候補。zoom は候補の範囲が地図に収まるくらいの拡大率
internal data class PlaceCandidate(val name: String, val detail: String, val latitude: Double, val longitude: Double, val zoom: Float)

// OpenStreetMap の地名検索（Nominatim）。利用規約に合わせ、検索ボタンを押したときだけ、1秒に1回までにする
internal object PlaceSearch {
    private const val ENDPOINT = "https://nominatim.openstreetmap.org/search"

    suspend fun search(query: String): List<PlaceCandidate> = withContext(Dispatchers.IO) {
        val address = ENDPOINT + "?format=jsonv2&limit=5&countrycodes=jp&accept-language=ja&q=" + URLEncoder.encode(query, "UTF-8")
        val connection = (URL(address).openConnection() as HttpURLConnection).apply {
            connectTimeout = 10_000
            readTimeout = 10_000
            setRequestProperty("Accept", "application/json")
            setRequestProperty("User-Agent", "Biodiary-Android/${BuildConfig.VERSION_NAME}")
        }
        try {
            check(connection.responseCode in 200..299) { "地名を検索できませんでした（${connection.responseCode}）" }
            val items = JSONArray(connection.inputStream.bufferedReader().use { it.readText() })
            (0 until items.length()).mapNotNull { index ->
                val item = items.optJSONObject(index) ?: return@mapNotNull null
                val latitude = item.optString("lat").toDoubleOrNull() ?: return@mapNotNull null
                val longitude = item.optString("lon").toDoubleOrNull() ?: return@mapNotNull null
                val display = item.optString("display_name")
                val name = item.optString("name").ifBlank { display.substringBefore(",") }.trim()
                // 表示名は「名前, 町, 市, 県, 郵便番号, 日本」の順なので、名前と国名・郵便番号を除いて短くする
                val detail = display.split(",").map { it.trim() }
                    .filter { it.isNotBlank() && it != name && it != "日本" && !it.matches(Regex("[0-9-]+")) }
                    .reversed().joinToString(" ")
                PlaceCandidate(name.ifBlank { query }, detail, latitude, longitude, zoomFor(item.optJSONArray("boundingbox")))
            }
        } finally {
            connection.disconnect()
        }
    }

    // 範囲（南・北・西・東）から、だいたい画面に収まる拡大率を出す
    private fun zoomFor(box: JSONArray?): Float {
        val south = box?.optString(0)?.toDoubleOrNull()
        val north = box?.optString(1)?.toDoubleOrNull()
        val west = box?.optString(2)?.toDoubleOrNull()
        val east = box?.optString(3)?.toDoubleOrNull()
        if (south == null || north == null || west == null || east == null) return 14f
        val span = max(max(east - west, (north - south) * 1.3), 0.002)
        return (floor(ln(360.0 / span) / ln(2.0)) + 0.5).toFloat().coerceIn(5f, 16f)
    }
}

// 地図の上の地名検索。候補が1つならそのまま移動し、複数なら候補を並べて選んでもらう
// floating=true は地図の上に浮かせるとき（地図が透けないよう、入力欄とボタンに暗い背景を付ける）。trailing は同じ行の右端に足すボタン
@Composable
internal fun PlaceSearchBar(
    onSelect: (PlaceCandidate) -> Unit,
    modifier: Modifier = Modifier,
    floating: Boolean = false,
    trailing: @Composable RowScope.() -> Unit = {},
) {
    val scope = rememberCoroutineScope()
    val focus = LocalFocusManager.current
    var query by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf("") }
    var candidates by remember { mutableStateOf<List<PlaceCandidate>>(emptyList()) }
    var lastSearchAt by remember { mutableLongStateOf(0L) }
    fun choose(candidate: PlaceCandidate) {
        candidates = emptyList(); message = ""
        onSelect(candidate)
    }
    fun runSearch() {
        val text = query.trim()
        if (text.isEmpty() || busy) return
        if (System.currentTimeMillis() - lastSearchAt < 1_100) { message = "少し待ってから、もう一度検索してください。"; return }
        lastSearchAt = System.currentTimeMillis()
        focus.clearFocus()
        busy = true; message = ""; candidates = emptyList()
        scope.launch {
            runCatching { PlaceSearch.search(text) }
                .onSuccess { found ->
                    when (found.size) {
                        0 -> message = "「$text」は見つかりませんでした。別の書き方で試してください。"
                        1 -> choose(found.first())
                        else -> candidates = found
                    }
                }
                .onFailure { message = it.message ?: "地名を検索できませんでした。通信状態を確認してください。" }
            busy = false
        }
    }
    Column(modifier.fillMaxWidth()) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(
                value = query, onValueChange = { query = it }, singleLine = true,
                placeholder = { Text("地名で地図を移動（例：高尾山）") },
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                keyboardActions = KeyboardActions(onSearch = { runSearch() }),
                colors = readableOutlinedTextFieldColors(),
                modifier = Modifier.weight(1f).then(
                    if (floating) Modifier.background(Color(0xF2181A14), RoundedCornerShape(4.dp)) else Modifier
                ),
            )
            Spacer(Modifier.width(if (floating) 6.dp else 8.dp))
            if (floating) {
                Button(
                    onClick = { runSearch() }, enabled = !busy && query.isNotBlank(),
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xF229301A), contentColor = Color.White,
                        disabledContainerColor = Color(0xE629301A), disabledContentColor = Color.White.copy(alpha = .6f)),
                    modifier = Modifier.heightIn(min = 52.dp),
                ) { LoadingLabel("検索", busy, "検索中…") }
            } else {
                OutlinedButton(onClick = { runSearch() }, enabled = !busy && query.isNotBlank(), colors = readableOutlinedButtonColors()) {
                    LoadingLabel("検索", busy, "検索中…")
                }
            }
            trailing()
        }
        if (message.isNotBlank()) {
            Text(message, style = MaterialTheme.typography.bodySmall, color = Color.White, modifier = Modifier.padding(top = 4.dp).then(
                if (floating) Modifier.background(Color(0xEE181A14), RoundedCornerShape(10.dp)).padding(horizontal = 11.dp, vertical = 7.dp) else Modifier
            ))
        }
        if (candidates.isNotEmpty()) {
            Card(
                modifier = Modifier.fillMaxWidth().padding(top = 6.dp),
                shape = RoundedCornerShape(12.dp),
                colors = CardDefaults.cardColors(containerColor = Color(0xFF141611), contentColor = Color.White),
            ) {
                Text("候補から選んでください", style = MaterialTheme.typography.labelSmall, color = Color(0xFFD9D917),
                    modifier = Modifier.padding(start = 14.dp, top = 10.dp, bottom = 2.dp))
                candidates.forEachIndexed { index, candidate ->
                    if (index > 0) HorizontalDivider(color = Color.White.copy(alpha = .12f))
                    Column(Modifier.fillMaxWidth().clickable(onClickLabel = "${candidate.name}へ移動") { choose(candidate) }
                        .padding(horizontal = 14.dp, vertical = 9.dp)) {
                        Text(candidate.name, style = MaterialTheme.typography.bodyMedium, color = Color.White)
                        if (candidate.detail.isNotBlank()) Text(candidate.detail, style = MaterialTheme.typography.bodySmall,
                            color = Color.White.copy(alpha = .75f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
                TextButton(onClick = { candidates = emptyList() }, colors = readableTextButtonColors(),
                    modifier = Modifier.align(Alignment.End)) { Text("閉じる") }
            }
        }
    }
}
