import Capacitor
import UIKit

final class HostViewController: CAPBridgeViewController {
    private let host = HamsterBaseHost()

    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(host)
        // 边缘返回和页面返回共用一套处理，导出中的确认框也能拦截手势。
        let back = UIScreenEdgePanGestureRecognizer(target: self, action: #selector(swipeBack(_:)))
        back.edges = .left
        webView?.addGestureRecognizer(back)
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
