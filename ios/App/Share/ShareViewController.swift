import SwiftUI
import UniformTypeIdentifiers

final class ShareViewController: UIViewController {
    override func viewDidLoad() {
        super.viewDidLoad()
        guard let context = extensionContext else { return }
        let host = UIHostingController(rootView: BookmarkForm(context: context))
        addChild(host)
        view.addSubview(host.view)
        host.view.frame = view.bounds
        host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        host.didMove(toParent: self)
    }
}

private struct BookmarkForm: View {
    let context: NSExtensionContext
    @State private var title = ""
    @State private var link = ""
    @State private var editedTitle = false
    @State private var editedLink = false
    @State private var error: String?
    @State private var saved = false

    var body: some View {
        NavigationStack {
            Form {
                Section("Title") {
                    TextField("Title", text: Binding(get: {title}, set: {title = $0; editedTitle = true}), axis: .vertical)
                }
                Section("Link") {
                    TextField("https://", text: Binding(get: {link}, set: {link = $0; editedLink = true}), axis: .vertical)
                        .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                }
                if let error { Text(error).foregroundStyle(.red) }
            }
            .navigationTitle("Save to HamsterBase").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { context.cancelRequest(withError: CocoaError(.userCancelled)) }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") {
                        guard !saved, let url = webpageURL(link) else { return }
                        do {
                            try BookmarkQueue.append(url: url, title: title.trimmingCharacters(in: .whitespacesAndNewlines))
                            saved = true
                            context.completeRequest(returningItems: nil)
                        } catch { self.error = error.localizedDescription }
                    }.disabled(saved || webpageURL(link) == nil)
                }
            }
        }
        .task { await loadSharedLink() }
    }

    @MainActor private func loadSharedLink() async {
        let items = context.inputItems.compactMap { $0 as? NSExtensionItem }
        let providers = items.flatMap { $0.attachments ?? [] }
        var url: URL?
        var candidate = ""
        let detector = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue)
        for type in [UTType.propertyList, .url, .plainText] {
            for provider in providers where provider.hasItemConformingToTypeIdentifier(type.identifier) {
                let value = try? await provider.loadItem(forTypeIdentifier: type.identifier)
                if type == .propertyList, let plist = value as? [String: Any],
                   let result = plist[NSExtensionJavaScriptPreprocessingResultsKey] as? [String: Any],
                   let safariURL = webpageURL(result["href"] as? String) {
                    url = safariURL
                    candidate = result["title"] as? String ?? ""
                } else if type == .url, url == nil {
                    url = webpageURL((value as? URL)?.absoluteString ?? value as? String)
                } else if let text = value as? String, type == .plainText {
                    if let found = detector?.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)),
                       let detected = webpageURL(found.url?.absoluteString) {
                        url = url ?? detected
                        if candidate.isEmpty && url == detected {
                            candidate = (text as NSString).replacingCharacters(in: found.range, with: "").trimmingCharacters(in: .whitespacesAndNewlines)
                        }
                    } else if candidate.isEmpty { candidate = text.trimmingCharacters(in: .whitespacesAndNewlines) }
                }
            }
        }
        guard let url, !editedLink else { return }
        link = url.absoluteString
        if !editedTitle { title = candidate }
        if candidate.isEmpty, let found = await WebpageMetadata.title(url, timeout: 4),
           !editedTitle, link == url.absoluteString { title = found }
    }
}
