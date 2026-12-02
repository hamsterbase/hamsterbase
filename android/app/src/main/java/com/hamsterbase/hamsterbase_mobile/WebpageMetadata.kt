package com.hamsterbase.hamsterbase_mobile

import android.os.SystemClock
import android.text.Html
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.ByteArrayOutputStream
import java.nio.charset.Charset
import java.util.concurrent.TimeUnit

internal object WebpageMetadata {
    // 独立客户端不使用 Capacitor 安装的全局 CookieHandler。
    private val client = OkHttpClient.Builder().cookieJar(CookieJar.NO_COOKIES)
        .followRedirects(false).followSslRedirects(false).build()
    private val title = Regex("""<title\b[^>]*>(.*?)</title\s*>""", setOf(RegexOption.IGNORE_CASE, RegexOption.DOT_MATCHES_ALL))
    private val charset = Regex("""charset\s*=\s*["']?([^\s"'/>;]+)""", RegexOption.IGNORE_CASE)

    fun fetch(value: String): String {
        var url: HttpUrl = value.toHttpUrlOrNull() ?: return ""
        val deadline = SystemClock.elapsedRealtime() + 3500
        repeat(6) {
            val call = client.newCall(Request.Builder().url(url).build())
            val left = deadline - SystemClock.elapsedRealtime()
            if (left <= 0) return ""
            call.timeout().timeout(left, TimeUnit.MILLISECONDS)
            call.execute().use { response ->
                if (response.isRedirect) {
                    url = response.header("Location")?.let(url::resolve) ?: return ""
                } else {
                    val body = response.body ?: return ""
                    val type = body.contentType() ?: return ""
                    if (!response.isSuccessful || "${type.type}/${type.subtype}" !in setOf("text/html", "application/xhtml+xml")) return ""
                    val out = ByteArrayOutputStream()
                    val buffer = ByteArray(8192)
                    val stream = body.byteStream()
                    while (out.size() < 128 * 1024) {
                        val count = stream.read(buffer, 0, minOf(buffer.size, 128 * 1024 - out.size()))
                        if (count < 0) break
                        out.write(buffer, 0, count)
                    }
                    val bytes = out.toByteArray()
                    val declared = charset.find(String(bytes, 0, minOf(4096, bytes.size), Charsets.ISO_8859_1))?.groupValues?.get(1)
                    val encoding = type.charset() ?: declared?.let { runCatching { Charset.forName(it) }.getOrNull() } ?: Charsets.UTF_8
                    val text = title.find(String(bytes, encoding))?.groupValues?.get(1) ?: return ""
                    return Html.fromHtml(text, Html.FROM_HTML_MODE_LEGACY).toString().trim()
                }
            }
        }
        return ""
    }
}
