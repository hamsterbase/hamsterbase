package com.hamsterbase.hamsterbase_mobile

import com.getcapacitor.JSObject
import com.getcapacitor.PluginCall
import java.io.EOFException
import java.io.IOException
import java.net.HttpURLConnection
import java.net.SocketException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import java.net.URL
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.ScheduledThreadPoolExecutor
import java.util.concurrent.TimeUnit

/** 网络与文件桥各自使用线程池，慢请求期间仍可完成本地保存。 */
internal class NativeHttp(private val files: PrivateFiles) {
    private val workers = Executors.newFixedThreadPool(6)
    private val deadlines = ScheduledThreadPoolExecutor(1).apply { removeOnCancelPolicy = true }
    private class Request {
        @Volatile var cancelled = false
        @Volatile var timedOut = false
        @Volatile var connection: HttpURLConnection? = null

        fun cancel() {
            cancelled = true
            connection?.disconnect()
        }
    }
    private val active = ConcurrentHashMap<String, Request>()

    fun request(call: PluginCall) {
        val id = UUID.fromString(call.getString("id")).toString()
        val request = Request()
        active[id] = request
        workers.execute {
            var deadline: ScheduledFuture<*>? = null
            try {
                // 整个传输共用截止时间，也覆盖上传写阻塞和持续缓慢的响应。
                deadline = deadlines.schedule({
                    request.timedOut = true
                    request.cancel()
                }, 120, TimeUnit.SECONDS)
                val url = URL(call.getString("url"))
                require(url.protocol in setOf("http", "https") && url.userInfo == null)
                val connection = url.openConnection() as HttpURLConnection
                request.connection = connection
                if (request.cancelled) throw IOException("Aborted")
                connection.run {
                    instanceFollowRedirects = false
                    connectTimeout = call.getInt("connectTimeout")?.takeIf { it > 0 } ?: 30_000
                    readTimeout = 60_000
                    requestMethod = call.getString("method")!!
                    // 私有对象不进入系统共享缓存；reload 也通知上游代理重新验证。
                    useCaches = false
                    setRequestProperty("Accept-Encoding", "identity")
                    if (call.getBoolean("reload") == true) setRequestProperty("Cache-Control", "no-cache")
                    val headers = call.getObject("headers")!!
                    headers.keys().forEach { name -> setRequestProperty(name, headers.getString(name)) }
                    if (call.getBoolean("hasBody") == true) {
                        val input = files.resolve(".tmp-" + id + "-in")
                        doOutput = true
                        setFixedLengthStreamingMode(input.length())
                        files.input(input)!!.use { stream -> outputStream.use { stream.copyTo(it) } }
                    }
                    val status = responseCode
                    val responseHeaders = JSObject()
                    headerFields.forEach { (name, values) ->
                        if (name != null) responseHeaders.put(name.lowercase(java.util.Locale.ROOT), values.joinToString(", "))
                    }
                    val stream = if (status >= 400) errorStream else inputStream
                    stream.use { body ->
                        files.output(files.resolve(".tmp-" + id + "-out")).use { output -> body?.copyTo(output) }
                    }
                    if (request.cancelled) throw IOException("Aborted")
                    call.resolve(JSObject().put("status", status).put("headers", responseHeaders))
                }
            } catch (error: Exception) {
                val code = when {
                    request.timedOut || error is SocketTimeoutException -> "TIMEOUT"
                    error is UnknownHostException || error is SocketException || error is EOFException -> "NETWORK"
                    else -> "HTTP"
                }
                // 异常文本可能包含签名查询参数。
                call.reject("S3 transport failed", code)
            } finally {
                deadline?.cancel(false)
                request.connection?.disconnect()
                active.remove(id)
            }
        }
    }

    fun abort(id: String) {
        active[id]?.cancel()
    }
    fun close() {
        active.keys.forEach(::abort)
        workers.shutdownNow()
        deadlines.shutdownNow()
    }
}
