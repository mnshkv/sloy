import Foundation

private let maxBytes = 8 * 1024
let commandTimeout: TimeInterval = 5
let startTimeout: TimeInterval = 15
let bridgeName = "sloyHost"

enum Account: String {
    case A, B
    var other: Self { self == .A ? .B : .A }
}
enum Appearance: String, CaseIterable { case system, light, dark }
enum Command: String { case back, close, flush, retry, suspend, resume, setAppearance }
final class Request {
    let command: Command
    let id: Int
    let json: String

    init(_ command: Command, id: Int, json: String) {
        self.command = command
        self.id = id
        self.json = json
    }
}
enum Event {
    case hello, ready, navigation
    case startupFailure(String)
    case result(Command, String), failure(Command, String)
}

// A boolean bridges to NSNumber in Foundation. Never accept true for v or id.
private func integer(_ value: Any?) -> Int? {
    guard let number = value as? NSNumber, CFGetTypeID(number) != CFBooleanGetTypeID(),
          let id = Int(number.stringValue), id > 0 else { return nil }
    return id
}

final class Session {
    let identity = UUID()
    private var sid: String?
    private var nextID = 1
    private(set) var ready = false
    private(set) var canGoBack = false
    private(set) var pending: Request?
    private(set) var suspended = false

    private func encode(_ type: String, _ fields: [String: Any]) -> String? {
        guard let sid else { return nil }
        var body = fields
        body["v"] = 1
        body["sid"] = sid
        body["type"] = type
        guard let bytes = try? JSONSerialization.data(withJSONObject: body), bytes.count <= maxBytes else {
            return nil
        }
        return String(decoding: bytes, as: UTF8.self)
    }

    func initial(_ account: Account, _ appearance: Appearance) -> String? {
        encode("init", ["appId": "agenda", "scope": "account_" + account.rawValue,
                        "appearance": appearance.rawValue])
    }

    func command(_ command: Command, _ appearance: Appearance) -> Request? {
        guard ready, pending == nil, nextID < Int.max else { return nil }
        var fields: [String: Any] = ["id": nextID]
        if command == .setAppearance { fields["appearance"] = appearance.rawValue }
        guard let json = encode(command.rawValue, fields) else { return nil }
        pending = Request(command, id: nextID, json: json)
        nextID += 1
        return pending
    }

    func receive(_ text: String) -> Event? {
        guard text.utf8.count <= maxBytes,
              let fields = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any],
              integer(fields["v"]) == 1, let type = fields["type"] as? String,
              let incoming = fields["sid"] as? String else { return nil }
        if sid == nil {
            guard type == "hello", fields.count == 3,
                  incoming.wholeMatch(of: /[A-Za-z0-9_.:\-]{1,96}/) != nil else { return nil }
            sid = incoming
            return .hello
        }
        guard incoming == sid else { return nil }
        if type == "ready" || type == "navigation" {
            guard ready == (type == "navigation"), fields.count == 4,
                  let hint = fields["canGoBack"] as? NSNumber,
                  CFGetTypeID(hint) == CFBooleanGetTypeID() else { return nil }
            canGoBack = hint.boolValue
            ready = true
            return type == "ready" ? .ready : .navigation
        }
        if type == "error" {
            guard let code = fields["code"] as? String,
                  code.wholeMatch(of: /[a-z][a-z0-9_]{0,63}/) != nil else { return nil }
            if !ready && fields.count == 4 { return .startupFailure(code) }
            guard let request = pending, fields.count == 5, integer(fields["id"]) == request.id else { return nil }
            // A failed flush during suspend still leaves the session suspended.
            if code == "storage_failed" && request.command == .suspend { suspended = true }
            pending = nil
            return .failure(request.command, code)
        }
        guard type == "result", let request = pending, fields.count == 5,
              integer(fields["id"]) == request.id, let value = fields["value"] as? String else { return nil }
        switch request.command {
        case .back: guard ["handled", "blocked", "unhandled"].contains(value) else { return nil }
        case .close: guard ["closed", "blocked"].contains(value) else { return nil }
        default: guard value == "ok" else { return nil }
        }
        if request.command == .suspend { suspended = true }
        if request.command == .resume { suspended = false }
        pending = nil
        return .result(request.command, value)
    }
}
