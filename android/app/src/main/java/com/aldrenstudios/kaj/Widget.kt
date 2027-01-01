package com.aldrenstudios.kaj

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.util.SizeF
import android.view.View
import android.widget.RemoteViews
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/** Home screen widget. Near reminders are at the bottom, like in the app. */
class Widget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = refresh(context)
    override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) = refresh(context)

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        if (intent.action == TICK) refresh(context)
    }

    companion object {
        private const val TICK = "com.aldrenstudios.kaj.TICK"
        /** Height of the input row and minimum height of a reminder */
        private const val STRIP = 52
        private const val ROW = 50

        fun refresh(context: Context) {
            val manager = AppWidgetManager.getInstance(context) ?: return
            val ids = manager.getAppWidgetIds(ComponentName(context, Widget::class.java))
            if (ids.isEmpty()) return
            val now = System.currentTimeMillis()
            val zone = ZoneId.systemDefault()
            val plan = synchronized(Store) { Store.of(context)?.plan } ?: Plan.EMPTY
            val near = plan.nearAt(now, zone)
            for (id in ids) manager.updateAppWidget(id, fit(context, manager.getAppWidgetOptions(id)) { Scene(context, plan, near, now, zone).draw(it) })

            // Updates when something becomes due and at midnight. Can wait until the screen is on, to save battery.
            val midnight = LocalDate.now(zone).plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli()
            val next = near.map { it.due }.filter { it > now }.minOrNull()?.coerceAtMost(midnight) ?: midnight
            val tick = PendingIntent.getBroadcast(
                context, 0, Intent(context, Widget::class.java).setAction(TICK), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
            )
            context.getSystemService(AlarmManager::class.java).set(AlarmManager.RTC, next + 1000, tick)
        }

        /** One layout for each size, by height in dp */
        private fun fit(context: Context, options: Bundle, draw: (Int) -> RemoteViews): RemoteViews {
            if (Build.VERSION.SDK_INT >= 31) {
                val sizes = @Suppress("DEPRECATION") options.getParcelableArrayList<SizeF>(AppWidgetManager.OPTION_APPWIDGET_SIZES)
                if (!sizes.isNullOrEmpty()) return RemoteViews(sizes.distinct().take(16).associateWith { draw(it.height.toInt()) })
            }
            val upright = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 180)
            val sideways = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 110)
            return RemoteViews(draw(sideways), draw(upright))
        }
    }

    private enum class Band(val row: Int, val ridge: Int) {
        NOW(R.layout.widget_now, R.drawable.ridge_now),
        TODAY(R.layout.widget_today, R.drawable.ridge_today),
        WEEK(R.layout.widget_week, R.drawable.ridge_week),
    }

    private class Scene(val context: Context, val plan: Plan, val near: List<Near>, val now: Long, zone: ZoneId) {
        private val today: LocalDate = Instant.ofEpochMilli(now).atZone(zone).toLocalDate()
        private fun layout(id: Int) = RemoteViews(context.packageName, id)

        fun draw(height: Int): RemoteViews {
            val views = layout(R.layout.widget)
            views.removeAllViews(R.id.land)
            views.setOnClickPendingIntent(R.id.land, MainActivity.open(context))
            val strip = height >= STRIP + ROW || near.isEmpty()
            val room = ((height - if (strip) STRIP else 0) / ROW).coerceIn(if (strip) 0 else 1, 8)
            val shown = near.take(if (room > 2) room - 1 else room)

            // From far to near. Each part also draws the outline of the next one.
            val rows = shown.asReversed()
            val bands = rows.map(::bandOf) + if (strip) listOf(Band.NOW) else emptyList()
            // The rest is sky
            val sky = (room - shown.size).coerceAtLeast(0)
            repeat(sky) { i ->
                val piece = layout(R.layout.widget_sky)
                if (i > 0) piece.setViewVisibility(R.id.date, View.GONE)
                outline(piece, null, if (i == sky - 1) bands.firstOrNull() else null)
                views.addView(R.id.land, piece)
            }
            rows.forEachIndexed { i, n ->
                val piece = row(n, bands[i])
                outline(piece, bands[i], bands.getOrNull(i + 1))
                views.addView(R.id.land, piece)
            }
            if (strip) {
                val add = layout(R.layout.widget_add)
                add.setOnClickPendingIntent(R.id.row, MainActivity.add(context))
                views.addView(R.id.land, add)
            }
            return views
        }

        private fun bandOf(n: Near) = if (n.due <= now) Band.NOW else if (n.needBy == null || n.needBy <= today) Band.TODAY else Band.WEEK

        private fun outline(piece: RemoteViews, band: Band?, below: Band?) {
            if (below == null || below == band) return piece.setViewVisibility(R.id.ridge, View.GONE)
            piece.setViewVisibility(R.id.ridge, View.VISIBLE)
            piece.setImageViewResource(R.id.ridge, below.ridge)
        }

        private fun row(n: Near, band: Band): RemoteViews = layout(band.row).apply {
            setTextViewText(R.id.title, n.title)
            setTextViewText(R.id.time, label(n))
            setContentDescription(R.id.tick, context.getString(R.string.done_with, n.title))
            setOnClickPendingIntent(R.id.row, MainActivity.show(context, n.rid))
            setOnClickPendingIntent(R.id.tick, ActReceiver.intent(context, "done", n.entry(today)))
        }

        /** Same texts as dueLabel in src/core/describe.ts */
        private fun label(n: Near): String {
            if (n.count.isNotEmpty()) return n.count
            val day = n.needBy ?: return ""
            val away = day.toEpochDay() - today.toEpochDay()
            if (away == 0L && n.clock.isEmpty()) return context.getString(if (n.by) R.string.last_day else R.string.any_time)
            val name = when {
                away == 0L -> ""
                away == 1L -> context.getString(R.string.tomorrow).lowercase()
                away == -1L -> context.getString(R.string.yesterday)
                away in 2..6 -> day.format(DateTimeFormatter.ofPattern("EEE", Locale.ENGLISH))
                else -> day.format(DateTimeFormatter.ofPattern("d MMM", Locale.ENGLISH))
            }
            return if (n.by) context.getString(R.string.by, name) else "$name ${clock(n.clock)}".trim()
        }

        private fun clock(text: String): String {
            if (text.isEmpty() || !plan.h12) return text
            val t = LocalTime.parse(text)
            val minutes = if (t.minute == 0) "" else ":" + text.takeLast(2)
            return "${(t.hour + 11) % 12 + 1}$minutes ${if (t.hour < 12) "am" else "pm"}"
        }
    }
}
