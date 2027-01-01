package com.aldrenstudios.kaj

import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId

const val MINUTE = 60_000L
const val HOUR = 60 * MINUTE
const val DAY = 24 * HOUR

/** One notification of the plan. The texts come from src/core/agenda.ts. */
class Entry(val json: JSONObject) {
    val at = json.getLong("at")
    val rid: String = json.getString("rid")
    val key: String = json.getString("key")
    val group: String = json.getString("group")
    val level: String = json.optString("level", "ring")
    val why: String = json.optString("why")
    val title: String = json.getString("title")
    val body: String = json.optString("body")
    /** Minutes between rings, for "keep ringing" */
    val again = json.optInt("again")
    val after: JSONObject? = json.optJSONObject("after")
    /** "07:00" if it has an exact time */
    val clock: String? get() = key.substringAfterLast('T', "").ifEmpty { null }

    fun with(vararg fields: Pair<String, Any?>): Entry {
        val copy = JSONObject(json.toString())
        for ((k, v) in fields) copy.put(k, v)
        return Entry(copy)
    }
}

/** Row of the widget */
class Near(val json: JSONObject) {
    val rid: String = json.getString("rid")
    val key: String = json.getString("key")
    val title: String = json.getString("title")
    val clock: String = json.optString("clock")
    val needBy: LocalDate? = json.optString("needBy").takeIf { it.length == 10 }?.let(LocalDate::parse)
    /** Can be done on any day up to `needBy` */
    val by = json.optBoolean("by")
    val due = json.getLong("due")
    val count: String = json.optString("count")

    /** For the checkbox in the widget */
    fun entry(today: LocalDate): Entry = Entry(
        JSONObject().put("at", due).put("rid", rid).put("key", key).put("title", title)
            .put("group", if (count.isEmpty()) "$rid|$key" else "$rid|$key|$today")
            .put("after", json.optJSONObject("after")),
    )

    companion object {
        /** Keys contain the date: "2027-03-01", "2027-03-01T07:00", "2027-03-01~2027-03-05" */
        fun of(e: Entry, zone: ZoneId): Near {
            val asked = e.why == "snooze"
            val at = Instant.ofEpochMilli(e.at).atZone(zone)
            val last = if (asked) at.toLocalDate() else LocalDate.parse(e.key.substringBefore('T').substringAfter("after:").substringAfter('~'))
            val clock = if (asked) at.toLocalTime().toString().take(5) else e.clock.orEmpty()
            val due = if (clock.isEmpty()) last.plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli() - 1
            else last.atTime(LocalTime.parse(clock)).atZone(zone).toInstant().toEpochMilli()
            return Near(
                JSONObject().put("rid", e.rid).put("key", e.key).put("title", e.title).put("due", due)
                    .put("clock", clock)
                    .put("needBy", last.toString())
                    .put("by", !asked && '~' in e.key)
                    // Texts of counted reminders start with "1 of 3 this week"
                    .put("count", Regex("^\\d+ of \\d+").find(e.body)?.value.takeIf { e.group != "${e.rid}|${e.key}" }.orEmpty())
                    .put("after", e.after),
            )
        }
    }
}

/** Notifications and widget rows for the next weeks */
class Plan(val json: JSONObject) {
    val until = json.optLong("until")
    val entries: List<Entry> = json.optJSONArray("entries").objects().map(::Entry).sortedBy { it.at }
    val near: List<Near> = json.optJSONArray("widget").objects().map(::Near)
    val open: Set<String>? = json.optJSONArray("open")?.let { a -> (0 until a.length()).map(a::getString).toSet() }
    val morning: LocalTime = LocalTime.parse(json.optString("morning", "09:00"))
    val rings = json.optInt("rings", 6)
    val h12 = json.optBoolean("h12")

    /**
     * Rows for the widget right now. The list in the plan gets outdated if the app isn't opened, so later
     * occurrences from the plan replace older ones.
     */
    fun nearAt(now: Long, zone: ZoneId): List<Near> {
        val week = Instant.ofEpochMilli(now).atZone(zone).toLocalDate().plusDays(6)
        val list = near.associateByTo(LinkedHashMap()) { it.rid }
        for (e in entries) {
            if (e.at > now + 7 * DAY) break
            val listed = list[e.rid]
            if (listed?.key == e.key || (e.at > now && listed != null)) continue
            val next = Near.of(e, zone)
            if (next.needBy!! <= week) list[e.rid] = next
        }
        return list.values.sortedBy { it.due }
    }

    fun with(entries: List<Entry> = this.entries, near: List<Near> = this.near): Plan {
        val copy = JSONObject(json.toString())
        copy.put("entries", JSONArray(entries.map { it.json }))
        copy.put("widget", JSONArray(near.map { it.json }))
        return Plan(copy)
    }

    /**
     * Adjusts the plan to a new time zone. Clock times stay the same and get new timestamps, snoozed reminders keep
     * theirs. When flying east, a reminder can end up in the past without having been shown, and is due immediately
     * then. That has to be after `handled`, because the clock and the zone can change at the same time.
     */
    fun movedTo(zone: ZoneId, handled: Long, now: Long): Plan {
        val from = runCatching { ZoneId.of(json.getString("zone")) }.getOrNull() ?: return this
        if (from == zone) return this
        val shift = { at: Long -> Instant.ofEpochMilli(at).atZone(from).toLocalDateTime().atZone(zone).toInstant().toEpochMilli() }
        val moved = with(
            entries.map {
                val at = if (it.why == "snooze") it.at else shift(it.at)
                it.with("at" to if (it.at > handled && at <= handled) maxOf(now, handled + 1) else at)
            }.sortedBy { it.at },
            near.map { n -> Near(JSONObject(n.json.toString()).put("due", shift(n.due))) },
        )
        moved.json.put("zone", zone.id)
        return moved
    }

    companion object {
        val EMPTY get() = Plan(JSONObject())
    }
}

fun JSONArray?.objects(): List<JSONObject> = if (this == null) emptyList() else (0 until length()).map(::getJSONObject)
