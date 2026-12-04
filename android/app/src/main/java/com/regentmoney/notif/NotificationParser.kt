package com.regentmoney.notif

import com.regentmoney.SmsParser
import kotlin.math.abs

/**
 * Turns a payment-app notification (title + text) into transaction fields, on the phone.
 *
 * UPI apps write short, app-specific lines ("Rahul paid you ₹200", "Paid ₹50 to Tea Stall"),
 * so they get their own direction and counterparty rules here. Bank apps mostly repeat their
 * SMS alert, so they go through [SmsParser].
 *
 * PROVISIONAL: the patterns below are written from known formats and must be re-checked
 * against the Phase 0 captures (docs/runbooks/notification-capture.md) before going live.
 */
object NotificationParser {

    data class ParsedNotification(
        val amount: Double,
        val type: String,              // "debit" | "credit"
        val merchant: String,          // counterparty name, or "Spends" / "Credits"
        val accountSuffix: String,     // "XXXX" when the notification doesn't say
        val bankName: String,          // "Bank" when unknown
        val referenceId: String?,
        val counterpartyKey: String?,
        val appName: String,
    )

    /** Why a notification was or wasn't turned into a transaction; counted per app, never with text. */
    data class Outcome(val parsed: ParsedNotification?, val reason: String)

    private val I = RegexOption.IGNORE_CASE
    private val WS = Regex("\\s+")

    // ---- rejections -------------------------------------------------------------------------
    private val REQUEST = Regex("\\b(?:requested|requesting|has\\s+requested|is\\s+requesting|request(?:ed)?\\s+(?:money|payment|for)|collect\\s+request|payment\\s+request|asks?\\s+you\\s+to\\s+pay)\\b", I)
    private val PENDING = Regex("\\b(?:pending|processing|in\\s+progress|on\\s+hold|awaiting|will\\s+be|is\\s+scheduled|scheduled\\s+for|failed|declined|unsuccessful|rejected|cancelled|canceled|could\\s+not|couldn't|reversal\\s+initiated)\\b", I)
    private val PROMO = Regex("\\b(?:cashback|offer|offers|win|won|reward|rewards|scratch\\s*card|coupon|voucher|flat\\s+(?:₹|rs)|\\d+\\s*%\\s*off|pre-?approved|loan|credit\\s+limit|apply\\s+now|claim|lucky|refer|invite|free)\\b", I)
    private val REMINDER = Regex("\\b(?:due|overdue|reminder|remind|bill\\s+(?:is|of|for)|pay\\s+now|expir\\w*|renew\\w*|recharge\\s+now|low\\s+balance|autopay\\s+(?:set|scheduled)|mandate\\s+(?:created|request))\\b", I)

    // ---- direction (checked before SmsParser, whose "paid" means debit) ---------------------
    private const val AMT = "(?:₹|rs\\.?|inr)\\s*[\\d,]+(?:\\.\\d{1,2})?"
    private val CREDIT_PHRASE = Regex(
        "\\b(?:paid\\s+you|sent\\s+you|you(?:'ve|\\s+have)?\\s+received|received\\s+$AMT|$AMT\\s+received|money\\s+received|payment\\s+received|credited\\s+(?:to|in(?:to)?)\\s+your|added\\s+to\\s+your\\s+(?:bank|a/c|account))",
        I,
    )
    private val DEBIT_PHRASE = Regex(
        "\\b(?:you(?:'ve|\\s+have)?\\s+(?:paid|sent)|paid\\s+$AMT|sent\\s+$AMT|$AMT\\s+(?:paid|sent)\\s+to|payment\\s+of\\s+$AMT|payment\\s+(?:successful|done|complete)|paid\\s+successfully|debited\\s+from\\s+your)",
        I,
    )

    // ---- fields -----------------------------------------------------------------------------
    private val AMOUNT = Regex("(?:₹|rs\\.?|inr)\\s*([\\d,]+(?:\\.\\d{1,2})?)", I)
    private const val NAME = "([A-Za-z][A-Za-z0-9 &.'_@-]{1,48}?)"
    private const val NAME_END = "(?=\\s*(?:[,.;!|]\\s|[,;!|]|\\.$|$)|\\s+(?:on|via|using|from|for|through|thru|ref|upi|txn|in\\s+your|to\\s+your|at\\s+\\d)\\b)"
    private val TO_NAME = Regex("\\bto\\s+$NAME$NAME_END", I)
    private val FROM_NAME = Regex("\\bfrom\\s+$NAME$NAME_END", I)
    private val SUBJECT_PAID_YOU = Regex("^$NAME\\s+(?:has\\s+)?(?:paid|sent)\\s+you\\b", I)
    private val VPA = Regex("\\b([a-z0-9][a-z0-9._-]{1,40}@[a-z][a-z0-9-]{1,})\\b", I)
    private val REFERENCE = Regex(
        "(?:upi\\s*ref(?:erence)?(?:\\s*(?:no|id|number))?\\.?|utr(?:\\s*no\\.?)?|rrn|ref(?:erence)?\\s*(?:no|id|number)?\\.?|txn\\s*(?:id|no)\\.?|transaction\\s*id)\\s*[:\\-#]?\\s*([A-Za-z0-9]{8,22})",
        I,
    )
    private val UPI_RRN = Regex("\\bupi\\s*[:\\-]?\\s*(\\d{12})\\b", I)
    private val MASKED_SUFFIX = Regex("(?:ending(?:\\s+with)?|ending\\s+in|[•*]{2,}|\\bx{2,})\\s*(\\d{4})\\b", I)
    private val NAME_JUNK = Regex("^(?:you|your|bank|account|a/c|wallet|upi|the|a|self|me|my)$", I)

    fun parse(pkg: String, source: NotificationSources.Source, title: String?, text: String?): Outcome {
        val t = title.orEmpty().replace(WS, " ").trim()
        val b = text.orEmpty().replace(WS, " ").trim()
        if (t.isEmpty() && b.isEmpty()) return Outcome(null, "empty")
        // Title first: GPay puts the payer's name in the title and "Paid you ₹200" in the text
        val clean = when {
            t.isEmpty() -> b
            b.isEmpty() -> t
            b.contains(t, ignoreCase = true) -> b
            else -> "$t. $b"
        }
        val lower = clean.lowercase()

        if (SmsParser.isOtpMessage(clean)) return Outcome(null, "otp")
        if (REQUEST.containsMatchIn(lower)) return Outcome(null, "request")
        if (PENDING.containsMatchIn(lower)) return Outcome(null, "not_completed")
        if (REMINDER.containsMatchIn(lower)) return Outcome(null, "reminder")
        if (PROMO.containsMatchIn(lower)) return Outcome(null, "promo")

        return when (source.kind) {
            NotificationSources.Kind.BANK -> parseBank(clean, source)
            NotificationSources.Kind.UPI -> parseUpi(clean, t, b, source)
        }
    }

    private fun parseBank(clean: String, source: NotificationSources.Source): Outcome {
        val sms = SmsParser.parse(source.bankName ?: "", clean) ?: return Outcome(null, "no_transaction")
        return Outcome(
            ParsedNotification(
                amount = sms.amount,
                type = sms.type,
                merchant = sms.merchant,
                accountSuffix = sms.accountSuffix,
                bankName = source.bankName ?: sms.bankName,
                referenceId = sms.referenceId,
                counterpartyKey = sms.counterpartyKey,
                appName = source.appName,
            ),
            "parsed",
        )
    }

    private fun parseUpi(clean: String, title: String, body: String, source: NotificationSources.Source): Outcome {
        val creditAt = CREDIT_PHRASE.find(clean)?.range?.first ?: -1
        val debitAt = DEBIT_PHRASE.find(clean)?.range?.first ?: -1
        val sms by lazy { SmsParser.parse(source.bankName ?: "", clean) }
        val type = when {
            creditAt >= 0 && debitAt >= 0 -> if (creditAt < debitAt) "credit" else "debit"
            creditAt >= 0 -> "credit"
            debitAt >= 0 -> "debit"
            else -> sms?.type ?: return Outcome(null, "no_direction")
        }

        val amount = AMOUNT.find(clean)?.groupValues?.get(1)?.replace(",", "")?.toDoubleOrNull()
            ?: sms?.amount
        if (amount == null || amount <= 0.0) return Outcome(null, "no_amount")

        val vpa = VPA.find(clean)?.groupValues?.get(1)?.lowercase()
        var merchant = counterpartyName(clean, title, body, type)
            ?: vpa?.substringBefore('@')?.replace(Regex("[._-]+"), " ")
            ?: sms?.merchant?.takeIf { it != "Spends" && it != "Credits" }
            ?: ""
        if (merchant.length < 2) merchant = if (type == "debit") "Spends" else "Credits"

        val referenceId = (REFERENCE.find(clean) ?: UPI_RRN.find(clean))?.groupValues?.get(1)
        val suffixFromSms = SmsParser.extractAccountSuffix(clean)
        val accountSuffix = if (suffixFromSms != "XXXX") suffixFromSms
            else MASKED_SUFFIX.find(clean)?.groupValues?.get(1) ?: "XXXX"
        val bankName = source.bankName ?: sms?.bankName ?: "Bank"

        return Outcome(
            ParsedNotification(
                amount = amount,
                type = type,
                merchant = merchant,
                accountSuffix = accountSuffix,
                bankName = bankName,
                referenceId = referenceId,
                counterpartyKey = vpa?.let { "vpa:$it" } ?: SmsParser.counterpartyKey(clean, type, accountSuffix),
                appName = source.appName,
            ),
            "parsed",
        )
    }

    private fun counterpartyName(clean: String, title: String, body: String, type: String): String? {
        if (type == "credit") {
            SUBJECT_PAID_YOU.find(clean)?.let { usable(it.groupValues[1]) }?.let { return it }
            FROM_NAME.find(clean)?.let { usable(it.groupValues[1]) }?.let { return it }
            // GPay: title "Rahul Sharma", text "Paid you ₹200"
            if (title.isNotEmpty() && !AMOUNT.containsMatchIn(title) && !GENERIC_TITLE.containsMatchIn(title) &&
                CREDIT_PHRASE.containsMatchIn(body)
            ) {
                usable(title)?.let { return it }
            }
        } else {
            TO_NAME.find(clean)?.let { usable(it.groupValues[1]) }?.let { return it }
        }
        return null
    }

    /** Titles that describe the event rather than name the payer ("Money received", "Payment successful"). */
    private val GENERIC_TITLE = Regex("\\b(?:received|paid|payment|money|successful|success|credited|debited|transaction|upi|alert|bank)\\b", I)
    private val TRAILING_JUNK = Regex("\\s+(?:successfully|successful|done|is|has|was)$", I)

    private fun usable(raw: String): String? {
        val name = raw.trim().trimEnd('.', ',', '!', ':').replace(TRAILING_JUNK, "").trim()
        if (name.length < 2 || NAME_JUNK.matches(name) || name.contains('@')) return null
        if (AMOUNT.containsMatchIn(name) || name.count { it.isDigit() } > 4) return null
        return name
    }

    /**
     * `notif_<hash>` of app + text + minute: the same notification re-posted (or a WorkManager
     * retry) gets the same id, while two identical ₹20 payments minutes apart don't. The UPI
     * reference travels separately; the server turns it into the `ref_<rrn>` id the SMS uses.
     */
    fun notifId(pkg: String, cleanText: String, postTime: Long): String {
        var hash = 0
        for (ch in "$pkg|$cleanText|${postTime / 60_000}") hash = (hash shl 5) - hash + ch.code
        return "notif_${abs(hash.toLong())}"
    }
}
