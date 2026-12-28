import Foundation

private func fields(_ raw: String) throws -> [String: Any] {
    try JSONSerialization.jsonObject(with: Data(raw.utf8)) as! [String: Any]
}

private func normalized(_ value: [String: Any]) throws -> Data {
    try JSONSerialization.data(withJSONObject: value, options: [.sortedKeys])
}

private final class Replay {
    private var session = Session(), account = Account.A

    func step(_ op: String, _ raw: String) throws -> Bool {
        let pending = session.pending
        let state = (session.ready, session.canGoBack, session.suspended)
        switch op {
        case "new":
            guard pending == nil, let next = Account(rawValue: raw) else { return false }
            account = next
            session = Session()
            return true
        case "blocked":
            guard let command = Command(rawValue: raw) else { return false }
            return session.command(command, .system) == nil && session.pending === pending
        case "out":
            let expected = try fields(raw)
            guard let name = expected["type"] as? String else { return false }
            let json: String?
            if name == "init" {
                json = session.initial(account, .system)
            } else {
                guard let command = Command(rawValue: name) else { return false }
                json = session.command(command, .dark)?.json
            }
            guard let json else { return false }
            return try normalized(fields(json)) == normalized(expected)
        case "over", "drop":
            let payload = op == "over" ? raw.padding(toLength: 8193, withPad: " ", startingAt: 0) : raw
            return session.receive(payload) == nil && session.pending === pending &&
                state == (session.ready, session.canGoBack, session.suspended)
        case "in", "max":
            let payload = op == "max" ? raw.padding(toLength: 8192, withPad: " ", startingAt: 0) : raw
            guard let event = session.receive(payload) else { return false }
            let expected = try fields(raw)
            let kind = expected["type"] as? String
            if kind == "result" || kind == "error" {
                guard session.pending == nil, pending?.id == expected["id"] as? Int else { return false }
                if pending?.command == .suspend && !session.suspended { return false }
                if pending?.command == .resume && session.suspended { return false }
            }
            switch event {
            case .hello: return kind == "hello" && !session.ready
            case .ready, .navigation:
                if case .ready = event, kind != "ready" { return false }
                if case .navigation = event, kind != "navigation" { return false }
                return session.ready && session.canGoBack == expected["canGoBack"] as? Bool && session.pending === pending
            case let .startupFailure(code):
                return kind == "error" && pending == nil && code == expected["code"] as? String
            case let .failure(command, code):
                return kind == "error" && pending?.command == command && code == expected["code"] as? String
            case let .result(command, value):
                return kind == "result" && pending?.command == command && value == expected["value"] as? String
            }
        default: return false
        }
    }
}

private let replay = Replay()
let lines = try String(contentsOfFile: "protocol/v1.txt", encoding: .utf8).components(separatedBy: .newlines)
var count = 0
for (index, line) in lines.enumerated() where !line.isEmpty && !line.hasPrefix("#") {
    let pieces = line.split(separator: " ", maxSplits: 1).map(String.init)
    guard pieces.count == 2, try replay.step(pieces[0], pieces[1]) else {
        print("v1.txt:\(index + 1) \(line)")
        exit(1)
    }
    count += 1
}
guard count > 0 else { exit(1) }
print("Swift v1 · \(count) steps passed")
