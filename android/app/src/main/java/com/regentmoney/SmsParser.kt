package com.regentmoney

import kotlin.math.abs

/**
 * On-device port of src/services/smsParser.ts. Real-time bank SMS are parsed here so only the
 * extracted transaction fields leave the phone, never the message text.
 *
 * Keep in step with the TypeScript parser: src/services/__fixtures__/sms-parity-cases.json is
 * checked by SmsParserTest, the app's JS tests and the backend tests.
 */
object SmsParser {

    data class ParsedSms(
        val amount: Double,
        val type: String,
        val merchant: String,
        val accountSuffix: String,
        val bankName: String,
        val isSalary: Boolean,
        val availableBalance: Double?,
        val referenceId: String?,
        /** True only when the suffix is a debit card ("Kotak Debit Card XX1479"). */
        val isDebitCard: Boolean = false,
        /** "vpa:rohit.c@okaxis" or "acct:4821": who the money went to or came from. */
        val counterpartyKey: String? = null,
        /** What the SMS is about (SmsKind in smsParser.ts): "account_debit", "card_bill_payment"... */
        val kind: String = "account_debit",
        /** 0.05–0.99: how sure the parser is that this is a real movement on the user's account. */
        val confidence: Double = 0.0,
    )

    // Counterparty key, kept identical in src/services/smsParser.ts and backend sms-parser.util.ts.
    // The whole UPI handle, not just the part before "@": two people can both be "rohit".
    private val VPA_HANDLE_TO = Regex("\\bto\\s+(?:vpa\\s+)?([a-z0-9][a-z0-9._-]{1,40}@[a-z0-9-]{2,}(?:\\.[a-z0-9-]+)*)", RegexOption.IGNORE_CASE)
    private val VPA_HANDLE_FROM = Regex("\\b(?:from|by)\\s+(?:vpa\\s+)?([a-z0-9][a-z0-9._-]{1,40}@[a-z0-9-]{2,}(?:\\.[a-z0-9-]+)*)", RegexOption.IGNORE_CASE)
    private val TO_ACCOUNT_KEY = Regex("\\bto\\s+(?:a\\/c|acct|account|ac)\\s*(?:no\\.?\\s*)?[x*.]*(\\d{3,18})\\b", RegexOption.IGNORE_CASE)
    private val FROM_ACCOUNT_KEY = Regex("\\bfrom\\s+(?:a\\/c|acct|account|ac)\\s*(?:no\\.?\\s*)?[x*.]*(\\d{3,18})\\b", RegexOption.IGNORE_CASE)

    /** "vpa:<handle>", else "acct:<last 4>" of the other side's account, else null. Never the user's own account. */
    internal fun counterpartyKey(clean: String, type: String, ownSuffix: String): String? {
        (if (type == "debit") VPA_HANDLE_TO else VPA_HANDLE_FROM).find(clean)?.let {
            return "vpa:${it.groupValues[1].lowercase()}"
        }
        (if (type == "debit") TO_ACCOUNT_KEY else FROM_ACCOUNT_KEY).find(clean)?.let {
            val last4 = it.groupValues[1].takeLast(4)
            val own = ownSuffix.filter { ch -> ch.isDigit() }.takeLast(4)
            if (last4 != own) return "acct:$last4"
        }
        return null
    }

    private val I = RegexOption.IGNORE_CASE

    // JavaScript's \s, so whitespace collapsing (and the smsId hash) matches the JS side exactly
    private val JS_WHITESPACE = Regex("[\\t\\n\\u000B\\f\\r \\u00A0\\u1680\\u2000-\\u200A\\u2028\\u2029\\u202F\\u205F\\u3000\\uFEFF]+")

    private fun collapse(text: String): String = text.replace(JS_WHITESPACE, " ").trim(' ')

    // OTP rule, kept identical in src/services/smsParser.ts and backend/src/sync/sms-parser.util.ts.
    private val OTP_FUTURE_TX = Regex("\\bwill\\s*be\\s*(?:debited|credited|refunded)\\b")
    private val OTP_COMPLETED_TX = Regex("\\b(?:debited|credited|withdrawn|deposited|refunded|spent)\\b")
    private val OTP_DISCLAIMER = Regex("\\b(?:never|do\\s*not|don't|not\\s*to|will\\s*never)\\s+(?:share|disclose|tell|ask|asks|call)\\b[^.]*")
    private val OTP_PHRASE = Regex("\\b(?:is\\s*your\\s*otp|your\\s*otp\\s*is|use\\s*otp|enter\\s*otp|otp\\s*to\\s*verify|otp\\s*for|secret\\s*(?:otp|code)|verification\\s*code\\s*is|is\\s*the\\s*verification\\s*code|one\\s*time\\s*password\\s*is)\\b")
    private val OTP_CODE_AFTER = Regex("\\b(?:otp|one\\s*time\\s*password|verification\\s*code|security\\s*code|authentication\\s*code)\\b[^.]{0,30}?\\b\\d{4,8}\\b")
    private val OTP_CODE_BEFORE = Regex("\\b\\d{4,8}\\b[^.]{0,20}?\\b(?:otp|one\\s*time\\s*password|verification\\s*code)\\b")

    /**
     * True when the SMS carries a one-time password. A completed debit/credit alert that only
     * warns "never share your OTP" is not an OTP; a bank OTP mentioning "txn of Rs 500" is.
     */
    fun isOtpMessage(body: String?): Boolean {
        if (body.isNullOrEmpty()) return false
        val lower = collapse(body).lowercase().replace(OTP_FUTURE_TX, " ")
        if (OTP_COMPLETED_TX.containsMatchIn(lower)) return false
        val text = lower.replace(OTP_DISCLAIMER, " ")
        return OTP_PHRASE.containsMatchIn(text) || OTP_CODE_AFTER.containsMatchIn(text) || OTP_CODE_BEFORE.containsMatchIn(text)
    }

    private val NOT_COMPLETED = Regex("\\b(?:will be credited|will be debited|will be refunded|will be initiated|will be reversed|is scheduled|request has been placed|subject to clearing|declined|failed|unsuccessful|bounced|rejected|cancelled|canceled)\\b", I)
    private val SPAM = Regex("\\b(?:pre-approved\\s*loan|apply\\s*now|claim\\s*your\\s*reward|congratulations!?\\s*you\\s*are\\s*eligible)\\b", I)
    // Notices that are not money moving in or out of the user's bank account, kept identical in
    // src/services/smsParser.ts and backend sms-parser.util.ts. See docs/plans/sms-parser-hardening.md.
    // A card issuer or lender confirming a repayment: the bank debit that paid it is the real
    // movement, and the "received"/"credited" wording here must never become income.
    private val LIABILITY = Regex("\\b(?:credit\\s*card|card\\s*(?:account|a\\/c)|loan|emi|outstanding|pay\\s*later|bnpl|limit)\\b")
    private val REPAYMENT_RECEIVED = Regex("\\b(?:re)?payment\\s+(?:of\\s+)?(?:(?:rs\\.?|inr|₹)\\s*)?[\\d,]*(?:\\.\\d+)?\\s*(?:has\\s+been\\s+|is\\s+|was\\s+)?received\\b")
    private val RECEIVED_YOUR_PAYMENT = Regex("\\b(?:received|receipt\\s+of)\\s+(?:your\\s+|the\\s+)?(?:emi\\s+|loan\\s+|card\\s+|bill\\s+)?(?:re)?payment\\b")
    private val PAYMENT_CREDITED_TO_CARD = Regex("\\b(?:re)?payment\\b.*\\bcredited\\s+(?:to|in|into)\\s+(?:your\\s+)?(?:[a-z]+\\s+){0,3}?(?:credit\\s*)?card\\b")
    private val THANKS_FOR_PAYMENT = Regex("\\bthank\\s*(?:you|s)\\s+for\\s+(?:your\\s+|the\\s+)?(?:re)?payment\\b")
    private val BANK_ACCOUNT_CREDIT = Regex("\\b(?:credited\\s+(?:to|in|into)\\s+(?:your\\s+)?(?:bank\\s+|savings\\s+)?(?:a\\/c|acct|account|ac)\\b|(?:in|to|into)\\s+your\\s+(?:bank\\s+|savings\\s+)?(?:a\\/c|acct|account)\\b)")
    // Collect requests ask for money; nothing has moved yet
    private val COLLECT_REQUEST = Regex("\\b(?:collect\\s+request|(?:has\\s+)?requested\\s+(?:money|a\\s+payment|payment|rs|inr)|money\\s+request|payment\\s+request)")
    // Due reminders and statements carry an amount but are not a transaction
    private val DUE_NOTICE = Regex("\\b(?:is\\s+due|due\\s+(?:on|by|date)|min(?:imum)?\\s*(?:amount\\s*)?due|total\\s*(?:amount\\s*)?due|amount\\s+due|overdue|statement\\s+(?:for|of|is|has)|bill\\s+(?:is\\s+|has\\s+been\\s+)?generated|payment\\s+reminder)")
    private val COMPLETED_MOVE = Regex("\\b(?:debited|credited|deducted|spent|withdrawn|deposited|charged|transferred|used\\s+(?:at|for|on)|done\\s+(?:at|on|for)|purchase|txn\\s+(?:of|at)|transaction\\s+(?:of|at))\\b")
    private val CHEQUE_RETURNED = Regex("\\b(?:cheque|chq)\\b.*\\b(?:returned|dishono(?:u)?red|unpaid)\\b")
    private val DEBITED_WORD = Regex("\\bdebited\\b")
    private val MOVED_WORD = Regex("\\b(?:debited|credited|deducted)\\b")
    // The user's own account, named as where the money landed or left: "credited to A/c XX5039"
    private val CREDITED_TO_ACCOUNT = Regex("\\bcredited\\s+(?:to|in|into)\\s+(?:your\\s+)?(?:a\\/c|acct|account|ac)\\.?\\s*(?:no\\.?\\s*)?[x*.]*(\\d{3,18})\\b", RegexOption.IGNORE_CASE)
    private val DEBITED_FROM_ACCOUNT = Regex("\\bdebited\\s+from\\s+(?:your\\s+)?(?:a\\/c|acct|account|ac)\\.?\\s*(?:no\\.?\\s*)?[x*.]*(\\d{3,18})\\b", RegexOption.IGNORE_CASE)

    private val RECEIVED_OR_CREDITED = Regex("\\b(?:received|credited)\\b")
    private val CASHBACK_WORD = Regex("\\b(?:cashback|reward|rewards)\\b")
    // A cheque-return or similar charge: "Charges Rs 236 debited"
    private val CHARGE_AMOUNT = Regex("\\b(?:charges?|penalty|fee)\\s*(?:of\\s*)?(?:rs\\.?|inr|₹)\\s*([\\d,]+(?:\\.\\d{1,2})?)", RegexOption.IGNORE_CASE)

    // Lenders, BNPL and card-only issuers. Their messages are about what the user owes, so a
    // "received"/"credited" from them is a repayment, never money into a bank account.
    private val LENDER_SENDER = Regex("(?:LAZYP|LZYPAY|SIMPL|BAJAJ|BAJFIN|KREDIT|KRDTBE|MONEYV|MNYVW|HOMECR|TATACAP|HDBFS|KISSHT|ZESTMN|CASHE|DMIFIN)")
    private val CARD_ISSUER_SENDER = Regex("(?:SBICRD|SBICARD|ONECRD|ONECARD|UNICRD|UNICARD|AMEX)")
    private val SENDER_PREFIX = Regex("^[A-Z]{2}-")
    private val NON_ALNUM_UPPER = Regex("[^A-Z0-9]")

    /** "lender", "card_issuer" or "other", from the SMS DLT header ("VM-BAJAJF" → lender). */
    fun senderType(sender: String): String {
        val core = sender.uppercase().replace(SENDER_PREFIX, "").replace(NON_ALNUM_UPPER, "")
        return when {
            LENDER_SENDER.containsMatchIn(core) -> "lender"
            CARD_ISSUER_SENDER.containsMatchIn(core) -> "card_issuer"
            else -> "other"
        }
    }

    /** Why a money-looking SMS is not a transaction on the user's account, or null when it may be one. */
    fun nonTransactionReason(lower: String, fromSender: String = "other"): String? {
        val owedTo = fromSender != "other"
        if (
            (LIABILITY.containsMatchIn(lower) || owedTo) &&
            !REVERSAL.containsMatchIn(lower) &&
            !CASHBACK_WORD.containsMatchIn(lower) &&
            !DEBITED_WORD.containsMatchIn(lower) &&
            !BANK_ACCOUNT_CREDIT.containsMatchIn(lower) &&
            (REPAYMENT_RECEIVED.containsMatchIn(lower) ||
                RECEIVED_YOUR_PAYMENT.containsMatchIn(lower) ||
                PAYMENT_CREDITED_TO_CARD.containsMatchIn(lower) ||
                THANKS_FOR_PAYMENT.containsMatchIn(lower) ||
                (owedTo && RECEIVED_OR_CREDITED.containsMatchIn(lower)))
        ) {
            return "repayment_ack"
        }
        if (COLLECT_REQUEST.containsMatchIn(lower) && !MOVED_WORD.containsMatchIn(lower)) return "collect_request"
        if (DUE_NOTICE.containsMatchIn(lower) && !COMPLETED_MOVE.containsMatchIn(lower)) return "due_notice"
        if (CHEQUE_RETURNED.containsMatchIn(lower)) return "cheque_returned"
        return null
    }

    // Kind rules, kept identical in src/services/smsParser.ts and backend sms-parser.util.ts
    private val KIND_CASH_WITHDRAWAL = Regex("\\b(?:atm\\s*(?:wdl|withdrawal|txn|cash)|cash\\s*(?:wdl|withdrawal|withdrawn)|withdrawn\\b[^.]{0,40}\\batm|at\\s+atm)\\b")
    private val KIND_CARD_BILL = Regex("\\btowards\\s+(?:[a-z0-9]+\\s+){0,4}credit\\s*card\\b|\\bcredit\\s*card\\s+(?:(?:ending|no\\.?)\\s+)?(?:[x*]*\\d+\\s+)?(?:bill\\s+)?payment\\b")
    private val KIND_SELF = Regex("\\(\\s*self\\s*\\)|\\bself\\s*(?:transfer|trf|tfr)\\b|\\b(?:to|from)\\s+own\\s+(?:a\\/c|acct|account|acc)\\b|\\btransfer(?:red)?\\s+(?:to|from)\\s+self\\b")
    private val KIND_EMI = Regex("\\b(?:emi\\s+(?:for|of|towards|debited|deducted|paid|amount)|towards\\s+(?:your\\s+)?(?:loan|emi)|nach|ach\\s*(?:dr|debit)|ecs|loan\\s+(?:a\\/c|account|repayment|emi)|instal+ment)\\b")
    private val KIND_BANK_CHARGE = Regex("\\b(?:sms|annual|maintenance|min(?:imum)?\\s*bal(?:ance)?|non[-\\s]?maintenance|amc|cheque\\s*return|ecs\\s*return|nach\\s*return|penal)\\s*(?:alert\\s*)?(?:charges?|fee|penalty)\\b")
    private val KIND_CASH_DEPOSIT = Regex("\\b(?:cash\\s*dep(?:osit(?:ed)?)?|deposited\\s+(?:in|by|as)\\s+cash|by\\s+cash)\\b")
    private val KIND_INVESTMENT_RETURN = Regex("\\b(?:fd|rd|fixed\\s+deposit|recurring\\s+deposit|term\\s+deposit)\\b[^.]{0,40}\\b(?:matur\\w*|closed|closure)|\\bmaturity\\s+proceeds\\b|\\bredemption\\b|\\bredeemed\\b")
    private val KIND_LOAN_DISBURSAL = Regex("\\bloan\\b[^.]{0,40}\\b(?:disburs\\w*|credited)\\b|\\bdisburs(?:ed|al|ement)\\b")

    /** What the message is about (SmsKind in smsParser.ts). `lower` is the collapsed, lower-cased message. */
    private fun classifyKind(lower: String, type: String, onCreditCard: Boolean, isSalary: Boolean, isCharge: Boolean): String {
        if (type == "debit") {
            return when {
                isCharge -> "bank_charge"
                KIND_CASH_WITHDRAWAL.containsMatchIn(lower) -> "cash_withdrawal"
                KIND_CARD_BILL.containsMatchIn(lower) -> "card_bill_payment"
                onCreditCard -> "card_spend"
                KIND_SELF.containsMatchIn(lower) -> "self_transfer"
                KIND_EMI.containsMatchIn(lower) -> "emi_debit"
                KIND_BANK_CHARGE.containsMatchIn(lower) -> "bank_charge"
                else -> "account_debit"
            }
        }
        return when {
            REVERSAL.containsMatchIn(lower) -> if (onCreditCard) "card_refund" else "refund"
            KIND_SELF.containsMatchIn(lower) -> "self_transfer"
            KIND_CASH_DEPOSIT.containsMatchIn(lower) -> "cash_deposit"
            KIND_INVESTMENT_RETURN.containsMatchIn(lower) -> "investment_return"
            KIND_LOAN_DISBURSAL.containsMatchIn(lower) -> "loan_disbursal"
            isSalary -> "salary"
            onCreditCard -> "card_refund"
            else -> "account_credit"
        }
    }

    /** How sure the parser is, in whole points so every engine gets the same number. */
    private fun scoreConfidence(
        kind: String, type: String, strongVerb: Boolean, mixedVerbs: Boolean, accountSuffix: String,
        merchantFallback: Boolean, senderKnown: Boolean, hasReference: Boolean, fromSender: String,
    ): Double {
        var points = if (kind == "account_debit" || kind == "account_credit") 80 else 90
        if (!strongVerb) points -= 10
        if (mixedVerbs) points -= 5
        if (accountSuffix == "XXXX") points -= 15
        if (merchantFallback) points -= 10
        if (!senderKnown) points -= 15
        if (hasReference) points += 5
        // Money "in" from a lender or card issuer is rarely money in a bank account
        if (type == "credit" && fromSender != "other" && kind == "account_credit") points -= 30
        return points.coerceIn(5, 99) / 100.0
    }

    private val CARD_WORD = Regex("\\b(?:credit|debit)\\s*card\\b")
    private val CREDIT_WORDS = Regex("\\b(?:credited|received|refunded|deposited|transferred\\s*from|trf\\s*from|\\bcr\\b|inward\\s*remittance|cashback\\s*received|money\\s*received|added\\s*to\\s*(?:your\\s*)?(?:a\\/c|account))\\b", I)
    private val DEBIT_WORDS = Regex("\\b(?:debited|debit|sent|paid|spent|withdrawn|used\\s*for|used\\s*at|purchase\\s*of|transferred\\s*to|trf\\s*to|\\bdr\\b|txn\\s*of|transaction\\s*of|transaction\\s*on|txn\\s*on|done\\s*at|done\\s*on|done\\s*for|charged|payment\\s*of|payment\\s*to|vpa\\s*debited|deducted|auto-debit|auto-debited|money\\s*sent)\\b", I)
    private val BALANCE = Regex("(?:avl\\s*bal(?:ance)?|available\\s*balance|avail\\s*bal|clear\\s*bal|total\\s*bal|closing\\s*bal|ledger\\s*bal|\\bbal(?:ance)?\\s*(?:is)?)(?:\\s*(?:in|of|for)\\s+(?:your\\s+)?(?:a\\/c|acct|account|ac)\\.?\\s*(?:no\\.?\\s*)?[xX*.]*\\d+\\s*(?:is)?)?\\s*[:\\-]?\\s*(?:rs\\.?|inr|₹)?\\s*([\\d,]+(?:\\.\\d{1,2})?)", I)
    private val BALANCE_MASK = Regex("(?:avl\\s*bal|available\\s*balance|avail\\s*bal|bal|balance|clear\\s*bal|total\\s*bal|closing\\s*bal|ledger\\s*bal|limit|min(?:imum)?\\s*(?:amount\\s*)?due|total\\s*(?:amount\\s*)?due|amount\\s*due|outstanding)(?:\\s*(?:in|of|for)\\s+(?:your\\s+)?(?:a\\/c|acct|account|ac)\\.?\\s*(?:no\\.?\\s*)?[xX*.]*\\d+\\s*(?:is)?)?[:\\s]*(?:rs\\.?|inr|₹)?\\s*[\\d,]+(?:\\.\\d{1,2})?", I)
    private val AMOUNT_REGEXES = listOf(
        Regex("(?:debited|credited|paid|sent|withdrawn|spent|used\\s*for|charge|towards|payment\\s*of|txn\\s*of|transaction\\s*of|deducted)\\s*(?:by|for|with|of)?\\s*[:\\-\\s]*(?:rs\\.?|inr|₹)?\\s*([\\d,]+(?:\\.\\d{1,2})?)", I),
        Regex("(?:rs\\.?|inr|₹)\\s*([\\d,]+(?:\\.\\d{1,2})?)", I),
        Regex("(?:debited|credited|deducted)\\s*[:\\-\\s]+([\\d,]+(?:\\.\\d{1,2})?)", I),
        Regex("([\\d,]+(?:\\.\\d{1,2})?)\\s*(?:rs\\.?|inr|₹)", I),
    )
    private val STRONG_CREDIT = Regex("\\b(?:credited|received|deposited|refunded)\\b")
    private val STRONG_DEBIT = Regex("\\b(?:debited|withdrawn|spent|deducted|sent|paid|charged|auto-debited)\\b")
    private val REVERSAL = Regex("\\b(?:refund|refunded|reversed|reversal)\\b")
    private const val BOUNDARY = "(?=(?:[,.]|\\s+from|\\s+to|\\s+ref|\\s+refno|\\s+upi|\\s+on|\\s+dated|\\s+if|\\s+avail|\\s+bal|\\s+not|\\s+has\\b|\\s+was\\b|\\s+credited\\b|\\s+debited\\b|\\s*[-–]|https?:|\\.\\s*|\\binfo:|$))"
    private val MERCHANT_DEBIT = Regex("(?:trf\\s*to|transfer\\s*to|transferred\\s*to|paid\\s*to|sent\\s*to|\\bto\\b|\\bat\\b|towards)\\s+([A-Za-z0-9\\s&.*-]{2,40}?)$BOUNDARY", I)
    // Explicit "from" wins over "by", which often precedes the amount or rail ("by Rs.500", "by NEFT")
    private val MERCHANT_CREDIT_FROM = Regex("(?:transfer\\s*from|trf\\s*from|transferred\\s*from|received\\s*from|\\bfrom\\b)\\s+([A-Za-z0-9\\s&.*-]{2,40}?)$BOUNDARY", I)
    private val MERCHANT_CREDIT_BY = Regex("\\bby\\b\\s+([A-Za-z0-9\\s&.*-]{2,40}?)$BOUNDARY", I)
    private val VPA_TO = Regex("\\bto\\s+(?:vpa\\s+)?([a-z0-9][a-z0-9._-]{1,40})@[a-z0-9.-]{2,}", I)
    private val VPA_FROM = Regex("\\b(?:from|by)\\s+(?:vpa\\s+)?([a-z0-9][a-z0-9._-]{1,40})@[a-z0-9.-]{2,}", I)
    private val VPA_SEPARATORS = Regex("[._-]+")
    private val PAYEE_CREDITED = Regex(";\\s*([A-Za-z][A-Za-z0-9\\s&.*-]{1,40}?)\\s+credited\\b", I)
    // Axis and others: "UPI/P2M/629349184814/UBER INDIA Not you?" - the payee follows the reference
    private val UPI_PATH_PAYEE = Regex(
        "\\bupi/(?:p2[am]|dr|cr)/\\d{9,14}/([A-Za-z][A-Za-z0-9 &.-]{1,38}?)(?=/|\\s+not\\b|\\s+if\\b|\\s+ref\\b|\\.\\s|\\.?\\s*$)",
        I,
    )
    private val TO_ACCOUNT = Regex("\\bto\\s+(?:a\\/c|acct|account|ac)\\s*(?:no\\.?\\s*)?[x*.]*(\\d{3,18})\\b", I)
    private val ON_MERCHANT = Regex("\\bon\\s+([A-Za-z][A-Za-z0-9\\s&*-]{1,40}?)(?=\\s*[.,;]|\\s+on\\b|\\s+avl|\\s+avail|\\s+if\\b|$)", I)
    private val HONORIFIC = Regex("^(?:mr|mrs|ms|dr)\\.?\\s+", I)
    private val TIME_START = Regex("^\\d{1,2}:\\d{2}")
    private val DATE_START = Regex("^\\d{1,2}[-/.]\\d{1,2}")
    private val BARE_AMOUNT = Regex("^(?:rs\\.?|inr|₹)?\\s*[\\d,]+(?:\\.\\d+)?$", I)
    private val CURRENCY_START = Regex("^(?:rs\\.?|inr|₹)(?:[\\s\\d.]|$)", I)
    private val RAIL_WORD = Regex("^(?:neft|imps|rtgs|upi|nach|ach|vpa)$", I)
    private val VPA_START = Regex("^vpa\\b", I)
    private val BANK_WORD = Regex("^(?:kotak\\s*bank|sbi|hdfc|icici|axis|pnb|a\\/c|account)$", I)
    private val ACCOUNT_WORDS = Regex("\\b(?:card|bank|a\\/c|acct|account)\\b", I)
    private val YES_BANK_TEXT = Regex("\\b(?:YES\\s*BANK|YESBANK)\\b", I)
    private val REFERENCE = Regex("(?:upi\\s*ref(?:\\s*no\\.?)?|rrn|ref\\s*no\\.?|reference(?:\\s*no\\.?)?|txn\\s*(?:id|no)|imps\\s*ref)\\s*[:\\-]?\\s*([A-Za-z0-9]{8,22})", I)
    // Bare 12-digit UPI RRN: "UPI:432198765432", "(UPI 433398765432)"
    private val UPI_RRN = Regex("\\bupi\\s*[:\\-]?\\s*(\\d{12})\\b", I)

    /** Cleans a merchant candidate, or returns null for dates, amounts, payment rails and account words. */
    private fun usableMerchant(raw: String): String? {
        val r = raw.trim().replace(HONORIFIC, "")
        val rejected = r.length < 2 ||
            TIME_START.containsMatchIn(r) ||
            DATE_START.containsMatchIn(r) ||
            BARE_AMOUNT.matches(r) ||
            CURRENCY_START.containsMatchIn(r) ||
            RAIL_WORD.matches(r) ||
            VPA_START.containsMatchIn(r) ||
            BANK_WORD.matches(r) ||
            ACCOUNT_WORDS.containsMatchIn(r)
        return if (rejected) null else r
    }

    fun parse(sender: String, body: String?): ParsedSms? {
        if (body.isNullOrEmpty()) return null

        val clean = collapse(body)
        val lower = clean.lowercase()

        // 1. Exclude future, scheduled, or reversed transactions
        if (NOT_COMPLETED.containsMatchIn(lower)) return null

        // 2. Exclude OTP messages and marketing spam
        if (isOtpMessage(clean)) return null
        if (SPAM.containsMatchIn(lower)) return null
        // Repayment thank-yous, collect requests, due reminders, statements, returned cheques.
        // A returned cheque is still a real debit when the bank charged for it: only the charge counts.
        val fromSender = senderType(sender)
        val ignoreReason = nonTransactionReason(lower, fromSender)
        val charge = if (ignoreReason == "cheque_returned") {
            CHARGE_AMOUNT.find(clean)?.groupValues?.get(1)?.replace(",", "")?.toDoubleOrNull()
        } else null
        val isCharge = charge != null && charge > 0
        if (ignoreReason != null && !isCharge) return null

        // 3. Detect type; mask 'credit card' / 'debit card' so it does not decide the type
        val textWithoutCard = lower.replace(CARD_WORD, "card")
        // Strong verbs decide first. When both appear, the earlier one describes the user's account:
        // "Acct XX6090 debited for Rs 89; NETFLIX credited" is a debit. Refunds/reversals are credits.
        val creditAt = STRONG_CREDIT.find(textWithoutCard)?.range?.first ?: -1
        val debitAt = STRONG_DEBIT.find(textWithoutCard)?.range?.first ?: -1
        val strongVerb = isCharge || creditAt != -1 || debitAt != -1
        val mixedVerbs = creditAt != -1 && debitAt != -1
        val type = when {
            isCharge -> "debit"
            creditAt != -1 && REVERSAL.containsMatchIn(textWithoutCard) -> "credit"
            creditAt != -1 && debitAt != -1 -> if (debitAt < creditAt) "debit" else "credit"
            creditAt != -1 -> "credit"
            debitAt != -1 -> "debit"
            CREDIT_WORDS.containsMatchIn(textWithoutCard) -> "credit"
            DEBIT_WORDS.containsMatchIn(textWithoutCard) -> "debit"
            else -> return null
        }

        // 3.5. Available / closing balance when stated
        var availableBalance: Double? = null
        BALANCE.find(clean)?.groupValues?.get(1)?.let { raw ->
            val bal = raw.replace(",", "").toDoubleOrNull()
            if (bal != null && bal >= 0) availableBalance = bal
        }

        // 4. Amount, with balance figures masked out
        val maskedForBalance = clean.replace(BALANCE_MASK, "[BALANCE_MASK]")
        var amount: Double? = if (isCharge) charge else null
        var amountMatchIndex = -1
        for (rx in if (isCharge) emptyList() else AMOUNT_REGEXES) {
            val match = rx.find(maskedForBalance) ?: continue
            val value = match.groupValues[1].replace(",", "").toDoubleOrNull()
            if (value != null && value > 0) {
                amount = value
                amountMatchIndex = match.range.first
                break
            }
        }
        if (amount == null) return null

        // 5. Account suffix
        // Money paid into a credit card belongs to the card, not the account it came from.
        // An account named as where the money landed or left is the user's own ("Your FD A/c XX9911
        // matured. Rs 1,05,230 credited to A/c XX5039" belongs to XX5039).
        val preferCard = type == "credit" && CREDIT_CARD_HINT.containsMatchIn(clean)
        val ownAccount = if (preferCard) null else (if (type == "credit") CREDITED_TO_ACCOUNT else DEBITED_FROM_ACCOUNT).find(clean)
        val accountSuffix = ownAccount?.groupValues?.get(1)?.takeLast(4) ?: extractAccountSuffix(clean, preferCard)

        // 6. Merchant / counterparty. A refund names the original merchant the way a debit does.
        val isReversal = type == "credit" && REVERSAL.containsMatchIn(textWithoutCard)
        val candidates = when {
            type == "debit" -> listOf(MERCHANT_DEBIT)
            isReversal -> listOf(MERCHANT_DEBIT, MERCHANT_CREDIT_FROM, MERCHANT_CREDIT_BY)
            else -> listOf(MERCHANT_CREDIT_FROM, MERCHANT_CREDIT_BY)
        }

        // A UPI handle is the most precise counterparty: "to VPA swiggy@icici", "from priya.k@ybl"
        var merchant = (if (type == "debit") VPA_TO else VPA_FROM).find(clean)
            ?.let { usableMerchant(it.groupValues[1].replace(VPA_SEPARATORS, " ")) } ?: ""
        if (merchant.isEmpty()) {
            merchant = UPI_PATH_PAYEE.find(clean)?.let { usableMerchant(it.groupValues[1]) } ?: ""
        }

        // Then the text after the amount, then the whole message
        val scopes = mutableListOf<String>()
        if (amountMatchIndex != -1 && amountMatchIndex < clean.length) scopes.add(clean.substring(amountMatchIndex))
        scopes.add(clean)
        scopeLoop@ for (scope in scopes) {
            if (merchant.isNotEmpty()) break
            for (rx in candidates) {
                val usable = rx.find(scope)?.let { usableMerchant(it.groupValues[1]) }
                if (usable != null) {
                    merchant = usable
                    break@scopeLoop
                }
            }
        }

        // Fallbacks for formats without a "to/at/from" phrase
        if (merchant.isEmpty() && type == "debit") {
            // ICICI: "Acct XX6090 debited for Rs 89.00 on 02-Nov-26; NETFLIX credited"
            merchant = PAYEE_CREDITED.find(clean)?.let { usableMerchant(it.groupValues[1]) } ?: ""
        }
        if (merchant.isEmpty() && type == "debit") {
            // Card spends: "spent using Card XX6090 on 02-Nov-26 on AMAZON PAY IN."
            merchant = ON_MERCHANT.findAll(clean).firstNotNullOfOrNull { usableMerchant(it.groupValues[1]) } ?: ""
        }

        merchant = sanitizeMerchantName(merchant)
        if (merchant.length < 2 && type == "debit") {
            // Account-to-account transfer: "to A/c **9988" -> "Transfer XX9988"
            TO_ACCOUNT.find(clean)?.let { merchant = "Transfer XX${it.groupValues[1].takeLast(4)}" }
        }
        if (isCharge) merchant = "Cheque return charges"
        val merchantFallback = merchant.length < 2
        if (merchantFallback) merchant = if (type == "debit") "Spends" else "Credits"

        // 7. Bank: sender header first, message text only when the header is unknown
        var bankName = detectBankFromSender(sender) ?: "Bank"
        if (bankName == "Bank") {
            val u = clean.uppercase()
            bankName = when {
                u.contains("SBI") || u.contains("STATE BANK") -> "SBI"
                u.contains("KOTAK") || u.contains("KKBK") -> "Kotak"
                u.contains("HDFC") -> "HDFC"
                u.contains("ICICI") -> "ICICI"
                u.contains("AXIS") -> "Axis"
                u.contains("PNB") || u.contains("PUNJAB") -> "PNB"
                u.contains("BOB") || u.contains("BANK OF BARODA") || u.contains("BARODA") -> "Bank of Baroda"
                u.contains("CANARA") || u.contains("CANBNK") -> "Canara Bank"
                u.contains("UNION BANK") || u.contains("UBISMS") -> "Union Bank"
                u.contains("INDUSIND") -> "IndusInd"
                u.contains("IDFC") -> "IDFC First"
                u.contains("PAYTM") || u.contains("PPBL") -> "Paytm Payments Bank"
                u.contains("FEDERAL") || u.contains("FEDBNK") || u.contains("JUPITER") || u.contains("FIMONEY") || u.contains("EPICFI") -> "Federal Bank"
                u.contains("AUBANK") || u.contains("AU BANK") -> "AU Small Finance"
                u.contains("RBL") -> "RBL Bank"
                YES_BANK_TEXT.containsMatchIn(u) -> "Yes Bank"
                else -> "Bank"
            }
        }

        // 7.5 UPI reference / RRN
        val referenceId = (REFERENCE.find(clean) ?: UPI_RRN.find(clean))?.groupValues?.get(1)?.trim()

        // 8. Salary heuristic
        val isSalary = type == "credit" &&
            (lower.contains("salary") || lower.contains("employer") || lower.contains("stipend") ||
                merchant.lowercase().contains("payroll"))

        // 9. What the message is about, and how sure we are
        val kind = classifyKind(lower, type, CREDIT_CARD_HINT.containsMatchIn(clean), isSalary, isCharge)
        val confidence = scoreConfidence(
            kind, type, strongVerb, mixedVerbs, accountSuffix, merchantFallback,
            senderKnown = detectBankFromSender(sender) != null,
            hasReference = !referenceId.isNullOrEmpty(),
            fromSender = fromSender,
        )

        return ParsedSms(
            amount, type, merchant, accountSuffix, bankName, isSalary, availableBalance, referenceId,
            isDebitCardSuffix(clean, accountSuffix), counterpartyKey(clean, type, accountSuffix),
            kind, confidence,
        )
    }

    /**
     * Same id the JS catch-up scan and the backend compute, so one SMS seen by both the
     * real-time path and the inbox scan is recognised as the same transaction.
     */
    fun smsId(body: String, referenceId: String?): String =
        if (!referenceId.isNullOrEmpty()) "ref_$referenceId" else contentId(body)

    private val TPL_URL = Regex("https?://\\S+")
    private val TPL_HANDLE = Regex("[a-z0-9._+-]+@[a-z0-9.-]+")
    private val TPL_NUMBER = Regex("[x*]*\\d[\\dx*,.:/-]*")
    private val TPL_MONTH = Regex("\\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec|january|february|march|april|june|july|august|september|october|november|december)\\b")
    private val TPL_OTHER = Regex("[^a-z#@ ]+")
    private val TPL_SPACE = Regex("\\s+")

    /**
     * Template fingerprint: the same bank message with a different amount, date, account or
     * reference gets the same key. Kept identical to smsTemplateKey in src/services/smsParser.ts.
     */
    fun templateKey(sender: String, body: String): String {
        val who = sender.uppercase().replace(Regex("^[A-Z]{2}-"), "").replace(Regex("-[A-Z]$"), "").replace(Regex("[^A-Z0-9]"), "")
        val skeleton = body.lowercase()
            .replace(TPL_URL, " url ")
            .replace(TPL_HANDLE, " @ ")
            .replace(TPL_NUMBER, " # ")
            .replace(TPL_MONTH, " mon ")
            .replace(TPL_OTHER, " ")
            .replace(TPL_SPACE, " ")
            .trim()
        val text = "$who|$skeleton"
        var h = 0x811c9dc5L
        for (ch in text) {
            h = h xor ch.code.toLong()
            h = (h * 0x01000193L) and 0xFFFFFFFFL
        }
        return "tpl_" + h.toString(16).padStart(8, '0')
    }

    /** Hash of the message text alone, stable across parser changes; lets the server spot a re-sent SMS. */
    fun contentId(body: String): String {
        var hash = 0
        for (ch in collapse(body)) {
            hash = (hash shl 5) - hash + ch.code
        }
        return "sms_${abs(hash.toLong())}"
    }

    private val SANITIZE_STEPS = listOf(
        Regex("\\b(?:ref|refno|upi\\s*ref|upi|rrn|val|info|trf|ft)\\b.*$", I) to "",
        Regex("on\\s+\\d{2}[-/.]\\d{2}[-/.]\\d{2,4}.*$", I) to "",
        Regex("\\s+(?:thru|through|via)\\s+.*$", I) to "",
        Regex("[^\\w\\s\\-*]") to " ",
        Regex("\\s+") to " ",
    )

    private fun sanitizeMerchantName(name: String): String {
        if (name.isEmpty()) return ""
        var cleaned = name
        for ((rx, replacement) in SANITIZE_STEPS) cleaned = cleaned.replace(rx, replacement)
        cleaned = cleaned.trim()

        // Well-known brands get one tidy name. Matched at the start of a word, so "Coca Cola" isn't Ola
        // and "Ajio" or "JioMart" keep their own names. Jio/Airtel names are left as written
        // ("Jio Recharge", "Airtel Postpaid") because the words after them decide the tag.
        val lower = cleaned.lowercase()
        return BRAND_NAMES.firstOrNull { it.first.containsMatchIn(lower) }?.second ?: cleaned
    }

    private val BRAND_NAMES = listOf(
        Regex("\\binstamart") to "Swiggy Instamart",
        Regex("\\bzomato") to "Zomato",
        Regex("\\bswiggy") to "Swiggy",
        Regex("\\bblinkit") to "Blinkit",
        Regex("\\bzepto") to "Zepto",
        Regex("\\buber") to "Uber",
        Regex("\\bola(?:\\b|cabs|money)") to "Ola",
        Regex("\\brapido") to "Rapido",
        Regex("\\bnetflix") to "Netflix",
        Regex("\\bspotify") to "Spotify",
        Regex("hotstar") to "Disney+ Hotstar",
        Regex("\\bamazon") to "Amazon",
        Regex("\\bflipkart") to "Flipkart",
        Regex("\\bstarbucks") to "Starbucks",
    )

    /** Identifies the bank from the DLT sender header (e.g. AD-SBIINB -> SBI). */
    fun detectBankFromSender(sender: String?): String? {
        if (sender.isNullOrEmpty()) return null
        val clean = sender.uppercase().replace(Regex("^[A-Z]{2}-", I), "").replace(Regex("[^A-Z0-9]"), "")
        return when {
            clean.contains("SBI") || clean.contains("SBIN") -> "SBI"
            clean.contains("KOTAK") || clean.contains("KKBK") || clean.contains("KMBLTD") -> "Kotak"
            clean.contains("HDFC") -> "HDFC"
            clean.contains("ICICI") -> "ICICI"
            clean.contains("AXIS") || clean.contains("UTIB") -> "Axis"
            clean.contains("PNB") || clean.contains("PUNB") -> "PNB"
            clean.contains("BOB") || clean.contains("BARB") -> "Bank of Baroda"
            clean.contains("CANARA") || clean.contains("CNRB") || clean.contains("CANBNK") -> "Canara Bank"
            clean.contains("UNION") || clean.contains("UBIN") || clean.contains("UBISMS") -> "Union Bank"
            clean.contains("INDUS") || clean.contains("INDB") -> "IndusInd"
            clean.contains("IDFC") -> "IDFC First"
            clean.contains("PAYTM") || clean.contains("PPBL") -> "Paytm Payments Bank"
            clean.contains("FEDERAL") || clean.contains("FEDBNK") || clean.contains("JUPITER") || clean.contains("FIMONEY") || clean.contains("EPICFI") -> "Federal Bank"
            clean.contains("AUBANK") || clean.contains("AU BANK") -> "AU Small Finance"
            clean.contains("RBL") || clean.contains("RATN") -> "RBL Bank"
            clean.contains("YESB") || clean.contains("YESBNK") -> "Yes Bank"
            clean.contains("BOI") || clean.contains("BOIND") || clean.contains("BKID") -> "Bank of India"
            clean.contains("UCOBNK") || clean.contains("UCBA") -> "UCO Bank"
            clean.contains("IOB") -> "Indian Overseas Bank"
            clean.contains("CENTBK") || clean.contains("CBIN") -> "Central Bank of India"
            clean.contains("INDIBK") || clean.contains("IDIB") -> "Indian Bank"
            else -> null
        }
    }

    // A card suffix on a bank-account alert, not a credit card; mirrors isDebitCardSuffix in smsParser.ts
    private val CARD_SUFFIX = Regex("\\bcard\\b[^0-9]{0,25}?[xX*.]*(\\d{3,18})\\b", I)
    private val CREDIT_CARD_HINT = Regex("\\b(?:credit\\s*card|avl\\s*limit|avail(?:able)?\\s*(?:credit\\s*)?limit|sbi\\s*card|outstanding|total\\s*due|min(?:imum)?\\s*due)\\b", I)
    private val DEBIT_CARD_HINT = Regex("\\b(?:debit\\s*card|bal(?:ance)?)\\b", I)

    fun isDebitCardSuffix(cleanText: String, suffix: String): Boolean {
        if (suffix.isEmpty() || suffix == "XXXX") return false
        if (CREDIT_CARD_HINT.containsMatchIn(cleanText) || !DEBIT_CARD_HINT.containsMatchIn(cleanText)) return false
        return CARD_SUFFIX.findAll(cleanText).any { it.groupValues[1].takeLast(4) == suffix }
    }

    private val SUFFIX = Regex("\\b(?:(a\\/c|acct|account|ac)|(card))\\b[^0-9]{0,25}?([xX*.]*)(\\d{3,18})\\b", I)
    private val SUFFIX_BEFORE_VERB = Regex("\\b([xX*.]*)(\\d{4,18})\\s*(?:debited|credited|-credited|-debited)\\b", I)

    private data class SuffixCandidate(val suffix: String, val hasMask: Boolean, val isAccount: Boolean)

    /** Account or card suffix; bank accounts (a/c, acct, account) win over card numbers unless preferCard (a payment into a credit card). */
    fun extractAccountSuffix(cleanText: String, preferCard: Boolean = false): String {
        var candidates = SUFFIX.findAll(cleanText).map {
            val isAccount = it.groupValues[1].isNotEmpty()
            val hasMask = it.groupValues[3].isNotEmpty()
            val digits = it.groupValues[4]
            SuffixCandidate(digits.takeLast(4), hasMask, isAccount)
        }.toList()

        if (candidates.isEmpty()) {
            candidates = SUFFIX_BEFORE_VERB.findAll(cleanText).map {
                val hasMask = it.groupValues[1].isNotEmpty()
                val digits = it.groupValues[2]
                SuffixCandidate(digits.takeLast(4), hasMask, isAccount = true)
            }.toList()
        }

        if (candidates.isEmpty()) return "XXXX"

        // "Payment received on your Credit Card XX1234 from A/c XX5039": the card is the account
        if (preferCard) {
            val cards = candidates.filter { !it.isAccount }
            if (cards.isNotEmpty()) return (cards.firstOrNull { it.hasMask } ?: cards.first()).suffix
        }

        val accountCandidates = candidates.filter { it.isAccount }
        if (accountCandidates.isNotEmpty()) {
            return (accountCandidates.firstOrNull { it.hasMask } ?: accountCandidates.first()).suffix
        }

        val cardCandidates = candidates.filter { !it.isAccount }
        if (cardCandidates.isNotEmpty()) {
            return (cardCandidates.firstOrNull { it.hasMask } ?: cardCandidates.first()).suffix
        }

        return candidates.first().suffix
    }
}
