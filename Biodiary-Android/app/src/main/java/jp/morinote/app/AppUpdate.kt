package jp.morinote.app

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.currentStateAsState
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

// 公開サイトに置いた app-version.json（shared/definitions.mjs から node shared/sync.mjs で作る）を見て、
// 入っているアプリより新しい版があれば知らせる
internal data class AppUpdate(val version: String, val versionCode: Int, val apkUrl: String, val changes: List<String>)

internal object AppUpdateChecker {
    private const val SITE = "https://biodiary-album.pages.dev/"
    private const val PREFS = "app-update"
    private const val SNOOZE_MILLIS = 24L * 60 * 60 * 1000

    suspend fun check(): AppUpdate? = withContext(Dispatchers.IO) {
        val connection = (URL(SITE + "app-version.json").openConnection() as HttpURLConnection).apply {
            connectTimeout = 10_000
            readTimeout = 10_000
            useCaches = false
            setRequestProperty("Cache-Control", "no-cache")
            setRequestProperty("Accept", "application/json")
            setRequestProperty("User-Agent", "Biodiary-Android/${BuildConfig.VERSION_NAME}")
        }
        try {
            if (connection.responseCode !in 200..299) return@withContext null
            val json = JSONObject(connection.inputStream.bufferedReader().use { it.readText() })
            val versionCode = json.optInt("versionCode", 0)
            if (versionCode <= BuildConfig.VERSION_CODE) return@withContext null
            val changes = json.optJSONArray("changes")?.let { list -> (0 until list.length()).map { list.optString(it) } }.orEmpty()
            AppUpdate(json.optString("version"), versionCode, SITE + json.optString("apk", "Biodiary-latest.apk"), changes)
        } finally {
            connection.disconnect()
        }
    }

    // 「あとで」を押した版は、1日たつまで知らせない
    fun isSnoozed(context: Context, update: AppUpdate): Boolean {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        return prefs.getInt("snoozedVersionCode", 0) == update.versionCode &&
            System.currentTimeMillis() < prefs.getLong("snoozedUntil", 0)
    }

    fun snooze(context: Context, update: AppUpdate) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putInt("snoozedVersionCode", update.versionCode)
            .putLong("snoozedUntil", System.currentTimeMillis() + SNOOZE_MILLIS)
            .apply()
    }
}

// アプリを開いたとき（前面に戻ったときも、6時間に1回まで）に新しい版を確かめ、あればお知らせを出す
@Composable
internal fun AppUpdatePrompt() {
    val context = LocalContext.current
    val lifecycleState by LocalLifecycleOwner.current.lifecycle.currentStateAsState()
    var update by remember { mutableStateOf<AppUpdate?>(null) }
    var lastCheckAt by remember { mutableLongStateOf(0L) }
    LaunchedEffect(lifecycleState) {
        if (lifecycleState != Lifecycle.State.RESUMED) return@LaunchedEffect
        if (System.currentTimeMillis() - lastCheckAt < 6L * 60 * 60 * 1000) return@LaunchedEffect
        lastCheckAt = System.currentTimeMillis()
        val found = runCatching { AppUpdateChecker.check() }.getOrNull()
        update = found?.takeUnless { AppUpdateChecker.isSnoozed(context, it) }
    }
    val current = update ?: return
    AlertDialog(
        onDismissRequest = { AppUpdateChecker.snooze(context, current); update = null },
        title = { Text("新しい版があります") },
        text = {
            Column(Modifier.heightIn(max = 360.dp).verticalScroll(rememberScrollState())) {
                Text("ver${current.version} を公開しました（今の版：ver${BuildConfig.VERSION_NAME}）。")
                if (current.changes.isNotEmpty()) {
                    Text("主な変更", style = MaterialTheme.typography.titleSmall, color = Color(0xFFD9D917), modifier = Modifier.padding(top = 12.dp, bottom = 4.dp))
                    current.changes.forEach { change ->
                        Text("・$change", style = MaterialTheme.typography.bodySmall, color = Color.White, modifier = Modifier.padding(bottom = 4.dp))
                    }
                }
                Text(
                    "ダウンロードしたファイルを開くと、今のアプリに上書きして更新できます。記録はそのまま残ります。",
                    style = MaterialTheme.typography.bodySmall, color = Color.White, modifier = Modifier.padding(top = 10.dp),
                )
            }
        },
        confirmButton = {
            Button(colors = readableButtonColors(), onClick = {
                runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(current.apkUrl))) }
                AppUpdateChecker.snooze(context, current)
                update = null
            }) { Text("ダウンロード") }
        },
        dismissButton = {
            TextButton(colors = readableTextButtonColors(), onClick = { AppUpdateChecker.snooze(context, current); update = null }) { Text("あとで") }
        },
    )
}
