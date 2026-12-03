package jp.morinote.app

data class PrefectureCapital(val prefecture: String, val latitude: Double, val longitude: Double)

object PrefectureCapitals {
    // 座標は shared/prefectures.json から生成した SharedConfig.kt にあります。
    val all: List<PrefectureCapital> get() = SharedPrefectures.all

    fun find(name: String): PrefectureCapital? = all.firstOrNull { it.prefecture == name }
}

fun Observation.mapPoint(): PrefectureCapital =
    if (locationPrivate) PrefectureCapitals.find(prefecture)
        ?: PrefectureCapital("", latitude, longitude)
    else PrefectureCapital("", latitude, longitude)
