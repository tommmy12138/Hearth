import AppIntents
import AVFoundation
import Capacitor
import Speech
import UIKit

private extension Notification.Name {
    static let hearthQuickCaptureRequested = Notification.Name("hearth.quickCapture.requested")
}

struct HearthQuickCaptureInvocation: Codable {
    let token: String
    let source: String
    let requestedAt: Double
}

final class HearthQuickCaptureCoordinator {
    static let shared = HearthQuickCaptureCoordinator()

    private let defaultsKey = "hearth_quick_capture_pending_v1"
    private let lock = NSLock()

    private init() {}

    func enqueue(source: String) {
        let invocation = HearthQuickCaptureInvocation(
            token: UUID().uuidString,
            source: source,
            requestedAt: Date().timeIntervalSince1970 * 1_000
        )
        lock.lock()
        if let data = try? JSONEncoder().encode(invocation) {
            UserDefaults.standard.set(data, forKey: defaultsKey)
        }
        lock.unlock()
        signalPendingIfNeeded()
    }

    func pending() -> HearthQuickCaptureInvocation? {
        lock.lock()
        defer { lock.unlock() }
        guard let data = UserDefaults.standard.data(forKey: defaultsKey),
              let invocation = try? JSONDecoder().decode(HearthQuickCaptureInvocation.self, from: data) else {
            return nil
        }
        let now = Date().timeIntervalSince1970 * 1_000
        let age = now - invocation.requestedAt
        if invocation.token.isEmpty || invocation.source != "appIntent" || !invocation.requestedAt.isFinite || invocation.requestedAt <= 0 || invocation.requestedAt > now + 30_000 || age > 5 * 60 * 1_000 {
            UserDefaults.standard.removeObject(forKey: defaultsKey)
            return nil
        }
        return invocation
    }

    func acknowledge(token: String) {
        lock.lock()
        defer { lock.unlock() }
        guard let data = UserDefaults.standard.data(forKey: defaultsKey),
              let invocation = try? JSONDecoder().decode(HearthQuickCaptureInvocation.self, from: data),
              invocation.token == token else { return }
        UserDefaults.standard.removeObject(forKey: defaultsKey)
    }

    func clear() {
        lock.lock()
        UserDefaults.standard.removeObject(forKey: defaultsKey)
        lock.unlock()
    }

    func signalPendingIfNeeded() {
        DispatchQueue.main.async {
            guard UIApplication.shared.applicationState == .active,
                  let invocation = self.pending() else { return }
            NotificationCenter.default.post(
                name: .hearthQuickCaptureRequested,
                object: nil,
                userInfo: [
                    "token": invocation.token,
                    "source": invocation.source,
                    "requestedAt": invocation.requestedAt
                ]
            )
        }
    }
}

@available(iOS 16.0, *)
struct TellHearthIntent: AppIntent {
    static let title: LocalizedStringResource = "Tell Hearth"
    static let description = IntentDescription("Open Tending and talk with Hearth when realtime voice is available.")
    static let openAppWhenRun = true

    @MainActor
    func perform() async throws -> some IntentResult {
        HearthQuickCaptureCoordinator.shared.enqueue(source: "appIntent")
        return .result()
    }
}

@available(iOS 16.0, *)
struct HearthAppShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: TellHearthIntent(),
            phrases: [
                "Tell \(.applicationName)",
                "Talk with \(.applicationName)",
                "Start a conversation with \(.applicationName)"
            ],
            shortTitle: "Tell Hearth",
            systemImageName: "flame.fill"
        )
    }

    static var shortcutTileColor: ShortcutTileColor { .orange }
}

@objc(HearthQuickCapturePlugin)
public final class HearthQuickCapturePlugin: CAPInstancePlugin, CAPBridgedPlugin {
    public let identifier = "HearthQuickCapturePlugin"
    public let jsName = "HearthQuickCapture"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getPendingInvocation", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "acknowledge", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clearPending", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openAppSettings", returnType: CAPPluginReturnPromise)
    ]

    private var observer: NSObjectProtocol?
    private var foregroundObserver: NSObjectProtocol?

    @objc override public func load() {
        observer = NotificationCenter.default.addObserver(
            forName: .hearthQuickCaptureRequested,
            object: nil,
            queue: .main
        ) { [weak self] notification in
            guard UIApplication.shared.applicationState == .active,
                  let info = notification.userInfo as? [String: Any] else { return }
            self?.notifyListeners("quickCaptureRequested", data: info, retainUntilConsumed: true)
        }
        foregroundObserver = NotificationCenter.default.addObserver(
            forName: UIApplication.didBecomeActiveNotification,
            object: nil,
            queue: .main
        ) { _ in
            HearthQuickCaptureCoordinator.shared.signalPendingIfNeeded()
        }
        HearthQuickCaptureCoordinator.shared.signalPendingIfNeeded()
    }

    deinit {
        if let observer { NotificationCenter.default.removeObserver(observer) }
        if let foregroundObserver { NotificationCenter.default.removeObserver(foregroundObserver) }
    }

    @objc public func getPendingInvocation(_ call: CAPPluginCall) {
        guard UIApplication.shared.applicationState == .active else {
            call.resolve(["pending": false, "foreground": false])
            return
        }
        guard let pending = HearthQuickCaptureCoordinator.shared.pending() else {
            call.resolve(["pending": false, "foreground": true])
            return
        }
        call.resolve([
            "pending": true,
            "foreground": true,
            "token": pending.token,
            "source": pending.source,
            "requestedAt": pending.requestedAt
        ])
    }

    @objc public func acknowledge(_ call: CAPPluginCall) {
        guard UIApplication.shared.applicationState == .active else {
            call.reject("Quick capture can only be acknowledged while Hearth is visible.", "not-foreground")
            return
        }
        guard let token = call.getString("token"), !token.isEmpty else {
            call.reject("A capture token is required.", "invalid-token")
            return
        }
        HearthQuickCaptureCoordinator.shared.acknowledge(token: token)
        call.resolve()
    }

    @objc public func clearPending(_ call: CAPPluginCall) {
        guard UIApplication.shared.applicationState == .active else {
            call.reject("Quick capture can only be cleared while Hearth is visible.", "not-foreground")
            return
        }
        HearthQuickCaptureCoordinator.shared.clear()
        call.resolve()
    }

    @objc public func openAppSettings(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let url = URL(string: UIApplication.openSettingsURLString),
                  UIApplication.shared.canOpenURL(url) else {
                call.reject("Settings are unavailable.", "settings-unavailable")
                return
            }
            UIApplication.shared.open(url, options: [:]) { opened in
                if opened { call.resolve() }
                else { call.reject("Settings could not be opened.", "settings-unavailable") }
            }
        }
    }
}

@objc(HearthSpeechPlugin)
public final class HearthSpeechPlugin: CAPInstancePlugin, CAPBridgedPlugin {
    public let identifier = "HearthSpeechPlugin"
    public let jsName = "HearthSpeech"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "permissionStatus", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestPermissions", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startListening", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopListening", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cancelListening", returnType: CAPPluginReturnPromise)
    ]

    private let audioEngine = AVAudioEngine()
    private var recognitionRequest: SFSpeechAudioBufferRecognitionRequest?
    private var recognitionTask: SFSpeechRecognitionTask?
    private var recognizer: SFSpeechRecognizer?
    private var latestTranscript = ""
    private var listening = false
    private var inputTapInstalled = false
    private var settling = false
    private var pendingStopCall: CAPPluginCall?
    private var stopTimeout: DispatchWorkItem?
    private var interruptionObserver: NSObjectProtocol?
    private var lifecycleObserver: NSObjectProtocol?
    private var recordingLimit: DispatchWorkItem?

    @objc override public func load() {
        interruptionObserver = NotificationCenter.default.addObserver(
            forName: AVAudioSession.interruptionNotification,
            object: AVAudioSession.sharedInstance(),
            queue: .main
        ) { [weak self] notification in
            guard let raw = notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
                  AVAudioSession.InterruptionType(rawValue: raw) == .began else { return }
            self?.finish(reason: "interrupted")
        }
        lifecycleObserver = NotificationCenter.default.addObserver(
            forName: UIApplication.willResignActiveNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            self?.finish(reason: "interrupted")
        }
    }

    deinit {
        if let interruptionObserver { NotificationCenter.default.removeObserver(interruptionObserver) }
        if let lifecycleObserver { NotificationCenter.default.removeObserver(lifecycleObserver) }
        stopAudio(cancelRecognition: true)
    }

    private func microphoneStatus() -> String {
        switch AVAudioSession.sharedInstance().recordPermission {
        case .granted: return "authorized"
        case .denied: return "denied"
        case .undetermined: return "notDetermined"
        @unknown default: return "unavailable"
        }
    }

    private func speechStatus() -> String {
        switch SFSpeechRecognizer.authorizationStatus() {
        case .authorized: return "authorized"
        case .denied: return "denied"
        case .restricted: return "restricted"
        case .notDetermined: return "notDetermined"
        @unknown default: return "unavailable"
        }
    }

    private func permissionPayload() -> [String: Any] {
        let microphone = microphoneStatus()
        let speech = speechStatus()
        let combined: String
        if microphone == "denied" || speech == "denied" || speech == "restricted" { combined = "denied" }
        else if microphone == "unavailable" || speech == "unavailable" { combined = "unavailable" }
        else if microphone == "authorized" && speech == "authorized" { combined = "authorized" }
        else if microphone == "notDetermined" || speech == "notDetermined" { combined = "notDetermined" }
        else { combined = "unavailable" }
        return ["status": combined, "microphone": microphone, "speechRecognition": speech]
    }

    @objc public func permissionStatus(_ call: CAPPluginCall) {
        call.resolve(permissionPayload())
    }

    @objc override public func requestPermissions(_ call: CAPPluginCall) {
        SFSpeechRecognizer.requestAuthorization { [weak self] speechAuthorization in
            guard speechAuthorization == .authorized else {
                DispatchQueue.main.async {
                    guard let self else {
                        call.reject("Voice permissions are unavailable.", "permission-unavailable")
                        return
                    }
                    call.resolve(self.permissionPayload())
                }
                return
            }
            AVAudioSession.sharedInstance().requestRecordPermission { _ in
                DispatchQueue.main.async {
                    guard let self else {
                        call.reject("Voice permissions are unavailable.", "permission-unavailable")
                        return
                    }
                    call.resolve(self.permissionPayload())
                }
            }
        }
    }

    @objc public func startListening(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            guard let self else {
                call.reject("Voice capture is unavailable.", "speech-unavailable")
                return
            }
            guard UIApplication.shared.applicationState == .active else {
                call.reject("Voice capture can only start while Hearth is visible.", "not-foreground")
                return
            }
            guard self.permissionPayload()["status"] as? String == "authorized" else {
                call.reject("Voice permission is required.", "not-authorized")
                return
            }

            self.stopAudio(cancelRecognition: true)
            self.latestTranscript = ""
            self.recognizer = SFSpeechRecognizer(locale: Locale.current)
            guard let recognizer = self.recognizer, recognizer.isAvailable, recognizer.supportsOnDeviceRecognition else {
                call.reject("Private on-device speech recognition is unavailable on this device.", "speech-unavailable")
                return
            }

            do {
                let session = AVAudioSession.sharedInstance()
                try session.setCategory(.record, mode: .measurement, options: [.duckOthers])
                try session.setActive(true, options: .notifyOthersOnDeactivation)

                let request = SFSpeechAudioBufferRecognitionRequest()
                request.shouldReportPartialResults = true
                request.requiresOnDeviceRecognition = true
                self.recognitionRequest = request
                let input = self.audioEngine.inputNode
                let format = input.outputFormat(forBus: 0)
                guard format.sampleRate > 0 else {
                    throw NSError(domain: "HearthSpeech", code: 1)
                }
                input.installTap(onBus: 0, bufferSize: 1_024, format: format) { buffer, _ in
                    request.append(buffer)
                }
                self.inputTapInstalled = true

                self.listening = true
                self.recognitionTask = recognizer.recognitionTask(with: request) { [weak self] result, error in
                    DispatchQueue.main.async {
                        guard let self, self.listening || self.settling else { return }
                        if let result {
                            self.latestTranscript = result.bestTranscription.formattedString
                            self.notifyListeners("transcript", data: [
                                "text": self.latestTranscript,
                                "isFinal": result.isFinal
                            ])
                            if result.isFinal {
                                if self.settling { self.completeSettledStop() }
                                else { self.finish(reason: "completed") }
                            }
                        } else if error != nil {
                            if self.settling { self.completeSettledStop() }
                            else { self.finish(reason: "error") }
                        }
                    }
                }
                self.audioEngine.prepare()
                try self.audioEngine.start()
                let recordingLimit = DispatchWorkItem { [weak self] in self?.finish(reason: "limit") }
                self.recordingLimit = recordingLimit
                DispatchQueue.main.asyncAfter(deadline: .now() + 120, execute: recordingLimit)
                call.resolve(["status": "listening"])
            } catch {
                self.stopAudio(cancelRecognition: true)
                call.reject("Voice capture could not start.", "speech-unavailable")
            }
        }
    }

    @objc public func stopListening(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            guard let self else { call.resolve(["text": ""]); return }
            guard self.listening else {
                call.resolve(["text": self.latestTranscript])
                return
            }
            self.listening = false
            self.settling = true
            self.pendingStopCall = call
            self.stopAudioInput()
            let timeout = DispatchWorkItem { [weak self] in self?.completeSettledStop() }
            self.stopTimeout = timeout
            DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(800), execute: timeout)
        }
    }

    @objc public func cancelListening(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            self?.latestTranscript = ""
            self?.stopAudio(cancelRecognition: true)
            call.resolve()
        }
    }

    private func finish(reason: String) {
        guard listening || settling else { return }
        let text = latestTranscript
        stopAudio(cancelRecognition: true)
        notifyListeners("speechEnded", data: ["reason": reason, "text": text])
    }

    private func completeSettledStop() {
        guard settling else { return }
        let call = pendingStopCall
        pendingStopCall = nil
        let text = latestTranscript
        stopAudio(cancelRecognition: true)
        call?.resolve(["text": text])
    }

    private func stopAudioInput() {
        if audioEngine.isRunning { audioEngine.stop() }
        if inputTapInstalled {
            audioEngine.inputNode.removeTap(onBus: 0)
            inputTapInstalled = false
        }
        recognitionRequest?.endAudio()
    }

    private func stopAudio(cancelRecognition: Bool) {
        listening = false
        settling = false
        stopTimeout?.cancel()
        stopTimeout = nil
        recordingLimit?.cancel()
        recordingLimit = nil
        stopAudioInput()
        if cancelRecognition { recognitionTask?.cancel() }
        recognitionTask = nil
        recognitionRequest = nil
        if let pendingStopCall {
            self.pendingStopCall = nil
            pendingStopCall.resolve(["text": latestTranscript])
        }
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
}

final class HearthBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(HearthQuickCapturePlugin())
        bridge?.registerPluginInstance(HearthSpeechPlugin())
    }
}
