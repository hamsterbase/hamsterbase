import Foundation

func fileStatus(_ url: URL) throws -> stat? {
    var info = stat()
    if lstat(url.path, &info) == 0 { return info }
    if errno == ENOENT { return nil }
    throw POSIXError(POSIXErrorCode(rawValue: errno) ?? .EIO)
}

/// 打开后按描述符确认类型，目录、链接和特殊文件不能作为正文读取。
func openRegularFile(_ url: URL, writing: Bool = false) throws -> FileHandle {
    let flags = writing ? O_WRONLY | O_CREAT | O_TRUNC : O_RDONLY
    let fd = open(url.path, flags | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC, S_IRUSR | S_IWUSR)
    guard fd >= 0 else { throw POSIXError(POSIXErrorCode(rawValue: errno) ?? .EIO) }
    var info = stat()
    guard fstat(fd, &info) == 0, info.st_mode & S_IFMT == S_IFREG else {
        Darwin.close(fd)
        throw POSIXError(.EINVAL)
    }
    return FileHandle(fileDescriptor: fd, closeOnDealloc: true)
}

/// 文件操作由桥的串行队列调用，读写分段共用同一描述符。
final class PrivateFiles {
    let root = URL.applicationSupportDirectory.appendingPathComponent("HamsterBase", isDirectory: true)
    private let manager = FileManager.default
    private let partBytes = 192 * 1024
    private var readers = [String: FileHandle]()
    private var writers = [String: FileHandle]()

    private func isTemporary(_ name: String) -> Bool {
        name.range(of: #"^\..*tmp-[0-9a-fA-F-]{36}(-(in|out|capture\.webarchive))?$"#, options: .regularExpression) != nil
    }

    func resolve(_ path: String) throws -> URL {
        let parts = path.components(separatedBy: "/")
        guard let first = parts.first,
            first == "libraries" || first == "replicas"
                || (parts.count == 1 && (first == "state.json" || isTemporary(first)))
        else {
            throw POSIXError(.EINVAL)
        }
        var url = root
        for part in parts {
            guard !part.isEmpty, part != ".", part != "..", !part.contains("\\"), !part.contains("\0") else {
                throw POSIXError(.EINVAL)
            }
            url.appendPathComponent(part, isDirectory: false)
            if let info = try fileStatus(url), info.st_mode & S_IFMT == S_IFLNK { throw POSIXError(.ELOOP) }
        }
        return url
    }

    func readPart(path: String?, handle: String?) throws -> [String: Any] {
        let stream: FileHandle
        if let handle {
            guard let reader = readers.removeValue(forKey: handle) else { throw POSIXError(.EBADF) }
            stream = reader
        } else {
            guard let path else { throw POSIXError(.EINVAL) }
            let url = try resolve(path)
            do { stream = try openRegularFile(url) } catch let error as POSIXError where error.code == .ENOENT {
                return [:]
            }
        }
        var info = stat()
        guard fstat(stream.fileDescriptor, &info) == 0 else { throw POSIXError(.EIO) }
        let remaining = info.st_size - Int64(try stream.offset())
        guard remaining >= 0 else { throw POSIXError(.EIO) }
        let count = Int(min(remaining, Int64(partBytes)))
        let data = try stream.read(upToCount: count) ?? Data()
        guard !data.isEmpty || remaining == 0 else { throw POSIXError(.EIO) }
        var result: [String: Any] = ["size": remaining, "data": data.base64EncodedString()]
        if remaining > data.count {
            let id = handle ?? UUID().uuidString
            readers[id] = stream
            result["handle"] = id
        } else {
            try stream.close()
        }
        return result
    }

    func writePart(path: String?, handle: String?, base64: String, last: Bool) throws -> [String: Any] {
        guard base64.utf8.count <= partBytes / 3 * 4, let data = Data(base64Encoded: base64) else {
            throw POSIXError(.EINVAL)
        }
        let stream: FileHandle
        if let handle {
            guard let writer = writers.removeValue(forKey: handle) else { throw POSIXError(.EBADF) }
            stream = writer
        } else {
            guard let path else { throw POSIXError(.EINVAL) }
            let url = try resolve(path)
            try manager.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            stream = try openRegularFile(url, writing: true)
        }
        try stream.write(contentsOf: data)
        if last {
            try stream.close()
            return [:]
        }
        let id = handle ?? UUID().uuidString
        writers[id] = stream
        return ["handle": id]
    }

    func close(_ handle: String) throws {
        try readers.removeValue(forKey: handle)?.close()
        try writers.removeValue(forKey: handle)?.close()
    }

    func rename(_ source: String, to destination: String) throws {
        let from = try resolve(source)
        let to = try resolve(destination)
        guard from.deletingLastPathComponent().path == to.deletingLastPathComponent().path else {
            throw POSIXError(.EINVAL)
        }
        guard Darwin.rename(from.path, to.path) == 0 else {
            throw POSIXError(POSIXErrorCode(rawValue: errno) ?? .EIO)
        }
    }

    func remove(_ path: String) throws {
        let url = try resolve(path)
        if unlink(url.path) != 0 && errno != ENOENT { throw POSIXError(POSIXErrorCode(rawValue: errno) ?? .EIO) }
    }

    /// 系统文件选择器使用源文件名。临时目录随导出结束或下次启动清理。
    func prepareExport(id: String, fileName: String) throws -> URL {
        guard UUID(uuidString: id) != nil, !fileName.isEmpty, fileName != ".", fileName != "..",
            !fileName.contains("/"), !fileName.contains("\\"), !fileName.contains("\0")
        else { throw POSIXError(.EINVAL) }
        let source = try resolve(".tmp-" + id + "-in")
        let directory = try resolve(".tmp-" + id + "-out")
        guard let info = try fileStatus(source), info.st_mode & S_IFMT == S_IFREG else { throw POSIXError(.EINVAL) }
        try manager.createDirectory(at: directory, withIntermediateDirectories: false)
        do {
            let file = directory.appendingPathComponent(fileName)
            try manager.moveItem(at: source, to: file)
            return file
        } catch {
            try? manager.removeItem(at: directory)
            throw error
        }
    }

    private func children(_ directory: URL) throws -> [(url: URL, directory: Bool, size: Int64)] {
        guard let info = try fileStatus(directory) else { return [] }
        guard info.st_mode & S_IFMT == S_IFDIR else { throw POSIXError(.ENOTDIR) }
        return try manager.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil).compactMap { url in
            guard let info = try fileStatus(url) else { return nil }
            switch info.st_mode & S_IFMT {
            case S_IFDIR: return (url, true, 0)
            case S_IFREG: return (url, false, info.st_size)
            default: throw POSIXError(.EINVAL)
            }
        }
    }

    func entries(_ path: String) throws -> [[String: String]] {
        try children(resolve(path)).map {
            ["name": $0.url.lastPathComponent, "kind": $0.directory ? "directory" : "file"]
        }
    }

    func size(_ directory: URL) throws -> Int64 {
        try children(directory).reduce(0) { try $0 + ($1.directory ? size($1.url) : $1.size) }
    }

    func removeTree(_ path: String) throws {
        guard path.contains("/") else { throw POSIXError(.EINVAL) }
        let url = try resolve(path)
        guard let info = try fileStatus(url) else { return }
        guard info.st_mode & S_IFMT == S_IFDIR else { throw POSIXError(.ENOTDIR) }
        try manager.removeItem(at: url)
    }

    func cleanTemporaryFiles() throws {
        readers.removeAll()
        writers.removeAll()
        var directory = root
        if let info = try fileStatus(directory), info.st_mode & S_IFMT != S_IFDIR { throw POSIXError(.ENOTDIR) }
        try manager.createDirectory(at: directory, withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try directory.setResourceValues(values)
        func clean(_ directory: URL) throws {
            for entry in try children(directory) {
                if isTemporary(entry.url.lastPathComponent) {
                    try manager.removeItem(at: entry.url)
                } else if entry.directory {
                    try clean(entry.url)
                }
            }
        }
        for name in ["libraries", "replicas"] { try clean(resolve(name)) }
        for name in try manager.contentsOfDirectory(atPath: root.path) where isTemporary(name) { try remove(name) }
    }
}
