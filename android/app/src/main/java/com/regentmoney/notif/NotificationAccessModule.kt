package com.regentmoney.notif

import android.app.NotificationManager
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Log
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.regentmoney.R
import org.json.JSONArray
import org.json.JSONObject

/**
 * JS bridge for payment-notification detection ("NotificationAccess").
 *
 * The listener component is switched on only after the user accepts the in-app disclosure
 * ([enable]); until then Regent isn't even listed in Android's Notification access settings.
 */
class NotificationAccessModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        private const val TAG = "NotificationAccess"

        /** Brands whose battery managers kill background listeners unless Autostart is on. */
        private val AGGRESSIVE_BRANDS = setOf("xiaomi", "redmi", "poco", "oppo", "realme", "vivo", "iqoo", "oneplus", "huawei", "honor", "infinix", "tecno", "itel")

        private val AUTOSTART_INTENTS = listOf(
            ComponentName("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"),
            ComponentName("com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity"),
            ComponentName("com.coloros.safecenter", "com.coloros.safecenter.startupapp.StartupAppListActivity"),
            ComponentName("com.oplus.safecenter", "com.oplus.safecenter.permission.startup.StartupAppListActivity"),
            ComponentName("com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity"),
            ComponentName("com.iqoo.secure", "com.iqoo.secure.ui.phoneoptimize.AddWhiteListActivity"),
            ComponentName("com.oneplus.security", "com.oneplus.security.chainlaunch.view.ChainLaunchAppListActivity"),
            ComponentName("com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"),
            ComponentName("com.transsion.phonemaster", "com.cyin.himgr.autostart.AutoStartActivity"),
        )
    }

    override fun getName(): String = "NotificationAccess"

    private val listener: ComponentName
        get() = ComponentName(reactContext, PaymentNotificationListener::class.java)

    /** The listener component is switched on (by the user's opt-in, or by default in debug builds). */
    private fun isComponentEnabled(): Boolean =
        when (reactContext.packageManager.getComponentEnabledSetting(listener)) {
            PackageManager.COMPONENT_ENABLED_STATE_ENABLED -> true
            PackageManager.COMPONENT_ENABLED_STATE_DISABLED -> false
            else -> reactContext.resources.getBoolean(R.bool.payment_notification_listener_enabled)
        }

    /** The user turned on Notification access for this listener (not just any service in the app). */
    private fun isAccessGranted(): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            val nm = reactContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            return nm.isNotificationListenerAccessGranted(listener)
        }
        val flat = Settings.Secure.getString(reactContext.contentResolver, "enabled_notification_listeners").orEmpty()
        return flat.split(':').mapNotNull { ComponentName.unflattenFromString(it) }.contains(listener)
    }

    private fun brand(): String = Build.MANUFACTURER.orEmpty().lowercase()

    @ReactMethod
    fun getStatus(promise: Promise) {
        try {
            val enabled = isComponentEnabled()
            val granted = isAccessGranted()
            val result = Arguments.createMap().apply {
                putBoolean("enabled", enabled)
                putBoolean("accessGranted", granted)
                // Detection actually runs only when both are true
                putBoolean("active", enabled && granted)
                putString("brand", brand())
                putBoolean("needsAutostartHelp", brand() in AGGRESSIVE_BRANDS)
                putBoolean("liveSync", NotificationSyncWorker.isLive(reactContext))
                putInt("sdk", Build.VERSION.SDK_INT)
            }
            promise.resolve(result)
        } catch (e: Exception) {
            promise.reject("E_STATUS", e)
        }
    }

    /** Called after the user accepts the disclosure. Makes the listener visible to the system. */
    @ReactMethod
    fun enable(promise: Promise) = setComponent(true, promise)

    /** Turns detection off. Android unbinds the listener immediately. */
    @ReactMethod
    fun disable(promise: Promise) {
        reactContext.getSharedPreferences("regent_native_prefs", Context.MODE_PRIVATE)
            .edit().putBoolean(NotificationSyncWorker.KEY_LIVE_SYNC, false).apply()
        setComponent(false, promise)
    }

    private fun setComponent(on: Boolean, promise: Promise) {
        try {
            reactContext.packageManager.setComponentEnabledSetting(
                listener,
                if (on) PackageManager.COMPONENT_ENABLED_STATE_ENABLED else PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                PackageManager.DONT_KILL_APP,
            )
            promise.resolve(on)
        } catch (e: Exception) {
            promise.reject("E_COMPONENT", e)
        }
    }

    /** Opens the system screen where the user grants Notification access to Regent. */
    @ReactMethod
    fun openAccessSettings(promise: Promise) {
        val tries = mutableListOf<Intent>()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            tries += Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS)
                .putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, listener.flattenToString())
        }
        tries += Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
        promise.resolve(startFirst(tries))
    }

    /** Opens the OEM Autostart screen where one exists, else this app's system settings page. */
    @ReactMethod
    fun openAutostartSettings(promise: Promise) {
        val pm = reactContext.packageManager
        val tries = AUTOSTART_INTENTS
            .map { Intent().setComponent(it) }
            .filter { it.resolveActivity(pm) != null }
            .toMutableList()
        tries += Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${reactContext.packageName}"))
        promise.resolve(startFirst(tries))
    }

    private fun startFirst(intents: List<Intent>): Boolean {
        val activity = reactContext.currentActivity
        for (intent in intents) {
            try {
                if (activity != null) activity.startActivity(intent)
                else reactContext.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                return true
            } catch (e: ActivityNotFoundException) {
                continue
            } catch (e: SecurityException) {
                // Some OEM screens aren't exported to third-party apps
                continue
            }
        }
        Log.w(TAG, "No settings screen could be opened")
        return false
    }

    /**
     * Apps for the settings screen: built-in, approved by the server, and UPI apps found on this
     * phone, with whether each is installed and switched on. JSON string.
     */
    @ReactMethod
    fun getSources(promise: Promise) {
        try {
            val out = JSONArray()
            for (item in NotificationSources.listed(reactContext)) {
                out.put(
                    JSONObject()
                        .put("pkg", item.pkg)
                        .put("appName", item.source.appName)
                        .put("kind", item.source.kind.name.lowercase())
                        .put("origin", item.origin.name.lowercase())
                        .put("installed", item.installed)
                        .put("enabled", item.enabled),
                )
            }
            promise.resolve(out.toString())
        } catch (e: Exception) {
            promise.reject("E_SOURCES", e)
        }
    }

    @ReactMethod
    fun setSourceEnabled(pkg: String, enabled: Boolean, promise: Promise) {
        if (!NotificationSources.setEnabledByUser(reactContext, pkg, enabled)) {
            promise.reject("E_UNKNOWN_SOURCE", "Not a supported app")
            return
        }
        promise.resolve(enabled)
    }

    /** Saves the server's list of approved apps (GET /sync/notification-sources). */
    @ReactMethod
    fun setApprovedSources(json: String, promise: Promise) {
        promise.resolve(NotificationSources.setApproved(reactContext, json))
    }

    /** Shadow-mode results: per-app counters and the most recent detected payments. JSON string. */
    @ReactMethod
    fun getShadowSummary(limit: Int, promise: Promise) {
        try {
            val entries = JSONArray(NotificationShadowStore.entriesJson(reactContext))
            val recent = JSONArray()
            for (i in entries.length() - 1 downTo maxOf(0, entries.length() - limit)) recent.put(entries.get(i))
            val summary = JSONObject()
                .put("total", entries.length())
                .put("stats", JSONObject(NotificationShadowStore.statsJson(reactContext)))
                .put("recent", recent)
            promise.resolve(summary.toString())
        } catch (e: Exception) {
            promise.reject("E_SUMMARY", e)
        }
    }

    /** Live: detected payments are also sent to the user's Regent account (NotificationSyncWorker). */
    @ReactMethod
    fun setLiveSync(on: Boolean, promise: Promise) {
        reactContext.getSharedPreferences("regent_native_prefs", Context.MODE_PRIVATE)
            .edit().putBoolean(NotificationSyncWorker.KEY_LIVE_SYNC, on).apply()
        promise.resolve(on)
    }

    /** Deletes everything detected from notifications on this phone. */
    @ReactMethod
    fun clearData(promise: Promise) {
        NotificationShadowStore.clear(reactContext)
        promise.resolve(true)
    }
}
