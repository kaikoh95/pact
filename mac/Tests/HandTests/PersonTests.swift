// The person being noticed, with made-up events. No tap is made and nothing on this Mac is listened to.
import CoreGraphics
import Foundation
import Testing
@testable import Hand

struct PersonTests {
  func at(_ seconds: Double) -> Duration { .milliseconds(Int(seconds * 1000)) }
  /// Window 7 is watched and lies at the left, window 8 isn't and lies at the right.
  func around(front: CGWindowID? = 7, layerKeys: Bool = false, areas: [CGRect] = []) -> Noticing.Around {
    Noticing.Around(watched: [7, 9], under: { $0.x < 500 ? 7 : 8 }, typingIn: { front }, layer: .init(areas: areas, hasKeyboard: layerKeys))
  }
  let left = CGPoint(x: 100, y: 100), right = CGPoint(x: 900, y: 100)

  @Test func aClickOrTheWheelCountsWhereTheTopWindowIsWatched() {
    var noticing = Noticing()
    #expect(noticing.heard(.button, at: left, time: at(0), around()) == .touched(window: 7, how: .click))
    #expect(noticing.heard(.wheel, at: left, time: at(0), around()) == .touched(window: 7, how: .scroll))
    #expect(noticing.heard(.button, at: right, time: at(1), around()) == nil)
    #expect(noticing.heard(.wheel, at: right, time: at(1), around()) == nil)
  }

  @Test func aKeyCountsInTheFrontAppsWindowWhileTheLayerHasNoKeyboard() {
    var noticing = Noticing()
    #expect(noticing.heard(.key, at: right, time: at(0), around()) == .touched(window: 7, how: .type))
    #expect(noticing.heard(.key, at: left, time: at(1), around(front: 8)) == nil)
    #expect(noticing.heard(.key, at: left, time: at(2), around(front: nil)) == nil)
    #expect(noticing.heard(.key, at: left, time: at(3), around(layerKeys: true)) == nil)
  }

  @Test func aClickOnTheLayerIsNotATouch() {
    var noticing = Noticing()
    let areas = [CGRect(x: 80, y: 80, width: 40, height: 40)]
    #expect(noticing.heard(.button, at: left, time: at(0), around(areas: areas)) == nil)
    #expect(noticing.heard(.wheel, at: left, time: at(0), around(areas: areas)) == nil)
    #expect(noticing.heard(.button, at: CGPoint(x: 200, y: 200), time: at(0), around(areas: areas)) != nil)
  }

  @Test func eachWindowTellsTheSameAtMostTwiceASecond() {
    var noticing = Noticing()
    var told: [Double] = []
    for step in 0..<40 {
      let time = Double(step) * 0.05
      if noticing.heard(.wheel, at: left, time: at(time), around()) != nil { told.append(time) }
    }
    #expect(told == [0, 0.5, 1, 1.5])
    #expect(noticing.heard(.button, at: left, time: at(1.95), around()) != nil) // another how
  }

  /// A look at the order of all windows takes a millisecond or two, and a wheel says a hundred things a second.
  @Test func scrollingSomewhereElseIsLookedUpFourTimesASecond() {
    var noticing = Noticing(), looked = 0
    let elsewhere = Noticing.Around(watched: [7], under: { _ in looked += 1; return 8 }, typingIn: { nil }, layer: .init())
    for step in 0..<100 { #expect(noticing.heard(.wheel, at: right, time: at(Double(step) * 0.01), elsewhere) == nil) }
    #expect(looked == 4)
    #expect(noticing.heard(.button, at: left, time: at(1), around()) != nil) // a click never waits
  }

  @Test func withNothingWatchedNothingIsLookedUp() {
    var noticing = Noticing(), looked = 0
    let empty = Noticing.Around(watched: [], under: { _ in looked += 1; return 7 }, typingIn: { looked += 1; return 7 }, layer: .init())
    for kind in [Noticing.Kind.button, .key, .wheel] { #expect(noticing.heard(kind, at: left, time: at(0), empty) == nil) }
    #expect(looked == 0)
  }

  /// What was typed is nobody's business: there is no code that could read it.
  @Test func noKeyIsEverRead() throws {
    let file = URL(fileURLWithPath: #filePath).appending(path: "../../../Sources/Hand/Person.swift").standardized
    let source = try String(contentsOf: file, encoding: .utf8)
    #expect(source.contains("tapCreate") && source.contains("listenOnly"))
    for word in ["keyboardEventKeycode", "keyboardGetUnicodeString", "keyboardEventCharacter", "NSEvent(cgEvent", "charactersIgnoringModifiers"] {
      #expect(!source.contains(word), "\(word)")
    }
  }
}
