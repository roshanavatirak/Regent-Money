package com.regentmoney

import android.content.Context
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject

/**
 * EPFO credit and balance SMS, read the moment they arrive (docs/plans/pf-account.md).
 * Same rules as src/features/pf/epfoSms.ts (keep the two in step). Only when the user has an
 * EPFO account (pf_config, set by the app); only EPFO's headers; OTPs are dropped before this.
 * The text never leaves the phone: the month, the amount and the balance go to EpfoSyncWorker.
 */
object EpfoSms {
    private const val TAG = "EpfoSms"
    private const val PREFS = "regent_native_prefs"
    const val CONFIG_KEY = "pf_config"

    data class Config(val uanLast4: String?, val senders: Set<String>)
    data class Credit(val dueMonth: String, val contribution: Double, val balance: Double?, val tail: String?)
    data class Balance(val balance: Double, val tail: String?)

    /** The EPFO account details the app stored; null when there is no EPFO account. */
    fun config(context: Context): Config? {
        val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(CONFIG_KEY, null) ?: return null
        return try {
            val o = JSONObject(raw)
            val arr = o.optJSONArray("senders") ?: JSONArray()
            val senders = (0 until arr.length())
                .map { arr.getString(it).uppercase().replace(Regex("[^A-Z0-9]"), "") }
                .filter { it.length in 4..8 }.toSet()
            Config(o.optString("uanLast4").takeIf { Regex("^\\d{4}$").matches(it) }, if (senders.isEmpty()) setOf("EPFOHO") else senders)
        } catch (e: Exception) {
            null
        }
    }

    fun isEpfoSender(address: String, senders: Set<String>): Boolean {
        val upper = address.uppercase().trim()
        if (upper.isEmpty() || Regex("^\\+?[\\d\\s-]+$").matches(upper)) return false
        val parts = upper.split("-")
        val core = (if (parts.size >= 2) parts[1] else parts[0]).replace(Regex("[^A-Z0-9]"), "")
        return core in senders
    }

    private const val AMOUNT = "(?:rs\\.?|inr|₹)\\s*([0-9][0-9,]*(?:\\.\\d{1,2})?)"
    private val NOT_A_CREDIT = Regex("\\b(otp|one time password|kyc|claim|settle|password|login|aadhaar|seeded|approved|rejected|grievance)\\b", RegexOption.IGNORE_CASE)
    private val MONTHS = listOf("jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec")

    private fun amount(s: String?): Double? {
        val n = s?.replace(",", "")?.toDoubleOrNull() ?: return null
        return if (n >= 0 && n < 1e9) Math.round(n * 100) / 100.0 else null
    }

    private fun tailOf(text: String): String? =
        Regex("[x*]{3,}\\s*(\\d{4})\\b", RegexOption.IGNORE_CASE).find(text)?.groupValues?.get(1)

    /** `MMYYYY`, `MM/YYYY`, `YYYYMM` or `Mon-YYYY` → `YYYY-MM`. */
    fun readDueMonth(raw: String?): String? {
        val s = raw?.trim() ?: return null
        fun ok(y: Int, m: Int) = if (y in 2000..2100 && m in 1..12) "%04d-%02d".format(y, m) else null
        Regex("^(\\d{2})[/-]?(\\d{4})$").find(s)?.let { m -> ok(m.groupValues[2].toInt(), m.groupValues[1].toInt())?.let { return it } }
        Regex("^(\\d{4})[/-]?(\\d{2})$").find(s)?.let { m -> return ok(m.groupValues[1].toInt(), m.groupValues[2].toInt()) }
        Regex("^([a-z]{3})[a-z]*[\\s/-]*(\\d{4})$", RegexOption.IGNORE_CASE).find(s)?.let { m ->
            val i = MONTHS.indexOf(m.groupValues[1].lowercase())
            return if (i >= 0) ok(m.groupValues[2].toInt(), i + 1) else null
        }
        return null
    }

    /** A contribution-credit SMS; null unless it names a received contribution for a due month. */
    fun parseCredit(body: String): Credit? {
        val text = body.replace(Regex("\\s+"), " ").trim()
        if (text.isEmpty() || NOT_A_CREDIT.containsMatchIn(text)) return null
        if (!Regex("contribution", RegexOption.IGNORE_CASE).containsMatchIn(text) ||
            !Regex("(received|credited|deposited)", RegexOption.IGNORE_CASE).containsMatchIn(text)) return null
        val contribution = amount(Regex("contribution\\s*(?:of|amount)?\\s*:?\\s*$AMOUNT", RegexOption.IGNORE_CASE).find(text)?.groupValues?.get(1))
        val dueRaw = Regex(
            "due[\\s-]*month\\s*(?:of|:)?\\s*([0-9]{6}|[0-9]{2}[/-][0-9]{4}|[0-9]{4}[/-][0-9]{2}|[a-z]{3,9}[\\s/-]*[0-9]{4})",
            RegexOption.IGNORE_CASE,
        ).find(text)?.groupValues?.get(1)
        val dueMonth = readDueMonth(dueRaw)
        if (contribution == null || contribution <= 0 || dueMonth == null) return null
        val balance = amount(Regex("balance.{0,80}?$AMOUNT", RegexOption.IGNORE_CASE).find(text)?.groupValues?.get(1))
        return Credit(dueMonth, contribution, balance, tailOf(text))
    }

    /** A balance reply: your share + the company share, or a stated EPF balance (pension left out). */
    fun parseBalance(body: String): Balance? {
        val text = body.replace(Regex("\\s+"), " ").trim()
        if (text.isEmpty() || Regex("\\b(otp|one time password|password)\\b", RegexOption.IGNORE_CASE).containsMatchIn(text)) return null
        if (!Regex("balance", RegexOption.IGNORE_CASE).containsMatchIn(text)) return null
        val tail = tailOf(text)
        val ee = amount(Regex("\\b(?:ee|employee)(?:\\s*(?:share|amt|amount))?\\s*:?\\s*$AMOUNT", RegexOption.IGNORE_CASE).find(text)?.groupValues?.get(1))
        val er = amount(Regex("\\b(?:er|employer)(?:\\s*(?:share|amt|amount))?\\s*:?\\s*$AMOUNT", RegexOption.IGNORE_CASE).find(text)?.groupValues?.get(1))
        if (ee != null && er != null) return Balance(Math.round((ee + er) * 100) / 100.0, tail)
        val stated = amount(Regex("(?:epf|pf)?\\s*balance.{0,40}?$AMOUNT", RegexOption.IGNORE_CASE).find(text)?.groupValues?.get(1))
        return if (stated != null && stated > 0) Balance(stated, tail) else null
    }

    /**
     * An EPFO message just arrived: read it and queue its numbers. Unread ones are left for the
     * app's catch-up (which counts them), so nothing is lost or counted twice.
     */
    fun handle(context: Context, body: String, timestamp: Long, config: Config) {
        val credit = parseCredit(body)
        val reply = if (credit == null) parseBalance(body) else null
        val tail = credit?.tail ?: reply?.tail
        // Someone else's PF on this phone
        if (tail != null && config.uanLast4 != null && tail != config.uanLast4) return
        val balance = credit?.balance ?: reply?.balance
        if (credit == null && balance == null) {
            Log.d(TAG, "EPFO message not read on arrival; the app's catch-up will look at it")
            return
        }
        EpfoSyncWorker.enqueue(
            context,
            smsId = "rx_" + SmsParser.contentId(body),
            postedAt = timestamp,
            dueMonth = credit?.dueMonth,
            contribution = credit?.contribution,
            balance = balance,
        )
    }
}
