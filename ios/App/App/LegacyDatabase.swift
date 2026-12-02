import Foundation
import ZIPFoundation

/// 旧 iOS 版 rn_bridge.app.datadir() 指向 Documents。源目录不能由页面指定。
struct LegacyDatabase {
    let root = URL.documentsDirectory.appendingPathComponent("database", isDirectory: true)
    private let manager = FileManager.default

    private func isDirectory(_ url: URL) throws -> Bool {
        try fileStatus(url).map { $0.st_mode & S_IFMT == S_IFDIR } ?? false
    }

    /// 两次遍历共用筛选逻辑。检测资料时遇到第一个普通文件即可返回。
    @discardableResult
    private func walk(_ visit: (URL, String, stat) throws -> Bool) throws -> Bool {
        guard try isDirectory(root),
            try isDirectory(root.appendingPathComponent("workspace"))
                || isDirectory(root.appendingPathComponent("config"))
        else { return false }
        var failure: Error?
        guard
            let entries = manager.enumerator(
                at: root, includingPropertiesForKeys: [],
                errorHandler: { _, error in
                    failure = error
                    return false
                })
        else { throw POSIXError(.EIO) }
        for case let url as URL in entries {
            let relative = url.pathComponents.dropFirst(root.pathComponents.count).joined(separator: "/")
            if relative == "tmpdir" {
                entries.skipDescendants()
                continue
            }
            guard let info = try fileStatus(url) else { continue }
            switch info.st_mode & S_IFMT {
            case S_IFDIR, S_IFREG:
                if try visit(url, relative, info) { return true }
            default:
                entries.skipDescendants()
            }
        }
        if let failure { throw failure }
        return false
    }

    func exists() throws -> Bool { try walk { _, _, info in info.st_mode & S_IFMT == S_IFREG } }

    func delete() throws {
        guard try exists() else { return }
        try manager.removeItem(at: root)
    }

    func archive(to destination: URL, cancellation: Progress, report: ([String: Any]) -> Void) throws -> [String:
        Any]
    {
        func check() throws { if cancellation.isCancelled { throw CancellationError() } }
        var totalBytes: Int64 = 0
        var totalFiles = 0
        var bytes: Int64 = 0
        var files = 0
        var lastUpdate = Date.distantPast
        func progress(_ phase: String) {
            report([
                "phase": phase, "processedBytes": bytes, "processedFiles": files,
                "totalBytes": totalBytes, "totalFiles": totalFiles,
            ])
            lastUpdate = Date()
        }
        progress("preparing")
        try walk { _, _, info in
            try check()
            if info.st_mode & S_IFMT == S_IFREG {
                totalFiles += 1
                totalBytes += info.st_size
            }
            return false
        }
        guard totalFiles > 0 else { throw POSIXError(.ENOENT) }
        let zip = try Archive(url: destination, accessMode: .create)
        progress("exporting")
        try walk { url, relative, info in
            try check()
            if info.st_mode & S_IFMT == S_IFDIR {
                try zip.addEntry(with: relative + "/", type: .directory, uncompressedSize: Int64(0)) { _, _ in
                    Data()
                }
            } else {
                let stream = try openRegularFile(url)
                defer { try? stream.close() }
                try zip.addEntry(
                    with: relative, type: .file, uncompressedSize: info.st_size, compressionMethod: .deflate,
                    bufferSize: 64 * 1024
                ) { _, count in
                    try check()
                    let data = try stream.read(upToCount: count) ?? Data()
                    guard data.count == count else { throw POSIXError(.EIO) }
                    bytes += Int64(count)
                    if Date().timeIntervalSince(lastUpdate) >= 0.2 { progress("exporting") }
                    return data
                }
                files += 1
            }
            return false
        }
        try check()
        guard bytes == totalBytes, files == totalFiles else { throw POSIXError(.EIO) }
        progress("exporting")
        return ["status": "completed", "bytes": bytes, "files": files]
    }
}
