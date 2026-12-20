package com.regentmoney

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

/**
 * Scan & pay: hands a UPI payment to a UPI app (Google Pay, PhonePe...) and reads what it reports
 * back. The UPI app and the bank make the payment; this app never sees the PIN or moves money.
 *
 *   apps()        the UPI apps on this phone: [{ packageName, name }]
 *   pay(uri, pkg) opens `upi://pay?...` in that app. Resolves with
 *                 { status, txnId, approvalRefNo, responseCode }, status being SUCCESS, FAILURE,
 *                 SUBMITTED (the bank hasn't confirmed yet) or UNKNOWN (the app reported nothing,
 *                 or the person backed out). Rejects only when the app can't be opened.
 */
class UpiPayModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext), ActivityEventListener {

    private var pending: Promise? = null

    init {
        reactContext.addActivityEventListener(this)
    }

    override fun getName(): String = "UpiPay"

    private fun upiIntent(uri: String = "upi://pay") = Intent(Intent.ACTION_VIEW, Uri.parse(uri))

    @ReactMethod
    fun apps(promise: Promise) {
        try {
            val pm = reactApplicationContext.packageManager
            val found = if (Build.VERSION.SDK_INT >= 33) {
                pm.queryIntentActivities(upiIntent(), PackageManager.ResolveInfoFlags.of(0))
            } else {
                @Suppress("DEPRECATION")
                pm.queryIntentActivities(upiIntent(), 0)
            }
            val seen = HashSet<String>()
            val list = Arguments.createArray()
            for (info in found) {
                val pkg = info.activityInfo?.packageName ?: continue
                if (pkg == reactApplicationContext.packageName || !seen.add(pkg)) continue
                list.pushMap(Arguments.createMap().apply {
                    putString("packageName", pkg)
                    putString("name", info.loadLabel(pm)?.toString() ?: pkg)
                })
            }
            promise.resolve(list)
        } catch (_: Exception) {
            promise.resolve(Arguments.createArray())
        }
    }

    @ReactMethod
    fun pay(uri: String, packageName: String?, promise: Promise) {
        if (!uri.startsWith("upi://pay?")) {
            promise.reject("bad_uri", "Not a UPI payment link")
            return
        }
        val activity = reactApplicationContext.currentActivity
        if (activity == null) {
            promise.reject("no_activity", "The app isn't open")
            return
        }
        // A payment still open in another app: report it as unknown rather than lose it
        pending?.let { settle(it, null) }
        pending = promise
        try {
            val intent = upiIntent(uri)
            if (!packageName.isNullOrBlank()) intent.setPackage(packageName)
            activity.startActivityForResult(intent, REQUEST_CODE)
        } catch (_: ActivityNotFoundException) {
            pending = null
            promise.reject("no_app", "That UPI app isn't installed")
        } catch (e: Exception) {
            pending = null
            promise.reject("open_failed", e.message ?: "Couldn't open the UPI app")
        }
    }

    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode != REQUEST_CODE) return
        val promise = pending ?: return
        pending = null
        val response = data?.getStringExtra("response")
            ?: data?.getStringExtra("Status")?.let { "Status=$it" }
        settle(promise, response)
    }

    /** Apps answer "txnId=..&responseCode=00&Status=SUCCESS&txnRef=..&ApprovalRefNo=..", keys in any case. */
    private fun settle(promise: Promise, response: String?) {
        val fields = HashMap<String, String>()
        response?.split('&')?.forEach { part ->
            val eq = part.indexOf('=')
            if (eq > 0) fields[part.substring(0, eq).trim().lowercase()] = Uri.decode(part.substring(eq + 1)).trim()
        }
        val status = when (fields["status"]?.uppercase()) {
            "SUCCESS", "S" -> "SUCCESS"
            "FAILURE", "FAILED", "F" -> "FAILURE"
            "SUBMITTED", "PENDING" -> "SUBMITTED"
            else -> "UNKNOWN"
        }
        promise.resolve(Arguments.createMap().apply {
            putString("status", status)
            putString("txnId", fields["txnid"])
            // The bank reference (RRN). Not txnRef: that is often the merchant's own order number
            putString("approvalRefNo", fields["approvalrefno"])
            putString("responseCode", fields["responsecode"])
        })
    }

    override fun onNewIntent(intent: Intent) = Unit

    companion object {
        private const val REQUEST_CODE = 7493
    }
}
