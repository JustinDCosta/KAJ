package com.aldrenstudios.kaj

import android.content.Context
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_WEAK
import androidx.biometric.BiometricManager.Authenticators.DEVICE_CREDENTIAL
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity

/** Fingerprint, face or PIN */
object Lock {
    private const val WAYS = BIOMETRIC_WEAK or DEVICE_CREDENTIAL

    fun possible(context: Context) = BiometricManager.from(context).canAuthenticate(WAYS) == BiometricManager.BIOMETRIC_SUCCESS

    fun ask(activity: FragmentActivity, done: (Boolean) -> Unit) = activity.runOnUiThread {
        // The phone has no screen lock any more, so there's nothing to check
        if (!possible(activity)) return@runOnUiThread done(true)
        val answer = object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) = done(true)
            override fun onAuthenticationError(code: Int, text: CharSequence) = done(false)
        }
        BiometricPrompt(activity, ContextCompat.getMainExecutor(activity), answer).authenticate(
            BiometricPrompt.PromptInfo.Builder()
                .setTitle(activity.getString(R.string.unlock))
                .setAllowedAuthenticators(WAYS)
                .setConfirmationRequired(false)
                .build(),
        )
    }
}
