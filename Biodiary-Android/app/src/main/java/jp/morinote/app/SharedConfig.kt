// 自動生成ファイル: shared/*.json を編集して python3 scripts/sync_shared.py を実行してください。直接編集しないでください。
package jp.morinote.app

import java.util.Calendar

enum class LifeCategory(val label: String, val colorHex: String, val selectable: Boolean, val aliases: List<String>) {
    PLANT("植物", "#739B72", true, listOf()),
    BIRD("鳥類", "#7A94C2", true, listOf()),
    INSECT("昆虫", "#D99648", true, listOf()),
    MAMMAL("哺乳類", "#BB7797", true, listOf()),
    FISH("魚類", "#4DB6AC", true, listOf()),
    REPTILE("爬虫類", "#A0B85A", true, listOf()),
    AMPHIBIAN("両生類", "#6FC2D0", true, listOf()),
    FUNGI("菌類", "#AC8ACB", true, listOf()),
    OTHER("その他", "#A5A5A5", true, listOf()),
    LEGACY_REPTILE_AMPHIBIAN("爬虫類・両生類（旧記録）", "#BEB45E", false, listOf("REPTILE_AMPHIBIAN", "爬虫類・両生類"));

    companion object {
        val DEFAULT: LifeCategory get() = OTHER

        val selectableEntries: List<LifeCategory>
            get() = entries.filter { it.selectable }

        fun fromStorage(value: String): LifeCategory =
            entries.firstOrNull { it.name == value || it.label == value || value in it.aliases } ?: DEFAULT
    }
}

enum class Season(val label: String, val range: String, val months: List<Int>, val colorArgb: Long) {
    SPRING("春", "3–5月", listOf(3, 4, 5), 0xFFB86E81),
    SUMMER("夏", "6–8月", listOf(6, 7, 8), 0xFF42815E),
    AUTUMN("秋", "9–11月", listOf(9, 10, 11), 0xFFB8803D),
    WINTER("冬", "12–2月", listOf(12, 1, 2), 0xFF5D87A2);

    companion object {
        fun fromDate(timeMillis: Long): Season {
            val month = Calendar.getInstance().apply { timeInMillis = timeMillis }.get(Calendar.MONTH) + 1
            return entries.first { month in it.months }
        }
    }
}

enum class TimeBand(val label: String, val hours: List<Int>, val colorArgb: Long) {
    MORNING("朝", listOf(5, 6, 7, 8, 9, 10), 0xFFB88C37),
    DAY("昼", listOf(11, 12, 13, 14, 15), 0xFFC46E3A),
    EVENING("夕方", listOf(16, 17, 18), 0xFFAB5870),
    NIGHT("夜", listOf(19, 20, 21, 22, 23, 0, 1, 2, 3, 4), 0xFF4C5B7B);

    companion object {
        fun fromDate(timeMillis: Long): TimeBand {
            val hour = Calendar.getInstance().apply { timeInMillis = timeMillis }.get(Calendar.HOUR_OF_DAY)
            return entries.firstOrNull { hour in it.hours } ?: NIGHT
        }
    }
}

object ThemeColors {
    const val BACKGROUND: Long = 0xFF203620
    const val PANEL: Long = 0xFF3B663B
    const val NAVIGATION: Long = 0xFF232916
    const val SURFACE_DARK: Long = 0xFF141611
    const val DIALOG: Long = 0xFF121A00
    const val ACCENT: Long = 0xFFD9D917
}

object SharedPrefectures {
    val all: List<PrefectureCapital> = listOf(
        PrefectureCapital("北海道", 43.0618, 141.3545),
        PrefectureCapital("青森県", 40.8244, 140.74),
        PrefectureCapital("岩手県", 39.7036, 141.1527),
        PrefectureCapital("宮城県", 38.2682, 140.8694),
        PrefectureCapital("秋田県", 39.7186, 140.1024),
        PrefectureCapital("山形県", 38.2404, 140.3633),
        PrefectureCapital("福島県", 37.7503, 140.4676),
        PrefectureCapital("茨城県", 36.3418, 140.4468),
        PrefectureCapital("栃木県", 36.5658, 139.8836),
        PrefectureCapital("群馬県", 36.3911, 139.0608),
        PrefectureCapital("埼玉県", 35.8617, 139.6455),
        PrefectureCapital("千葉県", 35.6074, 140.1065),
        PrefectureCapital("東京都", 35.6895, 139.6917),
        PrefectureCapital("神奈川県", 35.4478, 139.6425),
        PrefectureCapital("新潟県", 37.9161, 139.0364),
        PrefectureCapital("富山県", 36.6953, 137.2113),
        PrefectureCapital("石川県", 36.5947, 136.6256),
        PrefectureCapital("福井県", 36.0652, 136.2216),
        PrefectureCapital("山梨県", 35.6642, 138.5684),
        PrefectureCapital("長野県", 36.6513, 138.181),
        PrefectureCapital("岐阜県", 35.3912, 136.7223),
        PrefectureCapital("静岡県", 34.9769, 138.3831),
        PrefectureCapital("愛知県", 35.1802, 136.9066),
        PrefectureCapital("三重県", 34.7303, 136.5086),
        PrefectureCapital("滋賀県", 35.0045, 135.8686),
        PrefectureCapital("京都府", 35.0212, 135.7556),
        PrefectureCapital("大阪府", 34.6863, 135.52),
        PrefectureCapital("兵庫県", 34.6913, 135.183),
        PrefectureCapital("奈良県", 34.6851, 135.8049),
        PrefectureCapital("和歌山県", 34.2261, 135.1675),
        PrefectureCapital("鳥取県", 35.5039, 134.2377),
        PrefectureCapital("島根県", 35.4723, 133.0505),
        PrefectureCapital("岡山県", 34.6551, 133.9195),
        PrefectureCapital("広島県", 34.3853, 132.4553),
        PrefectureCapital("山口県", 34.1859, 131.4714),
        PrefectureCapital("徳島県", 34.0658, 134.5593),
        PrefectureCapital("香川県", 34.3401, 134.0434),
        PrefectureCapital("愛媛県", 33.8416, 132.7657),
        PrefectureCapital("高知県", 33.5597, 133.5311),
        PrefectureCapital("福岡県", 33.6064, 130.4183),
        PrefectureCapital("佐賀県", 33.2494, 130.2988),
        PrefectureCapital("長崎県", 32.7503, 129.8779),
        PrefectureCapital("熊本県", 32.7898, 130.7417),
        PrefectureCapital("大分県", 33.2382, 131.6126),
        PrefectureCapital("宮崎県", 31.9111, 131.4239),
        PrefectureCapital("鹿児島県", 31.5602, 130.5581),
        PrefectureCapital("沖縄県", 26.2124, 127.6809),
    )
}
