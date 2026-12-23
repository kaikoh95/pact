// The live picture of our own bench window: how many pictures a second, and what it costs this process.
import CoreGraphics
import Foundation
import os
import Testing
@testable import Bench
@testable import Hand

extension OnScreen {
  struct LiveBenchTests {
    static func spent() -> Double {
      var used = rusage()
      getrusage(RUSAGE_SELF, &used)
      return Double(used.ru_utime.tv_sec + used.ru_stime.tv_sec) + Double(used.ru_utime.tv_usec + used.ru_stime.tv_usec) / 1e6
    }

    @Test func fifteenASecondAt1280WithUnderATenthOfACore() async throws {
      try await Rig.ready()
      let page = try await Rig.page()
      let (ours, window) = try await Rig.window(page.url + "?me=live", x: 80, y: 80)
      ours.say("js setInterval(() => { document.body.style.background = `hsl(${Date.now() / 10 % 360} 40% 90%)` }, 30)")
      let got = OSAllocatedUnfairLock(initialState: (count: 0, bytes: 0))
      let box = OSAllocatedUnfairLock<Live?>(initialState: nil)
      // Each one asks for the next, as the service does when the line is quick.
      let live = Live(send: { data in
        got.withLock { $0.count += 1; $0.bytes += data.count }
        await box.withLock({ $0 })?.next()
      })
      box.withLock { $0 = live }
      try Presence.check()
      try await live.start(window: Int(window.id), longest: 1280, rate: 2_000_000, blank: ["password", "card"])
      for _ in 0..<4 { await live.next() }
      try await Rig.wait(2)
      let (before, cpu) = (got.withLock { $0 }, Self.spent())
      try await Rig.wait(10)
      let after = got.withLock { $0 }, share = (Self.spent() - cpu) / 10
      await live.end()
      let size = Live.size(of: window.frame, longest: 1280)
      print("LIVE \(size.width)x\(size.height): \(Double(after.count - before.count) / 10) a second, \((after.bytes - before.bytes) / 10 * 8 / 1000) kbit/s, \(Int(share * 100)) % of one core")
      #expect(Double(after.count - before.count) / 10 >= 13)
      #expect(share < 0.1)
      #expect(await ours.end() == "0")
      page.server.close()
    }
  }
}
