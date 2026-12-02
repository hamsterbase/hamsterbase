import Foundation

struct SharedBookmark: Codable {
    let url: String
    let title: String
    let createdAt: Int64
}

enum BookmarkQueue {
    private static func directory() throws -> URL {
        let manager = FileManager.default
        guard let group = manager.containerURL(forSecurityApplicationGroupIdentifier: "group.hamsterbase.share") else {
            throw CocoaError(.fileNoSuchFile)
        }
        #if DEBUG
        let environment = "debug"
        #else
        let environment = "release"
        #endif
        var directory = group.appendingPathComponent("pending-imports/\(environment)", isDirectory: true)
        try manager.createDirectory(at: directory, withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try directory.setResourceValues(values)
        return directory
    }

    static func append(url: URL, title: String) throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        let file = try directory().appendingPathComponent("\(now)-\(UUID().uuidString).json")
        try JSONEncoder().encode(SharedBookmark(url: url.absoluteString, title: title, createdAt: now))
            .write(to: file, options: .atomic)
    }

    static func pending() throws -> [[String: Any]] {
        let files = try FileManager.default.contentsOfDirectory(at: directory(), includingPropertiesForKeys: nil,
                                                                options: .skipsHiddenFiles)
        return try files.filter { $0.pathExtension == "json" }.sorted { $0.lastPathComponent < $1.lastPathComponent }.map {
            let item = try JSONDecoder().decode(SharedBookmark.self, from: Data(contentsOf: $0))
            return ["name": $0.lastPathComponent, "url": item.url, "title": item.title, "createdAt": item.createdAt]
        }
    }

    static func acknowledge(_ name: String) throws {
        guard name.range(of: #"^\d+-[a-fA-F0-9-]{36}\.json$"#, options: .regularExpression) != nil else {
            throw CocoaError(.fileReadInvalidFileName)
        }
        try FileManager.default.removeItem(at: directory().appendingPathComponent(name))
    }
}
