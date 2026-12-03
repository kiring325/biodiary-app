package jp.morinote.app

// Season / LifeCategory / TimeBand は shared/*.json から生成した SharedConfig.kt にあります。

data class Observation(
    val id: String,
    val name: String,
    val photoPath: String,
    val dateMillis: Long,
    val latitude: Double,
    val longitude: Double,
    val place: String = "",
    val comment: String = "",
    val category: LifeCategory = LifeCategory.DEFAULT,
    val species: String = "",
    val speciesScientificName: String = "",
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
    val remoteUpdatedAt: Long = 0,
) {
    val season: Season get() = Season.fromDate(dateMillis)
    val photoPaths: List<String> get() = (listOf(photoPath) + extraPhotoPaths).take(4)
}
