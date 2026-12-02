package com.hamsterbase.hamsterbase_mobile

import android.content.res.Configuration
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.view.View
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    private var lightSystemBars: Boolean? = null
    var systemBarInsets: Insets = Insets.NONE
        private set
    var onSystemBarInsetsChange: ((Insets) -> Unit)? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(HamsterBaseHost::class.java)
        super.onCreate(savedInstanceState)
        WindowCompat.enableEdgeToEdge(window)
        val content = findViewById<View>(android.R.id.content)
        ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
            )
            val keyboardBottom = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
            // WebView 绘制到系统栏下方，软键盘仍由原生窗口避让。
            view.setPadding(0, 0, 0, keyboardBottom)
            val safe = Insets.of(bars.left, bars.top, bars.right, (bars.bottom - keyboardBottom).coerceAtLeast(0))
            if (safe != systemBarInsets) {
                systemBarInsets = safe
                onSystemBarInsetsChange?.invoke(safe)
            }
            WindowInsetsCompat.CONSUMED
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
