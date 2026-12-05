// Quick Sound is a session overlay over the same ten-band EQ. It has no independent DSP path
// and restores the ordinary EQ when Auto leaves (FR-AUTO-008).
#if canImport(SirToneCore)
import SirToneDesign
import SwiftUI

struct AutoSoundQuickSheet: View {
    @EnvironmentObject private var app: AppModel
    @Environment(\.palette) private var p
    @State private var selectedPreset = "flat"

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Button(L.t("auto.sound.bass")) { choose("bass_booster") }
                    Button(L.t("auto.sound.mid")) { choose("vocal_booster") }
                    Button(L.t("auto.sound.treble")) { choose("treble_booster") }
                    Button(L.t("auto.sound.reset"), role: .destructive) { app.resetAutoQuickSound() }
                    Button(L.t("auto.sound.save")) { app.saveAutoQuickPreset(selectedPreset) }
                        .disabled(app.activeAutoProfileID == nil)
                }
                .foregroundStyle(p.accent.text)
                Section {
                    Text(verbatim: L.t("auto.sound.hint"))
                        .foregroundStyle(p.textSecondary)
                }
            }
            .navigationTitle(L.t("auto.sound.title"))
            .navigationBarTitleDisplayMode(.inline)
        }
    }

    private func choose(_ id: String) {
        selectedPreset = id
        app.applyAutoQuickPreset(id)
    }
}
#endif
