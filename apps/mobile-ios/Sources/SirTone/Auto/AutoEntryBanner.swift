#if canImport(SirToneCore)
import SirToneDesign
import SwiftUI

struct AutoEntryBanner: View {
    @EnvironmentObject private var app: AppModel
    @Environment(\.palette) private var p
    var body: some View {
        HStack {
            Text(verbatim: L.t("auto.entry.title"))
            Spacer()
            Button(action: app.acceptAutoOffer) {
                Text(verbatim: L.t("auto.entry.enable"))
            }
            Button(action: app.rejectAutoOffer) {
                Text(verbatim: L.t("auto.entry.not_now"))
            }
        }
        .padding(M.space3)
        .background(p.bgRaised, in: RoundedRectangle(cornerRadius: M.radiusLg))
        .padding(.horizontal, M.space3)
        .padding(.top, M.space2)
    }
}
#endif
