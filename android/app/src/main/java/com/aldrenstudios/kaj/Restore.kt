package com.aldrenstudios.kaj

import android.app.Activity
import android.content.Context
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CreateCredentialResponse
import androidx.credentials.CreateRestoreCredentialRequest
import androidx.credentials.CreateRestoreCredentialResponse
import androidx.credentials.CredentialManager
import androidx.credentials.CredentialManagerCallback
import androidx.credentials.GetCredentialRequest
import androidx.credentials.GetCredentialResponse
import androidx.credentials.GetRestoreCredentialOption
import androidx.credentials.RestoreCredential
import androidx.credentials.exceptions.ClearCredentialException
import androidx.credentials.exceptions.CreateCredentialException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.restorecredential.E2eeUnavailableException

/** Restore Credentials: keeps the user logged in on a new phone */
object Restore {
    private val now = { job: Runnable -> job.run() }

    fun create(activity: Activity, options: String, done: (Result<String>) -> Unit) = create(activity, options, true, done)

    private fun create(activity: Activity, options: String, cloud: Boolean, done: (Result<String>) -> Unit) {
        CredentialManager.create(activity).createCredentialAsync(
            activity, CreateRestoreCredentialRequest(options, cloud), null, now,
            object : CredentialManagerCallback<CreateCredentialResponse, CreateCredentialException> {
                override fun onResult(result: CreateCredentialResponse) =
                    done(runCatching { (result as CreateRestoreCredentialResponse).responseJson })

                override fun onError(e: CreateCredentialException) {
                    // Without a screen lock there's no cloud backup, but moving by cable still works
                    if (cloud && e is E2eeUnavailableException) create(activity, options, false, done) else done(Result.failure(e))
                }
            },
        )
    }

    fun get(activity: Activity, options: String, done: (Result<String>) -> Unit) {
        CredentialManager.create(activity).getCredentialAsync(
            activity, GetCredentialRequest(listOf(GetRestoreCredentialOption(options))), null, now,
            object : CredentialManagerCallback<GetCredentialResponse, GetCredentialException> {
                override fun onResult(result: GetCredentialResponse) =
                    done(runCatching { (result.credential as RestoreCredential).authenticationResponseJson })

                override fun onError(e: GetCredentialException) = done(Result.failure(e))
            },
        )
    }

    fun clear(context: Context, done: () -> Unit) {
        CredentialManager.create(context).clearCredentialStateAsync(
            ClearCredentialStateRequest(ClearCredentialStateRequest.TYPE_CLEAR_RESTORE_CREDENTIAL), null, now,
            object : CredentialManagerCallback<Void?, ClearCredentialException> {
                override fun onResult(result: Void?) = done()
                override fun onError(e: ClearCredentialException) = done()
            },
        )
    }
}
