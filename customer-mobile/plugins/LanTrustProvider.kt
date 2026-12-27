@file:Suppress("DEPRECATION_ERROR")

package com.fitpod.debug

import android.content.ContentProvider
import android.content.ContentValues
import android.database.Cursor
import android.net.Uri
import com.facebook.react.modules.network.OkHttpClientProvider
import java.io.IOException
import java.security.GeneralSecurityException
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate
import okhttp3.HttpUrl

// Debug source set only. Install before Expo or React Native creates an OkHttp client.
class LanTrustProvider : ContentProvider() {
    override fun onCreate(): Boolean {
        val app = requireNotNull(context)
        val resource = app.resources.getIdentifier("fitpod_lan_ca", "raw", app.packageName)
        val simple = app.resources.getIdentifier("fitpod_simple_lan_security", "xml", app.packageName) != 0
        val roots = if (simple) emptyList() else app.resources.openRawResource(resource).use { input ->
            CertificateFactory.getInstance("X.509").generateCertificates(input).map { it as X509Certificate }
        }
        check(if (simple) resource == 0 else roots.isNotEmpty())
        OkHttpClientProvider.setOkHttpClientFactory {
            OkHttpClientProvider.createClientBuilder()
                .addInterceptor { chain ->
                    val request = chain.request()
                    if (simple) checkDestination(request.url())
                    chain.proceed(request)
                }
                .addNetworkInterceptor { chain ->
                    val request = chain.request()
                    val url = request.url()
                    val lan = privateAddress(url.host())
                    val peer = chain.connection()?.handshake()?.peerCertificates()?.firstOrNull() as? X509Certificate
                    val approved = peer != null && roots.any { issuedBy(peer, it) }
                    if (simple) {
                        checkDestination(url)
                    } else if (lan) {
                        if (!url.isHttps || (url.port() != 5105 && url.port() != 8098) || peer == null ||
                            !approved || peer.subjectAlternativeNames?.singleOrNull() != listOf(7, url.host())) {
                            throw IOException("Unapproved FitPod LAN endpoint")
                        }
                    } else if (approved) {
                        throw IOException("FitPod LAN certificates require a private IPv4 address")
                    }
                    val response = chain.proceed(request)
                    if ((simple || lan || url.port() == 5105) && response.code() in 300..399) {
                        response.close()
                        throw IOException("FitPod development endpoints cannot redirect")
                    }
                    response
                }.build()
        }
        return true
    }

    private fun checkDestination(url: HttpUrl) {
        if (url.isHttps) return
        if (!privateAddress(url.host()) || (url.port() != 5105 && url.port() != 8098) ||
            url.username().isNotEmpty() || url.password().isNotEmpty() ||
            (url.port() == 5105 && !url.encodedPath().startsWith("/api/"))) {
            throw IOException("HTTP requires a private FitPod LAN endpoint")
        }
    }

    private fun privateAddress(host: String): Boolean {
        val parts = host.split('.')
        if (parts.size != 4) return false
        val octets = parts.map { it.toIntOrNull() ?: return false }
        if (octets.any { it !in 0..255 }) return false
        return octets[0] == 10 || (octets[0] == 172 && octets[1] in 16..31) ||
            (octets[0] == 192 && octets[1] == 168)
    }

    private fun issuedBy(peer: X509Certificate, root: X509Certificate): Boolean {
        if (peer.issuerX500Principal != root.subjectX500Principal || peer.basicConstraints != -1) return false
        return try {
            root.checkValidity()
            peer.checkValidity()
            peer.verify(root.publicKey)
            true
        } catch (_: GeneralSecurityException) {
            false
        }
    }

    override fun query(uri: Uri, projection: Array<out String>?, selection: String?,
        selectionArgs: Array<out String>?, sortOrder: String?): Cursor? = null
    override fun getType(uri: Uri): String? = null
    override fun insert(uri: Uri, values: ContentValues?): Uri? = null
    override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int = 0
    override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?): Int = 0
}
