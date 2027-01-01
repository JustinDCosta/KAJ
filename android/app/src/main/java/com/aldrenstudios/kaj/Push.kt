package com.aldrenstudios.kaj

import android.app.Activity
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.Message
import android.os.Messenger
import java.util.UUID

/**
 * Push messages through Play services without the Firebase library, the same way browsers do it.
 * The messages are empty and only trigger a sync.
 */
object Push {
    private const val SERVICE = "com.google.android.gms"
    private const val PATIENCE = 20_000L

    /** Gets an address that only our server can use, `key` is its public key */
    fun register(context: Context, key: String, done: (String?) -> Unit) {
        val name = synchronized(Store) {
            val store = Store.of(context) ?: return done(null)
            if (store.subtype.isEmpty()) store.subtype = "wp:${UUID.randomUUID()}"
            store.subtype
        }
        val question = Bundle().apply {
            putString("scope", "GCM")
            for (field in listOf("sender", "subscription", "X-subscription")) putString(field, key)
            for (field in listOf("subtype", "X-subtype")) putString(field, name)
        }
        Handler(Looper.getMainLooper()).post { Question(context.applicationContext, question, done).ask() }
    }

    /** Sends a request to Play services, like their own library does */
    private class Question(val app: Context, val question: Bundle, var done: ((String?) -> Unit)?) : ServiceConnection {
        private val main = Handler(Looper.getMainLooper()) { answer ->
            finish(answer.data.getBundle("data")?.getString("registration_id"))
            true
        }

        fun ask() {
            val line = Intent("com.google.android.c2dm.intent.REGISTER").setPackage(SERVICE)
            val open = runCatching { app.bindService(line, this, Context.BIND_AUTO_CREATE) }.getOrDefault(false)
            if (open) main.postDelayed({ finish(null) }, PATIENCE) else finish(null)
        }

        override fun onServiceConnected(name: ComponentName, binder: IBinder) {
            val message = Message.obtain().apply {
                what = 1
                arg1 = 1
                replyTo = Messenger(main)
                data = Bundle().apply {
                    putBoolean("oneWay", false)
                    putString("pkg", app.packageName)
                    putBundle("data", question)
                }
            }
            runCatching { Messenger(binder).send(message) }.onFailure { finish(null) }
        }

        override fun onServiceDisconnected(name: ComponentName) = finish(null)
        override fun onNullBinding(name: ComponentName) = finish(null)

        private fun finish(token: String?) {
            val tell = done ?: return
            done = null
            runCatching { app.unbindService(this) }
            tell(token?.let { "https://fcm.googleapis.com/fcm/send/$it" })
        }
    }
}

/** Only Google Play services can send this, see the permission in the manifest */
class PushReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (isOrderedBroadcast) resultCode = Activity.RESULT_OK
        // The app syncs on its own when it's open
        if (!KajPlugin.tell("wake", onlyInFront = true)) SyncJob.now(context)
    }
}
