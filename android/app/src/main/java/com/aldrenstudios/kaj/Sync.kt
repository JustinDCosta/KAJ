package com.aldrenstudios.kaj

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.os.Build
import android.text.format.DateFormat
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.time.ZoneId
import kotlin.concurrent.thread

/** Background sync: sends actions and fetches the new plan */
class SyncJob : JobService() {
    override fun onStartJob(params: JobParameters): Boolean {
        if (params.jobId == OFTEN) {
            // Some phones lose alarms. This sets them again.
            Ringer.run(this)
            now(this)
            return false
        }
        thread(name = "kaj-sync") { jobFinished(params, runCatching { sync(this) }.getOrDefault(true)) }
        return true
    }

    override fun onStopJob(params: JobParameters) = true

    companion object {
        private const val ONCE = 1
        private const val OFTEN = 2
        private const val TIMEOUT = 20_000

        private fun signedIn(context: Context) = synchronized(Store) { Store.of(context)?.signedIn == true }

        fun now(context: Context) {
            if (!signedIn(context)) return
            val job = JobInfo.Builder(ONCE, ComponentName(context, SyncJob::class.java))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setBackoffCriteria(30_000, JobInfo.BACKOFF_POLICY_EXPONENTIAL)
            if (Build.VERSION.SDK_INT >= 31) job.setExpedited(true)
            context.getSystemService(JobScheduler::class.java).schedule(job.build())
        }

        /** Runs a few times a day, in case an alarm or a push message got lost */
        fun keep(context: Context) {
            val jobs = context.getSystemService(JobScheduler::class.java)
            if (jobs.getPendingJob(OFTEN) == null) {
                jobs.schedule(
                    JobInfo.Builder(OFTEN, ComponentName(context, SyncJob::class.java)).setPeriodic(8 * HOUR).setPersisted(true).build(),
                )
            }
            if (synchronized(Store) { Store.of(context)?.unsent?.isNotEmpty() == true }) now(context)
        }

        /** Returns whether to try again later */
        private fun sync(context: Context): Boolean {
            val store = Store.of(context) ?: return true
            // If something else is done during the request, the answer is outdated
            repeat(4) {
                val token = synchronized(Store) { store.token }
                if (token.isEmpty()) return false
                val acts = synchronized(Store) { store.unsent.take(200) }
                val answer = ask(context, store, token, acts) ?: return false

                val fresh = synchronized(Store) {
                    // Logged out or in meanwhile
                    if (!store.signedIn || store.token != token) return false
                    store.mark("sent", acts)
                    val cursor = answer.getLong("cursor")
                    if (answer.getJSONArray("changes").length() > 0 && cursor > store.cursor) {
                        store.parcels += JSONObject().put("changes", answer.getJSONArray("changes")).put("cursor", cursor).put("now", answer.getLong("now"))
                        store.cursor = cursor
                    }
                    store.unsent.isEmpty()
                }
                if (fresh && !answer.optBoolean("more")) {
                    Ringer.follow(context, Plan(answer.getJSONObject("plan")))
                    KajPlugin.tell("wake")
                    return false
                }
            }
            return true
        }

        /** Null if this phone was logged out. Throws if it should be tried again. */
        private fun ask(context: Context, store: Store, token: String, acts: List<JSONObject>): JSONObject? {
            val body = JSONObject()
                .put("acts", JSONArray(acts.map { a -> JSONObject(a.toString()).apply { remove("seen") } }))
                .put("tz", ZoneId.systemDefault().id)
                .put("h12", !DateFormat.is24HourFormat(context))
                .put("cursor", synchronized(Store) { store.cursor })
            val http = URL("${store.api}/api/device").openConnection() as HttpURLConnection
            try {
                http.requestMethod = "POST"
                http.connectTimeout = TIMEOUT
                http.readTimeout = TIMEOUT
                http.instanceFollowRedirects = false
                http.doOutput = true
                http.setRequestProperty("Content-Type", "application/json")
                http.setRequestProperty("Authorization", "Bearer $token")
                http.outputStream.use { it.write(body.toString().encodeToByteArray()) }
                val code = http.responseCode
                if (code == 401) {
                    // Logged out from another device, so nothing may ring here any more
                    synchronized(Store) { if (store.token == token) store.clear() }
                    Notices.keepOnly(context, emptySet())
                    Ringer.run(context)
                    KajPlugin.tell("wake")
                    return null
                }
                if (code != 200) throw IOException("The server answered $code")
                return JSONObject(http.inputStream.use { it.readBytes().decodeToString() })
            } finally {
                http.disconnect()
            }
        }
    }
}
