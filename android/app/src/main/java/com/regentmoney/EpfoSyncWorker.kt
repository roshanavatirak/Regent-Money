package com.regentmoney

import android.content.Context
import android.util.Log
import androidx.work.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.TimeUnit

/**
 * Sends one EPFO SMS reading to POST /pf/ingest (docs/plans/pf-account.md): the month, the
 * amount and the balance only, never the text. Same token, user check and retries as
 * SmsDirectSyncWorker. The server ignores a month the user typed and keeps the newest SMS.
 */
class EpfoSyncWorker(context: Context, params: WorkerParameters) : Worker(context, params) {

    companion object {
        private const val TAG = "EpfoSyncWorker"
        private const val KEY_USER_ID = "user_id"
        private const val KEY_SMS_ID = "sms_id"
        private const val KEY_POSTED_AT = "posted_at"
        private const val KEY_DUE_MONTH = "due_month"
        private const val KEY_CONTRIBUTION = "contribution"
        private const val KEY_BALANCE = "balance"

        private val httpClient: OkHttpClient by lazy {
            OkHttpClient.Builder()
                .connectTimeout(15, TimeUnit.SECONDS)
                .readTimeout(20, TimeUnit.SECONDS)
                .writeTimeout(15, TimeUnit.SECONDS)
                .build()
        }

        fun enqueue(context: Context, smsId: String, postedAt: Long, dueMonth: String?, contribution: Double?, balance: Double?) {
            val prefs = context.getSharedPreferences("regent_native_prefs", Context.MODE_PRIVATE)
            val userId = prefs.getString("user_id", null)
            if (userId.isNullOrBlank()) return
            val data = Data.Builder()
                .putString(KEY_USER_ID, userId)
                .putString(KEY_SMS_ID, smsId)
                .putLong(KEY_POSTED_AT, postedAt)
                .apply {
                    if (dueMonth != null && contribution != null) {
                        putString(KEY_DUE_MONTH, dueMonth)
                        putDouble(KEY_CONTRIBUTION, contribution)
                    }
                    balance?.let { putDouble(KEY_BALANCE, it) }
                }
                .build()
            val request = OneTimeWorkRequestBuilder<EpfoSyncWorker>()
                .addTag("epfo-sync")
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .setInputData(data)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .build()
            WorkManager.getInstance(context).enqueue(request)
            Log.d(TAG, "Queued EPFO reading")
        }
    }

    override fun doWork(): Result {
        if (runAttemptCount >= 6) return Result.failure()
        val prefs = applicationContext.getSharedPreferences("regent_native_prefs", Context.MODE_PRIVATE)
        // The EPFO account was removed meanwhile: nothing to send
        if (prefs.getString(EpfoSms.CONFIG_KEY, null) == null) return Result.success()

        KeystoreHelper.init(applicationContext)
        val hasStoredToken = !prefs.getString("auth_access_token", null).isNullOrBlank()
        val token = KeystoreHelper.readWrapped(applicationContext, "auth_access_token")
        val currentUserId = prefs.getString("user_id", null)
        val enqueuedUserId = inputData.getString(KEY_USER_ID)
        if (enqueuedUserId.isNullOrBlank() || currentUserId.isNullOrBlank() || enqueuedUserId != currentUserId) {
            Log.w(TAG, "User changed since this was queued; dropped")
            return Result.failure()
        }
        if (token.isNullOrBlank()) return if (hasStoredToken) Result.retry() else Result.failure()

        var backendUrl = prefs.getString("backend_url", "https://regent-money.onrender.com") ?: "https://regent-money.onrender.com"
        if (backendUrl.contains("localhost")) backendUrl = "https://regent-money.onrender.com"

        val postedAt = inputData.getLong(KEY_POSTED_AT, System.currentTimeMillis())
        val payload = JSONObject().apply {
            val items = JSONArray()
            val dueMonth = inputData.getString(KEY_DUE_MONTH)
            if (dueMonth != null && inputData.keyValueMap.containsKey(KEY_CONTRIBUTION)) {
                items.put(JSONObject().apply {
                    put("smsId", inputData.getString(KEY_SMS_ID) ?: "rx")
                    put("postedAt", postedAt)
                    put("dueMonth", dueMonth)
                    put("contribution", inputData.getDouble(KEY_CONTRIBUTION, 0.0))
                })
            }
            put("items", items)
            if (inputData.keyValueMap.containsKey(KEY_BALANCE)) {
                put("balance", JSONObject().apply {
                    put("amount", inputData.getDouble(KEY_BALANCE, 0.0))
                    put("postedAt", postedAt)
                })
            }
        }

        return try {
            val request = Request.Builder()
                .url("$backendUrl/pf/ingest")
                .addHeader("Authorization", "Bearer $token")
                .post(payload.toString().toRequestBody("application/json; charset=utf-8".toMediaType()))
                .build()
            httpClient.newCall(request).execute().use { response ->
                when {
                    response.isSuccessful -> Result.success()
                    response.code in 500..599 || response.code == 429 -> Result.retry()
                    // 404: no EPFO account on the server (removed elsewhere); 4xx: never retried
                    else -> {
                        Log.w(TAG, "Server refused EPFO reading: HTTP ${response.code}")
                        Result.failure()
                    }
                }
            }
        } catch (e: IOException) {
            Result.retry()
        } catch (e: Exception) {
            Log.e(TAG, "EPFO reading not sent", e)
            Result.failure()
        }
    }
}
