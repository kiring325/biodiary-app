package jp.morinote.app

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.path
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.currentStateAsState
import coil3.compose.AsyncImage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@Composable
internal fun NotificationBell(session: BiodiarySession?, members: List<CommunityMember>, onObservation: (Observation) -> Unit,
    onSurveySpot: (String) -> Unit = {}) {
    key(session?.token) { NotificationBellContent(session, members, onObservation, onSurveySpot) }
}

@Composable
private fun NotificationBellContent(session: BiodiarySession?, members: List<CommunityMember>, onObservation: (Observation) -> Unit,
    onSurveySpot: (String) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val lifecycleState by LocalLifecycleOwner.current.lifecycle.currentStateAsState()
    var open by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var loaded by remember { mutableStateOf(false) }
    var unread by remember { mutableStateOf(0) }
    // 運営からのお知らせ（いいね・コメントとは別に数える）
    var announcementUnread by remember { mutableStateOf(0) }
    var announcements by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var openAnnouncement by remember { mutableStateOf<Long?>(null) }
    // 調査の地点への招待（押すとその地点のページを開く）
    var surveyInviteUnread by remember { mutableStateOf(0) }
    var surveyInvites by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    val totalUnread = unread + announcementUnread + surveyInviteUnread
    var newest by remember { mutableLongStateOf(0) }
    var before by remember { mutableStateOf<Long?>(null) }
    var rows by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var error by remember { mutableStateOf("") }
    val currentOnObservation by rememberUpdatedState(onObservation)
    val currentOnSurveySpot by rememberUpdatedState(onSurveySpot)
    val gold = Color(0xFFD9D917)
    val bell = remember {
        ImageVector.Builder("通知", 24.dp, 24.dp, 24f, 24f).apply {
            path(fill = SolidColor(Color.White)) {
                moveTo(12f, 22f); curveTo(13.1f, 22f, 14f, 21.1f, 14f, 20f)
                lineTo(10f, 20f); curveTo(10f, 21.1f, 10.9f, 22f, 12f, 22f); close()
                moveTo(18f, 16f); lineTo(18f, 10f); curveTo(18f, 6.9f, 16.4f, 4.4f, 13.5f, 3.7f)
                lineTo(13.5f, 3f); curveTo(13.5f, 2.2f, 12.8f, 1.5f, 12f, 1.5f)
                curveTo(11.2f, 1.5f, 10.5f, 2.2f, 10.5f, 3f); lineTo(10.5f, 3.7f)
                curveTo(7.6f, 4.4f, 6f, 6.9f, 6f, 10f); lineTo(6f, 16f); lineTo(4f, 18f)
                lineTo(4f, 19f); lineTo(20f, 19f); lineTo(20f, 18f); close()
            }
        }.build()
    }

    fun applyCounts(response: JSONObject) {
        unread = response.optInt("unreadCount").coerceAtLeast(0)
        announcementUnread = response.optInt("announcementUnreadCount").coerceAtLeast(0)
        surveyInviteUnread = response.optInt("surveyInviteUnreadCount").coerceAtLeast(0)
    }

    suspend fun load(cursor: Long? = null) {
        if (session?.communityMember != true || busy) return
        busy = true; error = ""
        try {
            val response = BiodiaryApi.notifications(session, cursor)
            val array = response.optJSONArray("notifications")
            val page = (0 until (array?.length() ?: 0)).mapNotNull { array?.optJSONObject(it) }
            rows = (if (cursor == null) page else rows + page).distinctBy { it.getLong("id") }
            applyCounts(response)
            if (cursor == null) response.optJSONArray("announcements")?.let { list ->
                announcements = (0 until list.length()).mapNotNull { list.optJSONObject(it) }
            }
            if (cursor == null) response.optJSONArray("surveyInvites")?.let { list ->
                surveyInvites = (0 until list.length()).mapNotNull { list.optJSONObject(it) }
            }
            newest = response.optLong("newestId")
            before = response.optLong("nextBefore").takeIf { response.optBoolean("hasMore") && it > 0 }
            loaded = true
        } catch (e: CancellationException) { throw e }
        catch (e: Exception) { error = e.message ?: "通知を取得できませんでした" }
        finally { busy = false }
    }

    LaunchedEffect(session?.token, session?.communityMember, lifecycleState) {
        if (session?.communityMember != true || !lifecycleState.isAtLeast(Lifecycle.State.RESUMED)) return@LaunchedEffect
        while (true) {
            if (!open) load()
            delay(60_000)
        }
    }

    IconButton(onClick = { open = true; scope.launch { load() } }) {
        BadgedBox(badge = {
            if (totalUnread > 0) Badge(containerColor = Color(0xFFCE4242), contentColor = Color.White) {
                Text(if (totalUnread > 99) "99+" else "$totalUnread")
            }
        }) { Icon(bell, contentDescription = "通知を開く・未読${totalUnread}件", tint = Color.White) }
    }
    if (!open) return
    AlertDialog(
        onDismissRequest = { if (!busy) open = false },
        title = { Text("通知") },
        text = {
            Column(Modifier.fillMaxWidth().heightIn(max = 540.dp)) {
                if (session?.communityMember != true) {
                    Text(if (session == null) "ログインすると通知を確認できます。" else "コミュニティに参加すると、コメント・返信・いいねの通知を確認できます。")
                } else {
                    Text("未読${totalUnread}件", style = MaterialTheme.typography.bodySmall)
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        TextButton(colors = readableTextButtonColors(), enabled = !busy, onClick = { scope.launch { load() } }) { Text("更新") }
                        TextButton(colors = readableTextButtonColors(), enabled = !busy && ((unread > 0 && newest > 0) || announcementUnread > 0 || surveyInviteUnread > 0), onClick = {
                            scope.launch {
                                busy = true; error = ""
                                val snapshot = newest
                                try {
                                    val result = BiodiaryApi.readNotifications(session, throughId = snapshot)
                                    applyCounts(result)
                                    announcements = announcements.map { JSONObject(it.toString()).put("read", true) }
                                    surveyInvites = surveyInvites.map { JSONObject(it.toString()).put("read", true) }
                                    rows = rows.map { if (it.getLong("id") <= snapshot) JSONObject(it.toString()).put("read", true) else it }
                                } catch (e: CancellationException) { throw e }
                                catch (e: Exception) { error = e.message ?: "既読にできませんでした" }
                                finally { busy = false }
                            }
                        }) { Text("すべて既読にする") }
                    }
                    if (busy) LinearProgressIndicator(Modifier.fillMaxWidth(), color = Color.White)
                    if (error.isNotBlank()) Text(error, color = Color(0xFFFF9B9B), style = MaterialTheme.typography.bodySmall)
                    if (loaded && rows.isEmpty() && announcements.isEmpty() && surveyInvites.isEmpty() && !busy) Text("通知はまだありません。")
                    LazyColumn(Modifier.fillMaxWidth().heightIn(max = 410.dp)) {
                        items(announcements, key = { "announcement-" + it.getLong("id") }) { item ->
                            val id = item.getLong("id")
                            val read = item.optBoolean("read")
                            val expanded = openAnnouncement == id
                            Column(Modifier.fillMaxWidth().padding(vertical = 5.dp).clip(MaterialTheme.shapes.medium)
                                .background(if (read) gold.copy(alpha = .06f) else gold.copy(alpha = .16f))
                                .clickable(enabled = !busy, onClickLabel = if (expanded) "お知らせを閉じる" else "お知らせの全文を表示") {
                                    openAnnouncement = if (expanded) null else id
                                    if (!read) scope.launch {
                                        announcements = announcements.map { if (it.getLong("id") == id) JSONObject(it.toString()).put("read", true) else it }
                                        try { applyCounts(BiodiaryApi.readNotifications(session, announcementIds = listOf(id))) }
                                        catch (e: CancellationException) { throw e }
                                        catch (e: Exception) {
                                            announcements = announcements.map { if (it.getLong("id") == id) JSONObject(it.toString()).put("read", false) else it }
                                            error = e.message ?: "お知らせを既読にできませんでした"
                                        }
                                    }
                                }.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Text("お知らせ", color = Color(0xFF21240E), style = MaterialTheme.typography.labelSmall,
                                        modifier = Modifier.clip(CircleShape).background(gold).padding(horizontal = 8.dp, vertical = 2.dp))
                                    Spacer(Modifier.weight(1f))
                                    if (!read) Box(Modifier.size(7.dp).clip(CircleShape).background(gold))
                                }
                                Text(item.optString("title"), style = MaterialTheme.typography.titleSmall)
                                val body = item.optString("body")
                                if (expanded) Text(body, style = MaterialTheme.typography.bodySmall)
                                else Text(body.replace(Regex("\\s+"), " "), style = MaterialTheme.typography.bodySmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                Text(SimpleDateFormat("M/d HH:mm", Locale.JAPAN).format(Date(item.optLong("createdAt"))) +
                                    if (expanded) "" else "・タップで全文を表示", style = MaterialTheme.typography.labelSmall)
                            }
                        }
                        items(surveyInvites, key = { "survey-invite-" + it.getLong("id") }) { item ->
                            val id = item.getLong("id")
                            val read = item.optBoolean("read")
                            val actor = item.optJSONObject("actor") ?: JSONObject()
                            val member = members.firstOrNull { it.accountId == actor.optString("accountId") }
                            val name = member?.displayName?.takeIf(String::isNotBlank) ?: actor.optString("displayName").ifBlank { actor.optString("loginName", "メンバー") }
                            Row(Modifier.fillMaxWidth().background(if (read) Color.Transparent else gold.copy(alpha = .08f))
                                .clickable(enabled = !busy, onClickLabel = "招待された地点を開く") {
                                    if (!read) scope.launch {
                                        surveyInvites = surveyInvites.map { if (it.getLong("id") == id) JSONObject(it.toString()).put("read", true) else it }
                                        surveyInviteUnread = (surveyInviteUnread - 1).coerceAtLeast(0)
                                        try { applyCounts(BiodiaryApi.readNotifications(session, surveyInviteIds = listOf(id))) }
                                        catch (e: CancellationException) { throw e }
                                        catch (e: Exception) { error = e.message ?: "招待を既読にできませんでした" }
                                    }
                                    open = false
                                    currentOnSurveySpot(item.optString("spotId"))
                                }.padding(vertical = 10.dp, horizontal = 4.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                Box(Modifier.size(32.dp).clip(CircleShape).background(Color(0xFF3B663B)), contentAlignment = Alignment.Center) {
                                    if (member?.avatarPath?.let { File(it).isFile } == true) AsyncImage(File(member.avatarPath), null,
                                        contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
                                    else Text(name.firstOrNull()?.uppercase() ?: "?")
                                }
                                Column(Modifier.weight(1f)) {
                                    Text("${name}さんが調査の地点に招待しました", style = MaterialTheme.typography.bodySmall)
                                    Text(item.optString("spotName"), color = gold, style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Text(SimpleDateFormat("M/d HH:mm", Locale.JAPAN).format(Date(item.optLong("createdAt"))) + "・タップで地点を開く",
                                        style = MaterialTheme.typography.labelSmall)
                                }
                                if (!read) Box(Modifier.padding(top = 6.dp).size(7.dp).clip(CircleShape).background(gold))
                            }
                            HorizontalDivider(color = Color.White.copy(alpha = .12f))
                        }
                        items(rows, key = { it.getLong("id") }) { item ->
                            val actor = item.optJSONObject("actor") ?: JSONObject()
                            val member = members.firstOrNull { it.accountId == actor.optString("accountId") }
                            val name = member?.displayName?.takeIf(String::isNotBlank) ?: actor.optString("displayName").ifBlank { actor.optString("loginName", "メンバー") }
                            val kind = item.optString("kind")
                            val text = when (kind) {
                                "like" -> "${name}さんがあなたの投稿にいいねしました"
                                "reply" -> "${name}さんがあなたのコメントに返信しました"
                                else -> "${name}さんがあなたの投稿にコメントしました"
                            }
                            Row(Modifier.fillMaxWidth().background(if (item.optBoolean("read")) Color.Transparent else gold.copy(alpha = .08f))
                                .clickable(enabled = !busy, onClickLabel = "通知の投稿を開く") {
                                    scope.launch {
                                        busy = true; error = ""
                                        try {
                                            val observation = BiodiaryApi.sharedObservation(context, session, item.getString("observationId"))
                                            val result = BiodiaryApi.readNotifications(session, ids = listOf(item.getLong("id")))
                                            applyCounts(result)
                                            rows = rows.map { if (it.getLong("id") == item.getLong("id")) JSONObject(it.toString()).put("read", true) else it }
                                            open = false
                                            currentOnObservation(observation)
                                        } catch (e: CancellationException) { throw e }
                                        catch (e: Exception) { error = e.message ?: "投稿を開けませんでした" }
                                        finally { busy = false }
                                    }
                                }.padding(vertical = 10.dp, horizontal = 4.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                Box(Modifier.size(32.dp).clip(CircleShape).background(Color(0xFF3B663B)), contentAlignment = Alignment.Center) {
                                    if (member?.avatarPath?.let { File(it).isFile } == true) AsyncImage(File(member.avatarPath), null,
                                        contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
                                    else Text(name.firstOrNull()?.uppercase() ?: "?")
                                }
                                Column(Modifier.weight(1f)) {
                                    Text(text, style = MaterialTheme.typography.bodySmall)
                                    Text(item.optString("observationName"), color = gold, style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    if (item.optString("commentBody").isNotBlank()) Text(item.optString("commentBody"), style = MaterialTheme.typography.bodySmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                    Text(SimpleDateFormat("M/d HH:mm", Locale.JAPAN).format(Date(item.optLong("createdAt"))), style = MaterialTheme.typography.labelSmall)
                                }
                                if (!item.optBoolean("read")) Box(Modifier.padding(top = 6.dp).size(7.dp).clip(CircleShape).background(gold))
                            }
                            HorizontalDivider(color = Color.White.copy(alpha = .12f))
                        }
                        if (before != null) item {
                            TextButton(colors = readableTextButtonColors(), enabled = !busy, onClick = { scope.launch { load(before) } }, modifier = Modifier.fillMaxWidth()) { Text("以前の通知を読み込む") }
                        }
                    }
                }
            }
        },
        confirmButton = { TextButton(colors = readableTextButtonColors(), enabled = !busy, onClick = { open = false }) { Text("閉じる") } },
    )
}
