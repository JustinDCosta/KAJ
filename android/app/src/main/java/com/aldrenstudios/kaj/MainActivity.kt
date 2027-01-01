package com.aldrenstudios.kaj

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import androidx.activity.enableEdgeToEdge
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    /** The web app has loaded */
    var painted = false

    override fun onCreate(state: Bundle?) {
        val begun = SystemClock.uptimeMillis()
        installSplashScreen().setKeepOnScreenCondition { !painted && SystemClock.uptimeMillis() - begun < PATIENCE }
        // The list of recent apps sends the first intent again, which was already handled
        if (state != null || intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) intent = Intent(this, MainActivity::class.java)
        registerPlugin(KajPlugin::class.java)
        enableEdgeToEdge()
        // Draw behind the navigation bar, also with three buttons
        if (Build.VERSION.SDK_INT >= 29) window.isNavigationBarContrastEnforced = false
        super.onCreate(state)
    }

    companion object {
        const val ADD = "com.aldrenstudios.kaj.ADD"
        const val SHOW = "com.aldrenstudios.kaj.SHOW"
        private const val PATIENCE = 8_000

        private fun pending(context: Context, intent: Intent) = PendingIntent.getActivity(
            context, 0, intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )

        fun open(context: Context): PendingIntent = pending(context, Intent(context, MainActivity::class.java))

        /** Opens the editor */
        fun adding(context: Context) = Intent(context, MainActivity::class.java).setAction(ADD).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        fun add(context: Context): PendingIntent = pending(context, adding(context))

        fun show(context: Context, rid: String): PendingIntent =
            pending(context, Intent(context, MainActivity::class.java).setAction(SHOW).setData(Uri.fromParts("kaj", rid, null)))
    }
}
