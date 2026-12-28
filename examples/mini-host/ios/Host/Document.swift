import WebKit

#if DEBUG
private let origin = "http://127.0.0.1:41863"
#else
private let origin = "https://mini.example.invalid"
#endif
private let entry = URL(string: origin + "/apps/agenda/v3/")!

// The content controller retains the script handler. Keep the document reference weak.
@MainActor
private final class Inbox: NSObject, WKScriptMessageHandlerWithReply {
    weak var owner: Document?

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping @MainActor (Any?, String?) -> Void) {
        guard let owner, let event = owner.check(message) else {
            replyHandler(false, nil)
            return
        }
        replyHandler(true, nil)
        owner.host?.accept(event)
    }
}

@MainActor
final class Document: NSObject, WKNavigationDelegate {
    let web = WKWebView(frame: .zero, configuration: WKWebViewConfiguration())
    let session = Session()
    private(set) weak var host: HostController?
    private var navigation: WKNavigation?
    private var authorized = false
    private var committed = false

    init(_ host: HostController) {
        self.host = host
        super.init()
        let inbox = Inbox()
        inbox.owner = self
        web.configuration.userContentController.addScriptMessageHandler(inbox, contentWorld: .page, name: bridgeName)
        web.navigationDelegate = self
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.allowsBackForwardNavigationGestures = false
    }

    func start() {
        #if !DEBUG
        precondition(entry.scheme == "https" && entry.user == nil && entry.password == nil)
        #endif
        navigation = web.load(URLRequest(url: entry))
    }

    func dispose() {
        host = nil
        committed = false
        web.configuration.userContentController.removeScriptMessageHandler(forName: bridgeName, contentWorld: .page)
        web.navigationDelegate = nil
        web.stopLoading()
        web.removeFromSuperview()
        navigation = nil
    }

    fileprivate func check(_ message: WKScriptMessage) -> Event? {
        guard let host, host.document === self, message.webView === web, committed,
              web.url == entry, message.name == bridgeName else { return nil }
        let source = message.frameInfo.securityOrigin
        guard message.frameInfo.isMainFrame, source.protocol == entry.scheme, source.host == entry.host,
              source.port == (entry.port ?? 443) || (source.port == 0 && entry.port == nil) else {
            host.checks.deniedSender += 1
            return nil
        }
        guard let raw = message.body as? String else { return nil }
        return host.receive(session.identity, raw)
    }

    func deliver(_ json: String) {
        guard let host, host.document === self, committed, web.url == entry else { return }
        host.checks.outgoing += 1
        web.callAsyncJavaScript("window.sloyReceive(jsonString)", arguments: ["jsonString": json],
                               in: nil, in: .page, completionHandler: nil)
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void) {
        #if DEBUG
        if action.targetFrame?.isMainFrame == false,
           ["about:srcdoc", "about:blank"].contains(action.request.url?.absoluteString ?? "") {
            decisionHandler(.allow)
            return
        }
        #endif
        // Exactly one main navigation. Reject popups, reloads and redirects before the page changes.
        guard webView === web, host?.document === self, !authorized,
              action.targetFrame?.isMainFrame == true, action.request.url == entry else {
            if action.targetFrame?.isMainFrame == true { host?.checks.deniedNavigation += 1 }
            decisionHandler(.cancel)
            return
        }
        authorized = true
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        guard authorized, !committed, navigation === self.navigation, webView.url == entry else {
            host?.landing("Документ изменился")
            return
        }
        committed = true
    }

    func webView(_ webView: WKWebView, didReceiveServerRedirectForProvisionalNavigation navigation: WKNavigation!) {
        host?.landing("Перенаправление запрещено")
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!,
                 withError error: any Error) {
        if !committed { host?.landing("Не удалось загрузить приложение") }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: any Error) {
        if !session.ready { host?.landing("Не удалось загрузить приложение") }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        host?.landing("Процесс WebKit остановлен")
    }
}
