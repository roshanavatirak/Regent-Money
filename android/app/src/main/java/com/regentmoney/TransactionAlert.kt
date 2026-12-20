package com.regentmoney

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
import android.graphics.Rect
import android.graphics.RectF
import android.net.Uri
import android.os.Build
import android.util.Log
import androidx.core.app.NotificationCompat

/** Regent's own "transaction added" alert, shared by the SMS and payment-notification workers. */
object TransactionAlert {
    private const val TAG = "TransactionAlert"
    private const val ALERT_CHANNEL_ID = "regent_transaction_alerts"

    /**
     * What a tap opens, read by src/features/transactionAlert/alertLink.ts. With the row's id the
     * app opens that transaction; without one (an older server) it opens the transactions list.
     */
    fun linkFor(id: String?, ledger: String?): String {
        if (id.isNullOrBlank()) return "regentmoney://alert/transactions"
        val l = if (ledger == "income") "income" else "transactions"
        return "regentmoney://alert/transaction?id=${Uri.encode(id)}&ledger=$l"
    }

    fun show(context: Context, title: String, body: String, link: String = linkFor(null, null)) {
        try {
            val notificationManager =
                context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val channel = NotificationChannel(
                    ALERT_CHANNEL_ID,
                    "Transaction Alerts",
                    NotificationManager.IMPORTANCE_DEFAULT
                ).apply {
                    description = "Instant notifications for automatically synced transactions"
                }
                notificationManager.createNotificationChannel(channel)
            }

            val largeIcon = try {
                BitmapFactory.decodeResource(context.resources, R.drawable.ic_notification_large)
                    ?.let { roundCorners(it) }
            } catch (e: Exception) {
                null
            }

            val builder = NotificationCompat.Builder(context, ALERT_CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_notification)
                .setColor(0xFF0B3D2C.toInt()) // same as app.json notification.color (pushes)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(NotificationCompat.BigTextStyle().bigText(body))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true)
            if (largeIcon != null) builder.setLargeIcon(largeIcon)

            val notificationId = (System.currentTimeMillis() % 100000).toInt()

            // Without a content intent Android does nothing on tap. This opens MainActivity
            // (singleTask) with the link: a cold start reads it as the initial URL, a running app
            // gets it through onNewIntent as a Linking "url" event.
            val tapIntent = Intent(Intent.ACTION_VIEW, Uri.parse(link)).apply {
                setPackage(context.packageName)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            }
            val pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT or
                (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0)
            builder.setContentIntent(PendingIntent.getActivity(context, notificationId, tapIntent, pendingFlags))

            notificationManager.notify(notificationId, builder.build())
        } catch (e: Exception) {
            Log.w(TAG, "Could not post transaction alert notification:", e)
        }
    }

    /**
     * Clips the notification large icon to a rounded square (like Zomato / OLX / Rapido),
     * instead of Android showing the raw square bitmap.
     */
    private fun roundCorners(src: Bitmap, radiusFraction: Float = 0.34f): Bitmap {
        val size = minOf(src.width, src.height)
        val left = (src.width - size) / 2
        val top = (src.height - size) / 2
        val out = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(out)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
        val rect = RectF(0f, 0f, size.toFloat(), size.toFloat())
        val radius = size * radiusFraction
        canvas.drawRoundRect(rect, radius, radius, paint)
        paint.xfermode = PorterDuffXfermode(PorterDuff.Mode.SRC_IN)
        canvas.drawBitmap(src, Rect(left, top, left + size, top + size), rect, paint)
        return out
    }
}
