import Testing
@testable import Bench

struct BenchChromiumTests {
  /// Playwright removes older builds when it installs a newer one, so no number is written down.
  @Test func theNewestBuildIsUsed() {
    #expect(Chromium.newest(["chromium-1208", "b", "chromium-999", "chromium_headless_shell-1300", "chromium-1259"]) == "chromium-1259")
    #expect(Chromium.newest(["webkit-1"]) == nil)
  }
}
