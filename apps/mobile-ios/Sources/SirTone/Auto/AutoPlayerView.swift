// Minimal vehicle shell for the existing Playback instance. It deliberately does not own a
// queue, AVAudioSession or audio graph (FR-AUTO-006).
#if canImport(SirToneCore)
import SirToneDesign
import SwiftUI

struct AutoPlayerView: View {
    @EnvironmentObject private var app: AppModel
    @EnvironmentObject private var playback: Playback
    @Environment(\.palette) private var p
    @Environment(\.dismiss) private var dismiss
    @State private var showWave = false
    @State private var showSound = false
    @State private var showTune = false

    var body: some View {
        GeometryReader { geo in
            let landscape = geo.size.width > geo.size.height
            let artworkSize = min(220, max(120, geo.size.height * (landscape ? 0.35 : 0.32)))
            VStack(spacing: M.space6) {
            HStack {
                Text(verbatim: L.t("auto.player.title"))
                    .font(.sirtone(Ty.caption, relativeTo: .caption))
                    .foregroundStyle(p.textSecondary)
                Spacer()
                Button { showWave = true } label: {
                    Image(systemName: "waveform")
                        .frame(width: M.tapWeb, height: M.tapWeb)
                }
                .disabled(!app.autoFeatures.enabled(.wave))
                .accessibilityLabel(L.t("auto.wave.open"))
                Button { showSound = true } label: {
                    Image(systemName: "speaker.wave.2")
                        .frame(width: M.tapWeb, height: M.tapWeb)
                }
                .disabled(!app.autoFeatures.enabled(.soundQuick))
                .accessibilityLabel(L.t("auto.sound.open"))
                Button { showTune = true } label: {
                    Image(systemName: "slider.vertical.3")
                        .frame(width: M.tapWeb, height: M.tapWeb)
                }
                .disabled(!app.autoFeatures.enabled(.tuneOffer))
                .accessibilityLabel(L.t("auto.tune.open"))
                Button(action: close) {
                    Image(systemName: "xmark")
                        .frame(width: M.tapWeb, height: M.tapWeb)
                }
                .accessibilityLabel(L.t("auto.player.close"))
            }
            if let route = app.autoRouteMonitor.current.portName {
                HStack(spacing: M.space2) {
                    Image(systemName: "car.fill")
                    Text(verbatim: route).lineLimit(1)
                    if app.canRememberCurrentAutoCar {
                        Spacer()
                        Button(L.t("auto.player.remember")) { app.rememberCurrentAutoCar() }
                            .foregroundStyle(p.accent.text)
                    }
                }
                .font(.sirtone(Ty.caption, relativeTo: .caption))
                .foregroundStyle(p.textSecondary)
            }

            Spacer(minLength: 0)
            if let item = playback.current {
                TrackArtwork(trackId: item.track.id, size: artworkSize)
                    .clipShape(RoundedRectangle(cornerRadius: M.radiusLg, style: .continuous))
                VStack(spacing: M.space1) {
                    Text(verbatim: item.track.title)
                        .font(.sirtone(Ty.shelfTitle, relativeTo: .title2))
                        .lineLimit(1)
                    Text(verbatim: item.track.artists)
                        .font(.sirtone(Ty.body))
                        .foregroundStyle(p.textSecondary)
                        .lineLimit(1)
                }
            } else {
                Image(systemName: "music.note")
                    .font(.system(size: 64))
                    .foregroundStyle(p.textTertiary)
            }
            if app.autoTuneOffer {
                HStack(spacing: M.space2) {
                    Text(verbatim: L.t("auto.tune.offer"))
                        .font(.sirtone(Ty.caption, relativeTo: .caption))
                    Spacer()
                    Button(L.t("auto.entry.not_now")) { app.rejectAutoTuneOffer() }
                    Button(L.t("auto.tune.open")) {
                        app.acceptAutoTuneOffer()
                        showTune = true
                    }
                }
                .padding(M.space3)
                .background(p.bgRaised, in: RoundedRectangle(cornerRadius: M.radiusLg))
            }
            Spacer(minLength: 0)
            HStack(spacing: M.space8) {
                Button { playback.previous() } label: {
                    Image(systemName: "backward.fill").frame(width: 64, height: 64)
                }
                .accessibilityLabel(L.t("player.previous"))
                Button(action: playback.toggle) {
                    Image(systemName: playback.playing ? "pause.fill" : "play.fill")
                        .frame(width: 72, height: 72)
                        .background(p.accent.fill, in: Circle())
                        .foregroundStyle(p.accent.on)
                }
                .accessibilityLabel(playback.playing ? L.t("player.pause") : L.t("player.play"))
                Button { playback.next() } label: {
                    Image(systemName: "forward.fill").frame(width: 64, height: 64)
                }
                .accessibilityLabel(L.t("player.next"))
            }
            Spacer(minLength: 0)
            }
            .padding(M.space6)
            .frame(width: geo.size.width, height: geo.size.height)
        }
        .foregroundStyle(p.textPrimary)
        .background(p.bgBase.ignoresSafeArea())
        .sheet(isPresented: $showWave) { AutoWaveQuickSheet() }
        .sheet(isPresented: $showSound) { AutoSoundQuickSheet() }
        .sheet(isPresented: $showTune) { AutoTuneEntrySheet().environmentObject(playback) }
        .onAppear { app.setAutoScreenVisible(true) }
        .onDisappear { app.setAutoScreenVisible(false) }
    }

    private func close() {
        app.dismissAutoScreen()
        dismiss()
    }
}
#endif
