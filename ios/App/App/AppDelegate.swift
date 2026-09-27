import UIKit
import Capacitor

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        if #available(iOS 16.0, *) {
            HearthAppShortcuts.updateAppShortcutParameters()
        }
        return true
    }

}

/* Hearth's one window. iOS 27 will not open an app built with its SDK unless the app uses the
   scene life cycle, so UIKit makes this window from the scene manifest in Info.plist, loads
   Main.storyboard into it, and tells this delegate, not the app delegate, when Hearth becomes
   active or is opened with a URL or an activity. */
class SceneDelegate: UIResponder, UIWindowSceneDelegate {

    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        // What opened Hearth from closed arrives here, rather than in the calls below.
        connectionOptions.urlContexts.forEach { open($0.url) }
        connectionOptions.userActivities.forEach(continueActivity)
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        HearthQuickCaptureCoordinator.shared.signalPendingIfNeeded()
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        URLContexts.forEach { open($0.url) }
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        continueActivity(userActivity)
    }

    // If you want the App API to support tracking app url opens, including Universal Links,
    // make sure to keep these calls.
    private func open(_ url: URL) {
        _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, open: url)
    }

    private func continueActivity(_ userActivity: NSUserActivity) {
        _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, continue: userActivity) { _ in }
    }

}
