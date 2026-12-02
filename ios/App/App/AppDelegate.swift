import UIKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func sceneDidBecomeActive(_ scene: UIScene) {
        (window?.rootViewController as? HostViewController)?.activeChanged(true)
    }

    func sceneWillResignActive(_ scene: UIScene) {
        (window?.rootViewController as? HostViewController)?.activeChanged(false)
    }
}
