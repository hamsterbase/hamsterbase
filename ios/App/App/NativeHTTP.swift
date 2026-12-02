import Capacitor
import Foundation

/// S3 的签名 URL 原样交给 URLSession。上传从文件流出，响应分段写入私有临时文件。
final class NativeHTTP: NSObject, URLSessionDataDelegate, @unchecked Sendable {
    private struct Transfer {
        let call: CAPPluginCall
        let task: URLSessionTask
        let output: FileHandle
        var writeFailed = false
    }

    private let files: PrivateFiles
    private let queue = DispatchQueue(label: "com.hamsterbase.ios.http")
    private var active = [String: Transfer]()
    private lazy var session: URLSession = {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.urlCache = nil
        configuration.urlCredentialStorage = nil
        configuration.httpCookieStorage = nil
        configuration.httpShouldSetCookies = false
        configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
        configuration.timeoutIntervalForResource = 120
        let delegates = OperationQueue()
        delegates.maxConcurrentOperationCount = 1
        delegates.underlyingQueue = queue
        return URLSession(configuration: configuration, delegate: self, delegateQueue: delegates)
    }()

    init(files: PrivateFiles) {
        self.files = files
    }

    func request(_ call: CAPPluginCall) {
        queue.async { [self] in
            guard let id = call.getString("id"), UUID(uuidString: id) != nil, active[id] == nil,
                let raw = call.getString("url"), let url = URL(string: raw, encodingInvalidCharacters: false),
                ["https", "http"].contains(url.scheme?.lowercased()), url.host?.isEmpty == false,
                url.user == nil, url.password == nil, let method = call.getString("method"),
                let headers = call.getObject("headers") as? [String: String]
            else {
                call.reject("Invalid S3 request", "HTTP")
                return
            }
            do {
                var request = URLRequest(url: url)
                request.httpMethod = method
                if let timeout = call.getInt("connectTimeout"), timeout > 0 {
                    request.timeoutInterval = Double(timeout) / 1000
                }
                request.setValue("identity", forHTTPHeaderField: "Accept-Encoding")
                if call.getBool("reload") == true {
                    request.setValue("no-cache", forHTTPHeaderField: "Cache-Control")
                }
                for (key, value) in headers { request.setValue(value, forHTTPHeaderField: key) }
                let output = try openRegularFile(files.resolve(".tmp-\(id)-out"), writing: true)
                let task: URLSessionTask
                if call.getBool("hasBody") == true {
                    task = session.uploadTask(with: request, fromFile: try files.resolve(".tmp-\(id)-in"))
                } else {
                    task = session.dataTask(with: request)
                }
                task.taskDescription = id
                active[id] = Transfer(call: call, task: task, output: output)
                task.resume()
            } catch {
                call.reject("Cannot open S3 transfer file", "IO")
            }
        }
    }

    func abort(_ id: String) {
        queue.async { self.active[id]?.task.cancel() }
    }

    func invalidate() {
        queue.async { self.session.invalidateAndCancel() }
    }

    func urlSession(
        _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void
    ) {
        completionHandler(nil)
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        guard let id = dataTask.taskDescription, let transfer = active[id], !transfer.writeFailed else { return }
        do { try transfer.output.write(contentsOf: data) } catch {
            active[id]?.writeFailed = true
            dataTask.cancel()
        }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard let id = task.taskDescription, let transfer = active.removeValue(forKey: id) else { return }
        do { try transfer.output.close() } catch {
            transfer.call.reject("Cannot close S3 transfer file", "IO")
            return
        }
        guard !transfer.writeFailed else {
            transfer.call.reject("Cannot write S3 transfer file", "IO")
            return
        }
        if let error {
            // URLSession 的错误描述可能包含签名查询参数。
            let code = (error as? URLError)?.code
            let bridgeCode: String
            switch code {
            case .timedOut: bridgeCode = "TIMEOUT"
            case .cancelled: bridgeCode = "HTTP"
            default: bridgeCode = "NETWORK"
            }
            transfer.call.reject("S3 transport failed", bridgeCode)
        } else if let response = task.response as? HTTPURLResponse {
            var headers = [String: String]()
            for (name, value) in response.allHeaderFields {
                if let name = name as? String { headers[name.lowercased()] = String(describing: value) }
            }
            transfer.call.resolve(["status": response.statusCode, "headers": headers])
        } else {
            transfer.call.reject("Invalid S3 response", "HTTP")
        }
    }
}
