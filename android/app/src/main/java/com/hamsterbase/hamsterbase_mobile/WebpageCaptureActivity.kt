package com.hamsterbase.hamsterbase_mobile

import android.app.Activity
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import androidx.webkit.ProcessGlobalConfig
import androidx.webkit.WebViewFeature
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.webkit.*
import android.widget.*
import android.content.res.ColorStateList
import android.graphics.Color
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONObject
import java.util.UUID

/** 捕获窗口只承载目标站点，独立进程中不注册 Capacitor 或任何 JavaScript 接口。 */
class WebpageCaptureActivity : Activity() {
    private lateinit var web: WebView
    private lateinit var save: Button
    private lateinit var labels: JSONObject
    private var saving = false
    private var ready = false
    private var loading = false
    private val dp get() = resources.displayMetrics.density

    override fun onCreate(state: Bundle?) {
        val dark = intent.getBooleanExtra("dark", false)
        setTheme(if (dark) android.R.style.Theme_Material_NoActionBar else android.R.style.Theme_Material_Light_NoActionBar)
        super.onCreate(state)
        val url = intent.getStringExtra("url") ?: return finish()
        if (!allowed(url)) return finish()
        if (!directorySet) {
            if (!WebViewFeature.isStartupFeatureSupported(this, WebViewFeature.STARTUP_FEATURE_SET_DATA_DIRECTORY_SUFFIX)) {
                setResult(RESULT_FIRST_USER, Intent().putExtra("updateWebView", true))
                finish()
                return
            }
            ProcessGlobalConfig.apply(ProcessGlobalConfig().setDataDirectorySuffix(this, "webpage-capture"))
            directorySet = true
        }
        labels = JSONObject(intent.getStringExtra("labels") ?: "{}")
        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val safe = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            v.setPadding(safe.left, safe.top, safe.right, safe.bottom)
            insets
        }
        fun row() = LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            setPadding((8*dp).toInt(), 0, (8*dp).toInt(), 0)
            root.addView(this)
        }
        fun button(parent: LinearLayout, label: String, click: () -> Unit) = Button(this, null, android.R.attr.borderlessButtonStyle).apply {
            text = labels.optString(label)
            isAllCaps = false
            setOnClickListener { click() }
            parent.addView(this)
        }
        val top = row()
        val cancel = button(top, "cancel") { finish() }
        val heading = TextView(this).apply { gravity = Gravity.CENTER; maxLines = 2; ellipsize = android.text.TextUtils.TruncateAt.END }
        top.addView(heading, LinearLayout.LayoutParams(0, -2, 1f))
        val reload = button(top, "reload") { if (loading) web.stopLoading() else web.reload() }
        val progress = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal)
        root.addView(progress, -1, (2 * dp).toInt())
        web = WebView(this)
        root.addView(web, LinearLayout.LayoutParams(-1, 0, 1f))
        val hint = TextView(this).apply {
            text = labels.optString("hint"); textSize = 13f
            setPadding((16*dp).toInt(), (6*dp).toInt(), (16*dp).toInt(), (6*dp).toInt())
        }
        root.addView(hint)
        val bottom = row()
        val back = button(bottom, "back") { web.goBack() }
        val forward = button(bottom, "forward") { web.goForward() }
        bottom.addView(View(this), LinearLayout.LayoutParams(0, 1, 1f))
        save = button(bottom, "save") {
            if (saving || !ready || !allowed(web.url)) return@button
            saving = true
            listOf(save, back, forward, reload, cancel).forEach { it.isEnabled = false }
            web.isEnabled = false
            hint.text = labels.optString("saving")
            val name = ".tmp-${UUID.randomUUID()}-capture.mht"
            val file = PrivateFiles(filesDir).resolve(name)
            val result = Intent().putExtra("url", web.url).putExtra("title", web.title)
            try {
                web.saveWebArchive(file.absolutePath, false) { path ->
                    if (path != null && file.length() > 0) setResult(RESULT_OK, result.putExtra("path", name))
                    else { file.delete(); setResult(RESULT_FIRST_USER) }
                    finish()
                }
            } catch (error: RuntimeException) {
                file.delete()
                setResult(RESULT_FIRST_USER)
                finish()
            }
        }
        save.isEnabled = false
        save.backgroundTintList = ColorStateList.valueOf(if (dark) Color.LTGRAY else Color.DKGRAY)
        save.setTextColor(if (dark) Color.BLACK else Color.WHITE)
        fun update() {
            val host = Uri.parse(web.url ?: url).host.orEmpty()
            heading.text = listOfNotNull(web.title?.takeIf { it.isNotBlank() }, host).joinToString("\n")
            back.isEnabled = !saving && web.canGoBack()
            forward.isEnabled = !saving && web.canGoForward()
            save.isEnabled = !saving && ready
            reload.text = labels.optString(if (loading) "stop" else "reload")
        }
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            setSupportMultipleWindows(false) // 新窗口链接在当前 WebView 导航。
        }
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = !allowed(request.url.toString())
            override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) { loading = true; ready = false; update() }
            override fun onPageCommitVisible(view: WebView, url: String) { ready = allowed(url); update() }
            override fun onPageFinished(view: WebView, url: String) { loading = false; update() }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onReceivedTitle(view: WebView, title: String?) { update() }
            override fun onProgressChanged(view: WebView, value: Int) {
                progress.progress = value
                progress.visibility = if (value == 100) View.INVISIBLE else View.VISIBLE
            }
        }
        setContentView(root)
        update()
        web.loadUrl(url)
    }

    @Deprecated("系统返回键")
    override fun onBackPressed() { if (!saving) finish() }
    override fun onDestroy() {
        if (::web.isInitialized) {
            (web.parent as? android.view.ViewGroup)?.removeView(web)
            web.destroy()
        }
        super.onDestroy()
    }

    companion object {
        private var directorySet = false
        fun allowed(value: String?): Boolean {
            val uri = value?.let(Uri::parse) ?: return false
            return uri.scheme?.lowercase() in setOf("http", "https") && !uri.host.isNullOrEmpty()
        }
    }
}
