package com.regentmoney.notif

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import org.json.JSONArray
import org.json.JSONObject

/**
 * Which apps' notifications we read, and what kind of app each one is.
 *
 * Three kinds of app:
 *  - BUILT_IN: on unless the person switches one off.
 *  - Approved by the server (GET /sync/notification-sources, saved by [setApproved]): new apps
 *    added without an app release. Off until the person turns them on.
 *  - Found on this phone: any app that opens upi:// links (every UPI app does). Off until the
 *    person turns them on.
 *
 * Apps in [NEVER] (chats, SMS, email) are never read, whatever the server or the person says.
 * Content of any other app is never parsed: [PaymentNotificationListener] calls [lookup] before
 * it touches a notification's text.
 */
object NotificationSources {

    enum class Kind {
        /** UPI / wallet apps: short "Paid ₹50 to X" / "X paid you ₹200" style texts. */
        UPI,
        /** Bank apps: texts usually mirror the bank's SMS alert. */
        BANK,
    }

    enum class Origin { BUILT_IN, APPROVED, FOUND }

    data class Source(val appName: String, val kind: Kind, val bankName: String? = null)

    /** Package ids to verify against Phase 0 discovery.json before release. */
    private val BUILT_IN: Map<String, Source> = mapOf(
        "com.google.android.apps.nbu.paisa.user" to Source("Google Pay", Kind.UPI),
        "com.phonepe.app" to Source("PhonePe", Kind.UPI),
        "net.one97.paytm" to Source("Paytm", Kind.UPI),
        "in.org.npci.upiapp" to Source("BHIM", Kind.UPI),
        "com.mobikwik_new" to Source("MobiKwik", Kind.UPI),
        "com.naviapp" to Source("Navi", Kind.UPI),
        "indwin.c3.shareapp" to Source("slice", Kind.UPI),
        "com.dreamplug.androidapp" to Source("CRED", Kind.UPI),
        "org.altruist.BajajExperia" to Source("Bajaj Pay", Kind.UPI),
        "in.amazon.mShop.android.shopping" to Source("Amazon Pay", Kind.UPI),
        "com.freecharge.android" to Source("Freecharge", Kind.UPI),
        "money.super.payments" to Source("super.money", Kind.UPI),
        "com.sbi.upi" to Source("BHIM SBI Pay", Kind.UPI, "SBI"),
        "com.msf.kbank.mobile" to Source("Kotak", Kind.BANK, "Kotak"),
        "com.kotak811mobilebankingapp.instantsavingsupiscanandpayrecharge" to Source("Kotak 811", Kind.BANK, "Kotak"),
        "com.sbi.lotusintouch" to Source("YONO SBI", Kind.BANK, "SBI"),
        "com.csam.icici.bank.imobile" to Source("ICICI iMobile", Kind.BANK, "ICICI"),
        "com.snapwork.hdfc" to Source("HDFC Bank", Kind.BANK, "HDFC"),
        "com.axis.mobile" to Source("Axis Mobile", Kind.BANK, "Axis"),
    )

    /**
     * Apps that carry private messages: never read, even if they handle UPI (WhatsApp Pay,
     * Truecaller). The server can add to this list ([setApproved]) but never remove from it.
     */
    private val NEVER = setOf(
        "com.whatsapp", "com.whatsapp.w4b", "org.telegram.messenger", "org.thoughtcrime.securesms",
        "com.truecaller", "com.google.android.apps.messaging", "com.samsung.android.messaging",
        "com.android.mms", "com.google.android.gm", "com.facebook.orca", "com.instagram.android",
        "com.snapchat.android",
    )

    private const val PREFS = "regent_native_prefs"
    /** The server's list, as downloaded: {"apps":[{pkg,appName,kind,bankName}],"never":[...]}. */
    private const val KEY_APPROVED = "notif_approved_sources"
    /** Built-in apps the person switched off. */
    private const val KEY_DISABLED = "notif_disabled_packages"
    /** Approved or found apps the person switched on. */
    private const val KEY_ENABLED = "notif_enabled_packages"

    private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    private fun set(context: Context, key: String): Set<String> =
        prefs(context).getStringSet(key, emptySet()) ?: emptySet()

    private data class Approved(val apps: Map<String, Source>, val never: Set<String>)

    private fun approvedList(context: Context): Approved {
        val raw = prefs(context).getString(KEY_APPROVED, null) ?: return Approved(emptyMap(), emptySet())
        return try {
            val json = JSONObject(raw)
            val apps = LinkedHashMap<String, Source>()
            val arr = json.optJSONArray("apps") ?: JSONArray()
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                val pkg = o.optString("pkg")
                val name = o.optString("appName")
                if (!isPackageName(pkg) || name.isBlank()) continue
                val kind = if (o.optString("kind") == "bank") Kind.BANK else Kind.UPI
                apps[pkg] = Source(name.take(40), kind, o.optString("bankName").ifBlank { null })
            }
            val never = HashSet<String>()
            val n = json.optJSONArray("never") ?: JSONArray()
            for (i in 0 until n.length()) never += n.optString(i)
            Approved(apps, never)
        } catch (_: Exception) {
            Approved(emptyMap(), emptySet())
        }
    }

    private fun isPackageName(pkg: String) = pkg.length in 3..120 && Regex("^[A-Za-z0-9_.]+$").matches(pkg)

    /** Saves the server's list. Returns false if it isn't valid. */
    fun setApproved(context: Context, json: String): Boolean {
        return try {
            JSONObject(json) // must parse
            prefs(context).edit().putString(KEY_APPROVED, json).apply()
            true
        } catch (_: Exception) {
            false
        }
    }

    fun isNever(context: Context, pkg: String): Boolean = pkg in NEVER || pkg in approvedList(context).never

    /** UPI apps on this phone: apps that open upi:// links. Needs the manifest's upi <queries> entry. */
    fun foundUpiApps(context: Context): Map<String, String> {
        val pm = context.packageManager
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse("upi://pay"))
        val found = LinkedHashMap<String, String>()
        val infos = try {
            pm.queryIntentActivities(intent, PackageManager.MATCH_DEFAULT_ONLY)
        } catch (_: Exception) {
            emptyList()
        }
        for (info in infos) {
            val pkg = info.activityInfo?.packageName ?: continue
            if (pkg == context.packageName || pkg in found) continue
            found[pkg] = try {
                pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString()
            } catch (_: Exception) {
                info.loadLabel(pm).toString()
            }.take(40)
        }
        return found
    }

    /** The app's details if its notifications may be read now, else null. */
    fun lookup(context: Context, pkg: String): Source? {
        if (isNever(context, pkg)) return null
        BUILT_IN[pkg]?.let { return if (pkg in set(context, KEY_DISABLED)) null else it }
        if (pkg !in set(context, KEY_ENABLED)) return null
        approvedList(context).apps[pkg]?.let { return it }
        // A UPI app found on this phone that the person turned on
        val name = try {
            val pm = context.packageManager
            pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString().take(40)
        } catch (_: Exception) {
            "UPI app"
        }
        return Source(name, Kind.UPI)
    }

    data class Listed(val pkg: String, val source: Source, val origin: Origin, val installed: Boolean, val enabled: Boolean)

    /** Every app for the settings screen: built-in, then approved, then found on this phone. */
    fun listed(context: Context): List<Listed> {
        val pm = context.packageManager
        val installed = { pkg: String ->
            try {
                pm.getPackageInfo(pkg, 0); true
            } catch (_: PackageManager.NameNotFoundException) {
                false
            }
        }
        val disabled = set(context, KEY_DISABLED)
        val enabled = set(context, KEY_ENABLED)
        val approved = approvedList(context)
        val never = NEVER + approved.never
        val out = ArrayList<Listed>()
        val seen = HashSet<String>()
        for ((pkg, src) in BUILT_IN) {
            if (pkg in never) continue
            out += Listed(pkg, src, Origin.BUILT_IN, installed(pkg), pkg !in disabled)
            seen += pkg
        }
        val found = foundUpiApps(context)
        for ((pkg, src) in approved.apps) {
            if (pkg in seen || pkg in never) continue
            out += Listed(pkg, src, Origin.APPROVED, pkg in found || installed(pkg), pkg in enabled)
            seen += pkg
        }
        for ((pkg, name) in found) {
            if (pkg in seen || pkg in never) continue
            out += Listed(pkg, Source(name, Kind.UPI), Origin.FOUND, true, pkg in enabled)
            seen += pkg
        }
        return out
    }

    /** Switches an app on or off. False if it may not be read at all (never-list or unknown). */
    fun setEnabledByUser(context: Context, pkg: String, on: Boolean): Boolean {
        if (isNever(context, pkg)) return false
        val key = when {
            pkg in BUILT_IN -> KEY_DISABLED
            pkg in approvedList(context).apps || pkg in foundUpiApps(context) -> KEY_ENABLED
            // Switching off always works, even for an app no longer found
            !on -> KEY_ENABLED
            else -> return false
        }
        val next = set(context, key).toMutableSet()
        val add = if (key == KEY_DISABLED) !on else on
        if (add) next.add(pkg) else next.remove(pkg)
        prefs(context).edit().putStringSet(key, next).apply()
        return true
    }

    /** Pure lookup on the built-in list, for tests. */
    internal fun builtIn(pkg: String): Source? = if (pkg in NEVER) null else BUILT_IN[pkg]
}
