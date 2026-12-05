// The app's state (M4.1, MR §5, §11): the library in Application Support (excluded from iCloud
// backup), the wave over it, imports from the picker, «Поделиться» and «Входящие», and packages
// the PC hub left in Documents/Transfer/Inbox (applied when the app opens; `.complete` marks a
// whole package). The core is called off the main thread only (MR §7).
#if canImport(SirToneCore)
import Foundation
import SirToneCore
import SirToneDesign
import SwiftUI
import UIKit

@MainActor
final class AppModel: ObservableObject {
    @Published private(set) var library: Library?
    @Published private(set) var wave: Wave? {
        didSet { if wave !== oldValue { configureWave() } }
    }
    /// «Обстановка» (D-149): motion, car, places, weather — steering «Моя волна».
    let context = ContextService()
    /// P0 route probe. It observes the actual AVAudioSession output but makes no automatic change
    /// until the reducer and hardware matrix have been accepted.
    let autoRouteMonitor = AudioRouteMonitor()
    /// Local independent kill switches; all are false by default until their P0/P1 gates pass.
    let autoFeatures = AutoFeatureFlags()
    /// The running wave's profile: `my_wave` or `sleep` («Засыпательная волна»).
    @Published private(set) var waveProfile = "my_wave"
    @Published private(set) var counts: LibraryCounts?
    /// Bumped after anything changes the library: lists reload.
    @Published private(set) var revision = 0
    @Published private(set) var importing = false {
        didSet { if importing != oldValue { watchWork() } }
    }
    /// Files done of files to do while the core imports or applies a package from the PC.
    @Published private(set) var work: WorkProgress?
    private var workTask: Task<Void, Never>?

    let playback = Playback()

    /// Theme: "system" | "dark" | "light"; colour: an accent slug (DESIGN.md §4).
    @AppStorage("theme") var theme = "system"
    @AppStorage("accent") var accent = "sirkov"
    /// «Качество при добавлении» (D-146): "original" | "economy" | "max"; «Оригинал» by default.
    @AppStorage("addQuality") var addQuality = "original"
    /// «Только музыка» (D-147): the switch, and «вместе с энергосбережением iPhone».
    @AppStorage("musicOnly") var musicOnlySwitch = false
    /// «Настроить волну» (S07), kept until «Сбросить» as on the PC.
    @AppStorage("waveTuning") private var tuningStored = ""
    var tuning: WaveTuning { WaveTuning(stored: tuningStored) }
    @AppStorage("musicOnlyWithLowPower") var musicOnlyWithLowPower = true
    /// Files waiting for the person to choose their quality («Поделиться», «Открыть в»).
    @Published var pendingImport: [URL] = []
    private var requestedArtistPhotos: Set<Int64> = []

    func beginArtistPhotoLookup(_ id: Int64) -> Bool {
        !context.offline && !musicOnly && requestedArtistPhotos.insert(id).inserted
    }
    /// «Добавить в плейлист» and «Удалить с телефона» waiting for an answer (D-165).
    @Published var adding: AddRequest?
    @Published var deleting: DeleteRequest?
    /// «Хранилище»: what the library keeps; making copies shows its progress here.
    @Published private(set) var storage: StorageInfo?
    @Published private(set) var carProfiles: [CarProfileItem] = []
    @Published private(set) var autoActive = false
    @Published private(set) var autoOffer = false
    @Published private(set) var autoTuneOffer = false
    private var autoTuneOfferedSession = false
    @Published private(set) var autoScreenPresented = false
    /// `personal` / `remembered` while a stored route is active; `ephemeral` for a one-off route.
    @Published private(set) var activeAutoProfileKind: String?
    @Published private(set) var activeAutoProfileID: String?
    private var activeAutoScreenPolicy = "foreground"
    /// Closing the Auto screen is an explicit session choice, not a reason to end playback.
    private var autoScreenDismissedByUser = false
    /// Notifications can repeat for the same output. A route key makes entering Auto idempotent.
    private var activeAutoRouteKey: String?
    private var autoSession = AutoSession(state: .normal, routeGeneration: 0, userPaused: false)
    /// A refusal belongs to the current application route session, not to one noisy notification
    /// generation. It is deliberately memory-only: relaunching begins a new relevant session.
    private var autoRejectedRoute: String?
    /// The ordinary EQ is restored after an Auto trip; Quick Sound never leaks into it silently.
    private var autoSoundBaseline: SoundPrefs.Eq?
    /// A drive-only Wave constraint. It never overwrites the person's ordinary Wave tuning.
    private var autoWaveTuning: WaveTuning?
    private var autoScreenVisible = false
    private var appInForeground = false
    @Published private(set) var copying: (done: Int, total: Int)?

    /// Inbox folder names the hub and the app agree on (`sirtone-devicelink::appfiles`).
    static let transferInbox = "Transfer/Inbox"
    static let complete = ".complete"

    private var opened = false

    private var powerObserver: NSObjectProtocol?
    private var thermalObserver: NSObjectProtocol?

    init() {
        playback.attach(model: self)
        context.attach(model: self)
        // «Только музыка» follows Low Power Mode as it flips (D-147).
        powerObserver = NotificationCenter.default.addObserver(
            forName: .NSProcessInfoPowerStateDidChange, object: nil, queue: .main
        ) { [weak self] _ in
            MainActor.assumeIsolated {
                self?.objectWillChange.send()
                self?.updateAutoIdleTimer()
            }
        }
        thermalObserver = NotificationCenter.default.addObserver(
            forName: ProcessInfo.thermalStateDidChangeNotification, object: nil, queue: .main
        ) { [weak self] _ in
            MainActor.assumeIsolated { self?.updateAutoIdleTimer() }
        }
    }

    /// Long work (import, copies) keeps going for a while when the app leaves the screen.
    private func background<T: Sendable>(_ work: @escaping @Sendable () -> T) async -> T {
        let id = UIApplication.shared.beginBackgroundTask(withName: "sirtone.work")
        defer { if id != .invalid { UIApplication.shared.endBackgroundTask(id) } }
        return await Task.detached(operation: work).value
    }

    var documents: URL { FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0] }

    /// «Входящие» in Files → On My iPhone → Сиртон.
    var incoming: URL { documents.appendingPathComponent(L.t("folder.incoming")) }

    func open() {
        guard !opened else { return }
        opened = true
        let fm = FileManager.default
        var root = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("SirTone", isDirectory: true)
        try? fm.createDirectory(at: root, withIntermediateDirectories: true)
        var rv = URLResourceValues()
        rv.isExcludedFromBackup = true
        try? root.setResourceValues(rv)
        try? fm.createDirectory(at: incoming, withIntermediateDirectories: true)
        let path = root.path
        Task {
            let made = await Task.detached { () -> (Library, Wave?)? in
                guard let lib = try? Library.open(root: path) else { return nil }
                return (lib, try? Wave.start(library: lib))
            }.value
            if let w = made?.1 { _ = try? w.tune(tuning: tuning) }
            guard let (lib, wave) = made else {
                await Diagnostics.shared.record(
                    level: "ERROR", eventID: "IOS_LIBRARY_OPEN_FAILED", component: "library", operation: "open",
                    errorCode: "LibraryOffline", recoverable: true)
                return
            }
            library = lib
            self.wave = wave
            context.refresh()
            await refresh()
            await refreshCarProfiles()
            // A car can already be connected when the app launches; `routeChangeNotification`
            // will not necessarily fire for this initial snapshot.
            if autoCoreEnabled { routeChangedForAuto(autoRouteMonitor.current) }
            await pickUp()
        }
    }

    /// On every return to the app: packages from the PC and files dropped into «Входящие».
    func becameActive() {
        guard library != nil else { return }
        context.refresh()
        Task { await pickUp() }
    }

    func setAppForeground(_ foreground: Bool) {
        appInForeground = foreground
        if !foreground {
            autoScreenPresented = false
        } else if autoActive,
                  autoFeatures.enabled(.screen),
                  activeAutoScreenPolicy != "off",
                  !autoScreenDismissedByUser {
            // Returning to an already active Auto session is the first point at which iOS
            // permits us to show its screen. We never surface it over Lock Screen/background.
            autoScreenPresented = true
        }
        updateAutoIdleTimer()
    }

    func refresh() async {
        guard let lib = library else { return }
        counts = await Task.detached { try? lib.counts() }.value
        storage = await Task.detached { try? lib.storageInfo() }.value
        revision += 1
    }

    func refreshCarProfiles() async {
        guard let lib = library else { return }
        carProfiles = await Task.detached { (try? lib.carProfiles()) ?? [] }.value
    }

    /// Explicit action only: a route is never remembered from its display name or motion.
    func rememberCurrentCar() {
        guard let lib = library, let id = autoRouteMonitor.current.portID,
              supportedAutoTransport(autoRouteMonitor.current.transport) else { return }
        let route = autoRouteMonitor.current
        let transport = route.transport.rawValue
        if carProfiles.contains(where: { profile in
            profile.matchers.contains { $0.transport == transport && $0.portId == id }
        }) {
            context.markCar(true, routeID: id)
            return
        }
        let profile = CarProfileItem(
            id: UUID().uuidString, kind: "personal", displayName: route.portName,
            autostartPolicy: "auto", uiPreset: nil, audioPresetId: nil,
            wavePreferencesJson: "{}", allowAutotuneSuggestion: true,
            screenPolicy: "foreground", updatedAt: 0,
            matchers: [CarRouteMatcherItem(transport: transport, portId: id,
                portName: route.portName, confidence: 80)]
        )
        Task {
            let saved = await Task.detached { (try? lib.saveCarProfile(profile: profile)) != nil }.value
            if saved { context.markCar(true, routeID: id); await refreshCarProfiles() }
        }
    }

    /// Promote the current one-off route from the Auto player without matching a display name.
    func rememberCurrentAutoCar() {
        guard activeAutoProfileKind == "ephemeral" else { return }
        rememberCurrentCar()
    }

    var canRememberCurrentAutoCar: Bool {
        activeAutoProfileKind == "ephemeral" && canRememberCurrentCar
    }

    func forgetCarProfile(_ id: String) {
        guard let lib = library else { return }
        let routeIDs = carProfiles.first { $0.id == id }?.matchers.compactMap(\.portId) ?? []
        Task {
            let removed = await Task.detached { (try? lib.forgetCarProfile(id: id)) ?? false }.value
            if removed {
                context.forgetCarRoutes(routeIDs)
                await refreshCarProfiles()
            }
        }
    }

    func renameCarProfile(_ id: String, name: String) {
        guard let profile = carProfiles.first(where: { $0.id == id }) else { return }
        saveCarProfile(replacing: profile, displayName: name,
                       autostartPolicy: profile.autostartPolicy,
                       screenPolicy: profile.screenPolicy,
                       allowAutotuneSuggestion: profile.allowAutotuneSuggestion)
    }

    func setCarProfileAutostart(_ id: String, enabled: Bool) {
        guard let profile = carProfiles.first(where: { $0.id == id }) else { return }
        saveCarProfile(replacing: profile, displayName: profile.displayName,
                       autostartPolicy: enabled ? "auto" : "manual",
                       screenPolicy: profile.screenPolicy,
                       allowAutotuneSuggestion: profile.allowAutotuneSuggestion)
    }

    func setCarProfileScreen(_ id: String, enabled: Bool) {
        guard let profile = carProfiles.first(where: { $0.id == id }) else { return }
        saveCarProfile(replacing: profile, displayName: profile.displayName,
                       autostartPolicy: profile.autostartPolicy,
                       screenPolicy: enabled ? "foreground" : "off",
                       allowAutotuneSuggestion: profile.allowAutotuneSuggestion)
    }

    func setCarProfileAutoTune(_ id: String, enabled: Bool) {
        guard let profile = carProfiles.first(where: { $0.id == id }) else { return }
        saveCarProfile(replacing: profile, displayName: profile.displayName,
                       autostartPolicy: profile.autostartPolicy,
                       screenPolicy: profile.screenPolicy,
                       allowAutotuneSuggestion: enabled)
    }

    private func saveCarProfile(
        replacing profile: CarProfileItem, displayName: String?, autostartPolicy: String,
        screenPolicy: String, allowAutotuneSuggestion: Bool
    ) {
        guard let lib = library else { return }
        let normalized = displayName?.trimmingCharacters(in: .whitespacesAndNewlines)
        let updated = CarProfileItem(
            id: profile.id, kind: profile.kind,
            displayName: normalized?.isEmpty == false ? normalized : nil,
            autostartPolicy: autostartPolicy, uiPreset: profile.uiPreset,
            audioPresetId: profile.audioPresetId, wavePreferencesJson: profile.wavePreferencesJson,
            allowAutotuneSuggestion: profile.allowAutotuneSuggestion,
            screenPolicy: screenPolicy, updatedAt: profile.updatedAt,
            matchers: profile.matchers
        )
        Task {
            let saved = await Task.detached { (try? lib.saveCarProfile(profile: updated)) != nil }.value
            if saved { await refreshCarProfiles() }
        }
    }

    func routeChangedForAuto(_ route: AudioRouteSnapshot) {
        guard autoFeatures.enabled(.core) else { return }
        Task { @MainActor in
            try? await Task.sleep(nanoseconds: 750_000_000)
            guard autoFeatures.enabled(.core),
                  autoRouteMonitor.current.generation == route.generation else { return }
            if route.lostPrivateOutput {
                let loss = autoReduce(session: autoSession, input: AutoInput(
                    generation: route.generation, actualOutput: false, knownCar: false,
                    supportedOutput: false, carEvidence: false, conflictingOutput: false,
                    manualOn: false, userRejected: false, userPaused: playback.pausedByUser
                ))
                autoSession = loss.session
                leaveAuto(preserveOfferSuppression: true)
                playback.pauseForAutoSafety()
                return
            }
            let matchedProfile = carProfiles.first { profile in
                profile.matchers.contains { $0.transport == route.transport.rawValue && $0.portId == route.portID }
            }
            let knownProfile = matchedProfile?.autostartPolicy == "auto" ? matchedProfile : nil
            let known = knownProfile != nil
            let supported = supportedAutoTransport(route.transport)
            let routeKey = autoRouteKey(route)
            if supported, autoRejectedRoute != routeKey { autoRejectedRoute = nil }
            let rejected = autoRejectedRoute == routeKey
            let result = autoReduce(session: autoSession, input: AutoInput(
                generation: route.generation, actualOutput: route.outputAvailable, knownCar: known,
                supportedOutput: supported, carEvidence: context.automotiveMotion,
                conflictingOutput: route.transport == .wired, manualOn: false,
                userRejected: rejected, userPaused: playback.pausedByUser
            ))
            autoSession = result.session
            switch result.decision.action {
            case .enterKnown:
                enterAuto(profile: knownProfile)
            case .offerUnknown: autoOffer = true
            case .pauseForUnsafeRoute:
                leaveAuto()
                playback.pauseForAutoSafety()
            case .exit:
                leaveAuto()
            default: break
            }
        }
    }

    func acceptAutoOffer() {
        enterAuto(profile: nil)
    }
    func rejectAutoOffer() {
        autoRejectedRoute = autoRouteKey(autoRouteMonitor.current)
        autoOffer = false
    }

    private func autoRouteKey(_ route: AudioRouteSnapshot) -> String {
        "\(route.transport.rawValue):\(route.portID ?? "unknown")"
    }

    var canRememberCurrentCar: Bool {
        autoRouteMonitor.current.portID != nil && supportedAutoTransport(autoRouteMonitor.current.transport)
    }

    var autoCoreEnabled: Bool { autoFeatures.enabled(.core) }
    var autoKeepScreenAwake: Bool { UserDefaults.standard.bool(forKey: "autoKeepScreenAwake") }

    func setAutoFeature(_ feature: AutoFeature, enabled: Bool) {
        autoFeatures.set(feature, enabled: enabled)
        objectWillChange.send()
        if feature == .core, enabled { routeChangedForAuto(autoRouteMonitor.current) }
        if feature == .core, !enabled { leaveAuto() }
        if feature == .soundQuick, !enabled, let baseline = autoSoundBaseline {
            SoundPrefs.setEq(baseline)
            playback.applyEq()
            autoSoundBaseline = nil
        }
        if feature == .screen, !enabled {
            autoScreenPresented = false
            updateAutoIdleTimer()
        }
        if feature == .screen, enabled, autoActive, appInForeground,
           activeAutoScreenPolicy != "off" {
            autoScreenDismissedByUser = false
            autoScreenPresented = true
        }
        if feature == .tuneOffer, !enabled { autoTuneOffer = false }
    }

    func setAutoKeepScreenAwake(_ enabled: Bool) {
        UserDefaults.standard.set(enabled, forKey: "autoKeepScreenAwake")
        updateAutoIdleTimer()
        objectWillChange.send()
    }

    /// Explicit fallback for ambiguous AUX/USB routes. This is the only path that may enter Auto
    /// without a stored matcher or vehicle evidence; it still requires an actual output.
    func enterAutoManually() {
        guard autoCoreEnabled else { return }
        let route = autoRouteMonitor.current
        guard route.outputAvailable else { return }
        let profile = carProfiles.first { profile in
            profile.matchers.contains { $0.transport == route.transport.rawValue && $0.portId == route.portID }
        }
        let result = autoReduce(session: autoSession, input: AutoInput(
            generation: route.generation, actualOutput: true, knownCar: false,
            supportedOutput: supportedAutoTransport(route.transport), carEvidence: false,
            conflictingOutput: false, manualOn: true, userRejected: false,
            userPaused: playback.pausedByUser
        ))
        autoSession = result.session
        if result.decision.action == .enterKnown { enterAuto(profile: profile) }
    }

    private func supportedAutoTransport(_ transport: AutoRouteTransport) -> Bool {
        [.bluetooth, .usb, .carPlay].contains(transport)
    }

    func dismissAutoScreen() {
        autoScreenDismissedByUser = true
        autoScreenPresented = false
    }

    func acceptAutoTuneOffer() { autoTuneOffer = false }
    func rejectAutoTuneOffer() { autoTuneOffer = false }

    func setAutoScreenVisible(_ visible: Bool) {
        autoScreenVisible = visible
        updateAutoIdleTimer()
    }

    func applyAutoQuickPreset(_ id: String) {
        guard autoActive, let preset = eqPresets().first(where: { $0.id == id }) else { return }
        SoundPrefs.setEq(.init(on: true, preamp: 0, bands: preset.bandsDb))
        playback.applyEq()
    }

    func resetAutoQuickSound() {
        guard let baseline = autoSoundBaseline else { return }
        SoundPrefs.setEq(baseline)
        playback.applyEq()
    }

    func saveAutoQuickPreset(_ presetID: String) {
        guard let id = activeAutoProfileID,
              let profile = carProfiles.first(where: { $0.id == id }) else { return }
        let updated = CarProfileItem(
            id: profile.id, kind: profile.kind, displayName: profile.displayName,
            autostartPolicy: profile.autostartPolicy, uiPreset: profile.uiPreset,
            audioPresetId: presetID, wavePreferencesJson: profile.wavePreferencesJson,
            allowAutotuneSuggestion: profile.allowAutotuneSuggestion,
            screenPolicy: profile.screenPolicy, updatedAt: profile.updatedAt,
            matchers: profile.matchers
        )
        persistCarProfile(updated)
    }

    private func enterAuto(profile: CarProfileItem?) {
        let routeKey = autoRouteKey(autoRouteMonitor.current)
        let startsNewRouteSession = !autoActive || activeAutoRouteKey != routeKey
        if !autoActive { autoSoundBaseline = SoundPrefs.eq }
        autoOffer = false
        autoActive = true
        activeAutoProfileKind = profile?.kind ?? "ephemeral"
        activeAutoProfileID = profile?.id
        activeAutoScreenPolicy = profile?.screenPolicy ?? "foreground"
        activeAutoRouteKey = routeKey
        if startsNewRouteSession {
            autoScreenDismissedByUser = false
            autoScreenPresented = autoFeatures.enabled(.screen)
                && activeAutoScreenPolicy != "off"
                && appInForeground
            autoTuneOfferedSession = false
        }
        if startsNewRouteSession,
           autoFeatures.enabled(.tuneOffer),
           profile?.allowAutotuneSuggestion ?? true {
            autoTuneOffer = true
            autoTuneOfferedSession = true
        }
        if autoFeatures.enabled(.soundQuick), let presetID = profile?.audioPresetId {
            applyAutoQuickPreset(presetID)
        }
    }

    private func leaveAuto(preserveOfferSuppression: Bool = false) {
        context.setAutoDrivingForWave(false)
        if autoWaveTuning != nil, waveProfile == "my_wave", let wave {
            _ = try? wave.tune(tuning: tuning)
            playback.retune()
        }
        autoWaveTuning = nil
        if let baseline = autoSoundBaseline {
            SoundPrefs.setEq(baseline)
            playback.applyEq()
        }
        autoSoundBaseline = nil
        autoActive = false
        autoOffer = false
        autoTuneOffer = false
        if !preserveOfferSuppression { autoTuneOfferedSession = false }
        autoScreenPresented = false
        autoScreenVisible = false
        updateAutoIdleTimer()
        activeAutoProfileKind = nil
        activeAutoProfileID = nil
        activeAutoScreenPolicy = "foreground"
        autoScreenDismissedByUser = false
        activeAutoRouteKey = nil
    }

    private func persistCarProfile(_ profile: CarProfileItem) {
        guard let lib = library else { return }
        Task {
            let saved = await Task.detached { (try? lib.saveCarProfile(profile: profile)) != nil }.value
            if saved { await refreshCarProfiles() }
        }
    }

    private func updateAutoIdleTimer() {
        let thermalOK = ProcessInfo.processInfo.thermalState.rawValue
            < ProcessInfo.ThermalState.serious.rawValue
        UIApplication.shared.isIdleTimerDisabled = autoKeepScreenAwake
            && autoActive
            && autoScreenVisible
            && appInForeground
            && !ProcessInfo.processInfo.isLowPowerModeEnabled
            && thermalOK
    }

    // MARK: Storage (D-146)

    /// «Сделать экономные копии для всего» at `level`, batch by batch with progress.
    func makeCopies(level: String) {
        guard let lib = library, copying == nil else { return }
        let total = Int((storage?.originalOnly ?? 0))
        copying = (0, max(total, 1))
        Task {
            var after: Int64 = 0
            var done = 0
            while true {
                let from = after
                guard let b = await background({
                    try? lib.makeCopies(levelName: level, after: from, limit: 5)
                }) else { break }
                done += Int(b.made + b.failed)
                copying = (done, max(total, done))
                after = b.nextAfter
                if !b.more { break }
            }
            copying = nil
            await refresh()
        }
    }

    /// «Удалить оригиналы, оставить копии».
    func keepCopiesOnly() {
        guard let lib = library else { return }
        Task {
            let f = await Task.detached { try? lib.keepCopiesOnly() }.value
            if let f {
                playback.notice = L.t("storage.freed",
                    ByteCountFormatter.string(fromByteCount: Int64(f.bytes), countStyle: .file))
            }
            await refresh()
        }
    }

    // MARK: «Только музыка» (D-147)

    /// The mode in effect: the switch, or iPhone's Low Power Mode when that is allowed.
    var musicOnly: Bool {
        musicOnlySwitch || (musicOnlyWithLowPower && ProcessInfo.processInfo.isLowPowerModeEnabled)
    }

    // MARK: Import (S09)

    func receiveSharedFile(_ url: URL) {
        guard url.isFileURL, !url.hasDirectoryPath else {
            playback.notice = L.t("import.share_file")
            return
        }
        if !pendingImport.contains(url) { pendingImport.append(url) }
    }

    /// Files or folders from the system picker or «Поделиться» (security-scoped URLs).
    func importURLs(_ urls: [URL], quality: String? = nil) {
        guard let lib = library, !urls.isEmpty else { return }
        let level = quality ?? addQuality
        importing = true
        Task {
            let summary = await background { () -> ImportSummary? in
                var granted: [URL] = []
                for u in urls where u.startAccessingSecurityScopedResource() { granted.append(u) }
                defer { granted.forEach { $0.stopAccessingSecurityScopedResource() } }
                return try? lib.importFilesAs(paths: urls.map(\.path), levelName: level)
            }
            importing = false
            if summary == nil {
                await Diagnostics.shared.record(
                    level: "ERROR", eventID: "IOS_IMPORT_FAILED", component: "library", operation: "import",
                    errorCode: "Internal", recoverable: true)
            }
            report(summary)
            await refresh()
        }
    }

    private func report(_ s: ImportSummary?) {
        guard let s else { playback.notice = L.t("import.failed"); return }
        playback.notice = s.added + s.unknown == 0
            ? L.t("import.nothing")
            : L.t("import.done", Int(s.added), Int(s.unknown))
    }

    /// «Настроить волну»: applies at once — the wave's queued picks are asked again.
    func setTuning(_ t: WaveTuning) {
        tuningStored = t.stored
        objectWillChange.send()
        guard let wave else { return }
        _ = try? wave.tune(tuning: t)
        playback.retune()
    }

    /// The big start: «Моя волна» (back from «Засыпательная», if that was the last one).
    func startWave(profile: String = "my_wave", tuningOverride: WaveTuning? = nil) {
        guard let lib = library else { return }
        context.promptOnce()
        if profile == waveProfile, wave != nil {
            if let tuningOverride, let wave {
                _ = try? wave.tune(tuning: tuningOverride)
                playback.retune()
            }
            playback.startWave()
            return
        }
        let t = tuningOverride ?? tuning
        Task {
            let w = await Task.detached { () -> Wave? in
                guard let w = try? Wave.startProfile(library: lib, profile: profile) else { return nil }
                if profile == "my_wave" { _ = try? w.tune(tuning: t) }
                return w
            }.value
            guard let w else { return }
            wave = w
            waveProfile = profile
            playback.startWave()
        }
    }

    /// Explicit only: no Auto route event is allowed to replace a playing queue with Wave.
    func startAutoDrivingWave(character: String? = nil) {
        guard autoActive else { return }
        context.setAutoDrivingForWave(true)
        var driveTuning = tuning
        switch character {
        case "calm": driveTuning.character = ["calm"]
        case "energetic": driveTuning.character = ["energetic"]
        case "night": driveTuning.daypart = 5
        default: break
        }
        autoWaveTuning = driveTuning
        startWave(profile: "my_wave", tuningOverride: driveTuning)
    }

    /// «Сила влияний» (S07): season, context, events, 0…2 (1 — as the profile says).
    var influence: [Float] {
        ["infSeason", "infContext", "infEvents"].map {
            Float(UserDefaults.standard.object(forKey: $0) as? Double ?? 1)
        }
    }

    func setInfluence(_ v: [Float]) {
        for (k, x) in zip(["infSeason", "infContext", "infEvents"], v) {
            UserDefaults.standard.set(Double(x), forKey: k)
        }
        configureWave()
        playback.retune()
    }

    /// A new wave gets the influences and the phone's context again.
    private func configureWave() {
        guard let w = wave else { return }
        let i = influence
        Task.detached { w.setInfluence(season: i[0], context: i[1], events: i[2]) }
        context.reapply()
    }

    /// «Засыпательная волна» (as on the PC): 30 minutes of the sleep timer, then quiet.
    func startSleepWave() {
        playback.sleep(minutes: 30)
        startWave(profile: "sleep")
    }

    /// «Подходит N треков» for the current choice.
    func tuningCount() async -> TuningCount? {
        guard let wave else { return nil }
        let t = tuning
        return await Task.detached { try? wave.tuningCount(tuning: t) }.value
    }

    /// Twice a second while importing: the core counts without its lock, so this never waits.
    private func watchWork() {
        workTask?.cancel()
        guard importing, let lib = library else {
            work = nil
            return
        }
        workTask = Task { [weak self] in
            while !Task.isCancelled {
                let w = lib.workProgress()
                self?.work = w.total > 0 ? w : nil
                try? await Task.sleep(nanoseconds: 500_000_000)
            }
        }
    }

    private func pickUp() async {
        guard let lib = library else { return }
        let fm = FileManager.default
        // Packages from the PC hub.
        let inbox = documents.appendingPathComponent(Self.transferInbox)
        let packages = ((try? fm.contentsOfDirectory(at: inbox, includingPropertiesForKeys: nil)) ?? [])
            .filter { fm.fileExists(atPath: $0.appendingPathComponent(Self.complete).path) }
        var moved = 0
        // The core is busy while it applies a package: the library shows that it is working.
        if !packages.isEmpty { importing = true }
        defer { importing = false }
        for p in packages {
            let r = await Task.detached { try? lib.applyPackage(dir: p.path) }.value
            if let r {
                moved += Int(r.tracks)
                try? fm.removeItem(at: p)
            }
        }
        if moved > 0 { playback.notice = L.count("transfer.done", moved) }
        // Files dropped into «Входящие»: imported, then removed from there (the library keeps
        // its own copy).
        let dropped = (try? fm.contentsOfDirectory(at: incoming, includingPropertiesForKeys: nil)) ?? []
        if !dropped.isEmpty {
            importing = true
            let level = addQuality
            let s = await Task.detached {
                try? lib.importFilesAs(paths: dropped.map(\.path), levelName: level)
            }.value
            importing = false
            if s != nil { dropped.forEach { try? fm.removeItem(at: $0) } }
            report(s)
        }
        if moved > 0 || !dropped.isEmpty {
            if let w = await Task.detached(operation: { try? Wave.start(library: lib) }).value {
                _ = try? w.tune(tuning: tuning)
                wave = w
                waveProfile = "my_wave"
            }
            await refresh()
        }
    }

    // MARK: Theme

    func palette(system: ColorScheme, contrast: ColorSchemeContrast = .standard) -> Palette {
        let dark = theme == "dark" || (theme == "system" && system == .dark)
        return Palette.make(dark: dark, accent: accent, highContrast: contrast == .increased)
    }

    var preferredScheme: ColorScheme? {
        theme == "dark" ? .dark : theme == "light" ? .light : nil
    }
}
#endif
