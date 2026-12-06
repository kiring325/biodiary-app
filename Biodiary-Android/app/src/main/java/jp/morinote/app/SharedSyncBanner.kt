package jp.morinote.app

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp

private val BannerGold = Color(0xFFD9D917)
private val BannerBackground = Color(0xFF323A16)

// 地図・図鑑の上に出す、共有記録の新着のお知らせ。
// 同期中は回るマーク、新着があれば「今すぐ同期」、失敗したら「もう一度読み込む」を出す。
@Composable
internal fun SharedSyncBanner(
    running: Boolean,
    automatic: Boolean,
    failed: Boolean,
    updates: SharedUpdateCheck?,
    onSyncNow: () -> Unit,
) {
    val pending = updates?.pending == true
    if (!running && !failed && !pending) return
    Card(
        modifier = Modifier.fillMaxWidth().padding(start = 12.dp, end = 12.dp, top = 10.dp),
        shape = RoundedCornerShape(12.dp),
        colors = CardDefaults.cardColors(containerColor = BannerBackground, contentColor = Color.White),
        border = BorderStroke(1.dp, BannerGold),
    ) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            if (running) {
                CircularProgressIndicator(Modifier.size(16.dp), color = BannerGold, strokeWidth = 2.dp)
                Spacer(Modifier.width(10.dp))
                Text(
                    if (automatic) "みんなの共有記録を読み込んでいます…" else "共有記録を同期しています…",
                    style = MaterialTheme.typography.bodyMedium, color = Color.White,
                    modifier = Modifier.padding(vertical = 10.dp),
                )
            } else {
                val text = when {
                    failed -> "共有記録を読み込めませんでした。"
                    updates != null && updates.changed > 0 -> "新しい共有記録が${updates.changed}件${if (updates.more) "以上" else ""}あります"
                    else -> "共有記録に変更があります"
                }
                Text(text, style = MaterialTheme.typography.bodyMedium, color = Color.White, modifier = Modifier.weight(1f))
                Spacer(Modifier.width(8.dp))
                Button(
                    onClick = onSyncNow,
                    colors = ButtonDefaults.buttonColors(containerColor = BannerGold, contentColor = Color(0xFF21240E)),
                ) { Text(if (failed) "もう一度読み込む" else "今すぐ同期") }
            }
        }
    }
}
