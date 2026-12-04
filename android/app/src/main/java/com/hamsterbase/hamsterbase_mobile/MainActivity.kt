package com.hamsterbase.hamsterbase_mobile

import android.content.res.Configuration
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.view.View
import android.webkit.WebView
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    private var lightSystemBars: Boolean? = null
    var systemBarInsets: Insets? = null
        private set
    var onSystemBarInsetsChange: ((Insets) -> Unit)? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(HamsterBaseHost::class.java)
        super.onCreate(savedInstanceState)
        WindowCompat.enableEdgeToEdge(window)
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
    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) onClipboardFocus?.invoke()
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        // Capacitor 会在配置变化时重新设置系统栏的图标颜色。
        lightSystemBars?.let(::setSystemBarsAppearance)
    }

    @Suppress("DEPRECATION")
    fun setSystemBarsAppearance(lightBackground: Boolean) {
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
