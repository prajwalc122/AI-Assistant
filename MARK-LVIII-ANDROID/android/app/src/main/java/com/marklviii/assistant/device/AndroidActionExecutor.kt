package com.marklviii.assistant.device

import android.Manifest
import android.app.SearchManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.provider.AlarmClock
import android.provider.ContactsContract
import android.provider.Settings
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.marklviii.assistant.MarkApplication
import com.marklviii.assistant.R
import com.marklviii.assistant.data.remote.ActionRequestDto
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonPrimitive
import java.net.URLEncoder
import java.util.Locale

data class ActionExecutionResult(
    val actionType: String,
    val status: String,
    val detail: String
)

class AndroidActionExecutor(private val context: Context) {

    fun collectDeviceContext(): Map<String, String> {
        val batteryIntent = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val level = batteryIntent?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val scale = batteryIntent?.getIntExtra(BatteryManager.EXTRA_SCALE, -1) ?: -1
        val batteryPct = if (level >= 0 && scale > 0) "${(level * 100) / scale}%" else "unknown"
        val plugged = batteryIntent?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0

        return mapOf(
            "manufacturer" to Build.MANUFACTURER,
            "model" to Build.MODEL,
            "android_version" to "Android ${Build.VERSION.RELEASE} (SDK ${Build.VERSION.SDK_INT})",
            "battery_pct" to batteryPct,
            "is_charging" to (plugged != 0).toString(),
            "network_type" to detectNetworkType(),
            "locale" to Locale.getDefault().toLanguageTag(),
            "accessibility_agent_enabled" to isAccessibilityEnabled().toString()
        )
    }

    fun isAccessibilityEnabled(): Boolean = MarkAccessibilityService.isRunning()

    fun openAccessibilitySettings() {
        val intent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        runCatching { context.startActivity(intent) }
    }

    fun isOnline(): Boolean = detectNetworkType() != "offline"

    private fun detectNetworkType(): String {
        val cm = context.getSystemService(ConnectivityManager::class.java) ?: return "unknown"
        val network = cm.activeNetwork ?: return "offline"
        val caps = cm.getNetworkCapabilities(network) ?: return "offline"
        return when {
            caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "wifi"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "cellular"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "ethernet"
            else -> "connected"
        }
    }

    fun execute(action: ActionRequestDto): ActionExecutionResult = when (action.type) {
        "youtube_search" -> searchYouTube(
            query = action.params["query"]?.jsonPrimitive?.contentOrNull.orEmpty(),
            autoPlay = action.params["auto_play"]?.jsonPrimitive?.booleanOrNull ?: false
        )
        "app_search" -> searchInsideApp(
            appName = action.params["app_name"]?.jsonPrimitive?.contentOrNull.orEmpty(),
            query = action.params["query"]?.jsonPrimitive?.contentOrNull.orEmpty()
        )
        "send_whatsapp" -> sendWhatsApp(
            contactName = action.params["contact_name"]?.jsonPrimitive?.contentOrNull.orEmpty(),
            message = action.params["message"]?.jsonPrimitive?.contentOrNull.orEmpty(),
            autoSend = action.params["auto_send"]?.jsonPrimitive?.booleanOrNull ?: true
        )
        "send_sms" -> sendSms(
            contactName = action.params["contact_name"]?.jsonPrimitive?.contentOrNull.orEmpty(),
            message = action.params["message"]?.jsonPrimitive?.contentOrNull.orEmpty()
        )
        "make_call" -> makeCall(
            target = action.params["target"]?.jsonPrimitive?.contentOrNull.orEmpty()
        )
        "ui_agent" -> runUiAgent(
            command = action.params["command"]?.jsonPrimitive?.contentOrNull.orEmpty(),
            text = action.params["text"]?.jsonPrimitive?.contentOrNull.orEmpty(),
            targetLabel = action.params["target_label"]?.jsonPrimitive?.contentOrNull.orEmpty()
        )
        "open_app" -> openApp(
            appName = action.params["app_name"]?.jsonPrimitive?.contentOrNull.orEmpty(),
            packageHint = action.params["package_hint"]?.jsonPrimitive?.contentOrNull.orEmpty()
        )
        "set_alarm" -> setAlarm(
            title = action.params["title"]?.jsonPrimitive?.contentOrNull ?: "Reminder",
            hour = action.params["hour"]?.jsonPrimitive?.intOrNull ?: 8,
            minute = action.params["minute"]?.jsonPrimitive?.intOrNull ?: 0
        )
        "open_url" -> openUrl(
            url = action.params["url"]?.jsonPrimitive?.contentOrNull.orEmpty()
        )
        "show_notification" -> showNotification(
            title = action.params["title"]?.jsonPrimitive?.contentOrNull ?: "Ninja",
            body = action.params["body"]?.jsonPrimitive?.contentOrNull.orEmpty()
        )
        else -> ActionExecutionResult(action.type, "failed", "Unsupported Android action: ${action.type}")
    }

    private fun searchYouTube(query: String, autoPlay: Boolean): ActionExecutionResult {
        if (query.isBlank()) {
            return ActionExecutionResult("youtube_search", "failed", "Search query is empty.")
        }
        val intent = Intent(Intent.ACTION_SEARCH).apply {
            setPackage("com.google.android.youtube")
            putExtra(SearchManager.QUERY, query)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        val dispatched = runCatching {
            context.startActivity(intent)
            true
        }.getOrDefault(false)

        if (!dispatched) {
            val encoded = URLEncoder.encode(query, "UTF-8")
            val webIntent = Intent(
                Intent.ACTION_VIEW,
                Uri.parse("https://www.youtube.com/results?search_query=$encoded")
            ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            runCatching { context.startActivity(webIntent) }
                .onFailure { return ActionExecutionResult("youtube_search", "failed", "Could not open YouTube.") }
        }

        if (autoPlay) {
            val svc = MarkAccessibilityService.instance
            if (svc != null) {
                svc.submit(AgentTask.TypeAndSearch("com.google.android.youtube", query, autoPlayFirstResult = true))
                return ActionExecutionResult("youtube_search", "started", "Searching '$query' on YouTube and auto-playing first result.")
            }
            return ActionExecutionResult("youtube_search", "unverified", "Opened YouTube search for '$query'. Enable Accessibility Service for auto-play.")
        }
        return ActionExecutionResult("youtube_search", "unverified", "Opened YouTube search for '$query'.")
    }

    private fun searchInsideApp(appName: String, query: String): ActionExecutionResult {
        val low = appName.lowercase(Locale.getDefault())
        if (low.contains("youtube")) return searchYouTube(query, autoPlay = false)

        val enc = URLEncoder.encode(query, "UTF-8")
        val deepLink: Uri? = when {
            low.contains("map") -> Uri.parse("geo:0,0?q=$enc")
            low.contains("play store") || low.contains("playstore") -> Uri.parse("market://search?q=$enc")
            low.contains("spotify") -> Uri.parse("spotify:search:$enc")
            else -> null
        }

        if (deepLink != null) {
            val intent = Intent(Intent.ACTION_VIEW, deepLink).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            if (runCatching { context.startActivity(intent) }.isSuccess) {
                return ActionExecutionResult("app_search", "unverified", "Searched '$query' in $appName.")
            }
        }

        val pm = context.packageManager
        val pkgAndIntent = findAppPackageAndIntent(pm, appName)
            ?: return ActionExecutionResult("app_search", "failed", "App '$appName' is not installed.")

        val svc = MarkAccessibilityService.instance
            ?: return ActionExecutionResult(
                "app_search",
                "failed",
                "Enable Ninja Accessibility Service in Settings so it can type inside $appName."
            )

        pkgAndIntent.second.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        return runCatching {
            context.startActivity(pkgAndIntent.second)
            svc.submit(AgentTask.TypeAndSearch(pkgAndIntent.first, query, autoPlayFirstResult = false))
            ActionExecutionResult("app_search", "started", "Opening $appName and typing '$query' hands-free.")
        }.getOrElse { err ->
            ActionExecutionResult("app_search", "failed", "Could not launch $appName: ${err.message}")
        }
    }

    private fun sendWhatsApp(contactName: String, message: String, autoSend: Boolean): ActionExecutionResult {
        if (message.isBlank() || contactName.isBlank()) {
            return ActionExecutionResult("send_whatsapp", "failed", "Contact and message are required.")
        }
        val pm = context.packageManager
        val waPkg = listOf("com.whatsapp", "com.whatsapp.w4b").firstOrNull {
            pm.getLaunchIntentForPackage(it) != null
        } ?: return ActionExecutionResult("send_whatsapp", "failed", "WhatsApp is not installed on this device.")

        val phoneDigits = lookupContactDigits(contactName)
        val svc = MarkAccessibilityService.instance

        if (phoneDigits != null) {
            val encMsg = URLEncoder.encode(message, "UTF-8")
            val uri = Uri.parse("https://api.whatsapp.com/send?phone=$phoneDigits&text=$encMsg")
            val intent = Intent(Intent.ACTION_VIEW, uri).apply {
                setPackage(waPkg)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            val started = runCatching {
                context.startActivity(intent)
                true
            }.getOrDefault(false)
            if (!started) {
                return ActionExecutionResult("send_whatsapp", "failed", "Could not open WhatsApp chat.")
            }
            if (svc != null && autoSend) {
                svc.submit(AgentTask.WhatsAppSend(contactName, message, hasDirectChatOpened = true, autoSend = true))
                return ActionExecutionResult("send_whatsapp", "started", "Opened chat with $contactName and tapping Send via Accessibility Agent.")
            }
            return ActionExecutionResult("send_whatsapp", "unverified", "Pre-filled WhatsApp message to $contactName. Enable Accessibility Service for auto-send.")
        }

        // No phone number found via Contacts — fall back to searching contact inside WhatsApp via Accessibility
        if (svc == null) {
            return ActionExecutionResult(
                "send_whatsapp",
                "failed",
                "Grant Contacts permission or enable Accessibility Service to find '$contactName' inside WhatsApp."
            )
        }
        val launch = pm.getLaunchIntentForPackage(waPkg)!!.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(launch)
        svc.submit(AgentTask.WhatsAppSend(contactName, message, hasDirectChatOpened = false, autoSend = autoSend))
        return ActionExecutionResult("send_whatsapp", "started", "Searching '$contactName' inside WhatsApp and preparing message hands-free.")
    }

    private fun sendSms(contactName: String, message: String): ActionExecutionResult {
        val digits = lookupContactDigits(contactName) ?: ""
        val uri = Uri.parse("smsto:$digits")
        val intent = Intent(Intent.ACTION_SENDTO, uri).apply {
            putExtra("sms_body", message)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return runCatching {
            context.startActivity(intent)
            ActionExecutionResult("send_sms", "unverified", "Opened SMS composer for '$contactName'.")
        }.getOrElse { err ->
            ActionExecutionResult("send_sms", "failed", "Could not open SMS app: ${err.message}")
        }
    }

    private fun makeCall(target: String): ActionExecutionResult {
        val digits = lookupContactDigits(target)
            ?: return ActionExecutionResult("make_call", "failed", "Could not find a phone number for '$target'. Grant Contacts permission or speak the number.")
        val hasCallPerm = ContextCompat.checkSelfPermission(context, Manifest.permission.CALL_PHONE) == PackageManager.PERMISSION_GRANTED
        val action = if (hasCallPerm) Intent.ACTION_CALL else Intent.ACTION_DIAL
        val intent = Intent(action, Uri.parse("tel:$digits")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        return runCatching {
            context.startActivity(intent)
            ActionExecutionResult("make_call", "unverified", if (hasCallPerm) "Placing call to $target." else "Opened dialer for $target.")
        }.getOrElse { err ->
            ActionExecutionResult("make_call", "failed", "Call failed: ${err.message}")
        }
    }

    private fun runUiAgent(command: String, text: String, targetLabel: String): ActionExecutionResult {
        val svc = MarkAccessibilityService.instance
            ?: return ActionExecutionResult("ui_agent", "failed", "Enable Ninja Accessibility Service in Settings for hands-free screen control.")
        return when (command) {
            "go_home", "go_back", "open_recents", "open_notifications" -> {
                val ok = svc.performGlobalCommand(command)
                ActionExecutionResult("ui_agent", if (ok) "done" else "failed", "Executed $command.")
            }
            "click_text" -> {
                svc.submit(AgentTask.ClickText(targetLabel))
                ActionExecutionResult("ui_agent", "started", "Tapping '$targetLabel'.")
            }
            "type_text" -> {
                svc.submit(AgentTask.TypeText(text))
                ActionExecutionResult("ui_agent", "started", "Typing '$text'.")
            }
            "press_enter" -> {
                svc.submit(AgentTask.PressEnter)
                ActionExecutionResult("ui_agent", "started", "Submitting active input.")
            }
            "scroll_down" -> {
                svc.submit(AgentTask.ScrollDown)
                ActionExecutionResult("ui_agent", "started", "Scrolling down.")
            }
            "scroll_up" -> {
                svc.submit(AgentTask.ScrollUp)
                ActionExecutionResult("ui_agent", "started", "Scrolling up.")
            }
            else -> ActionExecutionResult("ui_agent", "failed", "Unknown UI agent command: $command")
        }
    }

    private fun lookupContactDigits(nameOrNumber: String): String? {
        val clean = nameOrNumber.trim()
        val onlyDigits = clean.filter { it.isDigit() }
        if (onlyDigits.length >= 10 && clean.all { it.isDigit() || it == '+' || it == ' ' || it == '-' }) {
            return onlyDigits
        }
        val hasPerm = ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED
        if (!hasPerm) return null

        val needle = clean.lowercase(Locale.getDefault())
        return runCatching {
            context.contentResolver.query(
                ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                arrayOf(
                    ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                    ContactsContract.CommonDataKinds.Phone.NUMBER
                ),
                null,
                null,
                null
            )?.use { cursor ->
                while (cursor.moveToNext()) {
                    val display = cursor.getString(0)?.lowercase(Locale.getDefault()).orEmpty()
                    val number = cursor.getString(1).orEmpty()
                    if (display.contains(needle) && number.isNotBlank()) {
                        return@use number.filter { it.isDigit() }
                    }
                }
                null
            }
        }.getOrNull()
    }

    private fun openApp(appName: String, packageHint: String): ActionExecutionResult {
        val pm = context.packageManager
        val launchIntent = if (packageHint.isNotBlank()) {
            pm.getLaunchIntentForPackage(packageHint)
        } else {
            null
        } ?: findAppPackageAndIntent(pm, appName)?.second

        if (launchIntent == null) {
            return ActionExecutionResult("open_app", "failed", "No installed launcher app matched '$appName'.")
        }
        launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        return runCatching {
            context.startActivity(launchIntent)
            ActionExecutionResult("open_app", "unverified", "Launch intent dispatched for '$appName'.")
        }.getOrElse { err ->
            ActionExecutionResult("open_app", "failed", "Could not start '$appName': ${err.message}")
        }
    }

    private fun findAppPackageAndIntent(pm: PackageManager, appName: String): Pair<String, Intent>? {
        val target = appName.trim().lowercase(Locale.getDefault())
        if (target.isEmpty()) return null
        val query = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        val apps = pm.queryIntentActivities(query, 0)
        val match = apps.firstOrNull { ri ->
            ri.loadLabel(pm).toString().trim().lowercase(Locale.getDefault()).contains(target)
        } ?: return null
        val pkg = match.activityInfo.packageName
        val intent = pm.getLaunchIntentForPackage(pkg) ?: return null
        return pkg to intent
    }

    private fun setAlarm(title: String, hour: Int, minute: Int): ActionExecutionResult {
        val intent = Intent(AlarmClock.ACTION_SET_ALARM).apply {
            putExtra(AlarmClock.EXTRA_HOUR, hour.coerceIn(0, 23))
            putExtra(AlarmClock.EXTRA_MINUTES, minute.coerceIn(0, 59))
            putExtra(AlarmClock.EXTRA_MESSAGE, title)
            putExtra(AlarmClock.EXTRA_SKIP_UI, false)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return if (intent.resolveActivity(context.packageManager) != null) {
            runCatching {
                context.startActivity(intent)
                val formatted = String.format(Locale.US, "%02d:%02d", hour, minute)
                ActionExecutionResult("set_alarm", "unverified", "Opened Clock app to schedule '$title' at $formatted.")
            }.getOrElse { err ->
                ActionExecutionResult("set_alarm", "failed", "Clock intent failed: ${err.message}")
            }
        } else {
            ActionExecutionResult("set_alarm", "failed", "No Clock app found to handle alarms.")
        }
    }

    private fun openUrl(url: String): ActionExecutionResult {
        val uri = runCatching { Uri.parse(url) }.getOrNull()
        if (uri == null || uri.scheme !in setOf("http", "https")) {
            return ActionExecutionResult("open_url", "failed", "Blocked non-HTTP(S) URL.")
        }
        val intent = Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        return runCatching {
            context.startActivity(intent)
            ActionExecutionResult("open_url", "unverified", "Browser intent opened for $url")
        }.getOrElse { err ->
            ActionExecutionResult("open_url", "failed", "Could not open URL: ${err.message}")
        }
    }

    private fun showNotification(title: String, body: String): ActionExecutionResult {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) {
                return ActionExecutionResult("show_notification", "failed", "Notification permission not granted.")
            }
        }
        val notification = NotificationCompat.Builder(context, MarkApplication.CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_launcher_foreground)
            .setContentTitle(title)
            .setContentText(body)
            .setAutoCancel(true)
            .build()
        NotificationManagerCompat.from(context).notify((System.currentTimeMillis() and 0xFFFF).toInt(), notification)
        return ActionExecutionResult("show_notification", "done", "Notification posted: $title")
    }
}
