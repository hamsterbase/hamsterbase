import Foundation

struct SharedBookmark: Codable {
    let url: String
    let title: String
    let createdAt: Int64
}

enum BookmarkQueue {
    private static func groupDirectory() throws -> URL {
        guard let group = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: "group.hamsterbase.share") else {
            throw CocoaError(.fileNoSuchFile)
        }
        return group
    }

    private static func directory(in group: URL) throws -> URL {
        #if DEBUG
        let environment = "debug"
        #else
        let environment = "release"
        #endif
        var directory = group.appendingPathComponent("pending-imports/\(environment)", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try directory.setResourceValues(values)
        return directory
    }

    static func append(url: URL, title: String) throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        let file = try directory(in: groupDirectory()).appendingPathComponent("\(now)-\(UUID().uuidString).json")
        try JSONEncoder().encode(SharedBookmark(url: url.absoluteString, title: title, createdAt: now))
            .write(to: file, options: .atomic)
    }

    private static func isQueueFile(_ name: String) -> Bool {
        name.range(of: #"^[0-9]+-[a-fA-F0-9-]{36}\.json\z"#, options: .regularExpression) != nil
    }

    #if !DEBUG
    // 旧版 Safari 分享扩展直接写入 App Group 根目录，文件名和载荷都使用 Unix 秒。
    private struct LegacyBookmark: Decodable {
        let type: String
        let url: String
        let title: String
        let timestamp: String
    }

    private static func isLegacyFile(_ name: String) -> Bool {
        name.range(of: #"^bookmark-[0-9]+\.json\z"#, options: .regularExpression) != nil
    }

    private static func readLegacyBookmark(_ file: URL) -> SharedBookmark? {
        guard (try? file.resourceValues(forKeys: [.fileResourceTypeKey]))?.fileResourceType == .regular,
              let data = try? Data(contentsOf: file),
              let legacy = try? JSONDecoder().decode(LegacyBookmark.self, from: data),
              legacy.type == "bookmark", let url = webpageURL(legacy.url),
              let seconds = Int64(legacy.timestamp), (0...Int64.max / 1000).contains(seconds)
        else { return nil }
        return SharedBookmark(url: url.absoluteString, title: legacy.title, createdAt: seconds * 1000)
    }
    #endif

    static func pending() throws -> [[String: Any]] {
        let group = try groupDirectory()
        let files = try FileManager.default.contentsOfDirectory(at: directory(in: group), includingPropertiesForKeys: nil,
                                                                options: .skipsHiddenFiles)
        var items = try files.filter { isQueueFile($0.lastPathComponent) }.map { file in
            (name: file.lastPathComponent, bookmark: try JSONDecoder().decode(SharedBookmark.self, from: Data(contentsOf: file)))
        }
        #if !DEBUG
        let legacyFiles = try FileManager.default.contentsOfDirectory(at: group, includingPropertiesForKeys: [.fileResourceTypeKey],
                                                                      options: .skipsHiddenFiles)
        for file in legacyFiles where isLegacyFile(file.lastPathComponent) {
            if let bookmark = readLegacyBookmark(file) { items.append((file.lastPathComponent, bookmark)) }
        }
        #endif
        return items.sorted { ($0.bookmark.createdAt, $0.name) < ($1.bookmark.createdAt, $1.name) }.map { name, item in
            ["name": name, "url": item.url, "title": item.title, "createdAt": item.createdAt]
        }
    }

    static func acknowledge(_ name: String) throws {
        #if !DEBUG
        if isLegacyFile(name) {
            let file = try groupDirectory().appendingPathComponent(name)
            guard readLegacyBookmark(file) != nil else { throw CocoaError(.fileReadInvalidFileName) }
            try FileManager.default.removeItem(at: file)
            return
        }
        #endif
        guard isQueueFile(name) else { throw CocoaError(.fileReadInvalidFileName) }
        try FileManager.default.removeItem(at: directory(in: groupDirectory()).appendingPathComponent(name))
    }
}
