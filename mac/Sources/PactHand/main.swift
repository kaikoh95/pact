// pact-hand <address>: connects the hands to a service from a terminal. The secret comes in on the input as
// {"secret":"…"}, and the command ends when the input does. It prints nothing that the line carries.
import AppKit
import Hand

func stop(_ words: String) -> Never {
  FileHandle.standardError.write(Data("\(words)\n".utf8))
  exit(1)
}

let arguments = CommandLine.arguments
guard arguments.count == 2, let address = URL(string: arguments[1]), address.host() != nil else { stop("Usage: pact-hand <address>") }
struct First: Decodable { let secret: String }
guard let line = readLine(), let first = try? JSONDecoder().decode(First.self, from: Data(line.utf8)), !first.secret.isEmpty else {
  stop(#"The first line of the input has to be {"secret":"…"}."#)
}

_ = NSApplication.shared // screen capture needs a connection to the window server

let (news, say) = AsyncStream<Told>.makeStream()
let hands = Hands(say: { say.yield($0) })
let link = Line(to: address, secret: first.secret, hands: hands)

Thread.detachNewThread {
  while readLine() != nil {}
  Task {
    await hands.end()
    exit(0)
  }
}
Task { for await one in news { await link.tell(one) } }
Task { await link.run() }
NSApplication.shared.setActivationPolicy(.prohibited)
RunLoop.main.run()
