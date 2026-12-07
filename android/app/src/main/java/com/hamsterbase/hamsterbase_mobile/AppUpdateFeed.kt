package com.hamsterbase.hamsterbase_mobile

import com.getcapacitor.JSObject
import okhttp3.CacheControl
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.util.concurrent.TimeUnit

private const val MAX_MANIFEST_BYTES = 64 * 1024

internal object AppUpdateFeed {
    // 独立客户端不使用全局 Cookie，且仅跟随安全的 HTTPS 重定向。
    private val client = OkHttpClient.Builder()
        .cookieJar(CookieJar.NO_COOKIES)
        .followRedirects(false)
        .followSslRedirects(false)
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(15, TimeUnit.SECONDS)
        .callTimeout(20, TimeUnit.SECONDS)
        .build()

    private val versionPattern = Regex("""^\d{4}\.\d{2}\.\d{4}$""")

    fun parseConfiguredUrl(raw: String): HttpUrl? {
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) return null
        val url = trimmed.toHttpUrlOrNull() ?: return null
        if (url.scheme != "https" || url.username.isNotEmpty() || url.password.isNotEmpty() || url.encodedQuery != null || url.fragment != null) {
            return null
        }
        return url
    }

    fun fetch(feedUrl: HttpUrl): JSObject {
        var current = feedUrl
        repeat(4) {
            val request = Request.Builder()
                .url(current)
                .cacheControl(CacheControl.FORCE_NETWORK)
                .header("Accept", "application/json")
                .build()
            client.newCall(request).execute().use { response ->
                if (response.isRedirect) {
                    val next = response.header("Location")?.let(current::resolve)
                        ?: throw IOException("Missing redirect location")
                    if (next.scheme != "https" || next.host != feedUrl.host || next.port != feedUrl.port || next.username.isNotEmpty() || next.password.isNotEmpty()) {
                        throw IOException("Disallowed update redirect")
                    }
                    current = next
                } else {
                    if (!response.isSuccessful) {
                        throw IOException("HTTP ${response.code}")
                    }
                    val body = response.body ?: throw IOException("Empty update manifest")
                    val out = ByteArrayOutputStream()
                    val buffer = ByteArray(8192)
                    val stream = body.byteStream()
                    while (true) {
                        val read = stream.read(buffer)
                        if (read < 0) break
                        if (out.size() + read > MAX_MANIFEST_BYTES) {
                            throw IOException("Update manifest exceeds size limit")
                        }
                        out.write(buffer, 0, read)
                    }
                    val json = JSONObject(out.toString(Charsets.UTF_8.name()))
                    val version = json.optString("version", "").trim()
                    val rawApkUrl = json.optString("url", "").trim()
                    val apkUrl = rawApkUrl.toHttpUrlOrNull()
                    if (
                        !versionPattern.matches(version) ||
                        apkUrl == null ||
                        apkUrl.scheme != "https" ||
                        apkUrl.host != feedUrl.host ||
                        apkUrl.port != feedUrl.port ||
                        apkUrl.username.isNotEmpty() ||
                        apkUrl.password.isNotEmpty() ||
                        apkUrl.encodedQuery != null ||
                        apkUrl.fragment != null ||
                        !apkUrl.encodedPath.endsWith(".apk")
                    ) {
                        throw IOException("Invalid update manifest")
                    }
                    return JSObject().put("version", version).put("url", apkUrl.toString())
                }
            }
        }
        throw IOException("Too many redirects")
    }
}
