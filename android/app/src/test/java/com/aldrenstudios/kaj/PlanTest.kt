package com.aldrenstudios.kaj

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId

class PlanTest {
    private val paris = ZoneId.of("Europe/Paris")
    private fun at(text: String, zone: ZoneId = paris) = LocalDateTime.parse(text).atZone(zone).toInstant().toEpochMilli()

    private fun entry(rid: String, key: String, at: String, why: String = "time", body: String = "", counted: Boolean = false): JSONObject =
        JSONObject().put("at", at(at)).put("rid", rid).put("key", key).put("group", "$rid|$key" + if (counted) "|${at.take(10)}" else "")
            .put("title", rid).put("why", why).put("body", body)

    private fun near(rid: String, key: String, needBy: String, due: String, clock: String = "", count: String = ""): JSONObject =
        JSONObject().put("rid", rid).put("key", key).put("title", rid).put("needBy", needBy).put("due", at(due)).put("clock", clock).put("count", count)

    private fun plan(entries: List<JSONObject>, near: List<JSONObject> = emptyList()) =
        Plan(JSONObject().put("zone", "Europe/Paris").put("entries", JSONArray(entries)).put("widget", JSONArray(near)))

    @Test
    fun `a new occurrence takes over while the app stays closed`() {
        val p = plan(
            listOf(entry("pills", "2027-01-05T09:00", "2027-01-05T09:00"), entry("pills", "2027-01-06T09:00", "2027-01-06T09:00")),
            listOf(near("pills", "2027-01-04T09:00", "2027-01-04", "2027-01-04T09:00", "09:00")),
        )
        assertEquals("2027-01-04T09:00", p.nearAt(at("2027-01-05T08:00"), paris).single().key)
        val later = p.nearAt(at("2027-01-06T10:00"), paris).single()
        assertEquals("2027-01-06T09:00", later.key)
        assertEquals(at("2027-01-06T09:00"), later.due)
        assertEquals("09:00", later.clock)
    }

    @Test
    fun `an early nudge does not make something near`() {
        val p = plan(listOf(entry("form", "2026-12-20~2027-01-15", "2027-01-02T09:00", "mid"), entry("rent", "2027-01-01~2027-01-05", "2027-01-03T09:00", "mid")))
        val list = p.nearAt(at("2027-01-01T18:20"), paris)
        assertEquals(listOf("rent"), list.map { it.rid })
        assertEquals(true, list[0].by)
        assertEquals(at("2027-01-06T00:00") - 1, list[0].due)
        // Ten days later the form is near as well, and the rent is overdue
        assertEquals(listOf("rent", "form"), p.nearAt(at("2027-01-11T09:00"), paris).map { it.rid })
    }

    @Test
    fun `counted reminders are ticked off once a day`() {
        val p = plan(listOf(entry("gym", "2027-01-04~2027-01-10", "2027-01-06T18:30", "mid", "1 of 3 this week, 5 days left", counted = true)))
        val gym = p.nearAt(at("2027-01-06T19:00"), paris).single()
        assertEquals("1 of 3", gym.count)
        assertEquals("gym|2027-01-04~2027-01-10|2027-01-07", gym.entry(LocalDate.parse("2027-01-07")).group)
    }

    @Test
    fun `seven in the morning stays seven in the morning`() {
        val tokyo = ZoneId.of("Asia/Tokyo")
        val p = plan(
            listOf(
                entry("early", "2027-01-04T07:00", "2027-01-04T07:00"),
                entry("noon", "2027-01-04T12:00", "2027-01-04T12:00"),
                entry("later", "2027-01-04T10:00", "2027-01-04T13:00", "snooze"),
                entry("night", "2027-01-04T23:00", "2027-01-04T23:00"),
            ),
        )
        // 10:00 in Paris is 18:00 in Tokyo, the early one has already been shown
        val now = at("2027-01-04T10:00")
        val moved = p.movedTo(tokyo, handled = now - 1000, now = now).entries.associate { it.rid to it.at }
        assertEquals(at("2027-01-04T07:00", tokyo), moved["early"])
        // Noon has passed there without being shown, so it's due now
        assertEquals(now, moved["noon"])
        // "In an hour" doesn't depend on the zone
        assertEquals(at("2027-01-04T13:00"), moved["later"])
        assertEquals(at("2027-01-04T23:00", tokyo), moved["night"])
        // The clock changed just before the zone, noon must still be shown
        val again = p.movedTo(tokyo, handled = now + 500, now = now).entries.associate { it.rid to it.at }
        assertEquals(now + 501, again["noon"])
    }

    @Test
    fun `reads what the engine writes`() {
        val e = Entry(entry("a", "after:2027-01-09T08:30", "2027-01-09T08:30"))
        assertEquals("08:30", e.clock)
        assertEquals(LocalDate.parse("2027-01-09"), Near.of(e, paris).needBy)
        assertNull(Entry(entry("a", "2027-01-09", "2027-01-09T09:00", "open")).clock)
        assertEquals(6, Plan.EMPTY.rings)
    }
}
