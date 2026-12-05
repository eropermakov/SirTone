// User-level controls for the independently gated Auto slices. Defaults are deliberately off
// until hardware acceptance; changing them never changes the normal player path.
#if canImport(SirToneCore)
import SirToneDesign
import SwiftUI

struct AutoSettingsView: View {
    @EnvironmentObject private var app: AppModel
    @Environment(\.palette) private var p

    var body: some View {
        List {
            Section {
                Toggle(L.t("auto.settings.enabled"), isOn: toggle(.core))
                    .tint(p.accent.fill)
                Toggle(L.t("auto.settings.screen"), isOn: toggle(.screen))
                    .disabled(!app.autoCoreEnabled)
                    .tint(p.accent.fill)
                Toggle(L.t("auto.settings.keep_awake"), isOn: Binding(
                    get: { app.autoKeepScreenAwake },
                    set: { app.setAutoKeepScreenAwake($0) }
                ))
                .disabled(!app.autoCoreEnabled || !app.autoFeatures.enabled(.screen))
                .tint(p.accent.fill)
                Button(L.t("auto.settings.enter_now")) { app.enterAutoManually() }
                    .disabled(!app.autoCoreEnabled || !app.autoRouteMonitor.current.outputAvailable)
                    .foregroundStyle(p.accent.text)
            } footer: {
                Text(verbatim: L.t("auto.settings.hint"))
            }
            .listRowBackground(p.bgRaised)

            Section(L.t("auto.settings.options")) {
                Toggle(L.t("auto.settings.wave"), isOn: toggle(.wave))
                    .disabled(!app.autoCoreEnabled)
                    .tint(p.accent.fill)
                Toggle(L.t("auto.settings.sound"), isOn: toggle(.soundQuick))
                    .disabled(!app.autoCoreEnabled)
                    .tint(p.accent.fill)
                Toggle(L.t("auto.settings.tune"), isOn: toggle(.tuneOffer))
                    .disabled(!app.autoCoreEnabled)
                    .tint(p.accent.fill)
            }
            .listRowBackground(p.bgRaised)
        }
        .scrollContentBackground(.hidden)
        .background(p.bgLayer)
        .navigationTitle(L.t("auto.settings.title"))
        .navigationBarTitleDisplayMode(.inline)
    }

    private func toggle(_ feature: AutoFeature) -> Binding<Bool> {
        Binding(
            get: { app.autoFeatures.enabled(feature) },
            set: { app.setAutoFeature(feature, enabled: $0) }
        )
    }
}
#endif
