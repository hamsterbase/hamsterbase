import Capacitor
import UIKit

final class HostViewController: CAPBridgeViewController {
    private static let startupThemeKey = "startupTheme"
    private let host = HamsterBaseHost()

    override func capacitorDidLoad() {
        let startupTheme = UserDefaults.standard.string(forKey: Self.startupThemeKey)
        if let startupTheme {
            let lightBackground = startupTheme == "light"
            setStartupBackground(lightBackground ? .light : .dark)
            setStatusBarStyle(lightBackground ? .darkContent : .lightContent)
        } else {
            setStartupBackground(.unspecified)
        }
        bridge?.registerPluginInstance(host)
        // 边缘返回和页面返回共用一套处理，导出中的确认框也能拦截手势。
        let back = UIScreenEdgePanGestureRecognizer(target: self, action: #selector(swipeBack(_:)))
        back.edges = .left
        webView?.addGestureRecognizer(back)
    }

    func syncAppearance(lightBackground: Bool, themePreference: String?, hideStatusBar: Bool) {
        UserDefaults.standard.set(themePreference, forKey: Self.startupThemeKey)
        setStartupBackground(lightBackground ? .light : .dark)
        setStatusBarStyle(lightBackground ? .darkContent : .lightContent)
        if prefersStatusBarHidden != hideStatusBar {
            setStatusBarVisible(!hideStatusBar)
        }
    }

    private func setStartupBackground(_ style: UIUserInterfaceStyle) {
        let canvas = UIColor(named: "Canvas") ?? .systemBackground
        let background = style == .unspecified ? canvas : canvas.resolvedColor(with: UITraitCollection(userInterfaceStyle: style))
        webView?.backgroundColor = background
        webView?.scrollView.backgroundColor = background
    }

    @objc private func swipeBack(_ gesture: UIScreenEdgePanGestureRecognizer) {
        if gesture.state == .ended, gesture.translation(in: view).x > 60 {
            host.notifyListeners("back", data: [:])
        }
    }

    func activeChanged(_ active: Bool) {
        host.notifyListeners("activeChange", data: ["active": active])
    }
}
