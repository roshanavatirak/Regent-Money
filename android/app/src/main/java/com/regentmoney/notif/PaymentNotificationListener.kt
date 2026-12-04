package com.regentmoney.notif

import android.app.Notification
import android.content.ComponentName
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.util.Log
import java.util.concurrent.Executors

/**
 * Reads payment / bank app notifications the moment they're posted, including while the
 * phone is locked. Android binds and wakes this service itself; it needs no foreground service.
 *
 * Only runs once the user grants Notification access in system settings. In release builds the
 * component is disabled (res/values/bools.xml) until the in-app disclosure screen ships.
 *
 * Every result is kept on the phone in [NotificationShadowStore] (the screen's "recently
 * detected" list). With live sync on, new payments also go to the account via
 * [NotificationSyncWorker].
 */
class PaymentNotificationListener : NotificationListenerService() {

    companion object {
        private const val TAG = "PaymentNotifListener"
        private const val RECENT_WINDOW_MS = 2 * 60_000L
        private const val RECENT_MAX = 64
    }

    private val worker = Executors.newSingleThreadExecutor()

    /** sbn key + text -> time seen; apps often re-post or update the same notification. */
    private val recent = object : LinkedHashMap<String, Long>(RECENT_MAX, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Long>?) = size > RECENT_MAX
    }

    override fun onListenerConnected() {
        Log.i(TAG, "Notification listener connected")
    }

    override fun onListenerDisconnected() {
        // Some OEMs unbind listeners under memory pressure; ask to be bound again
        try {
            requestRebind(ComponentName(this, PaymentNotificationListener::class.java))
        } catch (e: Exception) {
            Log.w(TAG, "requestRebind failed", e)
        }
    }

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        val pkg = sbn.packageName ?: return
        // Allow-list FIRST: other apps' notifications are never read
        val source = NotificationSources.lookup(this, pkg) ?: return
        val n = sbn.notification ?: return
        if (sbn.isOngoing || (n.flags and Notification.FLAG_GROUP_SUMMARY) != 0) return

        val extras = n.extras ?: return
        val title = (extras.getCharSequence(Notification.EXTRA_TITLE_BIG)
            ?: extras.getCharSequence(Notification.EXTRA_TITLE))?.toString()
        val text = (extras.getCharSequence(Notification.EXTRA_BIG_TEXT)
            ?: extras.getCharSequence(Notification.EXTRA_TEXT)
            ?: extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)?.joinToString(" "))?.toString()
        val postTime = sbn.postTime
        val key = sbn.key

        worker.execute {
            try {
                val dedupeKey = "$key|${title.orEmpty()}|${text.orEmpty()}"
                val now = System.currentTimeMillis()
                val seenAt = synchronized(recent) { recent[dedupeKey] }
                if (seenAt != null && now - seenAt < RECENT_WINDOW_MS) return@execute
                synchronized(recent) { recent[dedupeKey] = now }

                val outcome = NotificationParser.parse(pkg, source, title, text)
                val notifId = NotificationParser.notifId(pkg, "${title.orEmpty()}|${text.orEmpty()}", postTime)
                val isNew = NotificationShadowStore.record(this, pkg, outcome, notifId, postTime)
                // Live: send it to the account; the server matches it with the bank SMS
                val parsed = outcome.parsed
                if (parsed != null && isNew && NotificationSyncWorker.isLive(this)) {
                    NotificationSyncWorker.enqueue(this, pkg, parsed, notifId, postTime)
                }
                // Never log the text or the parsed fields
                Log.d(TAG, "$pkg -> ${outcome.reason}")
            } catch (e: Exception) {
                Log.w(TAG, "Failed to handle notification from $pkg", e)
            }
        }
    }

    override fun onDestroy() {
        worker.shutdown()
        super.onDestroy()
    }
}
