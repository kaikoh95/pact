import AppKit
import Hand
import Testing
@testable import Pact

struct StageRequestTests {
  actor Shown {
    var all: [CGWindowID?] = []
    func add(_ window: Seen?) { all.append(window?.id) }
  }

  func request(_ window: String) throws -> Request {
    try Request.read(Data(#"{"id":1,"do":"stage","with":{"window":\#(window)}}"#.utf8)).1
  }

  @Test func theAppIsToldToTakeTheLayerAway() async throws {
    let hands = Hands(say: { _ in }), shown = Shown()
    await hands.onStage { await shown.add($0) }
    _ = try await hands.answer(request("null"))
    #expect(await shown.all == [nil])
  }

  /// A window that isn't there is said in a sentence, and the layer doesn't stay over the one before.
  @Test func aWindowThatIsNotThereTakesTheLayerAwayToo() async throws {
    let hands = Hands(say: { _ in }), shown = Shown()
    await hands.onStage { await shown.add($0) }
    await #expect(throws: Sorry.self) { try await hands.answer(request("4000000000")) }
    #expect(await shown.all == [nil])
  }

  @Test func withoutAnAppThereIsNoLayer() async throws {
    await #expect(throws: Sorry("Not in this version yet.")) { try await Hands(say: { _ in }).answer(request("null")) }
  }
}

@MainActor struct PanelTests {
  @Test func theLayerNeverActivatesAndTakesTheKeyboardOnlyWhenAsked() {
    let panel = Panel.make()
    #expect(panel.styleMask.contains(.nonactivatingPanel) && panel.styleMask.contains(.borderless))
    #expect(panel.level == .normal && !panel.isOpaque && !panel.hasShadow && !panel.hidesOnDeactivate)
    #expect(panel.collectionBehavior.contains(.fullScreenAuxiliary))
    #expect(panel.ignoresMouseEvents)
    #expect(!panel.canBecomeKey && !panel.canBecomeMain)
    panel.takesKeys = true
    #expect(panel.canBecomeKey && !panel.canBecomeMain)
    #expect(!panel.isVisible)
  }
  @Test func itGoesWhereTheWindowGoesEvenOffTheScreen() {
    let far = NSRect(x: -5000, y: 9000, width: 300, height: 200)
    #expect(Panel.make().constrainFrameRect(far, to: nil) == far)
  }
}
