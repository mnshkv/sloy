import UIKit
import WebKit

final class HostController: UIViewController {
    private let content = UIView(), status = UILabel(), splash = UILabel()
    private lazy var leading = content.leadingAnchor.constraint(equalTo: view.leadingAnchor)
    private lazy var trailing = content.trailingAnchor.constraint(equalTo: view.trailingAnchor)
    private let back = UIButton(type: .system), menu = UIButton(type: .system), close = UIButton(type: .system)
    private let edge = UIScreenEdgePanGestureRecognizer()
    let checks = Diagnostics()
    private(set) var document: Document?
    private var session: Session? { document?.session }
    private var account = Account.A, switchTo: Account?
    private var appearance = Appearance.system
    private var foreground = false, noReply = false, unsaved = false
    private var note = ""

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        back.setTitle("Назад", for: .normal)
        menu.setTitle("Меню", for: .normal)
        close.setTitle("Закрыть", for: .normal)
        back.addAction(UIAction { [weak self] _ in self?.request(.back) }, for: .touchUpInside)
        menu.addAction(UIAction { [weak self] _ in self?.showMenu() }, for: .touchUpInside)
        close.addAction(UIAction { [weak self] _ in self?.request(.close) }, for: .touchUpInside)
        status.textAlignment = .center
        status.font = .preferredFont(forTextStyle: .subheadline)
        status.adjustsFontSizeToFitWidth = true
        status.minimumScaleFactor = 0.7
        status.setContentHuggingPriority(.defaultLow, for: .horizontal)
        status.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        let bar = UIStackView(arrangedSubviews: [back, status, menu, close])
        bar.spacing = 14
        for item in [bar, content] {
            item.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(item)
        }
        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            bar.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 12),
            bar.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -12),
            bar.topAnchor.constraint(equalTo: safe.topAnchor),
            bar.heightAnchor.constraint(greaterThanOrEqualToConstant: 44),
            content.topAnchor.constraint(equalTo: bar.bottomAnchor),
            leading, trailing,
            content.bottomAnchor.constraint(equalTo: view.bottomAnchor)
        ])
        splash.textAlignment = .center
        splash.text = "Загрузка…"
        splash.isUserInteractionEnabled = true
        splash.backgroundColor = .systemBackground
        edge.edges = .left
        edge.delaysTouchesBegan = true
        edge.addTarget(self, action: #selector(swiped))
        content.addGestureRecognizer(edge)
        open(.A)
    }

    override func viewWillLayoutSubviews() {
        super.viewWillLayoutSubviews()
        // In landscape, protect the shared cutout margin on both sides of a phone.
        // Leave a one-sided status rail and the home indicator to viewport-fit=cover.
        let safe = view.safeAreaInsets
        let inset = view.bounds.width > view.bounds.height ? min(safe.left, safe.right) : 0
        if leading.constant != inset {
            leading.constant = inset
            trailing.constant = -inset
        }
    }

    @objc private func swiped() {
        guard edge.state == .ended, edge.translation(in: content).x > 48, session?.canGoBack == false else { return }
        request(.back)
    }

    private func refresh() {
        close.isEnabled = session?.ready == true && session?.pending == nil
        back.isEnabled = close.isEnabled
        // With a stack or surface present, Sloy alone owns the edge.
        edge.isEnabled = close.isEnabled && session?.canGoBack == false
        let title: String
        if noReply { title = "Нет ответа" }
        else if unsaved { title = "Не записано" }
        else if let request = session?.pending { title = request.command.rawValue }
        else if !note.isEmpty { title = note }
        else { title = session?.canGoBack == true ? "Внутри" : "Готово" }
        status.text = account.rawValue + " · " + title
    }

    private func showMenu() {
        let sheet = UIAlertController(title: nil, message: nil, preferredStyle: .actionSheet)
        func item(_ title: String, _ action: @escaping (HostController) -> Void) {
            sheet.addAction(UIAlertAction(title: title, style: .default) { [weak self] _ in
                if let self { action(self) }
            })
        }
        if let session, session.ready, session.pending == nil {
            item("Сменить на " + account.other.rawValue) { $0.request(.close, then: $0.account.other) }
            item("Сохранить") { $0.request(.flush) }
            item("Повторить сохранение") { $0.request(.retry) }
            for mode in Appearance.allCases {
                item("Тема · " + mode.rawValue) {
                    guard $0.session === session, session.pending == nil else { return }
                    $0.appearance = mode
                    $0.request(.setAppearance)
                }
            }
            #if DEBUG
            item("Проверить канал") {
                if let web = $0.document?.web { $0.checks.probe(web) }
            }
            #endif
        }
        if noReply {
            item("Повторить команду") {
                if let pending = $0.session?.pending { $0.send(pending) }
            }
        }
        item("Диагностика") { $0.showInfo() }
        sheet.addAction(UIAlertAction(title: "Отмена", style: .cancel))
        sheet.popoverPresentationController?.sourceView = menu
        sheet.popoverPresentationController?.sourceRect = menu.bounds
        present(sheet, animated: true)
    }

    private func showInfo() {
        let engine = Bundle(for: WKWebView.self).object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "—"
        let version = "iOS " + UIDevice.current.systemVersion + " · WebKit " + engine
        let info = UIAlertController(title: version, message: checks.summary, preferredStyle: .alert)
        info.addAction(UIAlertAction(title: "ОК", style: .default))
        present(info, animated: true)
    }

    private func fill(_ item: UIView) {
        item.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        item.frame = content.bounds
        content.addSubview(item)
    }

    private func open(_ next: Account) {
        dispose()
        account = next
        let current = Document(self)
        document = current
        note = "Запуск"
        refresh()
        fill(current.web)
        fill(splash)
        current.start()
        DispatchQueue.main.asyncAfter(deadline: .now() + startTimeout) { [weak self, weak current] in
            guard let self, let current, document === current, !current.session.ready else { return }
            landing("Нет ответа при запуске")
        }
    }

    func landing(_ reason: String = "") {
        dispose()
        note = reason.isEmpty ? "Закрыто" : "Ошибка"
        refresh()
        let button = UIButton(type: .system)
        button.titleLabel?.numberOfLines = 0
        button.titleLabel?.textAlignment = .center
        button.setTitle(reason.isEmpty ? "Открыть" : reason + "\nПовторить", for: .normal)
        button.addAction(UIAction { [weak self] _ in
            if let self { open(account) }
        }, for: .touchUpInside)
        fill(button)
    }

    func dispose() {
        document?.dispose()
        document = nil
        switchTo = nil
        noReply = false
        unsaved = false
        content.subviews.forEach { $0.removeFromSuperview() }
    }

    func receive(_ identity: UUID, _ raw: String) -> Event? {
        guard let session else { return nil }
        guard identity == session.identity else {
            checks.deniedOld += 1
            return nil
        }
        guard let event = session.receive(raw) else { return nil }
        checks.record(event)
        #if DEBUG
        if case .ready = event { checks.replay(identity, raw, host: self) }
        #endif
        return event
    }

    func accept(_ event: Event) {
        switch event {
        case .hello:
            if let json = session?.initial(account, appearance) { document?.deliver(json) }
            return
        case .ready:
            splash.removeFromSuperview()
            note = ""
        case .navigation:
            note = ""
            refresh()
            return
        case let .startupFailure(code):
            return landing("Ошибка запуска · " + code)
        case let .failure(_, code):
            noReply = false
            switchTo = nil
            note = "Ошибка"
            if code == "storage_failed" { unsaved = true }
            refresh()
            if code == "storage_failed" { syncVisibility() }
            return
        case let .result(command, value):
            let late = noReply, next = switchTo
            switchTo = nil
            noReply = false
            if [.flush, .retry, .suspend].contains(command) { unsaved = false }
            switch value {
            case "closed":
                if let next { open(next) } else { landing() }
                return
            case "unhandled":
                if !late { return request(.close) }
                note = "Нажмите снова"
            case "blocked": note = "Запрещено"
            default: note = ""
            }
        }
        refresh()
        syncVisibility()
    }

    private func request(_ command: Command, then next: Account? = nil) {
        guard let request = session?.command(command, appearance) else { return }
        switchTo = next
        send(request)
    }

    private func send(_ request: Request) {
        noReply = false
        refresh()
        document?.deliver(request.json)
        DispatchQueue.main.asyncAfter(deadline: .now() + commandTimeout) { [weak self, weak request] in
            guard let self, let request, session?.pending === request else { return }
            noReply = true
            refresh()
        }
    }

    func setForeground(_ active: Bool) {
        foreground = active
        syncVisibility()
    }

    private func syncVisibility() {
        if session?.suspended == foreground { request(foreground ? .resume : .suspend) }
    }
}
