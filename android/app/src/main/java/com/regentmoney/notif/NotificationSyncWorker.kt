package com.regentmoney.notif

import android.content.Context
import android.util.Log
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.Data
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import com.regentmoney.KeystoreHelper
import com.regentmoney.TransactionAlert
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException
import java.util.Locale
import java.util.concurrent.TimeUnit

/**
 * Sends one payment detected from a notification to POST /sync/direct-notification, in the
 * background, with the same ingest token and retry rules as the SMS worker. The server matches it
 * with the bank SMS for the same payment, so it's counted once.
 *
 * Only parsed fields are queued and sent. The notification text never leaves the phone.
 */
class NotificationSyncWorker(context: Context, params: WorkerParameters) : Worker(context, params) {

    companion object {
        private const val TAG = "NotificationSyncWorker"
        private const val PREFS = "regent_native_prefs"
        /** Set by the app (NotificationAccessModule.setLiveSync) once the user opts in. */
        const val KEY_LIVE_SYNC = "notif_live_sync"

        private const val K_USER = "user_id"
        private const val K_SOURCE = "source"
        private const val K_APP = "app"
        private const val K_TIME = "timestamp"
        private const val K_NOTIF_ID = "notif_id"
        private const val K_AMOUNT = "amount"
        private const val K_TYPE = "type"
        private const val K_MERCHANT = "merchant"
        private const val K_SUFFIX = "account_suffix"
        private const val K_BANK = "bank_name"
        private const val K_REF = "reference_id"
        private const val K_COUNTERPARTY = "counterparty_key"

        private val http: OkHttpClient by lazy {
            OkHttpClient.Builder()
                .connectTimeout(15, TimeUnit.SECONDS)
                .readTimeout(15, TimeUnit.SECONDS)
                .writeTimeout(15, TimeUnit.SECONDS)
                .build()
        }

        fun isLive(context: Context): Boolean =
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY_LIVE_SYNC, false)

        fun enqueue(context: Context, pkg: String, parsed: NotificationParser.ParsedNotification, notifId: String, postTime: Long) {
            val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val userId = prefs.getString("user_id", null)
            if (userId.isNullOrBlank()) {
                Log.d(TAG, "No signed-in user; payment kept on the phone only")
                return
            }
            val data = Data.Builder()
                .putString(K_USER, userId)
                .putString(K_SOURCE, pkg)
                .putString(K_APP, parsed.appName)
                .putLong(K_TIME, postTime)
                .putString(K_NOTIF_ID, notifId)
                .putDouble(K_AMOUNT, parsed.amount)
                .putString(K_TYPE, parsed.type)
                .putString(K_MERCHANT, parsed.merchant)
                .putString(K_SUFFIX, parsed.accountSuffix)
                .putString(K_BANK, parsed.bankName)
                .putString(K_REF, parsed.referenceId)
                .putString(K_COUNTERPARTY, parsed.counterpartyKey)
                .build()
            val request = OneTimeWorkRequestBuilder<NotificationSyncWorker>()
                .addTag("notif-sync")
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .setInputData(data)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 15, TimeUnit.SECONDS)
                .build()
            // One job per notification: a re-post while the first is queued doesn't send twice
            WorkManager.getInstance(context).enqueueUniqueWork("notif-$notifId", ExistingWorkPolicy.KEEP, request)
        }
    }

    override fun doWork(): Result {
        if (runAttemptCount >= 6) {
            Log.w(TAG, "Giving up after $runAttemptCount attempts; the payment stays in the on-phone list")
            return Result.failure()
        }

        val notifId = inputData.getString(K_NOTIF_ID) ?: return Result.failure()
        val source = inputData.getString(K_SOURCE) ?: return Result.failure()
        val type = inputData.getString(K_TYPE) ?: return Result.failure()
        val amount = inputData.getDouble(K_AMOUNT, 0.0)
        if (amount <= 0.0) return Result.failure()

        val prefs = applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        // The user turned live sync off after this was queued
        if (!prefs.getBoolean(KEY_LIVE_SYNC, false)) return Result.success()

        KeystoreHelper.init(applicationContext)
        val hasStoredToken = !prefs.getString("auth_access_token", null).isNullOrBlank()
        val token = KeystoreHelper.readWrapped(applicationContext, "auth_access_token")
        val currentUser = prefs.getString("user_id", null)
        val queuedUser = inputData.getString(K_USER)
        // Fail closed: never send one account's payment with another account's token
        if (queuedUser.isNullOrBlank() || currentUser.isNullOrBlank() || queuedUser != currentUser) {
            Log.w(TAG, "Signed-in user changed since this was queued; dropping it")
            return Result.failure()
        }
        if (token.isNullOrBlank()) {
            return if (hasStoredToken) Result.retry() else Result.failure()
        }

        var backendUrl = prefs.getString("backend_url", "https://regent-money.onrender.com") ?: "https://regent-money.onrender.com"
        if (backendUrl.contains("localhost")) backendUrl = "https://regent-money.onrender.com"

        val parsed = JSONObject()
            .put("amount", amount)
            .put("type", type)
            .put("merchant", inputData.getString(K_MERCHANT) ?: "")
            .put("accountSuffix", inputData.getString(K_SUFFIX) ?: "XXXX")
            .put("bankName", inputData.getString(K_BANK) ?: "Bank")
        inputData.getString(K_REF)?.let { parsed.put("referenceId", it) }
        inputData.getString(K_COUNTERPARTY)?.let { parsed.put("counterpartyKey", it) }
        val body = JSONObject()
            .put("source", source)
            // Names a UPI app found on the phone that isn't on the server's list
            .put("appName", (inputData.getString(K_APP) ?: "").take(60))
            .put("timestamp", inputData.getLong(K_TIME, System.currentTimeMillis()))
            .put("notifId", notifId)
            .put("parsed", parsed)

        return try {
            val request = Request.Builder()
                .url("$backendUrl/sync/direct-notification")
                .addHeader("Authorization", "Bearer $token")
                .post(body.toString().toRequestBody("application/json; charset=utf-8".toMediaType()))
                .build()
            http.newCall(request).execute().use { response ->
                val text = response.body?.string().orEmpty()
                when {
                    response.isSuccessful -> {
                        val res = JSONObject(text.ifBlank { "{}" })
                        if (res.optBoolean("ingested", false)) alert(res)
                        Result.success()
                    }
                    response.code == 429 || response.code in 500..599 -> Result.retry()
                    else -> {
                        // 404 = server without this endpoint yet; 4xx = rejected. Payment stays on the phone.
                        Log.w(TAG, "Server refused notification sync: HTTP ${response.code}")
                        Result.failure()
                    }
                }
            }
        } catch (e: IOException) {
            Result.retry()
        } catch (e: Exception) {
            Log.e(TAG, "Unexpected error sending notification payment", e)
            Result.failure()
        }
    }

    private fun alert(res: JSONObject) {
        val amount = res.optDouble("amount", inputData.getDouble(K_AMOUNT, 0.0))
        val credit = res.optString("type") == "credit"
        val merchant = res.optString("merchant").ifBlank { if (credit) "Money received" else "Payment" }
        val via = res.optString("appName").ifBlank { inputData.getString(K_APP) ?: "UPI" }
        val bank = if (res.isNull("bankName")) "" else res.optString("bankName")
        val suffix = if (res.isNull("accountSuffix")) "" else res.optString("accountSuffix")
        val formatted = "₹" + String.format(Locale("en", "IN"), "%,.2f", amount)
        val title = if (credit) "$formatted received from $merchant" else "$formatted paid to $merchant"
        val bodyText = buildString {
            append("Added to Regent · via ").append(via)
            if (bank.isNotBlank()) {
                append(" · ").append(bank)
                if (suffix.isNotBlank()) append(" ••").append(suffix)
            }
        }
        val link = TransactionAlert.linkFor(if (res.isNull("id")) null else res.optString("id"), res.optString("ledger"))
        TransactionAlert.show(applicationContext, title, bodyText, link)
    }
}
