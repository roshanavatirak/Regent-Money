package com.regentmoney

import android.content.Context
import android.net.Uri
import android.os.Build
import android.provider.Telephony
import android.util.Log
import com.facebook.react.bridge.Callback
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import org.json.JSONArray
import org.json.JSONObject

class SmsModule(private val reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {

    companion object {
        private const val TAG = "SmsModule"
    }

    override fun getName(): String {
        return "Sms"
    }

    @ReactMethod
    fun list(filterJsonStr: String, errorCallback: Callback, successCallback: Callback) {
        try {
            val filter = if (filterJsonStr.isNotBlank()) JSONObject(filterJsonStr) else JSONObject()
            val minDate = filter.optLong("minDate", 0L)
            val maxCount = filter.optInt("maxCount", 100)

            val uri: Uri = Telephony.Sms.Inbox.CONTENT_URI
            val projection = arrayOf(
                Telephony.Sms._ID,
                Telephony.Sms.ADDRESS,
                Telephony.Sms.BODY,
                Telephony.Sms.DATE,
                Telephony.Sms.DATE_SENT
            )

            val selection = if (minDate > 0) "${Telephony.Sms.DATE} >= ? OR ${Telephony.Sms.DATE_SENT} >= ?" else null
            val selectionArgs = if (minDate > 0) arrayOf(minDate.toString(), minDate.toString()) else null
            val sortOrder = "${Telephony.Sms.DATE} DESC"

            val cursor = reactContext.contentResolver.query(
                uri,
                projection,
                selection,
                selectionArgs,
                sortOrder
            )

            val smsList = JSONArray()
            cursor?.use {
                val idIdx = it.getColumnIndex(Telephony.Sms._ID)
                val addressIdx = it.getColumnIndex(Telephony.Sms.ADDRESS)
                val bodyIdx = it.getColumnIndex(Telephony.Sms.BODY)
                val dateIdx = it.getColumnIndex(Telephony.Sms.DATE)
                val dateSentIdx = it.getColumnIndex(Telephony.Sms.DATE_SENT)

                var count = 0
                while (it.moveToNext() && count < maxCount) {
                    val address = if (addressIdx != -1) it.getString(addressIdx) ?: "" else ""
                    // Same on-device filter as SmsReceiver: personal, OTP and non-bank messages never reach JS
                    if (!SmsReceiver.isAllowedBankSender(reactContext, address)) continue
                    val body = if (bodyIdx != -1) it.getString(bodyIdx) ?: "" else ""
                    if (SmsParser.isOtpMessage(body)) continue
                    val id = if (idIdx != -1) it.getString(idIdx) ?: "" else ""
                    val date = if (dateIdx != -1) it.getLong(dateIdx) else 0L
                    val dateSent = if (dateSentIdx != -1) it.getLong(dateSentIdx) else 0L

                    // Prioritize bank dispatch time (dateSent) over device reception time (date)
                    val effectiveDate = if (dateSent > 0L) dateSent else date

                    val msgObj = JSONObject().apply {
                        put("id", id)
                        put("address", address)
                        put("body", body)
                        put("date", effectiveDate)
                        put("dateReceived", date)
                        put("dateSent", dateSent)
                    }
                    smsList.put(msgObj)
                    count++
                }
            }

            Log.d(TAG, "Queried ${smsList.length()} bank SMS messages from inbox.")
            successCallback.invoke(smsList.length(), smsList.toString())
        } catch (e: Exception) {
            Log.e(TAG, "Error querying SMS inbox", e)
            errorCallback.invoke(e.message ?: "Failed to read SMS inbox")
        }
    }

    /**
     * EPFO messages only (header EPFOHO), for the EPFO account (docs/plans/pf-account.md).
     * Kept apart from list(): EPFO is never on the bank allow-list, so these messages can't
     * become bank transactions. OTPs are dropped like everywhere else.
     */
    @ReactMethod
    fun listEpfo(minDate: Double, maxCount: Int, sendersJson: String?, promise: Promise) {
        try {
            // EPFO's headers come from the server's PF rules (GET /pf/rules); EPFOHO if none
            val fromRules: Set<String> = try {
                val arr = JSONArray(sendersJson ?: "[]")
                (0 until arr.length()).map { arr.getString(it).uppercase().replace(Regex("[^A-Z0-9]"), "") }
                    .filter { it.length in 4..8 }.toSet()
            } catch (e: Exception) {
                emptySet()
            }
            val senders = if (fromRules.isEmpty()) setOf("EPFOHO") else fromRules
            val uri: Uri = Telephony.Sms.Inbox.CONTENT_URI
            val projection = arrayOf(Telephony.Sms._ID, Telephony.Sms.ADDRESS, Telephony.Sms.BODY, Telephony.Sms.DATE, Telephony.Sms.DATE_SENT)
            val since = minDate.toLong()
            val selection = if (since > 0) "${Telephony.Sms.DATE} >= ?" else null
            val selectionArgs = if (since > 0) arrayOf(since.toString()) else null
            val out = JSONArray()
            reactContext.contentResolver.query(uri, projection, selection, selectionArgs, "${Telephony.Sms.DATE} DESC")?.use {
                val idIdx = it.getColumnIndex(Telephony.Sms._ID)
                val addressIdx = it.getColumnIndex(Telephony.Sms.ADDRESS)
                val bodyIdx = it.getColumnIndex(Telephony.Sms.BODY)
                val dateIdx = it.getColumnIndex(Telephony.Sms.DATE)
                val dateSentIdx = it.getColumnIndex(Telephony.Sms.DATE_SENT)
                while (it.moveToNext() && out.length() < maxCount.coerceIn(1, 500)) {
                    val address = if (addressIdx != -1) it.getString(addressIdx) ?: "" else ""
                    if (!isEpfoSender(address, senders)) continue
                    val body = if (bodyIdx != -1) it.getString(bodyIdx) ?: "" else ""
                    if (SmsParser.isOtpMessage(body)) continue
                    val date = if (dateIdx != -1) it.getLong(dateIdx) else 0L
                    val dateSent = if (dateSentIdx != -1) it.getLong(dateSentIdx) else 0L
                    out.put(JSONObject().apply {
                        put("id", if (idIdx != -1) it.getString(idIdx) ?: "" else "")
                        put("address", address)
                        put("body", body)
                        put("date", if (dateSent > 0L) dateSent else date)
                    })
                }
            }
            promise.resolve(out.toString())
        } catch (e: Exception) {
            Log.e(TAG, "Error querying EPFO SMS", e)
            promise.reject("EPFO_SMS", e.message ?: "Failed to read EPFO SMS")
        }
    }

    /** "VM-EPFOHO" / "EPFOHO" -> true. Same rule as src/features/pf/epfoSms.ts. */
    private fun isEpfoSender(address: String, senders: Set<String>): Boolean {
        val upper = address.uppercase().trim()
        if (upper.isEmpty() || Regex("^\\+?[\\d\\s-]+$").matches(upper)) return false
        val parts = upper.split("-")
        val core = (if (parts.size >= 2) parts[1] else parts[0]).replace(Regex("[^A-Z0-9]"), "")
        return core in senders
    }
}
