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

// 地点を作った人・メンバー。accountId は BD- から始まるアカウントID
internal data class SurveyPerson(val accountId: String, val displayName: String, val loginName: String) {
    val name: String get() = displayName.ifBlank { loginName }.ifBlank { "メンバー" }
}

// 定点調査の地点。記録は ID だけを持つ（共有していない記録は端末にしかないため）。ラズパイに保存する
// 作った人はコミュニティのメンバーを招待でき（members）、メンバーは自分の記録を入れられる
internal data class SurveySpot(
    val id: String,
    val name: String,
    val memo: String,
    val latitude: Double?,
    val longitude: Double?,
    val observationIds: List<String>,
    // 前の版で端末に残した地点には isOwner がないので、自分の地点として扱う
    val isOwner: Boolean = true,
    val owner: SurveyPerson? = null,
    val members: List<SurveyPerson> = emptyList(),
    // 記録ごとに、入れた人のアカウントID
    val addedBy: Map<String, String> = emptyMap(),
) {
    val shared: Boolean get() = !isOwner || members.isNotEmpty()
    val ownerName: String get() = owner?.name ?: "作った人"
    // 作った人はどの記録でも外せる。メンバーは自分の入れた記録だけ
    fun canRemove(observationId: String, accountId: String) = isOwner || addedBy[observationId] == accountId
    val shareLine: String get() = if (!shared) "" else if (isOwner) "共有中 · ${members.size + 1}人" else "${ownerName}さんの地点 · ${members.size + 1}人"
}

private fun surveyPersonFromJson(item: JSONObject?): SurveyPerson? {
    val accountId = item?.optString("accountId").orEmpty()
    if (item == null || accountId.isBlank()) return null
    return SurveyPerson(accountId, item.optString("displayName"), item.optString("loginName"))
}

private fun SurveyPerson.toJson() = JSONObject().apply { put("accountId", accountId); put("displayName", displayName); put("loginName", loginName) }

internal fun surveySpotFromJson(item: JSONObject): SurveySpot? {
    val id = item.optString("id")
    if (!id.matches(Regex("[A-Za-z0-9_-]{1,80}"))) return null
    val ids = item.optJSONArray("observationIds") ?: JSONArray()
    fun coordinate(name: String) = if (item.isNull(name)) null else item.optDouble(name).takeIf { !it.isNaN() }
    val members = item.optJSONArray("members") ?: JSONArray()
    val addedBy = item.optJSONObject("addedBy")
    return SurveySpot(id, item.optString("name"), item.optString("memo"), coordinate("latitude"), coordinate("longitude"),
        (0 until ids.length()).map { ids.optString(it) }.filter(String::isNotBlank),
        isOwner = item.optBoolean("isOwner", true),
        owner = surveyPersonFromJson(item.optJSONObject("owner")),
        members = (0 until members.length()).mapNotNull { surveyPersonFromJson(members.optJSONObject(it)) },
        addedBy = addedBy?.keys()?.asSequence()?.associateWith { addedBy.optString(it) }.orEmpty())
}

private fun SurveySpot.toJson() = JSONObject().apply {
    put("id", id); put("name", name); put("memo", memo)
    put("latitude", latitude ?: JSONObject.NULL); put("longitude", longitude ?: JSONObject.NULL)
    put("observationIds", JSONArray(observationIds))
    put("isOwner", isOwner)
    owner?.let { put("owner", it.toJson()) }
    put("members", JSONArray().apply { members.forEach { put(it.toJson()) } })
    put("addedBy", JSONObject(addedBy))
}

// 地点の一覧と、その読み書き。サーバーに届かないときは、前に読んだ一覧（端末に残したもの）を出す
internal class SurveyState(context: Context, private val session: BiodiarySession) {
    private val prefs = context.getSharedPreferences("survey-spots", Context.MODE_PRIVATE)
    private val cacheKey = "spots_${session.accountId}"
    val spots = mutableStateListOf<SurveySpot>()
    val accountId: String get() = session.accountId
    // 調査の画面から記録を共有する処理と、招待に使うコミュニティのメンバー。MainActivity が渡す
    var shareRecords: suspend (List<Observation>) -> Unit = { throw IllegalStateException("記録を共有できませんでした") }
    var communityMembers by mutableStateOf<List<CommunityMember>>(emptyList())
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

    suspend fun invite(spot: SurveySpot, accountId: String): SurveySpot =
        requireNotNull(BiodiaryApi.surveySpotMember(session, spot.id, accountId, add = true)).also(::upsert)

    suspend fun removeMember(spot: SurveySpot, accountId: String): SurveySpot =
        requireNotNull(BiodiaryApi.surveySpotMember(session, spot.id, accountId, add = false)).also(::upsert)

    // メンバーが自分で抜ける。抜けた地点は一覧から消える
    suspend fun leave(spot: SurveySpot) {
        BiodiaryApi.surveySpotMember(session, spot.id, session.accountId, add = false)
        spots.removeAll { it.id == spot.id }
        save()
    }
}

@Composable
internal fun rememberSurveyState(session: BiodiarySession?): SurveyState? {
    val context = LocalContext.current.applicationContext
    return remember(session?.accountId, session?.token) { session?.let { SurveyState(context, it) } }
}
