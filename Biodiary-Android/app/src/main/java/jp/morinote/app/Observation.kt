package jp.morinote.app

import java.util.Calendar

// <<< 自動生成: season（shared/definitions.mjs を直して node shared/sync.mjs で反映する。ここは直接直さない）
enum class Season(val label: String, val range: String) {
    SPRING("春", "3–5月"), SUMMER("夏", "6–8月"), AUTUMN("秋", "9–11月"), WINTER("冬", "12–2月");

    companion object {
        fun fromDate(timeMillis: Long): Season {
            val month = Calendar.getInstance().apply { timeInMillis = timeMillis }.get(Calendar.MONTH) + 1
            return when (month) {
                in 3..5 -> SPRING
                in 6..8 -> SUMMER
                in 9..11 -> AUTUMN
                else -> WINTER
            }
        }
    }
}
// >>> 自動生成ここまで: season

// <<< 自動生成: category（shared/definitions.mjs を直して node shared/sync.mjs で反映する。ここは直接直さない）
enum class LifeCategory(val label: String) {
    WOOD("木本"), HERB("草本"), BIRD("鳥類"), INSECT("昆虫"), MAMMAL("哺乳類"),
    FISH("魚類"), REPTILE("爬虫類"), AMPHIBIAN("両生類"), FUNGI("菌類"), CRUSTACEAN("甲殻類"),
    MOLLUSK("軟体動物"), ECHINODERM("棘皮動物"), CNIDARIAN("刺胞動物"), ANNELID("環形動物"), ARACHNID("クモ類"),
    OTHER("その他"),
    PLANT("植物（旧記録）"),
    LEGACY_REPTILE_AMPHIBIAN("爬虫類・両生類（旧記録）");

    companion object {
        val selectableEntries: List<LifeCategory>
            get() = entries.filterNot { it in setOf(PLANT, LEGACY_REPTILE_AMPHIBIAN) }

        fun fromStorage(value: String): LifeCategory = when (value) {
            "植物" -> PLANT
            "REPTILE_AMPHIBIAN" -> LEGACY_REPTILE_AMPHIBIAN
            "爬虫類・両生類" -> LEGACY_REPTILE_AMPHIBIAN
            else -> entries.firstOrNull { it.name == value || it.label == value } ?: OTHER
        }
    }
}
// >>> 自動生成ここまで: category

// <<< 自動生成: time-band（shared/definitions.mjs を直して node shared/sync.mjs で反映する。ここは直接直さない）
enum class TimeBand(val label: String) {
    MORNING("朝"), DAY("昼"), EVENING("夕方"), NIGHT("夜");

    companion object {
        fun fromDate(timeMillis: Long): TimeBand {
            val hour = Calendar.getInstance().apply { timeInMillis = timeMillis }.get(Calendar.HOUR_OF_DAY)
            return when (hour) {
                in 5..10 -> MORNING
                in 11..15 -> DAY
                in 16..18 -> EVENING
                else -> NIGHT
            }
        }
    }
}
// >>> 自動生成ここまで: time-band

// <<< 自動生成: species-relation（shared/definitions.mjs を直して node shared/sync.mjs で反映する。ここは直接直さない）
enum class SpeciesRelation(val label: String) {
    SUBSPECIES("亜種"), RELATED("近縁種"), HYBRID("交雑種"), SIMILAR("近似種");

    companion object {
        // 空や知らない値は「なし」（null）
        fun fromStorage(value: String): SpeciesRelation? = entries.firstOrNull { it.name == value }
    }
}
// >>> 自動生成ここまで: species-relation

data class Observation(
    val id: String,
    val name: String,
    val photoPath: String,
    val dateMillis: Long,
    val latitude: Double,
    val longitude: Double,
    val place: String = "",
    val comment: String = "",
    val category: LifeCategory = LifeCategory.OTHER,
    val species: String = "",
    val speciesScientificName: String = "",
    // 種との関係（亜種・近縁種など）。null は「なし」
    val speciesRelation: SpeciesRelation? = null,
    val genus: String = "",
    val family: String = "",
    val order: String = "",
    // Old versions stored free-form values here. ObservationStore migrates them to the legacy group.
    val tags: List<String> = emptyList(),
    val tagValues: Map<String, List<String>> = emptyMap(),
    val isShared: Boolean = false,
    val ownerAccountId: String = "",
    val ownerLoginName: String = "",
    val localAccountId: String = "",
    val locationPrivate: Boolean = false,
    val prefecture: String = "",
    val extraPhotoPaths: List<String> = emptyList(),
    val postedAt: Long = 0,
    val likeCount: Int = 0,
    val likedByMe: Boolean = false,
    // 推し写真：自分の記録にはいいねできない代わりに付ける印。並べ方で、いいねの次に優先する
    val oshi: Boolean = false,
    val remoteUpdatedAt: Long = 0,
    // インスタント投稿：カメラで撮った直後に、場所と日時だけで保存した記録。名前やジャンルを入れて保存し直すまで共有できない
    val instant: Boolean = false,
) {
    val season: Season get() = Season.fromDate(dateMillis)
    val photoPaths: List<String> get() = (listOf(photoPath) + extraPhotoPaths).take(4)
    // 画面に出す名前。インスタント投稿などで名前がないときは「名前未入力」
    val displayName: String get() = name.trim().ifBlank { "名前未入力" }
}
