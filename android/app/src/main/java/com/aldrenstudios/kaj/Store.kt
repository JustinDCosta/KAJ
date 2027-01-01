package com.aldrenstudios.kaj

import android.content.Context
import android.os.UserManager
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** A reminder that keeps ringing */
class Repeat(val entry: Entry, val next: Long, val left: Int)

/**
 * Data of the native side: session, plan and actions from notifications.
 * Use it inside `synchronized(Store)`.
 */
class Store private constructor(private val app: Context) {
    private val prefs = app.getSharedPreferences("kaj", Context.MODE_PRIVATE)

    // Account

    val signedIn get() = prefs.contains("token")
    var token: String
        get() = prefs.getString("token", null)?.let(Safe::open).orEmpty()
        set(v) = prefs.edit().apply { if (v.isEmpty()) remove("token") else putString("token", Safe.close(v)) }.apply()
    var email: String
        get() = prefs.getString("email", "")!!
        set(v) = prefs.edit().putString("email", v).apply()
    var api: String
        get() = prefs.getString("api", "")!!
        set(v) = prefs.edit().putString("api", v).apply()

    // Settings

    /** First start on this phone */
    var fresh: Boolean
        get() = !prefs.contains("here")
        set(v) = prefs.edit().apply { if (v) remove("here") else putBoolean("here", true) }.apply()
    var lock: Boolean
        get() = prefs.getBoolean("lock", false)
        set(v) = prefs.edit().putBoolean("lock", v).apply()
    var asked: Boolean
        get() = prefs.getBoolean("asked", false)
        set(v) = prefs.edit().putBoolean("asked", v).apply()
    /** Id of this installation for Google's push service */
    var subtype: String
        get() = prefs.getString("subtype", "")!!
        set(v) = prefs.edit().putString("subtype", v).apply()

    // Alarms

    private var known: Plan? = null
    var plan: Plan
        get() = known ?: (read("plan.json")?.let { Plan(JSONObject(it)) } ?: Plan.EMPTY).also { known = it }
        set(v) {
            known = v
            write("plan.json", v.json.toString())
            Early.save(app, v)
        }
    /** Everything up to this time has been shown */
    var handled: Long
        get() = prefs.getLong("handled", 0)
        set(v) = prefs.edit().putLong("handled", v).apply()
    var fired: Long
        get() = prefs.getLong("fired", 0)
        set(v) = prefs.edit().putLong("fired", v).apply()
    /** Time of a test notification, or 0 */
    var testAt: Long
        get() = prefs.getLong("test", 0)
        set(v) = prefs.edit().putLong("test", v).apply()
    /** Plan whose end was already announced */
    var warned: Long
        get() = prefs.getLong("warned", 0)
        set(v) = prefs.edit().putLong("warned", v).apply()

    var repeats: List<Repeat>
        get() = JSONArray(prefs.getString("repeats", "[]")).objects().map { Repeat(Entry(it.getJSONObject("entry")), it.getLong("next"), it.getInt("left")) }
        set(v) = prefs.edit().putString(
            "repeats",
            JSONArray(v.map { JSONObject().put("entry", it.entry.json).put("next", it.next).put("left", it.left) }).toString(),
        ).apply()

    // Exchange with the web app and the server

    /** Actions from notifications and the widget. Kept until the web app and the server have them. */
    var acts: List<JSONObject>
        get() = read("acts.json")?.let { JSONArray(it).objects() } ?: emptyList()
        private set(v) = write("acts.json", JSONArray(v).toString())
    val unsent get() = if (signedIn) acts.filter { !it.optBoolean("sent") } else emptyList()
    val unseen get() = acts.filter { !it.optBoolean("seen") }

    fun add(act: JSONObject) {
        acts = (acts + act).takeLast(1000)
    }

    /** Marks actions as `sent` or `seen` */
    fun mark(how: String, which: List<JSONObject>) {
        val same = { a: JSONObject -> "${a.getLong("at")} ${a.getString("rid")} ${a.getString("key")}" }
        val names = which.map(same).toSet()
        acts = acts.onEach { if (same(it) in names) it.put(how, true) }
            .filterNot { it.optBoolean("seen") && (it.optBoolean("sent") || !signedIn) }
    }

    /** Data from the server that the web app hasn't read yet */
    var parcels: List<JSONObject>
        get() = read("parcels.json")?.let { JSONArray(it).objects() } ?: emptyList()
        set(v) = write("parcels.json", JSONArray(v).toString())
    var cursor: Long
        get() = prefs.getLong("cursor", 0)
        set(v) = prefs.edit().putLong("cursor", v).apply()

    /** Logged out. Settings of the phone stay. */
    fun clear() {
        token = ""
        email = ""
        cursor = 0
        acts = emptyList()
        parcels = emptyList()
        repeats = emptyList()
        plan = Plan.EMPTY
    }

    private fun read(name: String): String? = runCatching { AtomicFile(File(app.filesDir, name)).readFully().decodeToString() }.getOrNull()

    private fun write(name: String, text: String) {
        val file = AtomicFile(File(app.filesDir, name))
        val out = file.startWrite()
        try {
            out.write(text.encodeToByteArray())
            file.finishWrite(out)
        } catch (e: Exception) {
            file.failWrite(out)
            throw e
        }
    }

    companion object {
        private var one: Store? = null

        /** Null after a reboot until the phone is unlocked */
        @Synchronized
        fun of(context: Context): Store? {
            val app = context.applicationContext
            if (!app.getSystemService(UserManager::class.java).isUserUnlocked) return null
            return one ?: Store(app).also { one = it }
        }
    }
}

/** Can be read before the first unlock, so reminders still ring after a reboot at night. Has no texts, only times. */
object Early {
    private fun prefs(app: Context) = app.createDeviceProtectedStorageContext().getSharedPreferences("early", Context.MODE_PRIVATE)

    fun save(app: Context, plan: Plan) =
        prefs(app).edit().putString("times", plan.entries.filter { it.level != "silent" }.take(80).joinToString(",") { it.at.toString() }).apply()

    fun times(app: Context): List<Long> = prefs(app).getString("times", "")!!.split(',').mapNotNull { it.toLongOrNull() }

    fun handled(app: Context): Long = prefs(app).getLong("handled", 0)
    fun handled(app: Context, at: Long) = prefs(app).edit().putLong("handled", at).apply()
}

/** Encrypts the session token with a key from the Android Keystore */
private object Safe {
    private const val NAME = "kaj"
    private const val WAY = "AES/GCM/NoPadding"

    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(NAME, null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
            init(
                KeyGenParameterSpec.Builder(NAME, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setKeySize(256)
                    .build(),
            )
            generateKey()
        }
    }

    fun close(text: String): String {
        val cipher = Cipher.getInstance(WAY).apply { init(Cipher.ENCRYPT_MODE, key()) }
        return Base64.encodeToString(cipher.iv + cipher.doFinal(text.encodeToByteArray()), Base64.NO_WRAP)
    }

    /** Null if the key doesn't exist, for example if the file was copied to another phone */
    fun open(sealed: String): String? = runCatching {
        val bytes = Base64.decode(sealed, Base64.NO_WRAP)
        val cipher = Cipher.getInstance(WAY).apply { init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, bytes, 0, 12)) }
        cipher.doFinal(bytes, 12, bytes.size - 12).decodeToString()
    }.getOrNull()
}
