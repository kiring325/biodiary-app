package jp.morinote.app

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import java.io.File
import java.util.Locale
import kotlin.math.asin
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt

// 地図の下の一覧（スマホは下から引き出すシート、幅の広い端末は左の一覧）で出す中身
internal enum class MapSheetPane { RECORDS, FILTERS }

// 地図の上に重なっている部品の大きさ（dp）。拡大ボタンや帰属表示をずらし、選んだ記録を見えている範囲に出すのに使う
internal data class MapInsets(val top: Float = 0f, val right: Float = 0f, val bottom: Float = 0f, val left: Float = 0f)

// 地図をその記録の場所へ動かす頼み。写真ピンを見えている範囲の真ん中に出す。zoomIn=true は少なくとも12まで拡大する。
// fit があれば、その場所（緯度・経度）がすべて見えるように動かす
internal data class MapReveal(val latitude: Double, val longitude: Double, val zoomIn: Boolean, val fit: List<Pair<Double, Double>> = emptyList(), val seq: Long = System.nanoTime())

// 2点の距離（km）
internal fun distanceKm(lat1: Double, lng1: Double, lat2: Double, lng2: Double): Double {
    val rad = Math.PI / 180
    val dLat = (lat2 - lat1) * rad
    val dLng = (lng2 - lng1) * rad
    val h = sin(dLat / 2).let { it * it } + cos(lat1 * rad) * cos(lat2 * rad) * sin(dLng / 2).let { it * it }
    return 12742 * asin(min(1.0, sqrt(h)))
}

internal fun distanceLabel(km: Double): String = when {
    km < 1 -> "${(km * 100).roundToInt() * 10}m"
    km < 10 -> String.format(Locale.JAPAN, "%.1fkm", km)
    else -> String.format(Locale.JAPAN, "%,dkm", km.roundToInt())
}

// 一覧の1行：写真・名前・ジャンルと日時・共有者や場所・（ピンを選んでいるときは）距離
@Composable
internal fun MapRecordRow(
    photoPath: String,
    title: String,
    subtitle: String,
    detail: String,
    distance: String?,
    frameColor: Color,
    onClick: () -> Unit,
) {
    Column {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 72.dp).clickable(onClickLabel = "${title}を選ぶ", onClick = onClick).padding(vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(Modifier.size(54.dp).clip(RoundedCornerShape(11.dp)).border(2.dp, frameColor, RoundedCornerShape(11.dp))) {
                if (photoPath.isNotBlank()) AsyncImage(
                    model = File(photoPath), contentDescription = null, contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize(),
                ) else Text("🌿", modifier = Modifier.align(Alignment.Center))
            }
            Spacer(Modifier.width(11.dp))
            Column(Modifier.weight(1f)) {
                Text(title, style = MaterialTheme.typography.titleSmall, color = Color.White, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(subtitle, style = MaterialTheme.typography.bodySmall, color = Color.White.copy(alpha = .85f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (detail.isNotBlank()) Text(detail, style = MaterialTheme.typography.bodySmall, color = Color.White.copy(alpha = .85f), maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            if (distance != null) Text(distance, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.Bold,
                color = Color(0xFFD9D917), modifier = Modifier.padding(start = 8.dp))
        }
        HorizontalDivider(color = Color.White.copy(alpha = .09f))
    }
}

// 地図の上に出す、使っている絞り込み（「夏 ×」）。押すとその絞り込みを外す
@Composable
internal fun ActiveFilterChip(label: String, tint: Color, onRemove: () -> Unit) {
    Surface(
        onClick = onRemove,
        shape = RoundedCornerShape(50),
        color = Color(0xF0181A14),
        contentColor = Color.White,
        border = BorderStroke(1.5.dp, tint),
        shadowElevation = 3.dp,
    ) {
        Row(Modifier.padding(start = 12.dp, end = 10.dp, top = 6.dp, bottom = 6.dp), verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(label, style = MaterialTheme.typography.labelLarge)
            Text("×", style = MaterialTheme.typography.labelLarge, color = Color.White.copy(alpha = .85f))
        }
    }
}

// ---- 地図のピンのまとめ ----
// 250m 以内の記録は1つのピンにまとめる。priority で先に来るもの（いいねの多いもの、同じなら新しいもの）が写真に出る
internal const val CLUSTER_METERS = 250.0

internal class PinCluster<T>(val top: T, val members: List<T>)

internal fun <T> clusterByDistance(
    items: List<T>,
    latitude: (T) -> Double,
    longitude: (T) -> Double,
    priority: Comparator<T>,
    meters: Double = CLUSTER_METERS,
): List<PinCluster<T>> {
    val sorted = items.sortedWith(priority)
    val used = BooleanArray(sorted.size)
    val latSpan = meters / 111_320.0
    val clusters = mutableListOf<PinCluster<T>>()
    sorted.forEachIndexed { index, top ->
        if (used[index]) return@forEachIndexed
        used[index] = true
        val lat = latitude(top)
        val lng = longitude(top)
        val members = mutableListOf(top)
        for (other in index + 1 until sorted.size) {
            if (used[other]) continue
            val otherLat = latitude(sorted[other])
            if (kotlin.math.abs(otherLat - lat) > latSpan) continue
            if (distanceKm(lat, lng, otherLat, longitude(sorted[other])) * 1000 <= meters) {
                used[other] = true
                members += sorted[other]
            }
        }
        clusters += PinCluster(top, members)
    }
    return clusters
}
