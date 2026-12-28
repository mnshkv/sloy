import WebKit

@MainActor
final class Diagnostics {
    var outgoing = 0
    private var incoming = 0, ready = 0, suspends = 0, resumes = 0

    func record(_ event: Event) {
        incoming += 1
        switch event {
        case .ready: ready += 1
        case .result(.suspend, _): suspends += 1
        case .result(.resume, _): resumes += 1
        default: break
        }
    }

    var deniedNavigation = 0, deniedSender = 0, deniedOld = 0

    var summary: String {
        """
        Получено \(incoming) · Отправлено \(outgoing)
        ready \(ready) · suspend \(suspends) · resume \(resumes)
        Отклонено
        Навигация \(deniedNavigation) · Фрейм \(deniedSender) · Старый документ \(deniedOld)
        """
    }

    #if DEBUG
    // Only an old nonce and a real ready packet, never a WebView or account.
    private var previous: (UUID, String)?
    func replay(_ identity: UUID, _ ready: String, host: HostController) {
        if let (old, packet) = previous { _ = host.receive(old, packet) }
        previous = (identity, ready)
    }

    func probe(_ web: WKWebView) {
        guard let url = Bundle.main.url(forResource: "probe", withExtension: "js"),
              let script = try? String(contentsOf: url, encoding: .utf8) else { return }
        web.evaluateJavaScript(script, completionHandler: nil)
    }
    #endif
}
