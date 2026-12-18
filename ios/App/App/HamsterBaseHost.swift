import Capacitor
import StoreKit
import UIKit

extension CAPPluginCall {
    fileprivate func string(_ key: String) throws -> String {
        guard let value = getString(key) else { throw POSIXError(.EINVAL) }
        return value
    }
}

@objc(HamsterBaseHost)
final class HamsterBaseHost: CAPPlugin, CAPBridgedPlugin, UIDocumentPickerDelegate {
    let identifier = "HamsterBaseHost"
    let jsName = "HamsterBaseHost"
    let pluginMethods: [CAPPluginMethod] = [
        "info", "searchIndex", "readBatteryLevel", "setSystemBarsAppearance", "readFile", "writeFile", "closeFile", "rename",
        "remove", "readdir", "size", "removeTree", "cleanTemporaryFiles", "request", "abort",
        "readClipboard", "copyText", "fetchUrlMetadata", "captureWebpage", "pendingBookmarks", "removeBookmark",
        "openExternal", "exportFile", "detectLegacyData", "exportLegacyData", "cancelLegacyDataExport", "deleteLegacyData",
    ].map { CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise) }

    private let files = PrivateFiles()
    private lazy var http = NativeHTTP(files: files)
    private let legacy = LegacyDataExporter()
    private let fileQueue = DispatchQueue(label: "com.hamsterbase.ios.files", qos: .userInitiated)
    private let searchQueue = DispatchQueue(label: "com.hamsterbase.ios.search", qos: .utility)
    private var fileExport: (picker: UIDocumentPickerViewController, file: URL, call: CAPPluginCall)?

    deinit { http.invalidate() }

    @objc func info(_ call: CAPPluginCall) {
        #if DEBUG
            let debug = true
        #else
            let debug = false
        #endif
        Task { @MainActor in
            let storefront = await Storefront.current
            call.resolve([
                "debug": debug, "isIPad": UIDevice.current.userInterfaceIdiom == .pad,
                "hideTranslationEntries": storefront?.countryCode == "CHN",
                "version": Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "",
            ])
        }
    }

    @objc func readBatteryLevel(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let device = UIDevice.current
            let monitoring = device.isBatteryMonitoringEnabled
            if !monitoring { device.isBatteryMonitoringEnabled = true }
            defer { if !monitoring { device.isBatteryMonitoringEnabled = false } }
            let level = device.batteryLevel
            guard (0...1).contains(level) else {
                call.resolve([:])
                return
            }
            call.resolve(["percent": Int((level * 100).rounded())])
        }
    }

    @objc func setSystemBarsAppearance(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            (self.bridge?.viewController as? HostViewController)?.syncAppearance(
                lightBackground: call.getBool("lightBackground") == true,
                themePreference: call.getString("themePreference"),
                hideStatusBar: call.getBool("hideStatusBar") == true)
            call.resolve()
        }
    }

    private func file(_ call: CAPPluginCall, _ action: @escaping (PrivateFiles) throws -> [String: Any]) {
        fileQueue.async {
            do { call.resolve(try action(self.files)) } catch {
                call.reject("Private file operation failed", "IO", error)
            }
        }
    }

    @objc func searchIndex(_ call: CAPPluginCall) {
        searchQueue.async {
            do {
                let id = try call.string("libraryId")
                let op = try call.string("op")
                guard UUID(uuidString: id) != nil, op != "schema",
                      let resources = Bundle.main.resourceURL?.appendingPathComponent("search-data"),
                      let commands = try JSONSerialization.jsonObject(with: Data(contentsOf:
                        resources.appendingPathComponent("commands.json"))) as? [String: [String]],
                      let schema = commands["schema"], let statements = commands[op]
                else { throw POSIXError(.EINVAL) }
                let db = try self.files.resolve("replicas/\(id)/search-v1.sqlite")
                try FileManager.default.createDirectory(at: db.deletingLastPathComponent(), withIntermediateDirectories: true)
                let sql = (schema + ["BEGIN"] + statements + ["COMMIT"]).joined(separator: ";")
                let dict = op == "find" ? resources.appendingPathComponent("dict").path : ""
                guard let result = hb_search_execute(db.path, dict, sql, try call.string("input"))
                else { throw POSIXError(.ENOMEM) }
                defer { hb_search_free(result) }
                let rows = String(cString: result)
                if rows.hasPrefix("!") { call.reject(String(rows.dropFirst())) }
                else { call.resolve(["rows": rows]) }
            } catch { call.reject("Local search failed", "IO", error) }
        }
    }

    @objc func readFile(_ call: CAPPluginCall) {
        file(call) { try $0.readPart(path: call.getString("path"), handle: call.getString("handle")) }
    }

    @objc func writeFile(_ call: CAPPluginCall) {
        file(call) {
            try $0.writePart(
                path: call.getString("path"), handle: call.getString("handle"),
                base64: call.string("data"), last: call.getBool("last") == true)
        }
    }

    @objc func closeFile(_ call: CAPPluginCall) {
        file(call) {
            try $0.close(call.string("handle"))
            return [:]
        }
    }

    @objc func rename(_ call: CAPPluginCall) {
        file(call) {
            try $0.rename(call.string("source"), to: call.string("destination"))
            return [:]
        }
    }

    @objc func remove(_ call: CAPPluginCall) {
        file(call) {
            try $0.remove(call.string("path"))
            return [:]
        }
    }

    @objc func readdir(_ call: CAPPluginCall) {
        file(call) { ["entries": try $0.entries(call.string("path"))] }
    }

    @objc func size(_ call: CAPPluginCall) {
        file(call) { ["bytes": try $0.size($0.resolve(call.string("path")))] }
    }

    @objc func removeTree(_ call: CAPPluginCall) {
        file(call) {
            try $0.removeTree(call.string("path"))
            return [:]
        }
    }

    @objc func cleanTemporaryFiles(_ call: CAPPluginCall) {
        file(call) {
            try $0.cleanTemporaryFiles()
            return [:]
        }
    }

    @objc func request(_ call: CAPPluginCall) { http.request(call) }

    @objc func abort(_ call: CAPPluginCall) {
        if let id = call.getString("id") { http.abort(id) }
        call.resolve()
    }

    @objc func readClipboard(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let board = UIPasteboard.general
            let token = String(board.changeCount)
            if call.getString("previous") == token { call.resolve(); return }
            if call.getBool("manual") == true {
                call.resolve(["token": token, "text": board.string ?? board.url?.absoluteString ?? ""])
                return
            }
            board.detectPatterns(for: [UIPasteboard.DetectionPattern.probableWebURL]) { result in
                DispatchQueue.main.async {
                    guard String(board.changeCount) == token else { call.resolve(); return }
                    guard (try? result.get().contains(.probableWebURL)) == true else {
                        call.resolve(["token": token]); return
                    }
                    call.resolve(["token": token, "text": board.string ?? board.url?.absoluteString ?? ""])
                }
            }
        }
    }

    @objc func copyText(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            UIPasteboard.general.string = call.getString("text")
            call.resolve(["token": String(UIPasteboard.general.changeCount)])
        }
    }

    @objc func fetchUrlMetadata(_ call: CAPPluginCall) {
        guard let url = webpageURL(call.getString("url")) else { call.reject("Invalid URL"); return }
        Task { call.resolve(["title": await WebpageMetadata.title(url, timeout: 3.5) ?? ""]) }
    }

    @objc func captureWebpage(_ call: CAPPluginCall) {
        guard let url = webpageURL(call.getString("url")) else { call.reject("Invalid URL"); return }
        DispatchQueue.main.async {
            guard let presenter = self.bridge?.viewController, presenter.presentedViewController == nil else {
                call.reject("Cannot present capture"); return
            }
            do {
                let file = try self.files.resolve(".tmp-\(UUID().uuidString)-capture.webarchive")
                try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
                let controller = WebpageCaptureController(url: url, destination: file,
                    labels: call.getObject("labels") as? [String: String] ?? [:],
                    colors: call.getObject("colors") as? [String: String] ?? [:], dark: call.getBool("dark") == true) { result in
                    switch result {
                    case .success(let value): call.resolve(value)
                    case .failure(let error): call.reject(error.localizedDescription, "IO", error)
                    }
                }
                presenter.present(controller, animated: true)
            } catch { call.reject(error.localizedDescription, "IO", error) }
        }
    }

    @objc func pendingBookmarks(_ call: CAPPluginCall) {
        file(call) { _ in ["items": try BookmarkQueue.pending()] }
    }

    @objc func removeBookmark(_ call: CAPPluginCall) {
        file(call) { _ in try BookmarkQueue.acknowledge(call.string("name")); return [:] }
    }

    @objc func openExternal(_ call: CAPPluginCall) {
        guard let value = call.getString("url"), let url = URL(string: value),
            ["https", "http"].contains(url.scheme?.lowercased()), url.host?.isEmpty == false
        else {
            call.reject("Invalid external URL")
            return
        }
        DispatchQueue.main.async {
            UIApplication.shared.open(url, options: [:]) { opened in
                if opened { call.resolve() } else { call.reject("Cannot open browser") }
            }
        }
    }

    @objc func detectLegacyData(_ call: CAPPluginCall) { legacy.detect(call) }

    @objc func exportFile(_ call: CAPPluginCall) {
        fileQueue.async {
            do {
                let file = try self.files.prepareExport(id: call.string("id"), fileName: call.string("fileName"))
                DispatchQueue.main.async {
                    guard self.fileExport == nil, let presenter = self.bridge?.viewController,
                        presenter.viewIfLoaded?.window != nil, presenter.presentedViewController == nil
                    else {
                        self.fileQueue.async { try? FileManager.default.removeItem(at: file.deletingLastPathComponent()) }
                        call.reject("Cannot present file picker")
                        return
                    }
                    let picker = UIDocumentPickerViewController(forExporting: [file], asCopy: true)
                    picker.delegate = self
                    self.fileExport = (picker, file, call)
                    presenter.present(picker, animated: true)
                }
            } catch { call.reject("Cannot prepare file", "IO", error) }
        }
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        finishExport(controller, saved: false)
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        finishExport(controller, saved: !urls.isEmpty)
    }

    private func finishExport(_ controller: UIDocumentPickerViewController, saved: Bool) {
        guard let export = fileExport, export.picker === controller else { return }
        fileExport = nil
        fileQueue.async {
            try? FileManager.default.removeItem(at: export.file.deletingLastPathComponent())
            export.call.resolve(["saved": saved])
        }
    }

    @objc func exportLegacyData(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let presenter = self.bridge?.viewController else {
                call.reject("No active window")
                return
            }
            self.legacy.start(call, presenter: presenter) { progress in
                DispatchQueue.main.async { self.notifyListeners("legacyExportProgress", data: progress) }
            }
        }
    }

    @objc func cancelLegacyDataExport(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.legacy.cancel()
            call.resolve()
        }
    }

    @objc func deleteLegacyData(_ call: CAPPluginCall) {
        DispatchQueue.main.async { self.legacy.delete(call) }
    }
}
