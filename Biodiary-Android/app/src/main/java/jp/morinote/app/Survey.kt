package jp.morinote.app

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

// 定点調査の地点。記録は ID だけを持つ（共有していない記録は端末にしかないため）。ラズパイに保存する
internal data class SurveySpot(
    val id: String,
    val name: String,
    val memo: String,
    val latitude: Double?,
    val longitude: Double?,
    val observationIds: List<String>,
)

internal fun surveySpotFromJson(item: JSONObject): SurveySpot? {
    val id = item.optString("id")
    if (!id.matches(Regex("[A-Za-z0-9_-]{1,80}"))) return null
    val ids = item.optJSONArray("observationIds") ?: JSONArray()
    fun coordinate(name: String) = if (item.isNull(name)) null else item.optDouble(name).takeIf { !it.isNaN() }
    return SurveySpot(id, item.optString("name"), item.optString("memo"), coordinate("latitude"), coordinate("longitude"),
        (0 until ids.length()).map { ids.optString(it) }.filter(String::isNotBlank))
}

private fun SurveySpot.toJson() = JSONObject().apply {
    put("id", id); put("name", name); put("memo", memo)
    put("latitude", latitude ?: JSONObject.NULL); put("longitude", longitude ?: JSONObject.NULL)
    put("observationIds", JSONArray(observationIds))
}

// 地点の一覧と、その読み書き。サーバーに届かないときは、前に読んだ一覧（端末に残したもの）を出す
internal class SurveyState(context: Context, private val session: BiodiarySession) {
    private val prefs = context.getSharedPreferences("survey-spots", Context.MODE_PRIVATE)
    private val cacheKey = "spots_${session.accountId}"
    val spots = mutableStateListOf<SurveySpot>()
    var loaded by mutableStateOf(false)
        private set
    var loading by mutableStateOf(false)
        private set
    var error by mutableStateOf("")
        private set

    init {
        runCatching {
            val items = JSONArray(prefs.getString(cacheKey, "[]"))
            spots.addAll((0 until items.length()).mapNotNull { items.optJSONObject(it)?.let(::surveySpotFromJson) })
        }
    }

    private fun save() {
        prefs.edit().putString(cacheKey, JSONArray().apply { spots.forEach { put(it.toJson()) } }.toString()).apply()
    }

    private fun upsert(spot: SurveySpot) {
        val index = spots.indexOfFirst { it.id == spot.id }
        if (index >= 0) spots[index] = spot else spots.add(spot)
        save()
    }

    suspend fun refresh() {
        if (loading) return
        loading = true
        try {
            val fresh = BiodiaryApi.surveySpots(session)
            spots.clear(); spots.addAll(fresh); save()
            loaded = true; error = ""
        } catch (failure: Exception) {
            error = failure.message ?: "地点を読み込めませんでした"
        } finally {
            loading = false
        }
    }

    suspend fun create(name: String, memo: String, latitude: Double?, longitude: Double?): SurveySpot =
        BiodiaryApi.createSurveySpot(session, UUID.randomUUID().toString(), name, memo, latitude, longitude).also(::upsert)

    suspend fun update(spot: SurveySpot, name: String, memo: String, latitude: Double?, longitude: Double?): SurveySpot =
        BiodiaryApi.updateSurveySpot(session, spot.id, name, memo, latitude, longitude).also(::upsert)

    suspend fun delete(spot: SurveySpot) {
        BiodiaryApi.deleteSurveySpot(session, spot.id)
        spots.removeAll { it.id == spot.id }
        save()
    }

    suspend fun setRecord(spot: SurveySpot, observationId: String, add: Boolean): SurveySpot =
        BiodiaryApi.surveySpotRecord(session, spot.id, observationId, add).also(::upsert)
}

@Composable
internal fun rememberSurveyState(session: BiodiarySession?): SurveyState? {
    val context = LocalContext.current.applicationContext
    return remember(session?.accountId, session?.token) { session?.let { SurveyState(context, it) } }
}
