import Capacitor
import UIKit

/// 主线程管理系统文件选择器。导出、删除互斥，压缩和清理源目录在后台执行。
final class LegacyDataExporter: NSObject, UIDocumentPickerDelegate {
    private let database = LegacyDatabase()
    private let worker = DispatchQueue(label: "com.hamsterbase.ios.legacy", qos: .utility)
    private let staging = FileManager.default.temporaryDirectory.appendingPathComponent(
        "HamsterBaseLegacyExport", isDirectory: true)
    private var pending: CAPPluginCall?
    private var cancellation: Progress?
    private var result: [String: Any]?
    private weak var picker: UIDocumentPickerViewController?
    private var deleting = false

    override init() {
        super.init()
        // 应用在系统文件选择器中被终止时，收回上次的临时归档。
        try? FileManager.default.removeItem(at: staging)
    }

    func detect(_ call: CAPPluginCall) {
        worker.async {
            do { call.resolve(["exists": try self.database.exists()]) } catch {
                call.reject("Cannot inspect legacy data", "IO")
            }
        }
    }

    func delete(_ call: CAPPluginCall) {
        guard pending == nil, !deleting else {
            call.reject("Another legacy operation is in progress")
            return
        }
        deleting = true
        worker.async {
            let result = Result { try self.database.delete() }
            DispatchQueue.main.async {
                self.deleting = false
                switch result {
                case .success: call.resolve()
                case .failure: call.reject("Cannot delete legacy data", "IO")
                }
            }
        }
    }

    func start(_ call: CAPPluginCall, presenter: UIViewController, progress: @escaping ([String: Any]) -> Void) {
        guard pending == nil, !deleting else {
            call.reject("Another legacy operation is in progress")
            return
        }
        pending = call
        let cancellation = Progress(totalUnitCount: 0)
        self.cancellation = cancellation
        let archive = staging.appendingPathComponent("hamsterbase-legacy-data.zip")
        worker.async {
            let prepared = Result {
                try FileManager.default.createDirectory(at: self.staging, withIntermediateDirectories: true)
                return try self.database.archive(to: archive, cancellation: cancellation, report: progress)
            }
            DispatchQueue.main.async {
                if cancellation.isCancelled {
                    self.finish(["status": "cancelled"])
                } else if case .success(let result) = prepared, presenter.viewIfLoaded?.window != nil,
                    presenter.presentedViewController == nil
                {
                    self.result = result
                    let picker = UIDocumentPickerViewController(forExporting: [archive], asCopy: true)
                    picker.delegate = self
                    self.picker = picker
                    presenter.present(picker, animated: true)
                } else {
                    self.finish(nil)
                }
            }
        }
    }

    func cancel() {
        cancellation?.cancel()
        if let picker {
            picker.dismiss(animated: true)
            finish(["status": "cancelled"])
        }
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        guard controller === picker else { return }
        finish(["status": "cancelled"])
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        guard controller === picker else { return }
        finish(urls.isEmpty ? nil : result)
    }

    private func finish(_ outcome: [String: Any]?) {
        let call = pending
        picker = nil
        pending = nil
        result = nil
        cancellation = nil
        try? FileManager.default.removeItem(at: staging)
        if let outcome { call?.resolve(outcome) } else { call?.reject("Cannot export legacy data", "IO") }
    }
}
