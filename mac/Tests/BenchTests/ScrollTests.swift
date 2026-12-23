import Testing
@testable import Hand

extension OnScreen {
  struct ScrollTests {
    /// The service relies on this: scrolling to a mark by nothing brings its control into view, whatever it answers.
    @Test(arguments: Engine.allCases)
    func toAControlByNothing(_ engine: Engine) async throws {
      try await Stage.with(engine) { stage in
        var page = Asking(stage)
        try await page.see(all: false)
        #expect(page.sight?.controls.contains { $0.name == "Add 30" } == false, "\(engine): it has to start below the fold")
        try await page.see()
        let did = try await page.act("scroll", "Add 30", ["by": [0, 0]])
        try await page.see(all: false)
        #expect(page.sight?.controls.contains { $0.name == "Add 30" } == true, "\(engine): \(did)")
      }
    }
  }
}
