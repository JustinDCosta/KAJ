package com.aldrenstudios.kaj

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import java.time.ZoneId

/**
 * Sets the alarms.
 *
 * There's only one alarm at a time, for the next thing that has to happen. When it fires, everything that is
 * due is shown and the next alarm is set. `run` can be called at any time.
 */
object Ringer {
    /** Alarms can fire a little early */
    private const val LEEWAY = 500L
    /** Anything older has already come back on its own */
    private const val TOO_OLD = 3 * DAY
    /** How long before its end a plan has to be renewed */
    private const val WARN = 3 * DAY

    fun run(context: Context) {
        val app = context.applicationContext
        synchronized(Store) {
            val store = Store.of(app) ?: return beforeUnlock(app)
            val now = System.currentTimeMillis()
            // The clock was set back
            if (store.handled > now + MINUTE) store.handled = now

            val plan = store.plan
            val upTo = now + LEEWAY
            val from = maxOf(store.handled, now - TOO_OLD)

            // After being switched off, several can be due. Only show the latest one of each reminder.
            val due = LinkedHashMap<String, Entry>()
            for (e in plan.entries) {
                if (e.at <= from || e.at > upTo) continue
                due.remove(e.rid)
                due[e.rid] = e
            }

            val repeats = ArrayList<Repeat>()
            for (e in due.values) if (e.again > 0) repeats += Repeat(e, upTo + e.again * MINUTE, plan.rings - 1)
            for (r in store.repeats) {
                if (r.entry.rid in due) continue
                if (r.next > upTo) {
                    repeats += r
                    continue
                }
                due[r.entry.rid] = r.entry
                if (r.left > 1) repeats += Repeat(r.entry, upTo + r.entry.again * MINUTE, r.left - 1)
            }

            due.values.forEachIndexed { i, e -> Notices.show(app, e, hush = i < due.size - 1) }
            if (store.testAt in 1..upTo) {
                store.testAt = 0
                Notices.test(app)
            }
            // Without an account the server can't send a new plan
            val end = if (plan.until > 0 && plan.entries.isNotEmpty() && store.warned != plan.until) plan.until - WARN else null
            if (end != null && end <= upTo) {
                store.warned = plan.until
                Notices.renew(app)
            }

            if (due.isNotEmpty()) store.fired = now
            store.repeats = repeats
            store.handled = maxOf(upTo, store.handled)
            Early.handled(app, store.handled)
            Notices.cancel(app, Notices.LOCKED)

            val next = listOfNotNull(
                plan.entries.firstOrNull { it.at > store.handled }?.at,
                repeats.minOfOrNull { it.next },
                store.testAt.takeIf { it > 0 },
                end?.takeIf { it > upTo },
            ).minOrNull()
            arm(app, next, store.fired)
        }
        Widget.refresh(app)
    }

    /** After a reboot only the times can be read until the phone is unlocked */
    private fun beforeUnlock(app: Context) {
        val now = System.currentTimeMillis() + LEEWAY
        val times = Early.times(app)
        if (times.any { it > Early.handled(app) && it <= now }) Notices.locked(app)
        Early.handled(app, now)
        arm(app, times.firstOrNull { it > now }, 0)
    }

    fun canBeExact(context: Context): Boolean =
        Build.VERSION.SDK_INT < 31 || context.getSystemService(AlarmManager::class.java).canScheduleExactAlarms()

    private fun arm(app: Context, at: Long?, fired: Long) {
        val alarms = app.getSystemService(AlarmManager::class.java)
        val ring = PendingIntent.getBroadcast(
            app, 0, Intent(app, AlarmReceiver::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        when {
            at == null -> alarms.cancel(ring)
            !canBeExact(app) -> alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, ring)
            // Doze only allows an alarm about every nine minutes, except for alarm clocks
            at - fired < 10 * MINUTE -> alarms.setAlarmClock(AlarmManager.AlarmClockInfo(at, MainActivity.open(app)), ring)
            else -> alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, ring)
        }
    }

    /** Saves a new plan. Anything that was due in the old one still rings. */
    fun follow(context: Context, plan: Plan) {
        run(context)
        synchronized(Store) {
            val store = Store.of(context) ?: return
            store.plan = plan
            // Finished on another device
            plan.open?.let { open ->
                store.repeats = store.repeats.filter { it.entry.group in open }
                Notices.keepOnly(context, open)
            }
        }
        run(context)
    }
}

class AlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) = Ringer.run(context)
}

/** Alarms are lost after a reboot, an update, or a change of the clock, time zone or permission */
class SystemReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_TIMEZONE_CHANGED) {
            synchronized(Store) { Store.of(context)?.run { plan = plan.movedTo(ZoneId.systemDefault(), handled, System.currentTimeMillis()) } }
            // The server needs the new zone as well
            SyncJob.now(context)
        }
        Ringer.run(context)
        if (intent.action != Intent.ACTION_LOCKED_BOOT_COMPLETED) SyncJob.keep(context)
        KajPlugin.tell("resume")
    }
}
