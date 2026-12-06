package jp.morinote.app

import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp

// 通信中のボタンの中身。押せない状態で薄くなるだけだと止まって見えるので、
// 回るマークと「〜中…」の文字を、薄くせずにはっきり出す。
@Composable
internal fun LoadingLabel(text: String, loading: Boolean, loadingText: String = text) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        if (loading) {
            CircularProgressIndicator(Modifier.size(16.dp), color = Color.White, strokeWidth = 2.dp)
            Spacer(Modifier.width(8.dp))
            Text(loadingText, color = Color.White)
        } else {
            Text(text)
        }
    }
}
