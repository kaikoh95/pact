import Foundation
import Testing
@testable import Pact

@MainActor @Suite(.timeLimit(.minutes(1)))
struct SwitchingTests {
  actor Looks {
    var count = 0
    func look() { count += 1 }
  }

  @Test func looksWhenTheWindowComesForward() async throws {
    let looks = Looks()
    let switching = Switching(every: .milliseconds(20)) { await looks.look() }
    switching.cameForward()
    for _ in 0..<300 where await looks.count < 1 { try await Task.sleep(for: .milliseconds(10)) }
    try await Task.sleep(for: .milliseconds(100))
    #expect(await looks.count == 1)
  }

  /// macOS sends no news of the screen recording switch: the one thing that is asked again and again.
  @Test func looksAgainAndAgainOnlyWhileSetUpShowsTheSwitches() async throws {
    let looks = Looks()
    let switching = Switching(every: .milliseconds(20)) { await looks.look() }
    switching.windowShows = true
    switching.step = "ai"
    try await Task.sleep(for: .milliseconds(100))
    #expect(await looks.count == 0)
    switching.step = "switches"
    // Other tests share the main thread, so this waits for the third look and not for a length of time.
    for _ in 0..<300 where await looks.count < 3 { try await Task.sleep(for: .milliseconds(10)) }
    #expect(await looks.count >= 3)
    for stop in [{ switching.windowShows = false }, { switching.step = "done" }] {
      stop()
      try await Task.sleep(for: .milliseconds(60))
      let then = await looks.count
      try await Task.sleep(for: .milliseconds(100))
      #expect(await looks.count == then)
      switching.windowShows = true
      switching.step = "switches"
    }
  }
}

extension OwnLineTests {
  @Test func followsWhereSetUpIs() async throws {
    try await withService { address, secret in
      let line = OwnLine(address: address, secret: secret)
      var steps = line.steps().makeAsyncIterator()
      #expect(await steps.next() == "avatar")
      #expect(await line.ask("me", ["setUp": "switches"]))
      #expect(await steps.next() == "switches")
    }
  }

  @Test func readsTheStepFromAWholeViewAndFromAChange() throws {
    func step(_ json: String) throws -> String? {
      OwnLine.step(in: try JSONSerialization.jsonObject(with: Data(json.utf8)) as! [String: Any])
    }
    #expect(try step(#"{"view":"me","v":1,"all":{"setUp":"ai"}}"#) == "ai")
    #expect(try step(#"{"view":"me","v":2,"set":[[["name"],"x"],[["setUp"],"switches"]]}"#) == "switches")
    #expect(try step(#"{"view":"me","v":3,"set":[[[],{"setUp":"done"}]]}"#) == "done")
    #expect(try step(#"{"view":"me","v":4,"set":[[["name"],"y"]]}"#) == nil)
    #expect(try step(#"{"view":"now","v":1,"all":{"setUp":"ai"}}"#) == nil)
  }
}
