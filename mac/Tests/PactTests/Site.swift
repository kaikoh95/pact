// A small web server on this Mac, to give a page and to hear what is asked of it.
import Foundation
import Network

final class Site: @unchecked Sendable {
  private let listener: NWListener
  private let lock = NSLock()
  private var asked: [String] = []
  private(set) var port: UInt16 = 0
  var address: URL { URL(string: "http://127.0.0.1:\(port)")! }

  init(_ html: String = "") async throws {
    let parameters = NWParameters.tcp
    parameters.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: .any)
    listener = try NWListener(using: parameters)
    listener.newConnectionHandler = { [weak self] connection in
      connection.start(queue: .global())
      connection.receive(minimumIncompleteLength: 1, maximumLength: 65536) { [weak self] data, _, _, _ in
        let first = String(decoding: data ?? Data(), as: UTF8.self).split(whereSeparator: \.isNewline).first ?? ""
        self?.lock.withLock { self?.asked.append(String(first)) }
        let answer = "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: \(html.utf8.count)\r\nConnection: close\r\n\r\n\(html)"
        connection.send(content: Data(answer.utf8), completion: .contentProcessed { _ in connection.cancel() })
      }
    }
    await withCheckedContinuation { ready in
      listener.stateUpdateHandler = { if case .ready = $0 { ready.resume() } }
      listener.start(queue: .global())
    }
    listener.stateUpdateHandler = nil
    port = listener.port!.rawValue
  }

  var requests: [String] { lock.withLock { asked } }
  deinit { listener.cancel() }
}
