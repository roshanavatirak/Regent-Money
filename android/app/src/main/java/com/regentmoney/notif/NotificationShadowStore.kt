package com.regentmoney.notif

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/**
 * On-phone log of payments detected from notifications: the screen's "recently detected" list,
 * per-app outcome counters (accuracy), and the first line of duplicate suppression before the
 * server's own matching. Holds extracted fields only, never the notification text.
 */
object NotificationShadowStore {

    private const val PREFS = "regent_notif_shadow"
    private const val KEY_ENTRIES = "entries"
    private const val KEY_STATS = "stats"
    private const val MAX_ENTRIES = 200

    /**
     * Counts the outcome and keeps a parsed payment. Returns false when this payment was already
     * kept (same notification, or another app announcing the same UPI reference).
     */
    @Synchronized
    fun record(context: Context, pkg: String, outcome: NotificationParser.Outcome, txId: String?, postTime: Long): Boolean {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

        val stats = JSONObject(prefs.getString(KEY_STATS, "{}") ?: "{}")
        val app = stats.optJSONObject(pkg) ?: JSONObject()
        app.put(outcome.reason, app.optInt(outcome.reason) + 1)
        stats.put(pkg, app)

        val editor = prefs.edit().putString(KEY_STATS, stats.toString())

        var kept = false
        val p = outcome.parsed
        if (p != null && txId != null) {
            val entries = JSONArray(prefs.getString(KEY_ENTRIES, "[]") ?: "[]")
            // Same transaction already stored (re-posted notification, or the same RRN)
            val ref = p.referenceId
            val duplicate = (0 until entries.length()).any {
                val e = entries.optJSONObject(it) ?: return@any false
                e.optString("id") == txId || (ref != null && !e.isNull("referenceId") && e.optString("referenceId") == ref)
            }
            if (!duplicate) {
                entries.put(
                    JSONObject()
                        .put("id", txId)
                        .put("pkg", pkg)
                        .put("app", p.appName)
                        .put("postTime", postTime)
                        .put("amount", p.amount)
                        .put("type", p.type)
                        .put("merchant", p.merchant)
                        .put("accountSuffix", p.accountSuffix)
                        .put("bankName", p.bankName)
                        .put("referenceId", p.referenceId ?: JSONObject.NULL)
                        .put("counterpartyKey", p.counterpartyKey ?: JSONObject.NULL),
                )
                val trimmed = JSONArray()
                val start = maxOf(0, entries.length() - MAX_ENTRIES)
                for (i in start until entries.length()) trimmed.put(entries.get(i))
                editor.putString(KEY_ENTRIES, trimmed.toString())
                kept = true
            } else {
                app.put("duplicate", app.optInt("duplicate") + 1)
                editor.putString(KEY_STATS, stats.toString())
            }
        }
        editor.apply()
        return kept
    }

    /** For the Phase 2 bridge / debug screen. */
    fun entriesJson(context: Context): String =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_ENTRIES, "[]") ?: "[]"

    fun statsJson(context: Context): String =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_STATS, "{}") ?: "{}"

    /** Privacy Center "delete notification data" (Phase 4). */
    fun clear(context: Context) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().clear().apply()
    }
}
