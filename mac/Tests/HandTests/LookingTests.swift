// A window that moves or changes its size while Pact looks. Every place is counted from the window's frame, so a
// reading or a picture that belongs to another frame puts the black boxes beside the fields.
import ApplicationServices
import CoreGraphics
import Foundation
import ImageIO
import Testing
import os
@testable import Hand

/// One window with a card field and a button. `onCall` changes it just before the nth time Pact asks that of it.
private final class Fake: Sendable {
  enum Asked: Hashable { case find, settle, look, take, words }
  struct State {
    var frame = CGRect(x: 100, y: 100, width: 300, height: 200)
    var field = CGRect(x: 20, y: 30, width: 100, height: 20) // in the window
    var shows = true // whether the card field is in the page
    var count: [Asked: Int] = [:]
    var after: [Asked: [Int: @Sendable (inout State) -> Void]] = [:]
    var taken: [CGRect] = [] // the window's frame at each picture
  }
  let state = OSAllocatedUnfairLock(initialState: State())

  private func asked<T: Sendable>(_ what: Asked, _ answer: @Sendable (inout State) -> T) -> T {
    state.withLock { s in
      s.count[what, default: 0] += 1
      s.after[what]?[s.count[what]!]?(&s)
      return answer(&s)
    }
  }
  func before(_ what: Asked, _ nth: Int, _ change: @escaping @Sendable (inout State) -> Void) {
    state.withLock { $0.after[what, default: [:]][nth] = change }
  }
  func always(_ what: Asked, _ change: @escaping @Sendable (inout State) -> Void) {
    for nth in 1...50 { before(what, nth, change) }
  }

  var eye: Eye {
    Eye(
      find: { id in self.asked(.find) { Seen(id: CGWindowID(id), pid: 1, bundle: "b", frame: $0.frame) } },
      settle: { _, _ in self.asked(.settle) { _ in } },
      look: { seen, _ in
        self.asked(.look) { s in
          // As the real read does: places on the screen now, counted from the frame it was given.
          let at = s.field.offsetBy(dx: s.frame.minX, dy: s.frame.minY)
          var node = Node(element: Element(AXUIElementCreateApplication(2)))
          (node.role, node.title, node.frame) = ("AXTextField", "Card number", at)
          var control = Control(mark: "", role: .field, name: "Card number",
                                at: Frame(x: at.minX - seen.frame.minX, y: at.minY - seen.frame.minY, w: at.width, h: at.height))
          control.value = "4000"
          guard s.shows else { return ([], []) }
          return ([node], [Named(control: control, node: 0, beside: "")])
        }
      },
      take: { _, _ in
        self.asked(.take) { s in
          s.taken.append(s.frame)
          let context = CGContext(data: nil, width: Int(s.frame.width), height: Int(s.frame.height), bitsPerComponent: 8, bytesPerRow: 0,
                                  space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
          context.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
          context.fill(CGRect(origin: .zero, size: s.frame.size))
          return (context.makeImage()!, 1.0)
        }
      },
      words: { _, _ in self.asked(.words) { _ in "4000 1234" } },
      describe: { id in
        let frame = self.state.withLock { $0.frame }
        return Window(id: id, app: "a", bundle: "b", title: "t", frame: Frame(x: frame.minX, y: frame.minY, w: frame.width, h: frame.height), front: false)
      })
  }
}

private let moveDown: @Sendable (inout Fake.State) -> Void = { $0.frame.origin.y += 60 }

struct LookingTests {
  private let fake = Fake()

  private func sight(all: Bool = false, settle: Int = 500) async throws -> Sight {
    let json = #"{"window":1,"blank":["card"],"settle":\#(settle),"all":\#(all),"picture":{"longest":900,"tags":false}}"#
    return try await See.sight(try JSONDecoder().decode(Ask.See.self, from: Data(json.utf8)), marks: Marks(), eye: fake.eye)
  }

  private func isBlack(_ picture: String?, at field: CGRect) throws -> Bool {
    let data = try #require(picture.flatMap { Data(base64Encoded: $0) })
    let source = try #require(CGImageSourceCreateWithData(data as CFData, nil))
    let image = try #require(CGImageSourceCreateImageAtIndex(source, 0, nil))
    // Its corners, a point inside each.
    return [(field.minX + 2, field.minY + 2), (field.maxX - 2, field.maxY - 2)].allSatisfy {
      PictureTests().pixel(image, Int($0.0), Int($0.1)).allSatisfy { $0 < 40 }
    }
  }

  /// What a sight must be whatever the window did: all of it of the frame it says, with the field blacked out.
  private func expectOneFrame(_ sight: Sight, _ comment: Comment = "") throws {
    let now = fake.state.withLock { $0 }
    #expect(sight.window.frame == Frame(x: now.frame.minX, y: now.frame.minY, w: now.frame.width, h: now.frame.height), comment)
    let control = try #require(sight.controls.first)
    #expect(control.at == Frame(x: now.field.minX, y: now.field.minY, w: now.field.width, h: now.field.height), comment)
    #expect(control.value == nil)
    #expect(try isBlack(sight.picture, at: now.field), comment)
    #expect(now.taken.last == now.frame, "the picture is of an older place")
  }

  @Test(arguments: [false, true])
  func aWindowThatMovedWhileItSettled(all: Bool) async throws {
    fake.before(.settle, 1, moveDown)
    try expectOneFrame(try await sight(all: all))
  }

  /// Then both readings are off by the same amount, which looked like nothing having moved.
  @Test(arguments: [false, true])
  func aWindowThatMovedAfterItWasFound(all: Bool) async throws {
    fake.before(.look, 1, moveDown)
    try expectOneFrame(try await sight(all: all, settle: 0))
  }

  @Test(arguments: [false, true])
  func aWindowThatMovedBetweenThePictureAndTheSecondReading(all: Bool) async throws {
    fake.before(.look, 2, moveDown)
    try expectOneFrame(try await sight(all: all, settle: 0))
  }

  @Test func aWindowThatOnlyChangedItsSize() async throws {
    fake.before(.look, 2) { $0.frame.size.width += 80; $0.field.origin.x += 80 } // a field that stays at the right edge
    try expectOneFrame(try await sight(settle: 0))
  }

  @Test func aWindowThatNeverStopsGetsNoPicture() async throws {
    fake.always(.look, moveDown)
    let sight = try await sight(settle: 0)
    #expect(sight.picture == nil)
    await #expect(throws: Sorry("What is private there kept moving, so Pact took no picture.")) {
      _ = try await See.still(try JSONDecoder().decode(Ask.Still.self, from: Data(#"{"window":1,"blank":["card"],"longest":900}"#.utf8)), eye: self.fake.eye)
    }
  }

  /// What a field holds is left out only where it is private; the box is black in both kinds of picture.
  @Test func whatAPrivateFieldHoldsIsNeverSaid() async throws {
    func value(_ blank: String) async throws -> String? {
      let json = #"{"window":1,"blank":[\#(blank)],"settle":0}"#
      return try await See.sight(try JSONDecoder().decode(Ask.See.self, from: Data(json.utf8)), marks: Marks(), eye: fake.eye).controls.first?.value
    }
    #expect(try await value("") == "4000")
    #expect(try await value(#""card""#) == nil)
  }

  @Test func aStillPictureOfAWindowThatMovedIsBlackedWhereTheFieldIs() async throws {
    fake.before(.look, 2, moveDown)
    let still = try await See.still(try JSONDecoder().decode(Ask.Still.self, from: Data(#"{"window":1,"blank":["card"],"longest":900}"#.utf8)), eye: fake.eye)
    #expect(try isBlack(still["picture"], at: fake.state.withLock { $0.field }))
  }

  private func glance() async throws -> String? {
    try await See.glance(try JSONDecoder().decode(Ask.Glance.self, from: Data(#"{"window":1,"at":[200,150,50,20]}"#.utf8)), eye: fake.eye)["words"]
  }

  @Test func wordsAreReadOfAStillWindow() async throws {
    #expect(try await glance() == "4000 1234")
  }

  /// Where the password fields are is decided by places, so a window that moved says nothing.
  @Test(arguments: [1, 2])
  func noWordsOfAWindowThatMoved(look: Int) async throws {
    fake.before(.look, look, moveDown)
    #expect(try await glance() == "")
  }

  /// A private field that shows up between the first reading and the picture is in the picture: another try, and black.
  @Test func aPrivateFieldThatAppearedIsBlack() async throws {
    fake.before(.look, 1) { $0.shows = false }
    fake.before(.look, 2) { $0.shows = true }
    let sight = try await sight(settle: 0)
    #expect(fake.state.withLock { $0.taken.count } == 2)
    try expectOneFrame(sight)
  }

  /// The window is still and the field moves in it, as when the page scrolls: another try, and both places are black.
  @Test func aFieldThatMovedInAStillWindow() async throws {
    let was = fake.state.withLock { $0.field }
    fake.before(.look, 2) { $0.field.origin.y += 60 }
    let sight = try await sight(settle: 0)
    #expect(fake.state.withLock { $0.taken.count } == 2)
    try expectOneFrame(sight)
    #expect(try !isBlack(sight.picture, at: was))
  }
}
