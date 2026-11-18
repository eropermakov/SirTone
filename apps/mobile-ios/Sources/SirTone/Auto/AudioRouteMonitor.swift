// The only Auto input that identifies an output: AVAudioSession's actual route, never BLE scan
// results. Notifications may originate off-main-thread; requesting `.main` plus @MainActor keeps
// all consumers serial (D-180, FR-AUTO-001/002).
#if canImport(SirToneCore)
import AVFoundation
import Foundation

enum AutoRouteTransport: String, Equatable {
    case carPlay
    case bluetooth
    case usb
    case wired
    case builtIn
    case other
}

struct AudioRouteSnapshot: Equatable {
    let generation: UInt64
    let transport: AutoRouteTransport
    let portID: String?
    let portName: String?
    let outputAvailable: Bool
    let changeReason: UInt?
    /// The output just disappeared was private/external, so Playback must not leak to speaker.
    let lostPrivateOutput: Bool
}

@MainActor
final class AudioRouteMonitor: ObservableObject {
    @Published private(set) var current: AudioRouteSnapshot
    private var generation: UInt64 = 0
    private var observer: NSObjectProtocol?

    init(session: AVAudioSession = .sharedInstance()) {
        current = Self.snapshot(
            session: session,
            generation: 0,
            reason: nil,
            lostPrivateOutput: false
        )
        observer = NotificationCenter.default.addObserver(
            forName: AVAudioSession.routeChangeNotification, object: session, queue: .main
        ) { [weak self, weak session] note in
            // Notification and route descriptions are Objective-C objects and therefore not
            // Sendable. Extract the small value facts before entering the main actor.
            let reason = note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt
            let previous = note.userInfo?[AVAudioSessionRouteChangePreviousRouteKey]
                as? AVAudioSessionRouteDescription
            let lostPrivate = reason == AVAudioSession.RouteChangeReason.oldDeviceUnavailable.rawValue
                && (previous?.outputs.contains(where: { autoPrivateOutput($0) }) ?? false)
            MainActor.assumeIsolated {
                guard let self, let session else { return }
                self.generation &+= 1
                self.current = Self.snapshot(
                    session: session,
                    generation: self.generation,
                    reason: reason,
                    lostPrivateOutput: lostPrivate
                )
            }
        }
    }

    private static func snapshot(
        session: AVAudioSession,
        generation: UInt64,
        reason: UInt?,
        lostPrivateOutput: Bool
    ) -> AudioRouteSnapshot {
        let output = session.currentRoute.outputs.first
        return AudioRouteSnapshot(
            generation: generation,
            transport: output.map { transport(for: $0.portType) } ?? .other,
            portID: output?.uid,
            portName: output?.portName,
            outputAvailable: output != nil,
            changeReason: reason,
            lostPrivateOutput: lostPrivateOutput
        )
    }

    private static func transport(for port: AVAudioSession.Port) -> AutoRouteTransport {
        switch port {
        case .carAudio: .carPlay
        case .bluetoothA2DP, .bluetoothHFP, .bluetoothLE: .bluetooth
        case .usbAudio: .usb
        case .headphones: .wired
        case .builtInReceiver, .builtInSpeaker: .builtIn
        default: .other
        }
    }
}

private func autoPrivateOutput(_ output: AVAudioSessionPortDescription) -> Bool {
    switch output.portType {
    case .carAudio, .bluetoothA2DP, .bluetoothHFP, .bluetoothLE, .headphones, .usbAudio:
        true
    default:
        false
    }
}
#endif
