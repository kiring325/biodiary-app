package jp.morinote.app

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.animateScrollBy
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch

private val NavBackground = Color(0xFF232916)
private val NavGold = Color(0xFFD9D917)
private val NavMuted = Color(0xFFDBE2D5)

internal class NavEntry(val label: String, val icon: ImageVector, val selected: Boolean, val onClick: () -> Unit)

// 下のメニュー。6つあるので、狭い画面では横に送れるようにし、隠れている側に矢印を出す（ブラウザ版と同じ）
@Composable
internal fun ScrollableNavigationBar(entries: List<NavEntry>) {
    val scroll = rememberScrollState()
    val scope = rememberCoroutineScope()
    val density = LocalDensity.current
    Surface(color = NavBackground, contentColor = Color.White) {
        BoxWithConstraints(Modifier.fillMaxWidth().windowInsetsPadding(WindowInsets.navigationBars).height(64.dp)) {
            val itemWidth = maxOf(maxWidth / entries.size, 68.dp)
            val itemPx = with(density) { itemWidth.toPx() }
            val viewPx = with(density) { maxWidth.toPx() }
            val selectedIndex = entries.indexOfFirst { it.selected }
            // 選んだ項目が隠れていたら、見えるところまで送る
            LaunchedEffect(selectedIndex, itemPx, viewPx) {
                if (selectedIndex < 0) return@LaunchedEffect
                val left = selectedIndex * itemPx
                val right = left + itemPx
                when {
                    left < scroll.value -> scroll.animateScrollTo(left.toInt())
                    right > scroll.value + viewPx -> scroll.animateScrollTo((right - viewPx).toInt())
                }
            }
            Row(Modifier.fillMaxWidth().fillMaxHeight().horizontalScroll(scroll), horizontalArrangement = Arrangement.Center) {
                entries.forEach { entry ->
                    Column(
                        Modifier.width(itemWidth).fillMaxHeight()
                            .selectable(selected = entry.selected, role = Role.Tab, onClick = entry.onClick),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.Center,
                    ) {
                        val tint = if (entry.selected) NavGold else NavMuted
                        Box(
                            Modifier.size(width = 52.dp, height = 28.dp)
                                .background(if (entry.selected) Color.White.copy(alpha = .14f) else Color.Transparent, RoundedCornerShape(14.dp)),
                            contentAlignment = Alignment.Center,
                        ) { Icon(entry.icon, contentDescription = null, tint = tint) }
                        Text(
                            entry.label, color = tint, fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Clip,
                            fontWeight = if (entry.selected) FontWeight.Bold else FontWeight.Normal,
                            modifier = Modifier.padding(top = 3.dp),
                        )
                    }
                }
            }
            NavArrow(
                text = "‹", description = "メニューを左へ送る", visible = scroll.value > 0, alignLeft = true,
                modifier = Modifier.align(Alignment.CenterStart),
            ) { scope.launch { scroll.animateScrollBy(-viewPx * .6f) } }
            NavArrow(
                text = "›", description = "メニューを右へ送る", visible = scroll.value < scroll.maxValue, alignLeft = false,
                modifier = Modifier.align(Alignment.CenterEnd),
            ) { scope.launch { scroll.animateScrollBy(viewPx * .6f) } }
        }
    }
}

@Composable
private fun NavArrow(text: String, description: String, visible: Boolean, alignLeft: Boolean, modifier: Modifier, onClick: () -> Unit) {
    val alpha by animateFloatAsState(if (visible) 1f else 0f, label = "navArrow")
    if (alpha == 0f) return
    val fade = listOf(NavBackground, NavBackground, NavBackground.copy(alpha = 0f))
    Box(
        modifier.width(32.dp).fillMaxHeight().alpha(alpha)
            .background(Brush.horizontalGradient(if (alignLeft) fade else fade.reversed()))
            .clickable(enabled = visible, onClick = onClick)
            .semantics { contentDescription = description },
        contentAlignment = if (alignLeft) Alignment.CenterStart else Alignment.CenterEnd,
    ) {
        Text(text, color = NavGold, fontSize = 26.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(horizontal = 6.dp))
    }
}
