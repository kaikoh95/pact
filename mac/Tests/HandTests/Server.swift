// A small WebSocket server standing in for the service.
import Foundation
import Network

final class Server: @unchecked Sendable {
  struct Link: Sendable {
    let connection: NWConnection
    let at = ContinuousClock.now
    let said: AsyncStream<Data>
    /// The next thing the hands say, or nil if the line ends first.
    func next() async -> [String: Any]? {
      for await data in said { return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] }
      return nil
    }
    func say(_ words: String) {
      let context = NWConnection.ContentContext(identifier: "text", metadata: [NWProtocolWebSocket.Metadata(opcode: .text)])
      connection.send(content: Data(words.utf8), contentContext: context, completion: .idempotent)
    }
    func cut() { connection.forceCancel() }
  }

  private let listener: NWListener
  let links: AsyncStream<Link>
  private(set) var address = URL(string: "http://127.0.0.1")!

  init() async throws {
    let options = NWProtocolWebSocket.Options()
    options.maximumMessageSize = 32 * 1024 * 1024
    let parameters = NWParameters.tcp
    parameters.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: .any)
    parameters.defaultProtocolStack.applicationProtocols.insert(options, at: 0)
    listener = try NWListener(using: parameters)
    let (links, arrived) = AsyncStream<Link>.makeStream()
    self.links = links
    listener.newConnectionHandler = { connection in
      let (said, hear) = AsyncStream<Data>.makeStream()
      @Sendable func receive() {
        connection.receiveMessage { data, context, _, error in
          let closing = (context?.protocolMetadata.first as? NWProtocolWebSocket.Metadata)?.opcode == .close
          let binary = (context?.protocolMetadata.first as? NWProtocolWebSocket.Metadata)?.opcode == .binary && data?.first != UInt8(ascii: "{")
          if let data, !data.isEmpty, !closing { hear.yield(binary ? Data("{\"binary\":\(data.count)}".utf8) : data) }
          if error != nil || closing || context == nil { hear.finish() } else { receive() }
        }
      }
      connection.stateUpdateHandler = { if case .failed = $0 { hear.finish() } else if case .cancelled = $0 { hear.finish() } }
      connection.start(queue: .global())
      receive()
      arrived.yield(Link(connection: connection, said: said))
    }
    await withCheckedContinuation { ready in
      listener.stateUpdateHandler = { if case .ready = $0 { ready.resume() } }
      listener.start(queue: .global())
    }
    listener.stateUpdateHandler = nil
    address = URL(string: "http://127.0.0.1:\(listener.port!.rawValue)")!
  }

  deinit { listener.cancel() }
}
