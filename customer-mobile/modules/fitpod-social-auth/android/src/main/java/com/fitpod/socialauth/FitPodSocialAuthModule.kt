package com.fitpod.socialauth
import android.util.Log
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import expo.modules.kotlin.functions.Coroutine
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
  private val exchangeFailure = mapOf("status" to 0, "body" to "")

  override fun definition() = ModuleDefinition {
    Name("FitPodSocialAuth")
    Function("providerAuthAllowed") { BuildConfig.TRACK_B_PROVIDER_AUTH }
    Function("googleQualificationAllowed") { BuildConfig.TRACK_B_GOOGLE_QUALIFICATION }

    if (BuildConfig.TRACK_B_GOOGLE_QUALIFICATION) {
      AsyncFunction("postGoogleQualification") Coroutine { path: String, json: String ->
        withContext(Dispatchers.IO) { postQualification(path, json) }
      }
    }

    AsyncFunction("signInGoogle") Coroutine { nonce: String, serverClientId: String ->
      withContext(Dispatchers.Main) { google(nonce, serverClientId) }
    }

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
    val paths = setOf("/qualification/config", "/qualification/session", "/api/auth/google/nonce", "/api/auth/google")
    if (!BuildConfig.TRACK_B_GOOGLE_QUALIFICATION || path !in paths) return exchangeFailure
    val connection = URL("http://127.0.0.1:8765$path").openConnection(Proxy.NO_PROXY) as HttpURLConnection
    return postJson(connection, json, "X-FitPod-Qualification" to "fitpod-track-b42")
  }

  private fun postJson(
    connection: HttpURLConnection, json: String, header: Pair<String, String>?
  ): Map<String, Any> {
    return try {
      val body = json.toByteArray(Charsets.UTF_8)
      if (body.size > 40 * 1024) return exchangeFailure
      connection.instanceFollowRedirects = false
      connection.connectTimeout = 4000
      connection.readTimeout = 10000
      connection.requestMethod = "POST"
      connection.useCaches = false
      connection.doOutput = true
      connection.setFixedLengthStreamingMode(body.size)
      connection.setRequestProperty("Content-Type", "application/json")
      header?.let { connection.setRequestProperty(it.first, it.second) }
      connection.outputStream.use { it.write(body) }
      val status = connection.responseCode
      if (status in 300..399) return exchangeFailure
      val input = if (status < 400) connection.inputStream else connection.errorStream
      val received = ByteArrayOutputStream()
      input?.use {
        val buffer = ByteArray(4096)
        while (true) {
          val count = it.read(buffer)
          if (count < 0) break
          if (received.size() + count > 40 * 1024) return exchangeFailure
          received.write(buffer, 0, count)
        }
      }
      mapOf("status" to status, "body" to received.toString("UTF-8"))
    } catch (_: Exception) {
      exchangeFailure
    } finally {
      connection.disconnect()
    }
  }

  private fun status(type: String) = mapOf("type" to type)
}
