// A small service of our own in a folder of its own, run by the real Node.
import Foundation
@testable import Pact

enum StandIn {
  static let node: URL = {
    let env = ProcessInfo.processInfo.environment
    let places = [env["PACT_NODE"]].compactMap { $0 } + (env["PATH"] ?? "").split(separator: ":").map { "\($0)/node" } + ["/opt/homebrew/bin/node", "/usr/local/bin/node"]
    return URL(fileURLWithPath: places.first { FileManager.default.isExecutableFile(atPath: $0) } ?? "/usr/bin/false")
  }()

  /// Reads the secret as the real one does. `after` runs then, with `secret`, `lines` and `ready()` to hand.
  static func folder(_ after: String) throws -> URL {
    let folder = FileManager.default.temporaryDirectory.appending(path: "pact-standin-\(UUID().uuidString)")
    try FileManager.default.createDirectory(at: folder.appending(path: "service/src"), withIntermediateDirectories: true)
    let script = """
      import { createInterface } from "node:readline"
      import { writeFileSync } from "node:fs"
      writeFileSync(new URL("../../pid", import.meta.url), String(process.pid))
      setInterval(() => process.ppid === 1 && process.exit(), 1000).unref() // a test run that was killed ends nothing itself
      const lines = createInterface({ input: process.stdin })
      const ready = (address = "http://127.0.0.1:4190") => console.log(JSON.stringify({ ready: { address, code: "c" } }))
      lines.once("line", (line: string) => {
        const secret: string = JSON.parse(line).secret
        writeFileSync(new URL("../../seen.json", import.meta.url), JSON.stringify({ secret, argv: process.argv, execArgv: process.execArgv, env: process.env }))
        \(after)
      })
      """
    try script.write(to: folder.appending(path: "service/src/main.ts"), atomically: true, encoding: .utf8)
    return folder
  }

  static func seen(_ folder: URL) throws -> (secret: String, argv: [String], execArgv: [String], env: [String: String]) {
    let all = try JSONSerialization.jsonObject(with: Data(contentsOf: folder.appending(path: "seen.json"))) as! [String: Any]
    return (all["secret"] as! String, all["argv"] as! [String], all["execArgv"] as! [String], all["env"] as! [String: String])
  }

  static func running(_ folder: URL) -> Bool {
    guard let pid = (try? String(contentsOf: folder.appending(path: "pid"), encoding: .utf8)).flatMap({ pid_t($0) }) else { return false }
    return kill(pid, 0) == 0
  }
}
