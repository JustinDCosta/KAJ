package com.aldrenstudios.kaj

import android.Manifest
import android.app.Activity
import android.app.ActivityManager
import android.app.usage.UsageStatsManager
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Intent
import android.content.res.Configuration
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.text.format.DateFormat
import android.view.HapticFeedbackConstants
import android.view.WindowManager
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.ActivityResult
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import org.json.JSONObject

/** Capacitor plugin, used by src/app/native.ts */
@CapacitorPlugin(name = "Kaj", permissions = [Permission(alias = "notifications", strings = [Manifest.permission.POST_NOTIFICATIONS])])
class KajPlugin : Plugin() {
    private var started = false
    private var inFront = false
    private var launch = JSObject().put("kind", "open")
    private val back = object : OnBackPressedCallback(false) {
        override fun handleOnBackPressed() = notifyListeners("back", JSObject())
    }

    private val store get() = Store.of(context)!!

    override fun load() {
        current = this
        activity.onBackPressedDispatcher.addCallback(activity, back)
        Notices.prepare(context)
        // The web app handles the font scale itself, see `grow` below
        bridge.webView.settings.textZoom = 100
        leaveRoomOnce()
        hideFromRecents(synchronized(Store) { store.lock })
    }

    /**
     * Capacitor already makes the web view smaller when the keyboard opens. If the web view gets the keyboard
     * insets too, it shrinks twice and scrolls the input out of view.
     */
    private fun leaveRoomOnce() = ViewCompat.setOnApplyWindowInsetsListener(bridge.webView) { view, insets ->
        val keyboard = WindowInsetsCompat.Type.ime()
        ViewCompat.onApplyWindowInsets(view, WindowInsetsCompat.Builder(insets).setInsets(keyboard, Insets.NONE).setVisible(keyboard, false).build())
    }

    override fun handleOnDestroy() {
        if (current === this) current = null
    }

    override fun handleOnResume() {
        inFront = true
        tell("resume")
    }

    override fun handleOnPause() {
        inFront = false
    }

    /** The web view only reads this when it's created */
    private fun isNight(config: Configuration) = config.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES

    override fun handleOnConfigurationChanged(config: Configuration) = notifyListeners("night", JSObject().put("on", isNight(config)))

    override fun handleOnNewIntent(intent: Intent) {
        val next = JSObject()
        when (intent.action) {
            MainActivity.ADD -> next.put("kind", "add")
            MainActivity.SHOW -> next.put("kind", "show").put("rid", intent.data?.schemeSpecificPart.orEmpty())
            Intent.ACTION_SEND -> {
                val parts = listOf(Intent.EXTRA_SUBJECT, Intent.EXTRA_TEXT).mapNotNull { intent.getCharSequenceExtra(it)?.toString()?.trim() }
                // Browsers often send the title twice or inside the text
                val text = if (parts.size == 2 && parts[0] in parts[1]) parts[1] else parts.joinToString(" ")
                next.put("kind", "share").put("text", text.take(300))
            }
            else -> return
        }
        // Kept until the web app listens
        if (started) notifyListeners("launch", next, true) else launch = next
    }

    // Start

    @PluginMethod
    fun start(call: PluginCall) {
        Ringer.run(context)
        SyncJob.keep(context)
        val out = synchronized(Store) {
            val fresh = store.fresh
            store.fresh = false
            JSObject()
                .put("token", store.token)
                .put("fresh", fresh)
                .put("lock", store.lock)
        }
        out.put("h12", !DateFormat.is24HourFormat(context))
            .put("version", context.packageManager.getPackageInfo(context.packageName, 0).versionName)
            .put("canLock", Lock.possible(context))
            .put("night", isNight(activity.resources.configuration))
            .put("grow", activity.resources.configuration.fontScale.toDouble())
            .put("launch", launch)
            .put("permissions", allowed())
        launch = JSObject().put("kind", "open")
        started = true
        call.resolve(out)
    }

    /** Hides the splash screen */
    @PluginMethod
    fun ready(call: PluginCall) {
        activity.runOnUiThread {
            val window = activity as MainActivity
            bridge.webView.postVisualStateCallback(0, object : WebView.VisualStateCallback() {
                override fun onComplete(id: Long) {
                    window.painted = true
                }
            })
            bridge.webView.postDelayed({ window.painted = true }, 400)
        }
        call.resolve()
    }

    // Account and plan

    @PluginMethod
    fun setAccount(call: PluginCall) {
        val token = call.getString("token").orEmpty()
        synchronized(Store) {
            store.clear()
            store.token = token
            store.api = call.getString("api").orEmpty()
        }
        if (token.isEmpty()) {
            Notices.keepOnly(context, emptySet())
            Ringer.run(context)
        }
        call.resolve()
    }

    @PluginMethod
    fun setPlan(call: PluginCall) {
        synchronized(Store) { store.cursor = call.getLong("cursor") ?: 0 }
        Ringer.follow(context, Plan(JSONObject(call.getString("plan")!!)))
        call.resolve()
    }

    /** New data from the server and actions from notifications */
    @PluginMethod
    fun collect(call: PluginCall) {
        val out = synchronized(Store) {
            val parcels = store.parcels
            // If this gets lost, the web app fetches it again
            if (parcels.isNotEmpty()) store.parcels = emptyList()
            JSObject().put("parcels", JSArray(parcels)).put("acts", JSArray(store.unseen))
        }
        call.resolve(out)
    }

    /** The web app has saved these actions */
    @PluginMethod
    fun collected(call: PluginCall) {
        synchronized(Store) { store.mark("seen", call.getArray("acts").objects()) }
        call.resolve()
    }

    // Notifications

    private fun allowed(): JSObject {
        val asked = synchronized(Store) { store.asked }
        val canAsk = Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED &&
            (!asked || activity.shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS))
        return JSObject()
            .put("notifications", if (Notices.allowed(context)) "granted" else if (canAsk) "ask" else "denied")
            .put("exact", Ringer.canBeExact(context))
            .put("battery", !heldBack())
    }

    /** The app is restricted, either by the user or because it wasn't used for a long time */
    private fun heldBack(): Boolean {
        if (Build.VERSION.SDK_INT < 28) return false
        if (context.getSystemService(ActivityManager::class.java).isBackgroundRestricted) return true
        return Build.VERSION.SDK_INT >= 30 &&
            context.getSystemService(UsageStatsManager::class.java).appStandbyBucket >= UsageStatsManager.STANDBY_BUCKET_RESTRICTED
    }

    @PluginMethod
    fun permissions(call: PluginCall) = call.resolve(allowed())

    @PluginMethod
    fun askNotifications(call: PluginCall) {
        if (Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED) return call.resolve(allowed())
        requestPermissionForAlias("notifications", call, "asked")
    }

    @PermissionCallback
    fun asked(call: PluginCall) {
        synchronized(Store) { store.asked = true }
        call.resolve(allowed())
    }

    @PluginMethod
    fun openSettings(call: PluginCall) {
        val app = Uri.fromParts("package", context.packageName, null)
        val page = when (call.getString("page")) {
            "exact" -> if (Build.VERSION.SDK_INT >= 31) Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, app) else null
            "notifications" -> Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
            else -> null
        }
        val details = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app)
        runCatching { activity.startActivity(page ?: details) }.onFailure { activity.startActivity(details) }
        call.resolve()
    }

    @PluginMethod
    fun testRing(call: PluginCall) {
        synchronized(Store) { store.testAt = System.currentTimeMillis() + (call.getInt("seconds") ?: 5) * 1000L }
        Ringer.run(context)
        call.resolve()
    }

    @PluginMethod
    fun registerPush(call: PluginCall) {
        Push.register(context, call.getString("key")!!) { endpoint ->
            if (endpoint == null) call.reject("no-push") else call.resolve(JSObject().put("endpoint", endpoint))
        }
    }

    // Moving to a new phone

    @PluginMethod
    fun restoreCreate(call: PluginCall) = Restore.create(activity, call.getString("options")!!) { answer(call, it) }

    @PluginMethod
    fun restoreGet(call: PluginCall) = Restore.get(activity, call.getString("options")!!) { answer(call, it) }

    @PluginMethod
    fun restoreClear(call: PluginCall) = Restore.clear(context) { call.resolve() }

    private fun answer(call: PluginCall, result: Result<String>) {
        result.fold({ call.resolve(JSObject().put("response", it)) }, { call.reject(it.message ?: "unavailable", it.javaClass.simpleName) })
    }

    // Lock

    /** Changing the setting needs the same check as unlocking */
    @PluginMethod
    fun setLock(call: PluginCall) = Lock.ask(activity) { ok ->
        val on = synchronized(Store) {
            if (ok) store.lock = call.getBoolean("on") == true
            store.lock
        }
        hideFromRecents(on)
        call.resolve(JSObject().put("lock", on))
    }

    @PluginMethod
    fun unlock(call: PluginCall) = Lock.ask(activity) { call.resolve(JSObject().put("ok", it)) }

    /** Hides the preview in the recent apps */
    private fun hideFromRecents(on: Boolean) = activity.runOnUiThread {
        if (Build.VERSION.SDK_INT >= 33) activity.setRecentsScreenshotEnabled(!on)
        else if (on) activity.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        else activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
    }

    // Haptics and system

    @PluginMethod
    fun haptic(call: PluginCall) {
        val sdk = Build.VERSION.SDK_INT
        val kind = when (call.getString("kind")) {
            "done" -> if (sdk >= 30) HapticFeedbackConstants.CONFIRM else HapticFeedbackConstants.VIRTUAL_KEY
            "pick" -> if (sdk >= 34) HapticFeedbackConstants.DRAG_START else HapticFeedbackConstants.LONG_PRESS
            "drop" -> if (sdk >= 30) HapticFeedbackConstants.GESTURE_END else HapticFeedbackConstants.VIRTUAL_KEY
            else -> if (sdk >= 34) HapticFeedbackConstants.SEGMENT_TICK else HapticFeedbackConstants.CLOCK_TICK
        }
        activity.runOnUiThread { bridge.webView.performHapticFeedback(kind) }
        call.resolve()
    }

    @PluginMethod
    fun setBack(call: PluginCall) {
        activity.runOnUiThread { back.isEnabled = call.getBoolean("on") == true }
        call.resolve()
    }

    @PluginMethod
    fun saveFile(call: PluginCall) {
        val name = call.getString("name")!!
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType(if (name.endsWith(".json")) "application/json" else "text/plain")
            .putExtra(Intent.EXTRA_TITLE, name)
        startActivityForResult(call, intent, "picked")
    }

    @ActivityCallback
    fun picked(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        val place = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || place == null) return call.reject("cancelled", "cancelled")
        try {
            context.contentResolver.openOutputStream(place, "wt")!!.use { it.write(call.getString("text")!!.encodeToByteArray()) }
            call.resolve()
        } catch (e: Exception) {
            call.reject("The file could not be written", e)
        }
    }

    @PluginMethod
    fun pinWidget(call: PluginCall) {
        val manager = AppWidgetManager.getInstance(context)
        val shown = manager.isRequestPinAppWidgetSupported && manager.requestPinAppWidget(ComponentName(context, Widget::class.java), null, null)
        call.resolve(JSObject().put("shown", shown))
    }

    companion object {
        private var current: KajPlugin? = null

        /** Sends an event to the web app if it's running */
        fun tell(event: String, onlyInFront: Boolean = false): Boolean {
            val app = current ?: return false
            if (!app.started || (onlyInFront && !app.inFront)) return false
            app.notifyListeners(event, JSObject().put("h12", !DateFormat.is24HourFormat(app.context)))
            return true
        }
    }
}
