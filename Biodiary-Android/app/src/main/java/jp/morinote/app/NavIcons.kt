package jp.morinote.app

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.addPathNodes
import androidx.compose.ui.unit.dp

// 下のメニューのアイコン。ブラウザ版（Biodiary-Web/index.html の .bottom-nav）の線のアイコンと同じ形
internal object NavIcons {
    // 円を SVG のパスの書き方にする（中心 cx, cy・半径 r）
    private fun circle(cx: Float, cy: Float, r: Float) =
        "M${cx - r},${cy}a$r,$r 0 1,0 ${r * 2},0a$r,$r 0 1,0 ${-r * 2},0"

    private fun lineIcon(name: String, vararg paths: String): ImageVector =
        ImageVector.Builder(name = name, defaultWidth = 24.dp, defaultHeight = 24.dp, viewportWidth = 24f, viewportHeight = 24f).apply {
            paths.forEach { path ->
                addPath(
                    pathData = addPathNodes(path),
                    fill = null,
                    stroke = SolidColor(Color.Black), // 色は Icon の tint で付く
                    strokeLineWidth = 1.8f,
                    strokeLineCap = StrokeCap.Round,
                    strokeLineJoin = StrokeJoin.Round,
                )
            }
        }.build()

    val Map: ImageVector by lazy {
        lineIcon("map", "M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z", circle(12f, 10f, 2.4f))
    }
    val Calendar: ImageVector by lazy {
        lineIcon(
            "calendar",
            "M6 5h12a2.5 2.5 0 0 1 2.5 2.5V18a2.5 2.5 0 0 1-2.5 2.5H6A2.5 2.5 0 0 1 3.5 18V7.5A2.5 2.5 0 0 1 6 5z",
            "M3.5 10h17M8 3v4M16 3v4M8 14h2.5M13.5 14h2.5M8 17.2h2.5",
        )
    }
    val Survey: ImageVector by lazy {
        lineIcon("survey", circle(12f, 12f, 7.5f), circle(12f, 12f, 2.6f), "M12 2v3M12 19v3M2 12h3M19 12h3")
    }
    val Book: ImageVector by lazy {
        lineIcon("book", "M4 19V5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21.5", "M4 21.5A2.5 2.5 0 0 1 6.5 19", "M9 8h7M9 11.5h5")
    }
    val Community: ImageVector by lazy {
        lineIcon("community", circle(9f, 8f, 3.2f), "M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5", circle(17f, 9f, 2.5f), "M16.5 14.6c2.6.2 4.5 2.1 4.5 4.9")
    }
    val Account: ImageVector by lazy {
        lineIcon("account", circle(12f, 12f, 9.5f), circle(12f, 10f, 3.2f), "M6 19c1.3-2.4 3.4-3.6 6-3.6s4.7 1.2 6 3.6")
    }
}
