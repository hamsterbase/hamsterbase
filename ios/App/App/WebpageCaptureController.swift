import UIKit
import WebKit

/// 远程网页使用独立的持久网站数据，并且没有应用的 Capacitor 桥。
final class WebpageCaptureController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    private let startURL: URL
    private let labels: [String: String]
    private let colors: [String: String]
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

    init(url: URL, destination: URL, labels: [String: String], colors: [String: String], dark: Bool,
         completion: @escaping (Result<[String: Any], Error>) -> Void) {
        startURL = url
        self.destination = destination
        self.labels = labels
        self.colors = colors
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
        let background = color("background"), soft = color("soft"), ink = color("ink"), muted = color("muted")
        view.backgroundColor = background
        view.tintColor = ink
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = true
        heading.font = .systemFont(ofSize: 15, weight: .medium)
        heading.textColor = ink
        domain.font = .preferredFont(forTextStyle: .caption1)
        domain.textColor = muted
        heading.textAlignment = .center
        domain.textAlignment = .center
        let titles = UIStackView(arrangedSubviews: [heading, domain])
        titles.axis = .vertical
        titles.setContentHuggingPriority(.defaultLow, for: .horizontal)
        titles.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        for (button, icon, key) in [(cancel, "lucide-x", "cancel"), (reload, "lucide-rotate-cw", "reload"),
                                    (back, "lucide-arrow-left", "back"), (forward, "lucide-arrow-right", "forward")] {
            button.setImage(UIImage(named: icon), for: .normal)
            button.accessibilityLabel = labels[key]
        }
        cancel.addTarget(self, action: #selector(close), for: .touchUpInside)
        reload.addTarget(self, action: #selector(refresh), for: .touchUpInside)
        back.addTarget(self, action: #selector(previous), for: .touchUpInside)
        forward.addTarget(self, action: #selector(nextPage), for: .touchUpInside)
        for button in [cancel, reload] { fill(button, soft, width: 36, height: 36) }
        for button in [back, forward] { button.widthAnchor.constraint(equalToConstant: 48).isActive = true }
        let history = UIStackView(arrangedSubviews: [back, forward])
        fill(history, soft, height: 44)
        // 与应用内主按钮一致：墨色胶囊底、背景色文字，禁用时整体变淡。
        fill(save, ink, height: 44)
        save.configuration = .plain()
        save.configuration?.image = UIImage(named: "lucide-camera")
        save.configuration?.imagePadding = 8
        save.configuration?.imageColorTransformer = .init { _ in background }
        save.configuration?.contentInsets = .init(top: 0, leading: 18, bottom: 0, trailing: 20)
        save.configuration?.titleTextAttributesTransformer = .init { attributes in
            var attributes = attributes
            attributes.font = .systemFont(ofSize: 15, weight: .medium)
            attributes.foregroundColor = background
            return attributes
        }
        save.addTarget(self, action: #selector(capture), for: .touchUpInside)
        progress.progressTintColor = ink
        progress.trackTintColor = .clear
        hint.text = labels["hint"]
        hint.numberOfLines = 0
        hint.textAlignment = .center
        hint.font = .preferredFont(forTextStyle: .footnote)
        hint.textColor = muted
        let top = bar([cancel, titles, reload], top: 8, bottom: 8)
        let bottom = bar([history, UIView(), save], top: 12, bottom: 0)
        let stack = UIStackView(arrangedSubviews: [top, progress, divider(), web, divider(), bar([hint], top: 12, bottom: 0), bottom])
        stack.axis = .vertical
        view.addSubview(stack)
        stack.translatesAutoresizingMaskIntoConstraints = false
        let guide = view.safeAreaLayoutGuide
        // 贴近底部安全区；没有安全区的设备保留 12 的边距。
        let bottomEdge = stack.bottomAnchor.constraint(equalTo: guide.bottomAnchor)
        bottomEdge.priority = .defaultHigh
        NSLayoutConstraint.activate([stack.topAnchor.constraint(equalTo: guide.topAnchor),
            stack.leadingAnchor.constraint(equalTo: guide.leadingAnchor), stack.trailingAnchor.constraint(equalTo: guide.trailingAnchor),
            bottomEdge, stack.bottomAnchor.constraint(lessThanOrEqualTo: view.bottomAnchor, constant: -12)])
        observations = [web.observe(\.estimatedProgress) { [weak self] _, _ in self?.update() },
                        web.observe(\.title) { [weak self] _, _ in self?.update() },
                        web.observe(\.isLoading) { [weak self] _, _ in self?.update() },
                        web.observe(\.url) { [weak self] _, _ in self?.update() }]
        web.load(URLRequest(url: startURL))
        update()
    }

    /// 应用传入的 #rrggbb 主题色。
    private func color(_ name: String) -> UIColor {
        let value = UInt32(colors[name]?.dropFirst() ?? "", radix: 16) ?? 0
        return UIColor(red: CGFloat(value >> 16 & 0xff) / 255, green: CGFloat(value >> 8 & 0xff) / 255,
                       blue: CGFloat(value & 0xff) / 255, alpha: 1)
    }

    private func fill(_ view: UIView, _ color: UIColor, width: CGFloat? = nil, height: CGFloat) {
        view.backgroundColor = color
        view.layer.cornerRadius = height / 2
        view.layer.cornerCurve = .circular
        view.heightAnchor.constraint(equalToConstant: height).isActive = true
        if let width { view.widthAnchor.constraint(equalToConstant: width).isActive = true }
    }

    private func divider() -> UIView {
        let line = UIView()
        line.backgroundColor = color("line")
        line.heightAnchor.constraint(equalToConstant: 0.5).isActive = true
        return line
    }

    private func bar(_ children: [UIView], top: CGFloat, bottom: CGFloat) -> UIStackView {
        let row = UIStackView(arrangedSubviews: children)
        row.alignment = .center
        row.spacing = 12
        row.isLayoutMarginsRelativeArrangement = true
        row.directionalLayoutMargins = .init(top: top, leading: 16, bottom: bottom, trailing: 16)
        return row
    }

    private func update() {
        domain.text = (web.url ?? startURL).host
        heading.text = web.title ?? domain.text
        progress.progress = Float(web.estimatedProgress)
        progress.isHidden = !web.isLoading
        reload.setImage(UIImage(named: web.isLoading ? "lucide-square" : "lucide-rotate-cw"), for: .normal)
        reload.accessibilityLabel = labels[web.isLoading ? "stop" : "reload"]
        back.isEnabled = !saving && web.canGoBack
        forward.isEnabled = !saving && web.canGoForward
        save.isEnabled = !saving && committed
        save.alpha = save.isEnabled ? 1 : 0.45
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
