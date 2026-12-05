#if canImport(SirToneCore)
import SirToneDesign
import SwiftUI

/// Basic P1 Garage: a person explicitly remembers or forgets a route; brand/model are not asked.
struct GarageView: View {
    @EnvironmentObject private var app: AppModel
    @Environment(\.palette) private var p
    @State private var renamingID: String?
    @State private var renameText = ""

    var body: some View {
        List {
            Section {
                if let name = app.autoRouteMonitor.current.portName, app.canRememberCurrentCar {
                    Text(verbatim: name)
                    Button(L.t("auto.garage.remember")) { app.rememberCurrentCar() }
                        .foregroundStyle(p.accent.text)
                } else {
                    Text(verbatim: L.t("auto.garage.no_route")).foregroundStyle(p.textSecondary)
                }
            } header: { Text(verbatim: L.t("auto.garage.current")) }
            Section(L.t("auto.garage.saved")) {
                if app.carProfiles.isEmpty { Text(verbatim: L.t("auto.garage.empty")) }
                ForEach(app.carProfiles, id: \.id) { profile in
                    HStack {
                        VStack(alignment: .leading) {
                            Text(verbatim: profile.displayName ?? L.t("auto.garage.unnamed"))
                            Text(verbatim: profile.matchers.first?.transport ?? "")
                                .font(.sirtone(Ty.caption, relativeTo: .caption)).foregroundStyle(p.textSecondary)
                        }
                        Spacer()
                        Toggle(L.t("auto.garage.autostart"), isOn: Binding(
                            get: { profile.autostartPolicy == "auto" },
                            set: { app.setCarProfileAutostart(profile.id, enabled: $0) }
                        ))
                        .labelsHidden()
                        Menu {
                            Toggle(L.t("auto.garage.screen"), isOn: Binding(
                                get: { profile.screenPolicy != "off" },
                                set: { app.setCarProfileScreen(profile.id, enabled: $0) }
                            ))
                            Toggle(L.t("auto.garage.tune"), isOn: Binding(
                                get: { profile.allowAutotuneSuggestion },
                                set: { app.setCarProfileAutoTune(profile.id, enabled: $0) }
                            ))
                        } label: {
                            Image(systemName: "slider.horizontal.3")
                        }
                        .accessibilityLabel(L.t("auto.garage.options"))
                        Button(L.t("auto.garage.rename")) {
                            renamingID = profile.id
                            renameText = profile.displayName ?? ""
                        }
                        Button(L.t("auto.garage.forget"), role: .destructive) { app.forgetCarProfile(profile.id) }
                    }
                }
            }
        }
        .scrollContentBackground(.hidden).background(p.bgLayer)
        .navigationTitle(L.t("auto.garage.title"))
        .task { await app.refreshCarProfiles() }
        .alert(L.t("auto.garage.rename"), isPresented: Binding(
            get: { renamingID != nil }, set: { if !$0 { renamingID = nil } }
        )) {
            TextField(L.t("auto.garage.name"), text: $renameText)
            Button(L.t("library.cancel"), role: .cancel) { renamingID = nil }
            Button(L.t("auto.garage.save")) {
                if let id = renamingID { app.renameCarProfile(id, name: renameText) }
                renamingID = nil
            }
        }
    }
}
#endif
