package com.fitpod.socialauth

import androidx.activity.result.ActivityResultRegistryOwner
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import android.util.Log
import com.facebook.CallbackManager
import com.facebook.FacebookCallback
import com.facebook.FacebookException
import com.facebook.FacebookSdk
import com.facebook.login.LoginManager
import com.facebook.login.LoginResult
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.Proxy
import java.net.URL
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

class FitPodSocialAuthModule : Module() {
  private val noncePattern = Regex("[A-Za-z0-9_-]{43}")
  private val googleClientIdPattern = Regex("[A-Za-z0-9_-]+\\.apps\\.googleusercontent\\.com")
  private val clientTokenPattern = Regex("[A-Za-z0-9_-]{1,256}")
  private var pendingFacebook: Promise? = null
  private var facebookCallbacks: CallbackManager? = null

  override fun definition() = ModuleDefinition {
    Name("FitPodSocialAuth")
    Function("providerAuthAllowed") { BuildConfig.TRACK_B_PROVIDER_AUTH }
    Function("googleQualificationAllowed") { BuildConfig.TRACK_B_GOOGLE_QUALIFICATION }

    AsyncFunction("postGoogleQualification") Coroutine { path: String, json: String ->
      withContext(Dispatchers.IO) { postQualification(path, json) }
    }

    AsyncFunction("signInGoogle") Coroutine { nonce: String, serverClientId: String ->
      withContext(Dispatchers.Main) { google(nonce, serverClientId) }
    }

    AsyncFunction("signInFacebook") { appId: String, clientToken: String, promise: Promise ->
      facebook(appId, clientToken, promise)
    }.runOnQueue(Queues.MAIN)

    OnDestroy { finishFacebook("failed") }
  }

  private suspend fun google(nonce: String, serverClientId: String): Map<String, String> {
    if (!BuildConfig.TRACK_B_PROVIDER_AUTH && !BuildConfig.TRACK_B_GOOGLE_QUALIFICATION) return status("disabled")
    if (!noncePattern.matches(nonce) || !googleClientIdPattern.matches(serverClientId)) return status("notConfigured")
    val activity = appContext.currentActivity ?: return status("failed")
    return try {
      val option = GetSignInWithGoogleOption.Builder(serverClientId).setNonce(nonce).build()
      val request = GetCredentialRequest.Builder().addCredentialOption(option).build()
      val credential = CredentialManager.create(activity).getCredential(activity, request).credential
      if (credential !is CustomCredential ||
        credential.type != GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
      ) return status("unsupported")
      val token = GoogleIdTokenCredential.createFrom(credential.data).idToken
      mapOf("type" to "success", "idToken" to token)
    } catch (error: GetCredentialCancellationException) {
      if (BuildConfig.DEBUG) {
        Log.w(
          "FitPodSocialAuth",
          "Google credential cancellation (${error.javaClass.simpleName}; type=${error.type}; message=${safeGoogleDiagnosticMessage(error.message)})"
        )
      }
      status("cancelled")
    } catch (error: CancellationException) {
      throw error
    } catch (error: Exception) {
      if (BuildConfig.DEBUG) {
        val nativeCode = runCatching {
          error.javaClass.getMethod("getStatusCode").invoke(error)?.toString()
            ?: error.javaClass.getMethod("getType").invoke(error)?.toString()
        }.getOrNull()?.take(80) ?: "none"
        Log.w("FitPodSocialAuth", "Google credential sign-in failed (${error.javaClass.simpleName}; code=$nativeCode)")
      }
      status("failed")
    }
  }

  private fun safeGoogleDiagnosticMessage(message: CharSequence?): String {
    var safe = message?.toString().orEmpty()
    safe = Regex("[A-Za-z0-9_-]+\\.apps\\.googleusercontent\\.com").replace(safe, "[redacted-client-id]")
    safe = Regex("(?i)(id.?token|access.?token|token|nonce)(\\s*[:=]\\s*|\\s+)[^\\s,;]+")
      .replace(safe) { match -> "${match.groupValues[1]}${match.groupValues[2]}[redacted]" }
    safe = Regex("\\b[A-Za-z0-9_-]{40,}\\b").replace(safe, "[redacted]")
    return safe.take(300)
  }

  private fun postQualification(path: String, json: String): Map<String, Any> {
    val failure = mapOf("status" to 0, "body" to "")
    val paths = setOf("/qualification/config", "/qualification/session", "/api/auth/google/nonce", "/api/auth/google")
    if (!BuildConfig.TRACK_B_GOOGLE_QUALIFICATION || path !in paths) return failure
    val body = json.toByteArray(Charsets.UTF_8)
    if (body.size > 40 * 1024) return failure
    val connection = URL("http://127.0.0.1:8765$path").openConnection(Proxy.NO_PROXY) as HttpURLConnection
    return try {
      connection.instanceFollowRedirects = false
      connection.connectTimeout = 4000
      connection.readTimeout = 10000
      connection.requestMethod = "POST"
      connection.useCaches = false
      connection.doOutput = true
      connection.setFixedLengthStreamingMode(body.size)
      connection.setRequestProperty("Content-Type", "application/json")
      connection.setRequestProperty("X-FitPod-Qualification", "fitpod-track-b42")
      connection.outputStream.use { it.write(body) }
      val status = connection.responseCode
      if (status in 300..399) return failure
      val input = if (status < 400) connection.inputStream else connection.errorStream
      val received = ByteArrayOutputStream()
      input?.use {
        val buffer = ByteArray(4096)
        while (true) {
          val count = it.read(buffer)
          if (count < 0) break
          if (received.size() + count > 40 * 1024) return failure
          received.write(buffer, 0, count)
        }
      }
      mapOf("status" to status, "body" to received.toString("UTF-8"))
    } catch (_: Exception) {
      failure
    } finally {
      connection.disconnect()
    }
  }

  private fun facebook(appId: String, clientToken: String, promise: Promise) {
    if (!BuildConfig.TRACK_B_PROVIDER_AUTH) return promise.resolve(status("disabled"))
    if (appId == "0" || appId != BuildConfig.TRACK_B_FACEBOOK_APP_ID || !clientTokenPattern.matches(clientToken)) {
      return promise.resolve(status("notConfigured"))
    }
    val activity = appContext.currentActivity ?: return promise.resolve(status("failed"))
    val owner = activity as? ActivityResultRegistryOwner ?: return promise.resolve(status("failed"))
    if (pendingFacebook != null) return promise.resolve(status("failed"))
    pendingFacebook = promise
    try {
      if (!FacebookSdk.isInitialized()) {
        FacebookSdk.setApplicationId(appId)
        FacebookSdk.setClientToken(clientToken)
        FacebookSdk.sdkInitialize(activity.applicationContext)
      }
      if (FacebookSdk.getApplicationId() != appId) return finishFacebook("notConfigured")
      FacebookSdk.fullyInitialize()
      val manager = LoginManager.getInstance()
      manager.logOut()
      val callbacks = CallbackManager.Factory.create()
      facebookCallbacks = callbacks
      manager.registerCallback(callbacks, object : FacebookCallback<LoginResult> {
        override fun onSuccess(result: LoginResult) {
          val access = result.accessToken
          val type = when {
            access.applicationId != appId || access.isExpired || access.isDataAccessExpired -> "unsupported"
            "public_profile" !in access.permissions -> "permissionDenied"
            else -> "success"
          }
          finishFacebook(type, access.token.takeIf { type == "success" })
        }
        override fun onCancel() = finishFacebook("cancelled")
        override fun onError(error: FacebookException) = finishFacebook("failed")
      })
      manager.logInWithReadPermissions(owner, callbacks, listOf("public_profile", "email"))
    } catch (_: Exception) {
      finishFacebook("failed")
    }
  }

  private fun finishFacebook(type: String, token: String? = null) {
    val promise = pendingFacebook ?: return
    pendingFacebook = null
    val callbacks = facebookCallbacks
    facebookCallbacks = null
    if (callbacks != null) {
      try {
        val manager = LoginManager.getInstance()
        manager.unregisterCallback(callbacks)
        manager.logOut()
      } catch (_: Exception) {
        return promise.resolve(status("failed"))
      }
    }
    promise.resolve(if (token == null) status(type) else mapOf("type" to type, "accessToken" to token))
  }

  private fun status(type: String) = mapOf("type" to type)
}
