package com.hamsterbase.hamsterbase_mobile

import android.app.Activity
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.util.Base64
import android.view.WindowManager
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.ActivityResult
import androidx.core.graphics.Insets
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.Closeable
import java.io.DataInputStream
import java.io.FileInputStream
import java.io.FileOutputStream
import java.util.UUID
import java.util.concurrent.CancellationException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

private const val PART_BYTES = 192 * 1024

@CapacitorPlugin(name = "HamsterBaseHost")
class HamsterBaseHost : Plugin() {
    private val cleanupStarted = AtomicBoolean(false)
    private val handles = ConcurrentHashMap<String, Closeable>()
    private val workers = object : ThreadPoolExecutor(6, 6, 0, TimeUnit.MILLISECONDS, LinkedBlockingQueue()) {
        override fun terminated() {
            handles.values.forEach { runCatching { it.close() } }
            handles.clear()
        }
    }
    private val files by lazy { PrivateFiles(context.filesDir) }
    private val http by lazy { NativeHttp(files) }
    private val legacyData by lazy { LegacyDataExporter(context) }
    private val legacyWorker = Executors.newSingleThreadExecutor()
    private val legacyOperationBusy = AtomicBoolean(false)
    private val legacyExportCancelled = AtomicBoolean(false)
    private val host get() = activity as MainActivity

    override fun load() {
        host.onClipboardFocus = { notifyListeners("clipboardFocus", JSObject()) }
        host.onSystemBarInsetsChange = { insets ->
            notifyListeners("systemBarInsetsChange", systemBarInsetsJson(insets))
        }
        host.onVolumeKey = { direction ->
            notifyListeners("volumeKey", JSObject().put("direction", direction))
        }
        activity.onBackPressedDispatcher.addCallback(activity, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (hasListeners("back")) notifyListeners("back", JSObject())
                else activity.moveTaskToBack(true)
            }
        })
    }

    @PluginMethod fun info(call: PluginCall) {
        host.runOnUiThread {
            val debug = (context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0
            val result = JSObject()
                .put("debug", debug)
                .put("version", appVersion())
                .put("canCheckUpdates", configuredUpdateUrl(debug) != null)
                .put("privateFileToken", host.privateFileToken)
            host.systemBarInsets?.let { result.put("systemBarInsets", systemBarInsetsJson(it)) }
            call.resolve(result)
        }
    }

    private fun configuredUpdateUrl(
        debug: Boolean = (context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0,
    ) = if (debug) null else AppUpdateFeed.parseConfiguredUrl(context.getString(R.string.hamsterbase_update_url))

    @PluginMethod fun fetchUpdateManifest(call: PluginCall) = run(call) {
        val feedUrl = configuredUpdateUrl() ?: error("Update source is not configured")
        AppUpdateFeed.fetch(feedUrl)
    }

    @PluginMethod fun readBatteryLevel(call: PluginCall) {
        val manager = context.getSystemService(BatteryManager::class.java)
        val percent = manager?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
        val result = JSObject()
        if (percent != null && percent in 0..100) result.put("percent", percent)
        call.resolve(result)
    }

    @PluginMethod fun setSystemBarsAppearance(call: PluginCall) {
        val lightBackground = call.getBoolean("lightBackground") ?: false
        host.runOnUiThread {
            host.syncAppearance(lightBackground, call.getString("themePreference"), call.getBoolean("hideStatusBar") == true)
            call.resolve()
        }
    }

    @PluginMethod fun setVolumeKeyPaging(call: PluginCall) {
        val enabled = call.getBoolean("enabled") == true
        host.runOnUiThread {
            host.volumeKeyPagingEnabled = enabled
            call.resolve()
        }
    }

    private fun appVersion(): String {
        val packages = context.packageManager
        val info =
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                packages.getPackageInfo(context.packageName, PackageManager.PackageInfoFlags.of(0))
            } else {
                @Suppress("DEPRECATION")
                packages.getPackageInfo(context.packageName, 0)
            }
        return info.versionName ?: ""
    }

    private fun systemBarInsetsJson(insets: Insets): JSObject {
        val density = host.resources.displayMetrics.density.toDouble()
        return JSObject()
            .put("top", insets.top / density)
            .put("right", insets.right / density)
            .put("bottom", insets.bottom / density)
            .put("left", insets.left / density)
    }

    private fun run(call: PluginCall, action: () -> JSObject) {
        workers.execute {
            try { call.resolve(action()) }
            catch (error: Exception) { call.reject(error.message ?: "Private file operation failed", "IO", error) }
        }
    }

    @PluginMethod fun searchIndex(call: PluginCall) = run(call) {
        val libraryId = UUID.fromString(call.getString("libraryId")).toString()
        val database = files.resolve("replicas/$libraryId/search-v1.sqlite")
        JSObject().put("rows", LocalSearch.run(context, database, call.getString("op")!!, call.getString("input")!!))
    }

    @PluginMethod fun readFile(call: PluginCall) = run(call) {
        val previous = call.getString("handle")
        val id = previous ?: UUID.randomUUID().toString()
        val stream = if (previous != null) handles[id] as? FileInputStream ?: error("Closed handle")
        else files.input(files.resolve(call.getString("path")!!)) ?: return@run JSObject()
        try {
            // 同一描述符上的连续读取，在文件被原子替换后仍然读取原版本。
            val remaining = stream.channel.size() - stream.channel.position()
            val part = ByteArray(minOf(remaining, PART_BYTES.toLong()).toInt())
            DataInputStream(stream).readFully(part)
            val result = JSObject().put("size", remaining).put("data", Base64.encodeToString(part, Base64.NO_WRAP))
            if (remaining > part.size) {
                handles[id] = stream
                result.put("handle", id)
            } else {
                handles.remove(id)
                stream.close()
            }
            result
        } catch (error: Exception) {
            handles.remove(id)
            stream.close()
            throw error
        }
    }

    @PluginMethod fun writeFile(call: PluginCall) = run(call) {
        val previous = call.getString("handle")
        val id = previous ?: UUID.randomUUID().toString()
        val data = call.getString("data")!!
        require(data.length <= PART_BYTES / 3 * 4)
        val bytes = Base64.decode(data, Base64.DEFAULT)
        val stream = if (previous != null) handles[id] as? FileOutputStream ?: error("Closed handle")
        else files.output(files.resolve(call.getString("path")!!))
        try {
            stream.write(bytes)
            if (call.getBoolean("last") == true) {
                handles.remove(id)
                stream.close()
                JSObject()
            } else {
                handles[id] = stream
                JSObject().put("handle", id)
            }
        } catch (error: Exception) {
            handles.remove(id)
            stream.close()
            throw error
        }
    }

    @PluginMethod fun closeFile(call: PluginCall) = run(call) {
        handles.remove(call.getString("handle"))?.close()
        JSObject()
    }
    @PluginMethod fun rename(call: PluginCall) = run(call) {
        files.rename(files.resolve(call.getString("source")!!), files.resolve(call.getString("destination")!!))
        JSObject()
    }
    @PluginMethod fun remove(call: PluginCall) = run(call) {
        files.remove(files.resolve(call.getString("path")!!))
        JSObject()
    }
    @PluginMethod fun readdir(call: PluginCall) = run(call) {
        val entries = JSArray()
        files.children(files.resolve(call.getString("path")!!)).forEach { (child, dir) ->
            entries.put(JSObject().put("name", child.name).put("kind", if (dir) "directory" else "file"))
        }
        JSObject().put("entries", entries)
    }
    @PluginMethod fun size(call: PluginCall) = run(call) {
        JSObject().put("bytes", files.size(files.resolve(call.getString("path")!!)))
    }
    @PluginMethod fun removeTree(call: PluginCall) = run(call) {
        val path = call.getString("path")!!
        require('/' in path)
        files.removeTree(files.resolve(path))
        JSObject()
    }
    @PluginMethod fun cleanTemporaryFiles(call: PluginCall) = run(call) {
        files.cleanRootTemporaryFiles()
        if (cleanupStarted.compareAndSet(false, true)) {
            val before = System.currentTimeMillis() / 1000
            workers.execute {
                try {
                    files.cleanLibraryTemporaryFiles(before)
                } catch (error: Exception) {
                    cleanupStarted.set(false)
                    android.util.Log.w("HamsterBase", "临时文件清理未完成", error)
                }
            }
        }
        JSObject()
    }

    @PluginMethod fun detectLegacyData(call: PluginCall) = run(call) {
        JSObject().put("exists", legacyData.hasLegacyData())
    }

    @PluginMethod fun exportLegacyData(call: PluginCall) {
        activity.runOnUiThread {
            if (!legacyOperationBusy.compareAndSet(false, true)) {
                call.reject("A legacy data operation is already in progress")
                return@runOnUiThread
            }
            legacyExportCancelled.set(false)
            try {
                val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = "application/zip"
                    putExtra(Intent.EXTRA_TITLE, call.getString("suggestedName") ?: "hamsterbase-legacy-data.zip")
                }
                startActivityForResult(call, intent, "handleLegacyExportDestination")
            } catch (error: Exception) {
                legacyOperationBusy.set(false)
                call.reject("Cannot open the document picker", error)
            }
        }
    }

    @ActivityCallback
    private fun handleLegacyExportDestination(call: PluginCall?, result: ActivityResult) {
        val uri = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null) {
            legacyOperationBusy.set(false)
            call?.resolve(JSObject().put("status", "cancelled"))
            return
        }
        // 系统可能在选择文件期间回收了原 Activity。旧请求不再有页面接收进度。
        if (call == null || !legacyOperationBusy.get()) legacyExportCancelled.set(true)
        val window = activity.window
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        legacyWorker.execute {
            try {
                val response = try {
                    legacyData.export(uri, legacyExportCancelled) { notifyListeners("legacyExportProgress", it) }
                } finally {
                    activity.runOnUiThread { window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) }
                    legacyOperationBusy.set(false)
                }
                call?.resolve(response)
            } catch (_: CancellationException) {
                call?.resolve(JSObject().put("status", "cancelled"))
            } catch (error: Exception) {
                call?.reject(error.message ?: "Cannot export legacy data", "IO", error)
            }
        }
    }

    @PluginMethod fun cancelLegacyDataExport(call: PluginCall) {
        legacyExportCancelled.set(true)
        call.resolve()
    }

    @PluginMethod fun deleteLegacyData(call: PluginCall) {
        if (!legacyOperationBusy.compareAndSet(false, true)) {
            call.reject("A legacy data operation is already in progress")
            return
        }
        legacyWorker.execute {
            try {
                legacyData.delete()
                call.resolve(JSObject())
            } catch (error: Exception) {
                call.reject(error.message ?: "Cannot delete legacy data", "IO", error)
            } finally {
                legacyOperationBusy.set(false)
            }
        }
    }

    @PluginMethod fun request(call: PluginCall) = http.request(call)
    @PluginMethod fun abort(call: PluginCall) { http.abort(call.getString("id")!!); call.resolve() }

    private val clipboard get() = context.getSystemService(android.content.ClipboardManager::class.java)

    private fun clipboardStamp(): String? = if (android.os.Build.VERSION.SDK_INT >= 26)
        clipboard.primaryClipDescription?.timestamp?.toString() ?: "empty" else null

    // Android 7 的 ClipDescription 没有时间戳，使用文本散列，不持久化剪贴板内容。
    private fun textFingerprint(text: String): String = Base64.encodeToString(
        java.security.MessageDigest.getInstance("SHA-256").digest(text.toByteArray()), Base64.NO_WRAP)

    @PluginMethod fun readClipboard(call: PluginCall) {
        host.runOnUiThread {
            if (!host.hasWindowFocus()) { call.resolve(); return@runOnUiThread }
            val stamp = clipboardStamp()
            if (stamp != null && stamp == call.getString("previous")) { call.resolve(); return@runOnUiThread }
            val clip = clipboard.primaryClip
            val item = clip?.takeIf { it.itemCount > 0 }?.getItemAt(0)
            val text = item?.text?.toString() ?: item?.uri?.toString() ?: ""
            val token = stamp ?: textFingerprint(text)
            if (token == call.getString("previous")) call.resolve()
            else call.resolve(JSObject().put("token", token).put("text", text))
        }
    }

    @PluginMethod fun copyText(call: PluginCall) {
        host.runOnUiThread {
            val text = call.getString("text") ?: ""
            clipboard.setPrimaryClip(android.content.ClipData.newPlainText("HamsterBase", text))
            call.resolve(JSObject().put("token", clipboardStamp() ?: textFingerprint(text)))
        }
    }

    @PluginMethod fun fetchUrlMetadata(call: PluginCall) = run(call) {
        JSObject().put("title", WebpageMetadata.fetch(call.getString("url") ?: ""))
    }

    @PluginMethod fun captureWebpage(call: PluginCall) {
        val url = call.getString("url")
        if (!WebpageCaptureActivity.allowed(url)) { call.reject("Invalid URL"); return }
        val intent = Intent(activity, WebpageCaptureActivity::class.java)
            .putExtra("url", url).putExtra("dark", call.getBoolean("dark") == true)
            .putExtra("colors", call.getObject("colors")?.toString())
            .putExtra("labels", call.getObject("labels")?.toString())
        startActivityForResult(call, intent, "finishCapture")
    }

    @ActivityCallback private fun finishCapture(call: PluginCall?, result: ActivityResult) {
        if (result.resultCode == Activity.RESULT_FIRST_USER) {
            val key = if (result.data?.getBooleanExtra("updateWebView", false) == true) "updateWebView" else "captureError"
            call?.reject(call.getObject("labels")?.optString(key) ?: "Cannot create archive")
            return
        }
        val data = result.data
        if (result.resultCode != Activity.RESULT_OK || data == null) { call?.resolve(); return }
        call?.resolve(JSObject().put("path", data.getStringExtra("path")).put("url", data.getStringExtra("url"))
            .put("title", data.getStringExtra("title") ?: ""))
    }

    @PluginMethod fun openExternal(call: PluginCall) {
        try {
            val uri = Uri.parse(call.getString("url"))
            require(uri.scheme in setOf("https", "http") && !uri.host.isNullOrEmpty())
            activity.startActivity(Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE))
            call.resolve()
        } catch (error: Exception) { call.reject("Cannot open browser", error) }
    }

    @PluginMethod fun minimize(call: PluginCall) {
        activity.runOnUiThread { activity.moveTaskToBack(true); call.resolve() }
    }

    override fun handleOnResume() { notifyListeners("activeChange", JSObject().put("active", true)) }
    override fun handleOnPause() { notifyListeners("activeChange", JSObject().put("active", false)) }
    override fun handleOnDestroy() {
        host.volumeKeyPagingEnabled = false
        host.onVolumeKey = null
        legacyExportCancelled.set(true)
        legacyWorker.shutdown()
        http.close()
        workers.shutdownNow()
    }
}
