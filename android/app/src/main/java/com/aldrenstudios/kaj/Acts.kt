package com.aldrenstudios.kaj

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.text.format.DateFormat
import android.widget.Toast
import org.json.JSONObject
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.util.Date

/** Actions without opening the app */
object Acts {
    fun perform(context: Context, what: String, e: Entry) {
        val now = System.currentTimeMillis()
        val zone = ZoneId.systemDefault()
        val today = LocalDate.now(zone)
        var until = 0L

        synchronized(Store) {
            val store = Store.of(context) ?: return
            val plan = store.plan
            if (what == "hour") until = now / MINUTE * MINUTE + HOUR
            if (what == "tomorrow") {
                val clock = e.clock?.let(LocalTime::parse) ?: plan.morning
                until = today.plusDays(1).atTime(clock).atZone(zone).toInstant().toEpochMilli()
            }

            val act = JSONObject().put("rid", e.rid).put("key", e.key).put("day", today.toString()).put("at", now)
            if (until > 0) act.put("kind", "snooze").put("until", until) else act.put("kind", "done")
            store.add(act)

            // Update the old plan until a new one arrives
            val entries = plan.entries.filter { it.group != e.group }.toMutableList()
            val near = plan.near.filter { it.rid != e.rid }.toMutableList()
            if (until > 0) {
                val later = e.with("at" to until, "why" to "snooze", "body" to context.getString(R.string.asked_later))
                entries += later
                near += Near.of(later, zone)
            } else e.after?.let { entries += nextAfter(e, it, today, plan, zone) }
            store.plan = plan.with(entries.sortedBy { it.at }, near)
            store.repeats = store.repeats.filter { it.entry.group != e.group }
        }

        Notices.cancel(context, e.group)
        Ringer.run(context)
        if (until > 0) {
            val day = if (what == "tomorrow") context.getString(R.string.tomorrow) + " " else ""
            Toast.makeText(context, day + DateFormat.getTimeFormat(context).format(Date(until)), Toast.LENGTH_SHORT).show()
        }
        KajPlugin.tell("acts")
        SyncJob.now(context)
    }

    /** "5 days after I last did it" starts today */
    private fun nextAfter(e: Entry, after: JSONObject, today: LocalDate, plan: Plan, zone: ZoneId): Entry {
        val n = after.getLong("every")
        val day = when (after.getString("unit")) {
            "day" -> today.plusDays(n)
            "week" -> today.plusWeeks(n)
            "month" -> today.plusMonths(n)
            else -> today.plusYears(n)
        }
        val clock = e.clock
        val key = "after:$day" + if (clock == null) "" else "T$clock"
        val at = day.atTime(clock?.let(LocalTime::parse) ?: plan.morning).atZone(zone).toInstant().toEpochMilli()
        return e.with("at" to at, "key" to key, "group" to "${e.rid}|$key", "why" to if (clock == null) "open" else "time", "body" to "")
    }
}

class ActReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        Acts.perform(context, intent.getStringExtra("what") ?: return, Entry(JSONObject(intent.getStringExtra("entry") ?: return)))
    }

    companion object {
        fun intent(context: Context, what: String, e: Entry): PendingIntent {
            val intent = Intent(context, ActReceiver::class.java)
                // Different intents, otherwise the last button would overwrite the others
                .setData(Uri.fromParts("kaj", "$what/${e.group}", null))
                .putExtra("what", what)
                .putExtra("entry", e.json.toString())
            return PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        }
    }
}
