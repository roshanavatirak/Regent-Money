package com.regentmoney.capture

import android.app.Notification
import android.os.Build
import android.os.Bundle
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.Executors

/**
 * PHASE 0 — DEBUG BUILDS ONLY (lives in src/debug, never compiled into release).
 *
 * Records the raw fields of notifications posted by payment / bank apps so we can write
 * NotificationParser rules from real samples instead of guesses.
 *
 * Output (pull with adb, see docs/notification-capture.md):
 *   <externalFilesDir>/notif-capture/capture-YYYY-MM-DD.jsonl   full fields, target apps only
 *   <externalFilesDir>/notif-capture/discovery.json             package name -> count, ALL apps, no content
 *
 * Privacy rules for this tool:
 *  - Content is captured ONLY for packages in [TARGET_PACKAGES] (+ optional extra_packages.txt).
 *  - WhatsApp is deliberately NOT a target: its notifications carry personal chats.
 *  - Nothing is sent anywhere and notification text is never written to logcat.
 *  - Samples contain real names/amounts: keep them out of git (notif-samples/ is gitignored).
 */
class NotificationCaptureService : NotificationListenerService() {

    companion object {
        private const val TAG = "NotifCapture"

        /** Starting allow-list. Verify each id against discovery.json on a real device. */
        val TARGET_PACKAGES = setOf(
            "com.google.android.apps.nbu.paisa.user", // Google Pay
            "com.phonepe.app",                        // PhonePe
            "net.one97.paytm",                        // Paytm
            "com.paytm.business",                     // Paytm for Business
            "in.org.npci.upiapp",                     // BHIM
            "com.msf.kbank.mobile",                   // Kotak Mobile Banking
            "com.kotak811mobilebankingapp.instantsavingsupiscanandpayrecharge", // Kotak 811
            "com.sbi.lotusintouch",                   // SBI YONO
            "com.sbi.upi",                            // BHIM SBI Pay
            "org.altruist.BajajExperia",              // Bajaj Finserv / Bajaj Pay
            "com.mobikwik_new",                       // MobiKwik
            "com.naviapp",                            // Navi
            "indwin.c3.shareapp",                     // slice
            "com.dreamplug.androidapp",               // CRED
            "in.amazon.mShop.android.shopping",       // Amazon Pay
            "com.csam.icici.bank.imobile",            // ICICI iMobile
            "com.snapwork.hdfc",                      // HDFC MobileBanking
            "com.axis.mobile",                        // Axis Mobile
            "com.freecharge.android",                 // Freecharge
            "money.super.payments",                   // super.money
        )

        private val TEXT_KEYS = listOf(
            Notification.EXTRA_TITLE,
            Notification.EXTRA_TITLE_BIG,
            Notification.EXTRA_TEXT,
            Notification.EXTRA_BIG_TEXT,
            Notification.EXTRA_SUB_TEXT,
            Notification.EXTRA_SUMMARY_TEXT,
            Notification.EXTRA_INFO_TEXT,
        )
    }

    // Single thread: keeps file writes ordered and off the binder thread.
    private val io = Executors.newSingleThreadExecutor()
    private val discovery = mutableMapOf<String, Int>()

    private val outDir: File by lazy {
        File(getExternalFilesDir(null) ?: filesDir, "notif-capture").apply { mkdirs() }
    }

    override fun onListenerConnected() {
        Log.i(TAG, "Capture listener connected; writing to ${outDir.absolutePath}")
        loadDiscovery()
        // Also record what is already in the shade when access is granted.
        try {
            activeNotifications?.forEach { record(it, "active_on_connect") }
        } catch (e: Exception) {
            Log.w(TAG, "Could not read active notifications", e)
        }
    }

    override fun onNotificationPosted(sbn: StatusBarNotification) = record(sbn, "posted")

    override fun onNotificationRemoved(sbn: StatusBarNotification) {
        // Only the fact of removal (helps spot apps that post-then-replace). No content.
        if (!isTarget(sbn.packageName)) return
        val line = JSONObject()
            .put("event", "removed")
            .put("capturedAt", System.currentTimeMillis())
            .put("pkg", sbn.packageName)
            .put("key", sbn.key)
        append(line)
    }

    private fun record(sbn: StatusBarNotification, event: String) {
        val pkg = sbn.packageName ?: return
        io.execute { bumpDiscovery(pkg) }
        if (!isTarget(pkg)) return

        try {
            val n = sbn.notification
            val extras = n.extras ?: Bundle.EMPTY
            val fields = JSONObject()
            for (k in TEXT_KEYS) {
                extras.getCharSequence(k)?.toString()?.takeIf { it.isNotBlank() }?.let {
                    fields.put(k.removePrefix("android."), it)
                }
            }
            extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)?.let { lines ->
                fields.put("textLines", JSONArray(lines.map { it.toString() }))
            }
            n.tickerText?.toString()?.takeIf { it.isNotBlank() }?.let { fields.put("ticker", it) }

            val line = JSONObject()
                .put("event", event)
                .put("capturedAt", System.currentTimeMillis())
                .put("postTime", sbn.postTime)
                .put("when", n.`when`)
                .put("pkg", pkg)
                .put("key", sbn.key)
                .put("id", sbn.id)
                .put("tag", sbn.tag ?: JSONObject.NULL)
                .put("channelId", if (Build.VERSION.SDK_INT >= 26) n.channelId ?: JSONObject.NULL else JSONObject.NULL)
                .put("category", n.category ?: JSONObject.NULL)
                .put("template", extras.getString(Notification.EXTRA_TEMPLATE) ?: JSONObject.NULL)
                .put("ongoing", sbn.isOngoing)
                .put("groupSummary", (n.flags and Notification.FLAG_GROUP_SUMMARY) != 0)
                .put("group", n.group ?: JSONObject.NULL)
                .put("sdk", Build.VERSION.SDK_INT)
                .put("device", "${Build.MANUFACTURER} ${Build.MODEL}")
                .put("fields", fields)
            append(line)
            // Never log content — only that something was captured.
            Log.d(TAG, "captured $event from $pkg")
        } catch (e: Exception) {
            Log.w(TAG, "capture failed for $pkg", e)
        }
    }

    private fun isTarget(pkg: String): Boolean = pkg in TARGET_PACKAGES || pkg in extraPackages()

    /** Optional: one package per line in notif-capture/extra_packages.txt (push with adb). */
    private fun extraPackages(): Set<String> = try {
        File(outDir, "extra_packages.txt").takeIf { it.exists() }
            ?.readLines()?.map { it.trim() }
            ?.filter { it.isNotEmpty() && !it.startsWith("#") && it != "com.whatsapp" && it != "com.whatsapp.w4b" }
            ?.toSet() ?: emptySet()
    } catch (_: Exception) {
        emptySet()
    }

    private fun append(line: JSONObject) {
        io.execute {
            try {
                val day = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
                File(outDir, "capture-$day.jsonl").appendText(line.toString() + "\n")
            } catch (e: Exception) {
                Log.w(TAG, "write failed", e)
            }
        }
    }

    private fun loadDiscovery() = io.execute {
        try {
            val f = File(outDir, "discovery.json")
            if (!f.exists()) return@execute
            val obj = JSONObject(f.readText())
            obj.keys().forEach { discovery[it] = obj.optInt(it) }
        } catch (_: Exception) {
        }
    }

    /** Runs on [io]. Package names + counts only, for every app — used to confirm package ids. */
    private fun bumpDiscovery(pkg: String) {
        discovery[pkg] = (discovery[pkg] ?: 0) + 1
        try {
            val sorted = discovery.entries.sortedByDescending { it.value }
            val obj = JSONObject()
            sorted.forEach { obj.put(it.key, it.value) }
            File(outDir, "discovery.json").writeText(obj.toString(2))
        } catch (_: Exception) {
        }
    }

    override fun onDestroy() {
        io.shutdown()
        super.onDestroy()
    }
}
