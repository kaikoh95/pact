// A lamp bought from a phone, on a real Chromium window of ours with the pretend shop: the real hands on the real
// line to the service. Only opening is ours, so that nothing but our own window is opened. The phone and what it does
// are in pages/test/trial/phone-buy.ts.
import AppKit
import ApplicationServices
import Foundation
import Testing
@testable import Bench
@testable import Hand

/// The hands as they are, but that what would open a browser answers with our window.
private actor Ours {
  private(set) var line: Hands!

  init(window: Int, pid: pid_t) async {
    let real = Hands(say: { _ in })
    let wrapped = Hands(say: { _ in }, doing: { request in
      try Presence.check()
      if case .open = request {
        let listed = Windows.list(bundle: nil).first { $0.id == window }
        guard let listed else { throw Sorry("Our window has gone.") }
        return ["window": listed]
      }
      return try await real.answer(request)
    })
    await real.onPicture { data in
      if let send = await wrapped.picture { await send(data) }
    }
    line = wrapped
  }
}

extension OnScreen {
  struct PhoneBenchTests {
    /// The bundle of the app `lsappinfo` names, asked for now: NSWorkspace's own answer is old without a run loop.
    private static func bundle(of app: String) throws -> String {
      let process = Process(), out = Pipe()
      process.executableURL = URL(fileURLWithPath: "/usr/bin/lsappinfo")
      process.arguments = ["info", "-only", "bundleid", app.trimmingCharacters(in: .whitespacesAndNewlines)]
      process.standardOutput = out
      try process.run()
      return String(decoding: out.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
    }

    @Test func aLampIsBoughtFromAPhoneByTappingTheLivePicture() async throws {
      try #require(AXIsProcessTrusted(), "This process may not use accessibility. The bench never asks for it.")
      try Presence.check()
      let root = mac.appending(path: "..").standardized
      let pictures = ProcessInfo.processInfo.environment["PACT_PICTURES"] ?? FileManager.default.temporaryDirectory.path
      let phone = try Child("/usr/bin/env", ["node", root.appending(path: "pages/test/trial/phone-buy.ts").path, pictures])
      func heard() async throws -> [String: Any] {
        for _ in 0..<8 {
          do { return try await phone.next("say") } catch { if !phone.process.isRunning { throw error } }
        }
        throw Sorry("The phone said nothing for 80 s.")
      }
      let url = try #require(try await heard()["url"] as? String)
      let front = try frontApp()
      var seenFront = front
      print("PHONE in front at the start: \(try Self.bundle(of: front))")
      /// Says which app came to the front, and when, so that a change can be told from somebody else's.
      func watchFront(_ when: String) throws {
        let now = try frontApp()
        if now != seenFront {
          let which = (try? Self.bundle(of: now)) ?? "?"
          print("PHONE the front app changed at \(when): \(which)")
          seenFront = now
        }
      }
      let browser = try Child(mac.appending(path: ".build/debug/Bench").path, ["chromium", url, "600", "100", "720", "760", "120"])
      var line: Task<Void, Never>?
      var failed = ""
      do {
        let pid = pid_t(try #require(try await browser.next("pid")["pid"] as? Int))
        var id: Int?
        for _ in 0..<100 where id == nil {
          try await Task.sleep(for: .milliseconds(100))
          id = Stage.windows(of: pid).first
        }
        let window = try #require(id)
        try await Task.sleep(for: .seconds(3)) // the bar above the page comes late
        let ours = await Ours(window: window, pid: pid)
        phone.say("go")
        while true {
          let message = try await heard()
          try watchFront("\(message["what"] ?? message["say"] ?? "")")
          switch message["say"] as? String {
          case "service":
            let connection = Line(to: URL(string: try #require(message["address"] as? String))!, secret: try #require(message["secret"] as? String), hands: await ours.line)
            line = Task { await connection.run() }
          case "step": print("PHONE \(String(format: "%5.1f", message["at"] as? Double ?? 0)) s  \(message["what"] ?? "")")
          case "want":
            // Where the field is, as shares of the window, which are shares of the picture.
            try Presence.check()
            let name = try #require(message["name"] as? String)
            let seen = try Windows.find(window)
            let named = Naming.controls(try await Tree.read(seen, all: true), in: seen.frame, all: true)
            let field = try #require(named.first { $0.control.name == name }, "no \(name) in the window")
            let at = field.control.at
            phone.say("\((at.x + at.w / 2) / seen.frame.width) \((at.y + at.h / 2) / seen.frame.height)")
          case "failed": failed = message["why"] as? String ?? "failed"
          default: break
          }
          if message["say"] as? String == "done" || message["say"] as? String == "failed" { break }
        }
      } catch {
        failed = "\(error)"
      }
      line?.cancel()
      phone.end()
      browser.say("quit")
      let changed = try? await browser.next("frontChanged")["frontChanged"] as? Bool
      browser.end()
      #expect(failed.isEmpty, "\(failed)")
      #expect(changed == false, "The front app changed, as Bench saw it.")
      #expect((try? frontApp()) == front, "The front app changed.")
    }
  }
}
