import AppKit
import Foundation
import Testing
@testable import Pact

@MainActor struct StageTests {
  @MainActor final class Fake {
    var inside = false, up = false
    var said: [String] = []
    lazy var panel = Panel.make()
    lazy var stage = Stage(panel: panel, desk: Desk(
      inside: { self.inside }, place: { CGRect(x: 0, y: 30, width: 1000, height: 600) }, ours: { _ in false }, tall: { 700 }, pointer: { .zero },
      buttonDown: { false }, now: { .zero }, order: { _ in self.up = true }, remove: { _ in self.up = false },
      follow: { send in self.see = send; return { self.see = nil } }, listen: { _ in {} }, layer: { _, _ in }), quiet: true) { self.said.append("\($0.detail)") }
    var see: ((Seeing) -> Void)?
  }

  @Test func itShowsWheneverTheyWantItAndAreNotInPactsOwnWindow() {
    let it = Fake()
    it.stage.works(true)
    #expect(!it.up, "hidden stays hidden, also while a job runs")
    it.stage.shows(true)
    #expect(it.up)
    it.inside = true
    it.see?(.moved)
    #expect(!it.up)
    it.inside = false
    it.see?(.moved)
    #expect(it.up)
    it.stage.shows(false)
    #expect(!it.up && it.see == nil)
  }

  @Test func theShortcutOpensItEvenWhileHiddenAndClosesItAgain() {
    let it = Fake()
    it.inside = true
    it.stage.summon()
    #expect(it.up && it.panel.takesKeys && it.said.last == "\(FromApp.summon(true).detail)")
    it.stage.opened(true)
    it.stage.summon()
    #expect(it.said.last == "\(FromApp.summon(false).detail)")
    it.stage.opened(false)
    #expect(!it.up, "hidden again once it is closed")
  }

  @Test func overAnAppThatFillsTheScreenOnlyWhileItWorksOrWasAskedFor() {
    let it = Fake(), full = { it.panel.collectionBehavior.contains(.fullScreenAuxiliary) }
    it.stage.shows(true)
    #expect(!full())
    it.stage.works(true)
    #expect(full())
    it.stage.works(false)
    #expect(!full())
    it.stage.summon()
    #expect(full())
    it.stage.opened(false)
    #expect(!full() && it.up)
  }
}
