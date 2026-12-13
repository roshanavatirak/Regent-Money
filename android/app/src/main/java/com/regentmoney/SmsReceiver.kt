package com.regentmoney

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.provider.Telephony
import android.util.Log

class SmsReceiver : BroadcastReceiver() {

    companion object {
        private val DEFAULT_BANK_SENDERS = setOf(
            "HDFCBK", "HDFCBN", "HDFCLT", "HDFCAL", "HDFCCC", "HDFCSM",
            "SBIPSG", "SBIBNK", "SBIUPI", "SBIINB", "ATMSBI", "SBISMS", "CBSSBI",
            "ICICIB", "ICICIT", "ICICIS", "ICICAC", "ICICIC",
            "AXISBK", "AXISBC", "AXISIN", "AXISAL", "AXISMS",
            "KOTAKB", "KOTAKS", "KOTAKN", "KMBLTD",
            "BOBTXN", "BOBSMS", "BOBALT", "BARB",
            "PNBSMS", "PNBALT", "PUNBNK", "PNBTXN",
            "CNRBK", "CANBNK", "CANARA", "CNRSMS",
            "UBININ", "UBISMS", "UNIONB",
            "IDFCFB", "IDFCBK", "IDFCBN",
            "INDBNK", "INDUSB", "INDUSI",
            "YESBNK", "YESB", "YESALT",
            "FEDBNK", "FEDRAL", "INDIBK", "INDIAN",
            "BOIND", "BOISMS", "BOIALT", "CBIN", "CENTBK",
            "IOBCHN", "IOBBNK", "UCOBNK", "RBLBNK", "RBLSMS",
            "PAYTM", "PAYTMB", "AIRTEL", "AIRBNK"
        )

        internal fun isAllowedBankSender(context: Context, sender: String): Boolean {
            val prefs = context.getSharedPreferences("regent_native_prefs", Context.MODE_PRIVATE)
            val allowed = prefs.getStringSet("bank_sender_ids", null) ?: DEFAULT_BANK_SENDERS
            val upperSender = sender.trim().uppercase()
            // Indian DLT headers look like "AX-HDFCBK" or "VM-HDFCBK-S"; take the 6-char core ID
            val parts = upperSender.split("-")
            val core = if (parts.size >= 2) parts[1] else parts[0]
            return core in allowed || upperSender in allowed
        }
    }

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Telephony.Sms.Intents.SMS_RECEIVED_ACTION) {
            try {
                val messages = Telephony.Sms.Intents.getMessagesFromIntent(intent)
                if (messages.isNullOrEmpty()) return

                // Group multi-part SMS segments by sender so concatenated messages are reconstructed
                val messagesBySender = messages.groupBy { it.displayOriginatingAddress ?: "" }

                for ((sender, msgList) in messagesBySender) {
                    val body = msgList.joinToString(separator = "") { it.displayMessageBody ?: "" }
                    val timestamp = msgList.firstOrNull()?.timestampMillis ?: System.currentTimeMillis()

                    // EPFO's own messages: only with an EPFO account, read here, never treated as bank SMS
                    val pf = EpfoSms.config(context)
                    if (pf != null && EpfoSms.isEpfoSender(sender, pf.senders)) {
                        if (!SmsParser.isOtpMessage(body)) EpfoSms.handle(context, body, timestamp, pf)
                        continue
                    }

                    // Strict on-device filtering: drop non-bank senders before the text is even parsed
                    if (!isAllowedBankSender(context, sender)) {
                        continue
                    }

                    // NEVER log the body - protects financial privacy and prevents logcat exposure
                    Log.d("SmsReceiver", "Bank SMS received from $sender")

                    // 1. Direct Native Ingestion via WorkManager
                    val prefs = context.getSharedPreferences("regent_native_prefs", Context.MODE_PRIVATE)
                    val token = prefs.getString("auth_access_token", null)
                    val userId = prefs.getString("user_id", null)

                    if (!token.isNullOrBlank() && !userId.isNullOrBlank()) {
                        // Parsed on the phone: OTPs and non-transactions stop here, and only the
                        // extracted fields are queued and sent. The message text never leaves the device.
                        val parsed = SmsParser.parse(sender, body) ?: continue
                        SmsDirectSyncWorker.enqueue(
                            context, sender, parsed,
                            SmsParser.smsId(body, parsed.referenceId), SmsParser.contentId(body), timestamp,
                            SmsParser.templateKey(sender, body)
                        )
                    } else {
                        Log.d("SmsReceiver", "No active user session in native storage; skipping background sync. Catch-up will handle upon login.")
                    }
                }
            } catch (e: Exception) {
                Log.e("SmsReceiver", "Error processing SMS", e)
            }
        }
    }
}
