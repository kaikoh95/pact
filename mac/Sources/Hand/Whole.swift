// The whole screen, while the Mac is unlocked. For its person alone, from their own paired browser: its picture, and
// their finger and keys on it, which go the way they go on the locked screen (Lock.swift), as events for the whole
// system. And one picture of it for Pact, to see what is in the way outside its window. Pact presses nothing here.
import AppKit
import ApplicationServices
import CoreGraphics
import Foundation

enum Whole {
  /// The main display as what is watched, while the Mac is unlocked.
  static func seen() throws -> Seen {
    guard !Lock.locked else { throw Windows.gone }
    return Seen(id: 0, pid: 0, bundle: "", frame: CGDisplayBounds(CGMainDisplayID()))
  }

  private static func place(_ at: [Double], on screen: CGRect) -> CGPoint? {
    guard at.count == 2, at.allSatisfy({ $0 >= 0 && $0 <= 1 }) else { return nil }
    return CGPoint(x: screen.minX + at[0] * screen.width, y: screen.minY + at[1] * screen.height)
  }

  private static func mouse(_ type: CGEventType, at place: CGPoint) async throws {
    let event = CGEvent(mouseEventSource: CGEventSource(stateID: .hidSystemState), mouseType: type, mouseCursorPosition: place, mouseButton: .left)
    if type != .mouseMoved { event?.setIntegerValueField(.mouseEventClickState, value: 1) }
    Lock.post(event)
    try await Task.sleep(for: .milliseconds(16))
  }

  /// One tap, drag, scroll, key or some words, wherever on the screen they land. Places are shares of the screen.
  /// Nothing is said, kept or written about what was typed.
  static func act(_ ask: Ask.Screen) async throws -> Did {
    guard !Lock.locked else { return .not(.locked) }
    guard AXIsProcessTrusted(), CGPreflightPostEventAccess() else { return .not(.notAllowed) }
    let screen = CGDisplayBounds(CGMainDisplayID())
    if let at = ask.at {
      guard let from = place(at, on: screen) else { return .not(.gone) }
      if let to = ask.to {
        guard let to = place(to, on: screen) else { return .not(.gone) }
        try await mouse(.mouseMoved, at: from)
        try await mouse(.leftMouseDown, at: from)
        for step in 1...12 {
          let part = Double(step) / 12
          try await mouse(.leftMouseDragged, at: CGPoint(x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part))
        }
        try await mouse(.leftMouseUp, at: to)
        return .did(.pointer)
      }
      if let by = ask.by {
        // In shares of the screen. Down and right are positive.
        guard by.count == 2 else { return .not(.gone) }
        try await mouse(.mouseMoved, at: from)
        var left = CGVector(dx: by[0] * screen.width, dy: by[1] * screen.height)
        for _ in 0..<50 where left != .zero {
          let step = CGVector(dx: max(-400, min(400, left.dx)), dy: max(-400, min(400, left.dy)))
          let event = CGEvent(scrollWheelEvent2Source: CGEventSource(stateID: .hidSystemState), units: .pixel, wheelCount: 2, wheel1: Int32(-step.dy), wheel2: Int32(-step.dx), wheel3: 0)
          event?.location = from
          Lock.post(event)
          left = CGVector(dx: left.dx - step.dx, dy: left.dy - step.dy)
          try await Task.sleep(for: .milliseconds(20))
        }
        return .did(.scroll)
      }
      try await Lock.press(at: from, right: ask.right == true, count: ask.again == true ? 2 : 1)
      return .did(.pointer)
    }
    if let keys = ask.keys {
      let pressed = try Shortcut.pressed(keys)
      try await Lock.key(pressed.code, flags: pressed.flags)
    }
    if let words = ask.words, !(try await Lock.type(words, while: { !Lock.locked })) { return .not(.locked) }
    return .did(.keys)
  }

  /// One picture of the whole screen and what is on it, front to back. `black`: windows that are not shown, such as
  /// those of an app the person has switched off for Pact. Pact's own windows never are. `fields`: more to black, on
  /// the screen, such as the private fields of the job's own window.
  static func look(_ ask: Ask.ScreenLook) async throws -> ScreenSight {
    guard !Lock.locked else { throw Sorry("Your Mac is locked.") }
    guard CGPreflightScreenCaptureAccess() else { throw Sorry("Pact may not see the screen yet.") }
    var fields: [CGRect] = []
    if let window = ask.window, let seen = try? Windows.find(window) {
      let hidden = try Private(ask.blank)
      // Unread, and nothing of that window is shown.
      if let nodes = try? await Tree.read(seen, all: false) {
        fields = Naming.controls(nodes, in: seen.frame, all: false).filter(hidden.hides).map {
          CGRect(x: seen.frame.minX + $0.control.at.x, y: seen.frame.minY + $0.control.at.y, width: $0.control.at.w, height: $0.control.at.h).insetBy(dx: -4, dy: -4)
        }
      } else { fields = [seen.frame] }
    }
    let display = CGMainDisplayID(), screen = CGDisplayBounds(display)
    let (black, front) = Windows.onWholeScreen(black: Set(ask.black.compactMap(CGWindowID.init(exactly:))))
    guard let image = LockStream.capture?(display)?.takeRetainedValue() else { throw Sorry("Pact couldn't take a picture of the screen.") }
    let scale = min(Double(image.width) / screen.width, Double(max(1, ask.longest)) / max(screen.width, screen.height))
    let width = max(2, Int(screen.width * scale)), height = max(2, Int(screen.height * scale))
    guard let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
                                  space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else {
      throw Sorry("Pact couldn't take a picture of the screen.")
    }
    context.interpolationQuality = .medium
    context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
    context.setFillColor(CGColor(red: 0, green: 0, blue: 0, alpha: 1))
    // Core Graphics counts from the bottom.
    for frame in black + fields {
      let part = frame.offsetBy(dx: -screen.minX, dy: -screen.minY)
      context.fill(CGRect(x: part.minX * scale, y: Double(height) - part.maxY * scale, width: part.width * scale, height: part.height * scale).integral)
    }
    return ScreenSight(picture: Picture.jpeg(context.makeImage()!).base64EncodedString(), front: front)
  }
}

/// The Mac's clipboard, as text, for its person: what they copied there, or what they bring to paste. Nothing of it
/// is kept, logged or said anywhere here.
enum Clip {
  static func get() -> String { NSPasteboard.general.string(forType: .string) ?? "" }

  static func set(_ text: String) {
    let board = NSPasteboard.general
    board.clearContents()
    board.setString(text, forType: .string)
  }
}
