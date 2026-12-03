#if canImport(SirToneCore)
import SwiftUI
import SirToneDesign
#if canImport(MessageUI)
@preconcurrency import MessageUI
#endif

struct FeedbackView: View {
    @Environment(\.palette) private var p
    @Environment(\.openURL) private var openURL
    // Keep the draft if the person cancels in Mail or restarts the app.
    @AppStorage("feedback.draft.kind") private var kind = "bug"
    @AppStorage("feedback.draft.message") private var message = ""
    @AppStorage("feedback.draft.email") private var email = ""
    @AppStorage("feedback.draft.include-diagnostics") private var includeDiagnostics = false
    @State private var sending = false
    @State private var result = ""
    @State private var export: DiagnosticReport?
    @State private var mailDraft: FeedbackMailDraft?
    @State private var confirmDiagnosticsReset = false

    var body: some View {
        Form {
            Section {
                Picker(L.t("feedback.kind"), selection: $kind) {
                    ForEach(["bug", "suggestion", "question", "other"], id: \.self) { item in
                        Text(verbatim: L.t("feedback.kind.\(item)")).tag(item)
                    }
                }
                TextEditor(text: $message)
                    .frame(minHeight: 120)
                    .accessibilityLabel(L.t("feedback.description"))
                TextField(L.t("feedback.email"), text: $email)
                    .textInputAutocapitalization(.never).keyboardType(.emailAddress).textContentType(.emailAddress)
            } header: { Text(verbatim: L.t("feedback.request")) }

            Section {
                Toggle(L.t("feedback.attach"), isOn: $includeDiagnostics).tint(p.accent.fill)
                Text(verbatim: L.t("feedback.attach_hint"))
                    .font(.sirtone(Ty.caption, relativeTo: .caption)).foregroundStyle(p.textSecondary)
                Button(L.t("feedback.save_report")) { exportReport() }
                    .disabled(sending).foregroundStyle(p.accent.text)
                Button(L.t("feedback.reset_diagnostics"), role: .destructive) {
                    confirmDiagnosticsReset = true
                }
                .disabled(sending)
                if let export {
                    ShareLink(item: export.url) { Text(verbatim: L.t("feedback.share_report")) }
                }
            } header: { Text(verbatim: L.t("feedback.technical")) }

            Section {
                Button(sending ? L.t("feedback.mail_preparing") : L.t("feedback.mail_open")) { prepareMail() }
                    .disabled(sending || message.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    .foregroundStyle(p.accent.text)
                if !result.isEmpty { Text(verbatim: result).foregroundStyle(p.textSecondary) }
            }
        }
        .font(.sirtone(Ty.body)).scrollContentBackground(.hidden).background(p.bgLayer)
        .navigationTitle(L.t("feedback.title")).navigationBarTitleDisplayMode(.inline)
        .task { await Diagnostics.shared.start() }
        .confirmationDialog(
            L.t("feedback.reset_diagnostics_confirm"),
            isPresented: $confirmDiagnosticsReset,
            titleVisibility: .visible,
        ) {
            Button(L.t("feedback.reset_diagnostics"), role: .destructive) { resetDiagnostics() }
        }
        #if canImport(MessageUI)
        .sheet(item: $mailDraft) { draft in
            MailComposer(draft: draft)
        }
        #endif
    }

    private var canSendMail: Bool {
        #if canImport(MessageUI)
        MFMailComposeViewController.canSendMail()
        #else
        false
        #endif
    }

    private func exportReport() {
        Task {
            do { export = try await Diagnostics.shared.exportReport(userMessage: message) }
            catch { result = L.t("feedback.export_failed") }
        }
    }

    private func prepareMail() {
        sending = true; result = ""
        let draftMessage = message.trimmingCharacters(in: .whitespacesAndNewlines)
        let draftEmail = email.trimmingCharacters(in: .whitespacesAndNewlines)
        let draftKind = kind
        let attach = includeDiagnostics
        Task {
            defer { sending = false }
            do {
                let report: DiagnosticReport? = if attach {
                    try await Diagnostics.shared.exportReport(userMessage: draftMessage)
                } else {
                    nil
                }
                if let report { export = report }
                let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
                let subject = "[SIRTONE] [\(draftKind.uppercased())] [iOS] [\(version)]" + (report.map { " [\($0.reportID)]" } ?? "")
                let body = L.t("feedback.mail_body", draftMessage, draftEmail.isEmpty ? L.t("feedback.no_email") : draftEmail)
                if canSendMail {
                    let attachment = try report.map { try Data(contentsOf: $0.url) }
                    mailDraft = FeedbackMailDraft(subject: subject, body: body, attachment: attachment, filename: report?.url.lastPathComponent)
                } else {
                    var components = URLComponents()
                    components.scheme = "mailto"
                    components.path = FeedbackMailDraft.recipient
                    components.queryItems = [URLQueryItem(name: "subject", value: subject), URLQueryItem(name: "body", value: body)]
                    components.percentEncodedQuery = components.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
                    guard let url = components.url else {
                        result = L.t("feedback.mail_unavailable", FeedbackMailDraft.recipient)
                        return
                    }
                    openURL(url) { accepted in
                        if !accepted {
                            result = L.t("feedback.mail_unavailable", FeedbackMailDraft.recipient)
                        } else if report != nil {
                            result = L.t("feedback.mail_attach_manually")
                        }
                    }
                }
            } catch { result = L.t("feedback.export_failed") }
        }
    }

    private func resetDiagnostics() {
        Task {
            await Diagnostics.shared.resetIdentityAndData()
            export = nil
            result = L.t("feedback.reset_diagnostics_done")
        }
    }
}

private struct FeedbackMailDraft: Identifiable {
    static let recipient = "sir.kov.mail@gmail.com"
    let id = UUID()
    let subject: String
    let body: String
    let attachment: Data?
    let filename: String?
}

#if canImport(MessageUI)
private struct MailComposer: UIViewControllerRepresentable {
    let draft: FeedbackMailDraft
    @Environment(\.dismiss) private var dismiss

    func makeUIViewController(context: Context) -> MFMailComposeViewController {
        let view = MFMailComposeViewController()
        view.mailComposeDelegate = context.coordinator
        view.setToRecipients([FeedbackMailDraft.recipient])
        view.setSubject(draft.subject)
        view.setMessageBody(draft.body, isHTML: false)
        if let data = draft.attachment, let filename = draft.filename {
            view.addAttachmentData(data, mimeType: "application/zip", fileName: filename)
        }
        return view
    }
    func updateUIViewController(_: MFMailComposeViewController, context _: Context) {}
    func makeCoordinator() -> Coordinator { Coordinator(dismiss: dismiss) }
    final class Coordinator: NSObject, @preconcurrency MFMailComposeViewControllerDelegate {
        let dismiss: DismissAction
        init(dismiss: DismissAction) { self.dismiss = dismiss }
        @MainActor
        func mailComposeController(_: MFMailComposeViewController, didFinishWith _: MFMailComposeResult, error _: Error?) { dismiss() }
    }
}
#endif
#endif
