// Auto Tune Quick is intentionally not an acoustic measurement. It gives the person a safe
// route to the existing EQ; no microphone, recording or test signal is started here.
#if canImport(SirToneCore)
import SirToneDesign
import SwiftUI

struct AutoTuneEntrySheet: View {
    @EnvironmentObject private var playback: Playback
    @Environment(\.palette) private var p

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Text(verbatim: L.t("auto.tune.quick.body"))
                        .foregroundStyle(p.textSecondary)
                    NavigationLink {
                        SoundSettingsView().environmentObject(playback)
                    } label: {
                        Label(L.t("auto.tune.quick.manual"), systemImage: "slider.vertical.3")
                    }
                    .foregroundStyle(p.accent.text)
                } header: {
                    Text(verbatim: L.t("auto.tune.quick.title"))
                } footer: {
                    Text(verbatim: L.t("auto.tune.quick.no_measurement"))
                }
            }
            .navigationTitle(L.t("auto.tune.title"))
            .navigationBarTitleDisplayMode(.inline)
        }
    }
}
#endif
