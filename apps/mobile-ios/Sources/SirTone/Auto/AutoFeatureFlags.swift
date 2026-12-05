// Independent, local kill switches for Auto. They are intentionally off until each slice has
// passed its route and device acceptance. No flag changes the ordinary Playback path.
#if canImport(SirToneCore)
import Foundation

enum AutoFeature: String, CaseIterable {
    case core = "auto_core"
    case screen = "auto_screen"
    case wave = "auto_wave"
    case soundQuick = "auto_sound_quick"
    case tuneOffer = "auto_tune_offer"
    case tuneAcousticExperimental = "auto_tune_acoustic_experimental"
    case carPlayAdapter = "carplay_adapter"
}

@MainActor
final class AutoFeatureFlags: ObservableObject {
    private let defaults: UserDefaults
    let availableForAcceptance: Bool

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        let bundle = Bundle.main
        availableForAcceptance =
            (bundle.object(forInfoDictionaryKey: "SirToneReleaseChannel") as? String) == "development"
            && (bundle.object(forInfoDictionaryKey: "SirToneAutoAcceptance") as? Bool) == true
    }

    func enabled(_ feature: AutoFeature) -> Bool {
        availableForAcceptance && defaults.bool(forKey: feature.rawValue)
    }

    func set(_ feature: AutoFeature, enabled: Bool) {
        guard availableForAcceptance else { return }
        defaults.set(enabled, forKey: feature.rawValue)
        objectWillChange.send()
    }
}
#endif
