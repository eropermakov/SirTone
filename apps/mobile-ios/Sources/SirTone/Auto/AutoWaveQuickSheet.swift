// The drive Wave is an explicit queue choice. Context entering Auto must never silently replace
// what is already playing (FR-AUTO-007).
#if canImport(SirToneCore)
import SirToneDesign
import SwiftUI

struct AutoWaveQuickSheet: View {
    @EnvironmentObject private var app: AppModel
    @Environment(\.palette) private var p
    @Environment(\.dismiss) private var dismiss
    @State private var character = "neutral"

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Picker(L.t("auto.wave.character"), selection: $character) {
                        Text(verbatim: L.t("auto.wave.neutral")).tag("neutral")
                        Text(verbatim: L.t("auto.wave.calm")).tag("calm")
                        Text(verbatim: L.t("auto.wave.energetic")).tag("energetic")
                        Text(verbatim: L.t("auto.wave.night")).tag("night")
                    }
                    .pickerStyle(.menu)
                    Button(action: dismiss.callAsFunction) {
                        Label(L.t("auto.wave.continue"), systemImage: "play.fill")
                    }
                    Button {
                        app.startAutoDrivingWave(character: character == "neutral" ? nil : character)
                        dismiss()
                    } label: {
                        Label(L.t("auto.wave.start"), systemImage: "waveform")
                    }
                    .foregroundStyle(p.accent.text)
                } footer: {
                    Text(verbatim: L.t("auto.wave.hint"))
                }
            }
            .navigationTitle(L.t("auto.wave.title"))
            .navigationBarTitleDisplayMode(.inline)
        }
    }
}
#endif
