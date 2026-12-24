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

/// A Mac of our own: where windows are, what is on top, and what the stage asked of it.
@MainActor final class FakeDesk {
  var places: [CGWindowID: CGRect] = [:]
  var top: CGWindowID = 0
  var pointer = NSPoint.zero
  var buttonDown = false
  var did: [String] = []
  var following: CGWindowID?
  var listening = false
  var now = Duration.zero
  var areas: [CGRect] = [], hasKeyboard = false
  private var send, heard: ((Seeing) -> Void)?

  var desk: Desk {
    Desk(
      place: { self.places[$0] }, top: { _ in Int(self.top) }, tall: { 1000 }, pointer: { self.pointer }, buttonDown: { self.buttonDown },
      now: { self.now },
      order: { _, window in self.did.append("above \(window)") }, remove: { _ in self.did.append("away") },
      follow: { window, send in
        self.following = window.id
        self.send = send
        return { self.following = nil }
      },
      listen: { heard in
        self.heard = heard
        self.listening = true
        return { self.listening = false }
      },
      layer: { areas, hasKeyboard in (self.areas, self.hasKeyboard) = (areas, hasKeyboard) })
  }
  func happens(_ one: Seeing) { send?(one) }
  func moves() { heard?(.pointer) }
}

@MainActor struct StageTests {
  let mac = FakeDesk(), panel = Panel.make()
  final class Said { var all: [String] = [] }
  let said = Said()

  func stage(quiet: Bool = true) -> Stage {
    let said = said
    return Stage(panel: panel, desk: mac.desk, quiet: quiet) { message in
      said.all.append(String(decoding: try! JSONSerialization.data(withJSONObject: message.detail), as: UTF8.self))
    }
  }
  func window(_ id: CGWindowID, at frame: CGRect = CGRect(x: 100, y: 200, width: 400, height: 300)) -> Seen {
    mac.places[id] = frame
    return Seen(id: id, pid: 1, bundle: "x", frame: frame)
  }

  @Test func itLiesJustAboveItsWindowAndFollowsIt() {
    let stage = stage()
    stage.over(window(7))
    #expect(panel.frame == NSRect(x: 100, y: 500, width: 400, height: 300))
    #expect(mac.did == ["above 7"] && mac.following == 7 && mac.listening)
    mac.places[7] = CGRect(x: 120, y: 200, width: 500, height: 300)
    mac.happens(.moved)
    #expect(panel.frame == NSRect(x: 120, y: 500, width: 500, height: 300))
    #expect(mac.did == ["above 7"]) // a move needs no new place in the order
    mac.happens(.changed)
    #expect(mac.did == ["above 7", "above 7"])
  }

  /// Dragging its title bar moves a window, also where accessibility says nothing of it.
  @Test func aDragTakesTheLayerAlong() {
    let stage = stage()
    stage.over(window(7))
    mac.places[7] = CGRect(x: 150, y: 200, width: 400, height: 300)
    mac.moves()
    #expect(panel.frame.minX == 100) // moving the pointer alone moves no window
    mac.buttonDown = true
    mac.moves()
    #expect(panel.frame.minX == 150)
  }

  @Test func theSameWindowAgainIsFollowedOnceAndAnotherTakesItsPlace() {
    let stage = stage()
    stage.over(window(7))
    stage.over(window(7))
    #expect(mac.following == 7)
    stage.over(window(8, at: CGRect(x: 0, y: 0, width: 200, height: 200)))
    #expect(mac.following == 8 && panel.frame == NSRect(x: 0, y: 800, width: 200, height: 200))
    stage.over(nil)
    #expect(mac.following == nil && !mac.listening && mac.did.last == "away")
  }

  /// Minimised, gone or on another Space: the window server no longer says where it is.
  @Test func itHidesWithItsWindowAndComesBackWithIt() {
    let stage = stage()
    stage.over(window(7))
    let place = mac.places[7]
    mac.places[7] = nil
    mac.happens(.changed)
    #expect(mac.did.last == "away" && !mac.listening && mac.following == 7)
    mac.places[7] = place
    mac.happens(.changed)
    #expect(mac.did.last == "above 7" && mac.listening)
  }

  @Test func clicksAreTheLayersOnlyWhileThePointerIsInAnArea() {
    let stage = stage()
    mac.top = 7
    stage.over(window(7))
    stage.take([Frame(x: 0, y: 0, w: 50, h: 50)])
    #expect(panel.ignoresMouseEvents)
    stage.pointer(NSPoint(x: 110, y: 790)) // (10, 10) in the window
    #expect(!panel.ignoresMouseEvents)
    // A drag that leaves the area stays with whoever it began with.
    mac.buttonDown = true
    stage.pointer(NSPoint(x: 400, y: 600))
    #expect(!panel.ignoresMouseEvents)
    mac.buttonDown = false
    stage.pointer(NSPoint(x: 400, y: 600))
    #expect(panel.ignoresMouseEvents)
  }

  @Test func anAreaThatComesUnderThePointerTakesItAtOnce() {
    let stage = stage()
    mac.top = 7
    mac.pointer = NSPoint(x: 110, y: 790)
    stage.over(window(7))
    #expect(panel.ignoresMouseEvents)
    stage.take([Frame(x: 0, y: 0, w: 50, h: 50)])
    #expect(!panel.ignoresMouseEvents)
  }

  @Test func thePointerIsToldWhereItIsAndWhenItIsNoLongerThere() {
    let stage = stage()
    mac.top = 7
    mac.pointer = NSPoint(x: 0, y: 0)
    stage.over(window(7))
    stage.pointer(NSPoint(x: 110, y: 790))
    mac.top = 99 // another window lies over that place
    mac.now = .seconds(1)
    stage.pointer(NSPoint(x: 111, y: 790))
    #expect(said.all == [#"{"pointer":[10,10]}"#, #"{"pointer":null}"#])
    #expect(panel.ignoresMouseEvents)
  }

  @Test func aClickIsToldAsInThePageOrOutside() {
    let stage = stage()
    mac.top = 7
    mac.pointer = NSPoint(x: 0, y: 0)
    stage.over(window(7))
    stage.take([Frame(x: 0, y: 0, w: 50, h: 50)])
    stage.clicked(NSPoint(x: 300, y: 600))
    stage.clicked(NSPoint(x: 110, y: 790)) // in an area: the page has it already
    stage.clicked(NSPoint(x: 50, y: 50))
    mac.top = 99
    stage.clicked(NSPoint(x: 300, y: 600))
    #expect(said.all == [#"{"clicked":"page"}"#, #"{"clicked":"outside"}"#, #"{"clicked":"outside"}"#])
  }

  @Test func goingAwayTellsThePageThatThePointerHasLeft() {
    let stage = stage()
    mac.top = 7
    stage.over(window(7))
    stage.pointer(NSPoint(x: 110, y: 790))
    stage.over(nil)
    #expect(said.all.last == #"{"pointer":null}"#)
    stage.clicked(NSPoint(x: 300, y: 600))
    #expect(said.all.count == 2)
  }

  /// So that the hands don't take a click on the circle, or typing in the layer's box, for the person touching the window.
  @Test func theHandsAreToldWhereTheLayerTakesClicksOnTheScreen() {
    let stage = stage()
    stage.take([Frame(x: 10, y: 20, w: 30, h: 40)])
    #expect(mac.areas.isEmpty) // no window, no layer
    stage.over(window(7))
    #expect(mac.areas == [CGRect(x: 110, y: 220, width: 30, height: 40)])
    mac.places[7] = CGRect(x: 0, y: 50, width: 400, height: 300)
    mac.happens(.moved)
    #expect(mac.areas == [CGRect(x: 10, y: 70, width: 30, height: 40)])
    stage.over(nil)
    #expect(mac.areas.isEmpty && !mac.hasKeyboard)
  }

  @Test func theHandsAreToldWhenTheLayerHasTheKeyboard() {
    let stage = stage()
    stage.over(window(7))
    stage.typing(true)
    #expect(!mac.hasKeyboard) // asking isn't having
    panel.becomeKey()
    #expect(mac.hasKeyboard)
    panel.resignKey() // the person clicked elsewhere
    #expect(!mac.hasKeyboard)
    panel.becomeKey()
    stage.over(nil)
    #expect(!mac.hasKeyboard)
  }

  @Test func theKeyboardIsAskedForOnlyWhileTyping() {
    let stage = stage()
    stage.over(window(7))
    stage.typing(true)
    #expect(panel.canBecomeKey)
    stage.typing(false)
    #expect(!panel.canBecomeKey)
  }

  /// The app takes the keyboard back by itself when the layer goes, so the page asks again at the next press in its box.
  @Test func aLayerThatWasAwayTakesTheKeyboardWhenAskedAgain() {
    let stage = stage()
    stage.over(window(7))
    stage.typing(true)
    let place = mac.places[7]
    mac.places[7] = nil
    mac.happens(.changed)
    mac.places[7] = place
    mac.happens(.changed)
    #expect(!panel.canBecomeKey)
    stage.typing(true)
    #expect(panel.canBecomeKey)
  }
}
