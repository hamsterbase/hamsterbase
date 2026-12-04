package com.hamsterbase.hamsterbase_mobile

import android.app.Activity
import android.content.Intent
import android.content.res.ColorStateList
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.text.TextUtils
import android.view.Gravity
import android.view.View
import android.webkit.*
import android.widget.*
import androidx.core.graphics.ColorUtils
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.ProcessGlobalConfig
import androidx.webkit.WebViewFeature
import org.json.JSONObject
import java.util.UUID

/** 捕获窗口只承载目标站点，独立进程中不注册 Capacitor 或任何 JavaScript 接口。 */
class WebpageCaptureActivity : Activity() {
    private lateinit var web: WebView
    private lateinit var heading: TextView
    private lateinit var domain: TextView
    private lateinit var cancel: ImageButton
    private lateinit var reload: ImageButton
    private lateinit var back: ImageButton
    private lateinit var forward: ImageButton
    private lateinit var save: Button
    private lateinit var labels: JSONObject
    private lateinit var startUrl: String
    private var saving = false
    private var ready = false
    private var loading = false
    private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()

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
        startUrl = url
        labels = JSONObject(intent.getStringExtra("labels") ?: "{}")
        val colors = JSONObject(intent.getStringExtra("colors") ?: "{}")
        val background = Color.parseColor(colors.getString("background"))
        val soft = Color.parseColor(colors.getString("soft"))
        val ink = Color.parseColor(colors.getString("ink"))
        val muted = Color.parseColor(colors.getString("muted"))
        val line = Color.parseColor(colors.getString("line"))
        applySystemBars(dark)

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(background)
        }
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val safe = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            v.setPadding(safe.left, safe.top, safe.right, safe.bottom)
            WindowInsetsCompat.CONSUMED
        }
        fun row(top: Int, bottom: Int) = LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(16), dp(top), dp(16), dp(bottom))
            root.addView(this)
        }
        fun pill(color: Int, height: Int) = GradientDrawable().apply { cornerRadius = dp(height) / 2f; setColor(color) }
        fun pressable(content: GradientDrawable?, press: Int, height: Int) =
            RippleDrawable(ColorStateList.valueOf(ColorUtils.setAlphaComponent(press, 40)), content, pill(Color.WHITE, height))
        fun divider() = root.addView(View(this).apply { setBackgroundColor(line) }, -1, dp(1).coerceAtLeast(1))
        val iconTint = ColorStateList(
            arrayOf(intArrayOf(-android.R.attr.state_enabled), intArrayOf()),
            intArrayOf(ColorUtils.setAlphaComponent(ink, 80), ink),
        )
        fun iconButton(parent: LinearLayout, icon: Int, label: String, width: Int, height: Int, fill: GradientDrawable?, click: () -> Unit) = ImageButton(this).apply {
            this.background = pressable(fill, ink, height)
            setImageResource(icon)
            imageTintList = iconTint
            contentDescription = labels.optString(label)
            setPadding(0, 0, 0, 0)
            scaleType = ImageView.ScaleType.CENTER
            setOnClickListener { click() }
            parent.addView(this, LinearLayout.LayoutParams(dp(width), dp(height)))
        }
        fun title(size: Float, color: Int) = TextView(this).apply {
            gravity = Gravity.CENTER
            isSingleLine = true
            ellipsize = TextUtils.TruncateAt.END
            textSize = size
            setTextColor(color)
        }

        val top = row(8, 8)
        cancel = iconButton(top, R.drawable.ic_x, "cancel", 36, 36, pill(soft, 36)) { finish() }
        heading = title(15f, ink).apply { typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL) }
        domain = title(12f, muted)
        top.addView(LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            addView(heading, -1, -2)
            addView(domain, -1, -2)
        }, LinearLayout.LayoutParams(0, -2, 1f).apply { marginStart = dp(12); marginEnd = dp(12) })
        reload = iconButton(top, R.drawable.ic_rotate_cw, "reload", 36, 36, pill(soft, 36)) { if (loading) web.stopLoading() else web.reload() }
        val progress = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            progressTintList = ColorStateList.valueOf(ink)
            progressBackgroundTintList = ColorStateList.valueOf(Color.TRANSPARENT)
        }
        root.addView(progress, -1, dp(2))
        divider()
        web = WebView(this)
        root.addView(web, LinearLayout.LayoutParams(-1, 0, 1f))
        divider()
        root.addView(TextView(this).apply {
            text = labels.optString("hint")
            textSize = 13f
            setTextColor(muted)
            gravity = Gravity.CENTER
            setPadding(dp(16), dp(12), dp(16), 0)
        })
        val bottom = row(12, 12)
        val history = LinearLayout(this).apply { this.background = pill(soft, 44) }
        bottom.addView(history)
        back = iconButton(history, R.drawable.ic_arrow_left, "back", 48, 44, null) { web.goBack() }
        forward = iconButton(history, R.drawable.ic_arrow_right, "forward", 48, 44, null) { web.goForward() }
        bottom.addView(View(this), LinearLayout.LayoutParams(0, 1, 1f))
        // 与应用内主按钮一致：墨色胶囊底、背景色文字，禁用时整体变淡。
        save = Button(this, null, android.R.attr.borderlessButtonStyle).apply {
            isAllCaps = false
            textSize = 15f
            setTextColor(background)
            minHeight = 0
            minimumHeight = 0
            setPadding(dp(18), 0, dp(20), 0)
            this.background = pressable(pill(ink, 44), background, 44)
            val icon = getDrawable(R.drawable.ic_camera)!!.mutate().apply { setTint(background); setBounds(0, 0, dp(18), dp(18)) }
            setCompoundDrawablesRelative(icon, null, null, null)
            compoundDrawablePadding = dp(8)
            setOnClickListener { capture() }
        }
        bottom.addView(save, LinearLayout.LayoutParams(-2, dp(44)))
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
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

    private fun applySystemBars(dark: Boolean) {
        WindowCompat.enableEdgeToEdge(window)
        val controller = WindowCompat.getInsetsController(window, window.decorView)
        controller.isAppearanceLightStatusBars = !dark
        controller.isAppearanceLightNavigationBars = !dark
        // Android 7 的导航栏只支持浅色图标，浅色主题下保留深色底。
        @Suppress("DEPRECATION")
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O && !dark) window.navigationBarColor = Color.BLACK
    }

    private fun update() {
        val host = Uri.parse(web.url ?: startUrl).host.orEmpty()
        heading.text = web.title?.takeIf { it.isNotBlank() } ?: host
        domain.text = host
        cancel.isEnabled = !saving
        back.isEnabled = !saving && web.canGoBack()
        forward.isEnabled = !saving && web.canGoForward()
        reload.isEnabled = !saving
        reload.setImageResource(if (loading) R.drawable.ic_square else R.drawable.ic_rotate_cw)
        reload.contentDescription = labels.optString(if (loading) "stop" else "reload")
        save.isEnabled = !saving && ready
        save.alpha = if (save.isEnabled) 1f else 0.45f
        save.text = labels.optString(if (saving) "saving" else "save")
    }

    private fun capture() {
        if (saving || !ready || !allowed(web.url)) return
        saving = true
        web.isEnabled = false
        update()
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
