package com.hamsterbase.hamsterbase_mobile

import android.app.UiModeManager
import android.content.res.Configuration
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.view.KeyEvent
import android.view.View
import android.webkit.WebView
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import com.getcapacitor.BridgeActivity

private const val STARTUP_THEME = "startupTheme"

class MainActivity : BridgeActivity() {
    private var lightSystemBars: Boolean? = null
    private var appliedNightMode: Int? = null
    var systemBarInsets: Insets? = null
        private set
    var onSystemBarInsetsChange: ((Insets) -> Unit)? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(HamsterBaseHost::class.java)
        super.onCreate(savedInstanceState)
        WindowCompat.enableEdgeToEdge(window)
        val backgroundResource = when (getPreferences(MODE_PRIVATE).getString(STARTUP_THEME, null)) {
            "light" -> R.color.canvas_light
            "dark" -> R.color.canvas_dark
            else -> R.color.start_window_background
        }
        val canvas = getColor(backgroundResource)
        bridge.webView.setBackgroundColor(canvas)
        setSystemBarsAppearance(canvas == getColor(R.color.canvas_light))
        // WebView 144 起可在普通应用窗口中通过 CSS env() 上报系统栏和挖孔安全区。
        val webViewVersion = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O)
            WebView.getCurrentWebViewPackage()?.versionName?.substringBefore('.')?.toIntOrNull() else null
        val needsInsetFallback = (webViewVersion ?: 0) < 144
        val content = bridge.webView.parent as View
        ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
            val keyboardBottom = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
            view.setPadding(0, 0, 0, keyboardBottom)
            // 只扣除原生窗口已避让的键盘高度，剩余安全区交给 WebView。
            val remaining = insets.inset(0, 0, 0, keyboardBottom)
            if (needsInsetFallback) {
                val safe = remaining.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
                if (safe != systemBarInsets) {
                    systemBarInsets = safe
                    onSystemBarInsetsChange?.invoke(safe)
                }
            }
            remaining
        }
        ViewCompat.requestApplyInsets(content)
    }

    var onClipboardFocus: (() -> Unit)? = null
    var volumeKeyPagingEnabled: Boolean = false
    var onVolumeKey: ((String) -> Unit)? = null

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (volumeKeyPagingEnabled) {
            val direction = when (event.keyCode) {
                KeyEvent.KEYCODE_VOLUME_UP -> "up"
                KeyEvent.KEYCODE_VOLUME_DOWN -> "down"
                else -> null
            }
            if (direction != null) {
                if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) {
                    onVolumeKey?.invoke(direction)
                }
                if (event.action == KeyEvent.ACTION_DOWN || event.action == KeyEvent.ACTION_UP) {
                    return true
                }
            }
        }
        return super.dispatchKeyEvent(event)
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) onClipboardFocus?.invoke()
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        // Capacitor 会在配置变化时重新设置系统栏的图标颜色。
        lightSystemBars?.let(::setSystemBarsAppearance)
    }

    fun syncAppearance(lightBackground: Boolean, themePreference: String?) {
        getPreferences(MODE_PRIVATE).edit().putString(STARTUP_THEME, themePreference).apply()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val nightMode = when (themePreference) {
                "light" -> UiModeManager.MODE_NIGHT_NO
                "dark" -> UiModeManager.MODE_NIGHT_YES
                else -> UiModeManager.MODE_NIGHT_AUTO
            }
            if (nightMode != appliedNightMode) {
                getSystemService(UiModeManager::class.java).setApplicationNightMode(nightMode)
                appliedNightMode = nightMode
            }
        }
        val backgroundResource = if (lightBackground) R.color.canvas_light else R.color.canvas_dark
        bridge.webView.setBackgroundColor(getColor(backgroundResource))
        setSystemBarsAppearance(lightBackground)
    }

    @Suppress("DEPRECATION")
    private fun setSystemBarsAppearance(lightBackground: Boolean) {
        lightSystemBars = lightBackground
        val controller = WindowCompat.getInsetsController(window, window.decorView)
        controller.isAppearanceLightStatusBars = lightBackground
        controller.isAppearanceLightNavigationBars = lightBackground
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            // Android 7 的导航栏只支持浅色图标，浅色主题下保留深色底。
            window.navigationBarColor = if (lightBackground) Color.BLACK else Color.TRANSPARENT
        }
    }
}
