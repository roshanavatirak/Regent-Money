package com.regentmoney.notif

import android.content.Context

/**
 * Which apps' notifications we read, and what kind of app each one is.
 *
 * Content of any other app is never parsed: [PaymentNotificationListener] checks this list
 * before it touches a notification's text.
 */
object NotificationSources {

    enum class Kind {
        /** UPI / wallet apps: short "Paid ₹50 to X" / "X paid you ₹200" style texts. */
        UPI,
        /** Bank apps: texts usually mirror the bank's SMS alert. */
        BANK,
    }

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

    /** Chat apps carry other people's private messages: never readable, even if the server lists them. */
    private val NEVER = setOf("com.whatsapp", "com.whatsapp.w4b", "org.telegram.messenger")

    private const val PREFS = "regent_native_prefs"
    /** Extra UPI-kind packages pushed from the server (like bank_sender_ids for SMS). */
    private const val KEY_EXTRA = "notif_extra_packages"
    /** Packages the user switched off in settings (Phase 2). */
    private const val KEY_DISABLED = "notif_disabled_packages"

    fun lookup(context: Context, pkg: String): Source? {
        if (pkg in NEVER) return null
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        if (prefs.getStringSet(KEY_DISABLED, emptySet())!!.contains(pkg)) return null
        BUILT_IN[pkg]?.let { return it }
        return if (prefs.getStringSet(KEY_EXTRA, emptySet())!!.contains(pkg)) Source(pkg, Kind.UPI) else null
    }

    /** Built-in apps, for the settings screen. Keep the manifest's <queries> in step with this list. */
    fun all(): Map<String, Source> = BUILT_IN

    fun isDisabledByUser(context: Context, pkg: String): Boolean =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getStringSet(KEY_DISABLED, emptySet())!!.contains(pkg)

    fun setDisabledByUser(context: Context, pkg: String, disabled: Boolean) {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val next = prefs.getStringSet(KEY_DISABLED, emptySet())!!.toMutableSet()
        if (disabled) next.add(pkg) else next.remove(pkg)
        prefs.edit().putStringSet(KEY_DISABLED, next).apply()
    }

    /** Pure lookup on the built-in list, for tests. */
    internal fun builtIn(pkg: String): Source? = if (pkg in NEVER) null else BUILT_IN[pkg]
}
