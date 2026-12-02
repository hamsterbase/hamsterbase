import UIKit
import WebKit

/// 远程网页使用独立的持久网站数据，并且没有应用的 Capacitor 桥。
final class WebpageCaptureController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    private let startURL: URL
    private let labels: [String: String]
    private let destination: URL
    private let completion: (Result<[String: Any], Error>) -> Void
    private let web: WKWebView
    private let heading = UILabel(), domain = UILabel(), hint = UILabel()
    private let progress = UIProgressView(progressViewStyle: .bar)
    private let back = UIButton(type: .system), forward = UIButton(type: .system)
    private let reload = UIButton(type: .system), cancel = UIButton(type: .system), save = UIButton(type: .system)
    private var observations: [NSKeyValueObservation] = []
    private var committed = false
    private var saving = false

    init(url: URL, destination: URL, labels: [String: String], dark: Bool,
         completion: @escaping (Result<[String: Any], Error>) -> Void) {
        startURL = url
        self.destination = destination
        self.labels = labels
        self.completion = completion
        let config = WKWebViewConfiguration()
        config.websiteDataStore = WKWebsiteDataStore(forIdentifier: UUID(uuidString: "C70DADBA-7854-4393-BB32-BA734B851830")!)
        web = WKWebView(frame: .zero, configuration: config)
        super.init(nibName: nil, bundle: nil)
        modalPresentationStyle = UIDevice.current.userInterfaceIdiom == .pad ? .formSheet : .fullScreen
        preferredContentSize = CGSize(width: 850, height: 820)
        isModalInPresentation = true
        overrideUserInterfaceStyle = dark ? .dark : .light
    }

    required init?(coder: NSCoder) { fatalError() }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = true
        heading.font = .preferredFont(forTextStyle: .headline)
        domain.font = .preferredFont(forTextStyle: .caption1)
        domain.textColor = .secondaryLabel
        heading.textAlignment = .center
        domain.textAlignment = .center
        let titles = UIStackView(arrangedSubviews: [heading, domain])
        titles.axis = .vertical
        titles.setContentHuggingPriority(.defaultLow, for: .horizontal)
        titles.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        cancel.setTitle(labels["cancel"], for: .normal)
        cancel.addTarget(self, action: #selector(close), for: .touchUpInside)
        reload.addTarget(self, action: #selector(refresh), for: .touchUpInside)
        back.addTarget(self, action: #selector(previous), for: .touchUpInside)
        forward.addTarget(self, action: #selector(nextPage), for: .touchUpInside)
        for (button, icon, key) in [(back, "arrow.left", "back"), (forward, "arrow.right", "forward")] {
            button.setImage(UIImage(systemName: icon), for: .normal)
            button.accessibilityLabel = labels[key]
        }
        save.configuration = .filled()
        save.configuration?.cornerStyle = .capsule
        save.configuration?.image = UIImage(systemName: "camera")
        save.configuration?.imagePadding = 8
        save.addTarget(self, action: #selector(capture), for: .touchUpInside)
        hint.text = labels["hint"]
        hint.numberOfLines = 0
        hint.font = .preferredFont(forTextStyle: .footnote)
        hint.textColor = .secondaryLabel
        let top = bar([cancel, titles, reload])
        let bottom = bar([back, forward, UIView(), save])
        let stack = UIStackView(arrangedSubviews: [top, progress, web, bar([hint]), bottom])
        stack.axis = .vertical
        view.addSubview(stack)
        stack.translatesAutoresizingMaskIntoConstraints = false
        let guide = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([stack.topAnchor.constraint(equalTo: guide.topAnchor),
            stack.leadingAnchor.constraint(equalTo: guide.leadingAnchor), stack.trailingAnchor.constraint(equalTo: guide.trailingAnchor),
            stack.bottomAnchor.constraint(equalTo: guide.bottomAnchor)])
        observations = [web.observe(\.estimatedProgress) { [weak self] _, _ in self?.update() },
                        web.observe(\.title) { [weak self] _, _ in self?.update() },
                        web.observe(\.isLoading) { [weak self] _, _ in self?.update() },
                        web.observe(\.url) { [weak self] _, _ in self?.update() }]
        web.load(URLRequest(url: startURL))
        update()
    }

    private func bar(_ children: [UIView]) -> UIStackView {
        let row = UIStackView(arrangedSubviews: children)
        row.alignment = .center
        row.spacing = 12
        row.isLayoutMarginsRelativeArrangement = true
        row.directionalLayoutMargins = .init(top: 8, leading: 16, bottom: 8, trailing: 16)
        return row
    }

    private func update() {
        domain.text = (web.url ?? startURL).host
        heading.text = web.title ?? domain.text
        progress.progress = Float(web.estimatedProgress)
        progress.isHidden = !web.isLoading
        reload.setImage(UIImage(systemName: web.isLoading ? "xmark" : "arrow.clockwise"), for: .normal)
        reload.accessibilityLabel = labels[web.isLoading ? "stop" : "reload"]
        back.isEnabled = !saving && web.canGoBack
        forward.isEnabled = !saving && web.canGoForward
        save.isEnabled = !saving && committed
        save.configuration?.title = labels[saving ? "saving" : "save"]
        cancel.isEnabled = !saving
        reload.isEnabled = !saving
    }

    @objc private func previous() { web.goBack() }
    @objc private func nextPage() { web.goForward() }
    @objc private func refresh() { if web.isLoading { web.stopLoading() } else { web.reload() } }
    @objc private func close() { dismiss(animated: true) { self.completion(.success([:])) } }

    @objc private func capture() {
        guard !saving, committed, let url = webpageURL(web.url?.absoluteString) else { return }
        saving = true
        web.isUserInteractionEnabled = false
        update()
        let title = web.title ?? ""
        let file = destination
        // 使用 WKWebView 公开的 Objective-C 归档入口，兼容旧系统的 WebKit Swift 动态库布局。
        web.__createWebArchiveData { data, error in
            guard let data, !data.isEmpty else {
                self.dismiss(animated: true) { self.completion(.failure(error ?? CocoaError(.fileWriteUnknown))) }
                return
            }
            DispatchQueue.global(qos: .userInitiated).async {
                let stored = Result<[String: Any], Error> {
                    try data.write(to: file, options: .atomic)
                    return ["path": file.lastPathComponent, "url": url.absoluteString, "title": title]
                }
                DispatchQueue.main.async { self.dismiss(animated: true) { self.completion(stored) } }
            }
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard webpageURL(action.request.url?.absoluteString) != nil else { decisionHandler(.cancel); return }
        if action.targetFrame == nil { webView.load(action.request); decisionHandler(.cancel) }
        else { decisionHandler(.allow) }
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) { committed = false; update() }
    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) { committed = true; update() }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { update() }
}
