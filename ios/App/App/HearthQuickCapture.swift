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
        CAPPluginMethod(name: "cancelListening", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "speak", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "playAudio", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "outputAvailability", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopSpeaking", returnType: CAPPluginReturnPromise)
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

    /* Hearth's replies, said aloud. Beside the recognizer rather than in a plugin of its own
       because both use the one audio session, and this object is the only place that knows
       whether the microphone is open — so it is the only place that can promise never to
       speak over it. Whether a reply is said at all is decided in JavaScript; this only says
       what it is given, and reports when that started, finished or was cut off. */
    private var synthesizer: AVSpeechSynthesizer?
    private var utteranceIDs: [ObjectIdentifier: String] = [:]
    private var speakingID: String?
    /* Lines Hearth itself cut off. iOS can report a stopped line through `didFinish` rather than
       `didCancel` — the iOS 26.5 simulator does — so which of the two it calls cannot say whether
       a line was heard to the end; this can. */
    private var stoppedIDs = Set<String>()
    /* Hearth's natural voice: audio the speech provider made from the reply the sheet shows,
       played here rather than in the web view so it shares everything the phone's own voice has —
       this audio session, never over the microphone, the same stops and the same events. */
    private var audioPlayer: AVAudioPlayer?
    private var playerID: String?
    private var routeObserver: NSObjectProtocol?

    @objc override public func load() {
        interruptionObserver = NotificationCenter.default.addObserver(
            forName: AVAudioSession.interruptionNotification,
            object: AVAudioSession.sharedInstance(),
            queue: .main
        ) { [weak self] notification in
            guard let raw = notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
                  AVAudioSession.InterruptionType(rawValue: raw) == .began else { return }
            self?.stopSpeakingNow()
            self?.finish(reason: "interrupted")
        }
        lifecycleObserver = NotificationCenter.default.addObserver(
            forName: UIApplication.willResignActiveNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            self?.stopSpeakingNow()
            self?.finish(reason: "interrupted")
        }
        /* Headphones taken out or AirPods disconnecting mid-reply: iOS would carry the reply on
           out of the speaker, in whatever room the user is in. Hearth stops instead, the way a
           podcast pauses. */
        routeObserver = NotificationCenter.default.addObserver(
            forName: AVAudioSession.routeChangeNotification,
            object: AVAudioSession.sharedInstance(),
            queue: .main
        ) { [weak self] notification in
            guard let raw = notification.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt,
                  AVAudioSession.RouteChangeReason(rawValue: raw) == .oldDeviceUnavailable else { return }
            self?.stopSpeakingNow()
        }
    }

    deinit {
        if let interruptionObserver { NotificationCenter.default.removeObserver(interruptionObserver) }
        if let lifecycleObserver { NotificationCenter.default.removeObserver(lifecycleObserver) }
        if let routeObserver { NotificationCenter.default.removeObserver(routeObserver) }
        synthesizer?.stopSpeaking(at: .immediate)
        audioPlayer?.stop()
        audioPlayer = nil
        speakingID = nil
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
            /* The user reaching to speak is the end of whatever Hearth was saying, whether or
               not the microphone can open. */
            self.stopSpeakingNow()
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
        // A reply still being said keeps the session; it is released when that reply ends.
        if speakingID == nil {
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        }
    }

    /* Why nothing would be said right now, or nil when a line would be. One answer for the
       phone's own voice and the natural one alike. */
    private func outputRefusal() -> String? {
        guard UIApplication.shared.applicationState == .active else { return "not-foreground" }
        /* VoiceOver already reads a new reply from the conversation's live region. A second
           voice over it would be Hearth saying everything twice. */
        guard !UIAccessibility.isVoiceOverRunning else { return "screen-reader" }
        /* The microphone is open, so the user is talking and this reply has been overtaken.
           Taking the session for playback now would also stop them being heard. */
        guard !listening && !settling else { return "listening" }
        return nil
    }

    /* Asked before a natural voice is fetched, so a reply is never sent away to be voiced when
       the device was always going to refuse to say it. */
    @objc public func outputAvailability(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            guard let self else { call.resolve(["status": "skipped", "reason": "unavailable"]); return }
            if let reason = self.outputRefusal() { call.resolve(["status": "skipped", "reason": reason]) }
            else { call.resolve(["status": "available"]) }
        }
    }

    @objc public func speak(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            let id = call.getString("id") ?? UUID().uuidString
            let skip = { (reason: String) in call.resolve(["status": "skipped", "reason": reason, "id": id]) }
            guard let self else { skip("unavailable"); return }
            let text = String((call.getString("text") ?? "").trimmingCharacters(in: .whitespacesAndNewlines).prefix(4_000))
            guard !text.isEmpty else { skip("empty"); return }
            if let reason = self.outputRefusal() { skip(reason); return }

            self.stopSpeakingNow(handingOver: true)
            do {
                // Music is lowered under the reply; someone else's spoken audio pauses rather than talking over it.
                let session = AVAudioSession.sharedInstance()
                try session.setCategory(.playback, mode: .spokenAudio, options: [.duckOthers, .interruptSpokenAudioAndMixWithOthers])
                try session.setActive(true)
            } catch {
                // Whatever was being said has stopped, and nothing takes its place: hand the session back.
                self.releaseSpeechAudio()
                skip("audio-unavailable")
                return
            }
            let utterance = AVSpeechUtterance(string: text)
            utterance.voice = self.replyVoice()
            // Where the user has set a voice or rate for spoken content, theirs wins.
            utterance.prefersAssistiveTechnologySettings = true
            let synthesizer = self.synthesizer ?? AVSpeechSynthesizer()
            if self.synthesizer == nil {
                synthesizer.delegate = self
                self.synthesizer = synthesizer
            }
            self.utteranceIDs[ObjectIdentifier(utterance)] = id
            self.speakingID = id
            synthesizer.speak(utterance)
            call.resolve(["status": "speaking", "id": id])
        }
    }

    /* The natural voice: base64 audio and the format it is in. Everything the phone's own voice
       refuses, this refuses, and a line this cannot decode or start is reported as skipped with
       its reason, so the caller can say it in the phone's own voice instead. The words were
       checked before they were sent away; this only plays what came back. */
    @objc public func playAudio(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            let id = call.getString("id") ?? UUID().uuidString
            let skip = { (reason: String) in call.resolve(["status": "skipped", "reason": reason, "id": id]) }
            guard let self else { skip("unavailable"); return }
            let encoded = call.getString("audio") ?? ""
            guard !encoded.isEmpty else { skip("empty"); return }
            guard encoded.utf8.count <= 12_000_000 else { skip("too-large"); return }
            if let reason = self.outputRefusal() { skip(reason); return }
            guard let data = Data(base64Encoded: encoded), !data.isEmpty else { skip("decode-failed"); return }

            self.stopSpeakingNow(handingOver: true)
            do {
                // The same session as the phone's own voice: music lowered, someone else's spoken audio paused.
                let session = AVAudioSession.sharedInstance()
                try session.setCategory(.playback, mode: .spokenAudio, options: [.duckOthers, .interruptSpokenAudioAndMixWithOthers])
                try session.setActive(true)
            } catch {
                // Whatever was being said has stopped, and nothing takes its place: hand the session back.
                self.releaseSpeechAudio()
                skip("audio-unavailable")
                return
            }
            let player: AVAudioPlayer
            do {
                player = try AVAudioPlayer(data: data, fileTypeHint: Self.fileTypeHint(for: call.getString("format")))
            } catch {
                self.releaseSpeechAudio()
                skip("decode-failed")
                return
            }
            player.delegate = self
            player.prepareToPlay()
            guard player.play() else {
                self.releaseSpeechAudio()
                skip("playback-failed")
                return
            }
            self.audioPlayer = player
            self.playerID = id
            self.speakingID = id
            // A player has no "did start" of its own; it has started once `play()` says so.
            self.notifyListeners("speechOutput", data: ["id": id, "state": "started"])
            call.resolve(["status": "speaking", "id": id])
        }
    }

    private static func fileTypeHint(for format: String?) -> String? {
        switch (format ?? "").lowercased() {
        case "mp3": return AVFileType.mp3.rawValue
        case "aac": return "public.aac-audio"
        case "wav": return AVFileType.wav.rawValue
        default: return nil
        }
    }

    @objc public func stopSpeaking(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            self?.stopSpeakingNow()
            call.resolve()
        }
    }

    /* `handingOver`: a new line is about to take the session, so it is not given back in between —
       giving it back would let someone's music swell up for an instant between two replies. */
    private func stopSpeakingNow(handingOver: Bool = false) {
        let stopping = speakingID
        speakingID = nil
        stopAudioPlayer(release: !handingOver)
        // An idle synthesizer is left alone: told to stop just before it is told to speak, it can drop the next line.
        guard let synthesizer, synthesizer.isSpeaking || synthesizer.isPaused else { return }
        if let stopping { stoppedIDs.insert(stopping) }
        synthesizer.stopSpeaking(at: .immediate)
    }

    /* `stop()` never calls a player's delegate, so a line Hearth cuts off is reported cancelled
       here, and its session handed back unless the next line is taking it. */
    private func stopAudioPlayer(release: Bool = true) {
        guard let player = audioPlayer else { return }
        let id = playerID
        audioPlayer = nil
        playerID = nil
        player.delegate = nil
        player.stop()
        if let id { notifyListeners("speechOutput", data: ["id": id, "state": "cancelled"]) }
        if release { releaseSpeechAudio() }
    }

    fileprivate func reportPlayer(_ player: AVAudioPlayer, state: String) {
        guard player === audioPlayer, let id = playerID else { return }
        audioPlayer = nil
        playerID = nil
        if speakingID == id { speakingID = nil }
        notifyListeners("speechOutput", data: ["id": id, "state": state])
        releaseSpeechAudio()
    }

    /* The device's own voice for the language this iPhone is set to — the one the recognizer
       listens in — at the best quality installed. Nothing is named, and no rate or pitch of
       Hearth's own is set. */
    private func replyVoice() -> AVSpeechSynthesisVoice? {
        let language = AVSpeechSynthesisVoice.currentLanguageCode()
        let standard = AVSpeechSynthesisVoice(language: language)
        let installed = AVSpeechSynthesisVoice.speechVoices().filter { voice in
            guard voice.language == language else { return false }
            // Never a novelty voice, and never someone's Personal Voice.
            if #available(iOS 17.0, *) { return voice.voiceTraits.isEmpty }
            return true
        }
        guard let best = installed.max(by: { $0.quality.rawValue < $1.quality.rawValue }),
              best.quality.rawValue > (standard?.quality.rawValue ?? 0) else { return standard }
        return best
    }

    fileprivate func reportSpeech(_ utterance: AVSpeechUtterance, state: String) {
        let key = ObjectIdentifier(utterance)
        guard let id = utteranceIDs[key] else { return }
        var reported = state
        if state != "started" {
            utteranceIDs.removeValue(forKey: key)
            if stoppedIDs.remove(id) != nil { reported = "cancelled" }
            if speakingID == id { speakingID = nil }
            releaseSpeechAudio()
        }
        notifyListeners("speechOutput", data: ["id": id, "state": reported])
    }

    /* The session goes back once Hearth has finished speaking, so whatever it ducked comes back
       up. Never while the microphone has it, and never under a newer reply. iOS refuses while
       the last of the audio is still draining, so a refusal is tried once more a moment later,
       rather than leaving someone's music turned down. */
    private func releaseSpeechAudio(retry: Bool = true) {
        guard speakingID == nil, !listening, !settling, synthesizer?.isSpeaking != true, audioPlayer?.isPlaying != true else { return }
        do {
            try AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        } catch {
            guard retry else { return }
            DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(300)) { [weak self] in
                self?.releaseSpeechAudio(retry: false)
            }
        }
    }
}

extension HearthSpeechPlugin: AVSpeechSynthesizerDelegate {
    public func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didStart utterance: AVSpeechUtterance) {
        DispatchQueue.main.async { [weak self] in self?.reportSpeech(utterance, state: "started") }
    }

    public func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        DispatchQueue.main.async { [weak self] in self?.reportSpeech(utterance, state: "finished") }
    }

    public func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
        DispatchQueue.main.async { [weak self] in self?.reportSpeech(utterance, state: "cancelled") }
    }
}

extension HearthSpeechPlugin: AVAudioPlayerDelegate {
    public func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        DispatchQueue.main.async { [weak self] in self?.reportPlayer(player, state: flag ? "finished" : "cancelled") }
    }

    // Audio that stops decoding partway is a line that did not reach its end.
    public func audioPlayerDecodeErrorDidOccur(_ player: AVAudioPlayer, error: Error?) {
        DispatchQueue.main.async { [weak self] in self?.reportPlayer(player, state: "cancelled") }
    }
}

final class HearthBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(HearthQuickCapturePlugin())
        bridge?.registerPluginInstance(HearthSpeechPlugin())
    }
}
