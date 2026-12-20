package com.regentmoney

import android.content.Context
import android.util.Log
import androidx.work.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.TimeUnit

class SmsDirectSyncWorker(context: Context, workerParams: WorkerParameters) : Worker(context, workerParams) {

    companion object {
        private const val TAG = "SmsDirectSyncWorker"
        const val TAG_SMS_SYNC = "sms-sync"
        const val KEY_SENDER = "sender"
        const val KEY_TIMESTAMP = "timestamp"
        const val KEY_USER_ID = "user_id"
        const val KEY_SMS_ID = "sms_id"
        const val KEY_CONTENT_ID = "content_id"
        const val KEY_AMOUNT = "amount"
        const val KEY_TYPE = "type"
        const val KEY_MERCHANT = "merchant"
        const val KEY_ACCOUNT_SUFFIX = "account_suffix"
        const val KEY_IS_DEBIT_CARD = "is_debit_card"
        const val KEY_BANK_NAME = "bank_name"
        const val KEY_IS_SALARY = "is_salary"
        const val KEY_AVAILABLE_BALANCE = "available_balance"
        const val KEY_REFERENCE_ID = "reference_id"
        const val KEY_COUNTERPARTY_KEY = "counterparty_key"
        const val KEY_KIND = "kind"
        const val KEY_CONFIDENCE = "confidence"
        const val KEY_TEMPLATE_KEY = "template_key"

        private val httpClient: OkHttpClient by lazy {
            OkHttpClient.Builder()
                .connectTimeout(15, TimeUnit.SECONDS)
                .readTimeout(15, TimeUnit.SECONDS)
                .writeTimeout(15, TimeUnit.SECONDS)
                .build()
        }

        fun enqueue(
            context: Context,
            sender: String,
            parsed: SmsParser.ParsedSms,
            smsId: String,
            contentId: String,
            timestamp: Long,
            templateKey: String? = null,
        ) {
            val prefs = context.getSharedPreferences("regent_native_prefs", Context.MODE_PRIVATE)
            val currentUserId = prefs.getString("user_id", null)
            if (currentUserId.isNullOrBlank()) {
                Log.w(TAG, "No user_id stored; skipping real-time sync (catch-up will handle it upon login).")
                return
            }

            // Only parsed fields are persisted in WorkManager's queue, never the SMS text
            val inputData = Data.Builder()
                .putString(KEY_SENDER, sender)
                .putLong(KEY_TIMESTAMP, timestamp)
                .putString(KEY_USER_ID, currentUserId)
                .putString(KEY_SMS_ID, smsId)
                .putString(KEY_CONTENT_ID, contentId)
                .putDouble(KEY_AMOUNT, parsed.amount)
                .putString(KEY_TYPE, parsed.type)
                .putString(KEY_MERCHANT, parsed.merchant)
                .putString(KEY_ACCOUNT_SUFFIX, parsed.accountSuffix)
                .putBoolean(KEY_IS_DEBIT_CARD, parsed.isDebitCard)
                .putString(KEY_BANK_NAME, parsed.bankName)
                .putBoolean(KEY_IS_SALARY, parsed.isSalary)
                .apply { parsed.availableBalance?.let { putDouble(KEY_AVAILABLE_BALANCE, it) } }
                .putString(KEY_REFERENCE_ID, parsed.referenceId)
                .putString(KEY_COUNTERPARTY_KEY, parsed.counterpartyKey)
                .putString(KEY_KIND, parsed.kind)
                .putDouble(KEY_CONFIDENCE, parsed.confidence)
                .putString(KEY_TEMPLATE_KEY, templateKey)
                .build()

            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()

            val workRequest = OneTimeWorkRequestBuilder<SmsDirectSyncWorker>()
                .addTag(TAG_SMS_SYNC)
                .setConstraints(constraints)
                .setInputData(inputData)
                .setBackoffCriteria(
                    BackoffPolicy.EXPONENTIAL,
                    15,
                    TimeUnit.SECONDS
                )
                .build()

            WorkManager.getInstance(context).enqueue(workRequest)
            Log.d(TAG, "Enqueued WorkManager SMS direct sync request for sender $sender (user: $currentUserId)")
        }
    }

    override fun doWork(): Result {
        // Cap retry attempts so backoff does not extend endlessly into hours
        if (runAttemptCount >= 6) {
            Log.w(TAG, "Max retry attempts reached ($runAttemptCount). Letting catch-up service handle it later.")
            return Result.failure()
        }

        val sender = inputData.getString(KEY_SENDER) ?: return Result.failure()
        val smsId = inputData.getString(KEY_SMS_ID) ?: return Result.failure()
        val txType = inputData.getString(KEY_TYPE) ?: return Result.failure()
        val txAmount = inputData.getDouble(KEY_AMOUNT, 0.0)
        if (txAmount <= 0.0) return Result.failure()
        val timestamp = inputData.getLong(KEY_TIMESTAMP, System.currentTimeMillis())

        // Read token and active user at execution time
        val prefs = applicationContext.getSharedPreferences("regent_native_prefs", Context.MODE_PRIVATE)
        KeystoreHelper.init(applicationContext)
        val hasStoredToken = !prefs.getString("auth_access_token", null).isNullOrBlank()
        val token = KeystoreHelper.readWrapped(applicationContext, "auth_access_token")
        val currentUserId = prefs.getString("user_id", null)
        val enqueuedUserId = inputData.getString(KEY_USER_ID)

        // Fail-closed safety check: require explicit match of active and enqueued user IDs
        if (enqueuedUserId.isNullOrBlank() || currentUserId.isNullOrBlank() || enqueuedUserId != currentUserId) {
            Log.w(TAG, "User mismatch or missing (enqueued: $enqueuedUserId, active: $currentUserId); dropping work to prevent cross-account leak.")
            return Result.failure()
        }

        var backendUrl = prefs.getString("backend_url", "https://regent-money.onrender.com") ?: "https://regent-money.onrender.com"
        if (backendUrl.contains("localhost")) {
            backendUrl = "https://regent-money.onrender.com"
        }

        if (token.isNullOrBlank()) {
            if (hasStoredToken) {
                // Token is still wrapped by the pre-1.0.57 key, which only opens while the phone is
                // unlocked; retry with backoff instead of sending the ciphertext as a bearer token
                Log.w(TAG, "Auth token could not be unwrapped yet; retrying later.")
                return Result.retry()
            }
            Log.w(TAG, "No user auth token found. Skipping native ingestion.")
            return Result.failure()
        }

        Log.d(TAG, "Executing direct native HTTP ingestion for SMS from $sender (attempt $runAttemptCount)...")

        try {
            // Extracted transaction only; the SMS text never leaves the device
            val parsedJson = JSONObject().apply {
                put("amount", txAmount)
                put("type", txType)
                put("merchant", inputData.getString(KEY_MERCHANT) ?: "")
                put("accountSuffix", inputData.getString(KEY_ACCOUNT_SUFFIX) ?: "XXXX")
                put("bankName", inputData.getString(KEY_BANK_NAME) ?: "Bank")
                put("isSalary", inputData.getBoolean(KEY_IS_SALARY, false))
                if (inputData.getBoolean(KEY_IS_DEBIT_CARD, false)) put("isDebitCard", true)
                if (inputData.keyValueMap.containsKey(KEY_AVAILABLE_BALANCE)) {
                    put("availableBalance", inputData.getDouble(KEY_AVAILABLE_BALANCE, 0.0))
                }
                inputData.getString(KEY_REFERENCE_ID)?.let { put("referenceId", it) }
                // Who paid / was paid ("vpa:rohit.c@okaxis"); stored encrypted, like the merchant
                inputData.getString(KEY_COUNTERPARTY_KEY)?.let { put("counterpartyKey", it) }
                // What the SMS is about: the server tags from it, since the text never leaves the phone
                inputData.getString(KEY_KIND)?.let { put("kind", it) }
                if (inputData.keyValueMap.containsKey(KEY_CONFIDENCE)) {
                    put("confidence", inputData.getDouble(KEY_CONFIDENCE, 0.0))
                }
                // A hash of the message's wording (no amounts, names or numbers): lets the user's
                // "not money in" answer apply to the next SMS of the same template
                inputData.getString(KEY_TEMPLATE_KEY)?.let { put("templateKey", it) }
            }
            val jsonPayload = JSONObject().apply {
                put("sender", sender)
                put("timestamp", timestamp)
                put("smsId", smsId)
                inputData.getString(KEY_CONTENT_ID)?.let { put("contentId", it) }
                put("parsed", parsedJson)
            }

            val mediaType = "application/json; charset=utf-8".toMediaType()
            fun send(): okhttp3.Response {
                val request = Request.Builder()
                    .url("$backendUrl/sync/direct-sms")
                    .addHeader("Authorization", "Bearer $token")
                    .addHeader("Content-Type", "application/json")
                    .post(jsonPayload.toString().toRequestBody(mediaType))
                    .build()
                return httpClient.newCall(request).execute()
            }

            val startTime = System.currentTimeMillis()
            var response = send()
            var responseBodyStr = response.body?.string() ?: ""
            // A server older than these fields rejects them: send again without them, so the
            // transaction is never lost to a deploy-order mismatch
            val newerFields = listOf("kind", "confidence", "counterpartyKey", "templateKey")
            if (response.code == 400 && newerFields.any { parsedJson.has(it) }) {
                newerFields.forEach { parsedJson.remove(it) }
                response = send()
                responseBodyStr = response.body?.string() ?: ""
            }
            val duration = System.currentTimeMillis() - startTime
            Log.d(TAG, "Server responded with HTTP ${response.code} in ${duration}ms")

            if (response.isSuccessful) {
                val resJson = JSONObject(responseBodyStr)
                val isIngested = resJson.optBoolean("ingested", false)

                if (isIngested) {
                    val type = resJson.optString("type", "debit")
                    val amount = resJson.optDouble("amount", 0.0)
                    val bankName = resJson.optString("bankName", "Bank")
                    val suffix = resJson.optString("accountSuffix", "")
                    val updatedBal = resJson.optDouble("updatedBalance", 0.0)

                    showTransactionNotification(
                        context = applicationContext,
                        type = type,
                        amount = amount,
                        bankName = bankName,
                        suffix = suffix,
                        updatedBal = updatedBal,
                        link = TransactionAlert.linkFor(
                            if (resJson.isNull("id")) null else resJson.optString("id"),
                            resJson.optString("ledger")
                        )
                    )
                }
                return Result.success()
            } else if (response.code in 500..599 || response.code == 429) {
                // Server error (e.g. Render spin-up) or throttler (429) -> retry with exponential backoff
                Log.w(TAG, "Server returned HTTP ${response.code}. Retrying with WorkManager backoff...")
                return Result.retry()
            } else {
                // 4xx client errors (e.g. 401 Unauthorized, 400 Bad Request) -> do not retry infinitely
                Log.e(TAG, "Server rejected sync with HTTP ${response.code}: $responseBodyStr")
                return Result.failure()
            }
        } catch (e: IOException) {
            Log.w(TAG, "Network IO exception (phone offline or connection dropped). Retrying with WorkManager backoff...", e)
            return Result.retry()
        } catch (e: Exception) {
            Log.e(TAG, "Unexpected error during direct native sync:", e)
            return Result.failure()
        }
    }

    private fun showTransactionNotification(
        context: Context,
        type: String,
        amount: Double,
        bankName: String,
        suffix: String,
        updatedBal: Double,
        link: String
    ) {
        val isCredit = type.equals("credit", ignoreCase = true)
        val title = if (isCredit) {
            "₹${String.format("%.2f", amount)} Credited to $bankName"
        } else {
            "₹${String.format("%.2f", amount)} Debited from $bankName"
        }
        val body = if (suffix.isNotBlank()) {
            "A/C ••••$suffix | New Balance: ₹${String.format("%.2f", updatedBal)}"
        } else {
            "New Balance: ₹${String.format("%.2f", updatedBal)}"
        }
        TransactionAlert.show(context, title, body, link)
    }
}
