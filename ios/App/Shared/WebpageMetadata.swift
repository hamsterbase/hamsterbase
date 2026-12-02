import Foundation
import CoreFoundation

func webpageURL(_ value: String?) -> URL? {
    guard let value, let url = URL(string: value.trimmingCharacters(in: .whitespacesAndNewlines)),
          ["http", "https"].contains(url.scheme?.lowercased()), url.host?.isEmpty == false else { return nil }
    return url
}

private final class MetadataRedirects: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    private var remaining = 5
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) {
        guard remaining > 0, webpageURL(request.url?.absoluteString) != nil else {
            completionHandler(nil)
            return
        }
        remaining -= 1
        completionHandler(request)
    }
}

enum WebpageMetadata {
    private static func match(_ pattern: String, _ string: String) -> String? {
        guard let regex = try? NSRegularExpression(pattern: pattern, options: [.caseInsensitive, .dotMatchesLineSeparators]),
              let result = regex.firstMatch(in: string, range: NSRange(string.startIndex..., in: string)),
              let range = Range(result.range(at: 1), in: string) else { return nil }
        return String(string[range])
    }

    static func title(_ url: URL, timeout: TimeInterval) async -> String? {
        let config = URLSessionConfiguration.ephemeral
        config.httpShouldSetCookies = false
        config.httpCookieStorage = nil
        config.urlCredentialStorage = nil
        config.urlCache = nil
        config.timeoutIntervalForRequest = timeout
        config.timeoutIntervalForResource = timeout
        let session = URLSession(configuration: config, delegate: MetadataRedirects(), delegateQueue: nil)
        defer { session.invalidateAndCancel() }
        do {
            let (stream, response) = try await session.bytes(from: url)
            guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode),
                  ["text/html", "application/xhtml+xml"].contains(response.mimeType?.lowercased()) else { return nil }
            var data = Data()
            for try await byte in stream {
                data.append(byte)
                if data.count == 128 * 1024 { break }
                if byte == 62 && data.suffix(8).elementsEqual("</title>".utf8) { break }
            }
            let prefix = String(decoding: data.prefix(4096), as: UTF8.self)
            let charset = response.textEncodingName ?? match(#"<meta\b[^>]*?charset\s*=\s*["']?([^\s"'/>;]+)"#, prefix)
            var encodings: [String.Encoding] = []
            for name in [charset, "utf-8", "gb18030", "big5", "windows-1252"].compactMap({ $0 }) {
                let encoding = CFStringConvertIANACharSetNameToEncoding(name as CFString)
                if encoding != kCFStringEncodingInvalidId {
                    encodings.append(.init(rawValue: CFStringConvertEncodingToNSStringEncoding(encoding)))
                }
            }
            guard let html = encodings.lazy.compactMap({ String(data: data, encoding: $0) }).first,
                  var title = match(#"<title\b[^>]*>(.*?)</title\s*>"#, html) else { return nil }
            for (entity, char) in [("&lt;", "<"), ("&gt;", ">"), ("&quot;", "\""), ("&#39;", "'"), ("&apos;", "'"), ("&nbsp;", " "), ("&amp;", "&")] {
                title = title.replacingOccurrences(of: entity, with: char)
            }
            return title.split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
        } catch { return nil }
    }
}
