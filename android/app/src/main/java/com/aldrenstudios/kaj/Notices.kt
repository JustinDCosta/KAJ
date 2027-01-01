package com.aldrenstudios.kaj

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

/** Notifications */
object Notices {
    private const val RING = "ring"
    private const val QUIET = "quiet"
    private const val INSIST = "insist"
    const val LOCKED = "locked"
    private const val TEST = "test"
    private const val RENEW = "renew"

    fun prepare(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java)
        fun channel(id: String, name: Int, text: Int, importance: Int) =
            NotificationChannel(id, context.getString(name), importance).apply {
                description = context.getString(text)
                if (importance == NotificationManager.IMPORTANCE_HIGH) enableVibration(true)
            }
        manager.createNotificationChannels(
            listOf(
                channel(RING, R.string.channel_ring, R.string.channel_ring_text, NotificationManager.IMPORTANCE_HIGH),
                channel(INSIST, R.string.channel_insist, R.string.channel_insist_text, NotificationManager.IMPORTANCE_HIGH),
                channel(QUIET, R.string.channel_quiet, R.string.channel_quiet_text, NotificationManager.IMPORTANCE_LOW),
            ),
        )
    }

    /** Notifications are allowed and the main channel isn't switched off */
    fun allowed(context: Context): Boolean {
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return false
        val ring = context.getSystemService(NotificationManager::class.java).getNotificationChannel(RING)
        return ring == null || ring.importance != NotificationManager.IMPORTANCE_NONE
    }

    fun show(context: Context, e: Entry, hush: Boolean) {
        val channel = when (e.level) {
            "silent" -> QUIET
            "insist" -> INSIST
            else -> RING
        }
        val n = base(context, channel)
            .setContentTitle(e.title)
            .setContentText(e.body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(e.body))
            .setContentIntent(MainActivity.show(context, e.rid))
            .setWhen(e.at)
            .setSilent(hush)
            .addAction(0, context.getString(R.string.done), ActReceiver.intent(context, "done", e))
            .addAction(0, context.getString(R.string.in_an_hour), ActReceiver.intent(context, "hour", e))
            .addAction(0, context.getString(R.string.tomorrow), ActReceiver.intent(context, "tomorrow", e))
        // Remove the previous occurrence
        for (tag in up(context)) if (tag.startsWith("${e.rid}|") && tag != e.group) cancel(context, tag)
        post(context, e.group, n)
    }

    fun test(context: Context) = post(
        context, TEST,
        base(context, RING).setContentTitle(context.getString(R.string.test_title)).setContentText(context.getString(R.string.test_text)),
    )

    /** The text can't be read before the first unlock */
    fun locked(context: Context) = post(
        context, LOCKED,
        base(context, RING).setContentTitle(context.getString(R.string.locked_title)).setContentText(context.getString(R.string.locked_text)),
    )

    fun renew(context: Context) {
        val text = context.getString(R.string.renew_text)
        post(
            context, RENEW,
            base(context, RING).setContentTitle(context.getString(R.string.renew_title)).setContentText(text)
                .setStyle(NotificationCompat.BigTextStyle().bigText(text)),
        )
    }

    fun cancel(context: Context, tag: String) = NotificationManagerCompat.from(context).cancel(tag, 0)

    /** Removes notifications for reminders that were finished elsewhere */
    fun keepOnly(context: Context, open: Set<String>) {
        for (tag in up(context)) if (tag !in open) cancel(context, tag)
    }

    /** Reminders with a visible notification */
    private fun up(context: Context): List<String> =
        context.getSystemService(NotificationManager::class.java).activeNotifications.mapNotNull { n -> n.tag?.takeIf { '|' in it } }

    private fun base(context: Context, channel: String) = NotificationCompat.Builder(context, channel)
        .setSmallIcon(R.drawable.ic_ring)
        .setColor(context.getColor(R.color.accent))
        .setCategory(NotificationCompat.CATEGORY_REMINDER)
        .setContentIntent(MainActivity.open(context))
        .setAutoCancel(true)

    private fun post(context: Context, tag: String, n: NotificationCompat.Builder) {
        prepare(context)
        try {
            NotificationManagerCompat.from(context).notify(tag, 0, n.build())
        } catch (_: SecurityException) {
            // Not allowed. The home screen shows a warning.
        }
    }
}
