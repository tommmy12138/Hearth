import Capacitor
import EventKit
import Foundation

/// Watches Apple Calendar for changes and tells the web layer that something moved.
///
/// The calendar plugin Hearth uses can read, create, modify and delete events, but it
/// exposes no notification when the store changes underneath the app. Without this, an
/// event rescheduled in Apple Calendar would stay wrong in Hearth until the user thought
/// to reopen the app, and "you should not need to restart Hearth to see a change" would
/// only be half true.
///
/// This class deliberately decides nothing. It observes, it debounces, and it posts a
/// bare signal; which occurrences are affected, whether anything actually differs, and
/// what to do about a conflict are all settled in JavaScript by the sync coordinator,
/// where that logic is testable. Keeping the Swift this thin is what makes it reviewable.
@objc(HearthCalendarObserverPlugin)
public class HearthCalendarObserverPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "HearthCalendarObserverPlugin"
    public let jsName = "HearthCalendarObserver"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "isObserving", returnType: CAPPluginReturnPromise)
    ]

    private let store = EKEventStore()
    private var observer: NSObjectProtocol?
    private var debounceItem: DispatchWorkItem?

    /// EventKit fires this notification repeatedly during a sync — a single pull from a
    /// remote calendar can produce a burst. Coalescing into one signal keeps Hearth from
    /// running the same reconciliation a dozen times and from redrawing while the user is
    /// mid-gesture.
    private let debounceInterval: TimeInterval = 0.75

    deinit {
        removeObserver()
    }

    @objc public func start(_ call: CAPPluginCall) {
        guard observer == nil else {
            call.resolve(["observing": true, "alreadyObserving": true])
            return
        }
        observer = NotificationCenter.default.addObserver(
            forName: .EKEventStoreChanged,
            object: store,
            queue: .main
        ) { [weak self] _ in
            self?.scheduleSignal()
        }
        call.resolve(["observing": true])
    }

    @objc public func stop(_ call: CAPPluginCall) {
        removeObserver()
        call.resolve(["observing": false])
    }

    @objc public func isObserving(_ call: CAPPluginCall) {
        call.resolve(["observing": observer != nil])
    }

    private func scheduleSignal() {
        debounceItem?.cancel()
        let item = DispatchWorkItem { [weak self] in
            guard let self = self else { return }
            // No event data crosses this boundary. The web layer re-reads through the
            // same authorized path it always uses, so nothing here can widen what Hearth
            // is allowed to see, and a stale notification cannot smuggle a stale event.
            self.notifyListeners("calendarChanged", data: ["at": Date().timeIntervalSince1970 * 1_000])
        }
        debounceItem = item
        DispatchQueue.main.asyncAfter(deadline: .now() + debounceInterval, execute: item)
    }

    private func removeObserver() {
        debounceItem?.cancel()
        debounceItem = nil
        if let observer = observer {
            NotificationCenter.default.removeObserver(observer)
        }
        observer = nil
    }
}
