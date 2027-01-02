// The whole main display: a picture of it for a job, and its person's own hand on it from afar.
import AppKit
import ApplicationServices
import CoreGraphics
import Foundation

enum Whole {
  static func seen() throws -> Seen {
    guard !Lock.locked else { throw Windows.gone }
    return Seen(id: 0, pid: 0, bundle: "", frame: CGDisplayBounds(CGMainDisplayID()))
  }

  static func place(_ at: [Double], on screen: CGRect) -> CGPoint? {
    guard at.count == 2, at.allSatisfy({ $0 >= 0 && $0 <= 1 }) else { return nil }
    // The far edges themselves are already outside the screen.
    return CGPoint(x: min(screen.minX + at[0] * screen.width, screen.maxX - 1), y: min(screen.minY + at[1] * screen.height, screen.maxY - 1))
  }

  /// A mouse at an edge goes on pushing against it, which is what a hidden Dock waits for.
  static func push(from: CGPoint?, to at: CGPoint, on screen: CGRect) -> (x: Int64, y: Int64) {
    func one(_ now: CGFloat, _ was: CGFloat?, _ least: CGFloat, _ most: CGFloat) -> Int64 {
      let by = Int64((now - (was ?? now)).rounded())
      return now <= least ? min(by, -pushes) : now >= most ? max(by, pushes) : by
    }
    return (one(at.x, from?.x, screen.minX, screen.maxX - 1), one(at.y, from?.y, screen.minY, screen.maxY - 1))
  }
  private static let pushes: Int64 = 20

  private static func mouse(_ type: CGEventType, at place: CGPoint) async throws {
    Touch.mouse(type, at: place, count: 1)
    try await Task.sleep(for: .milliseconds(16))
  }

  /// Places are shares of the screen.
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
        if Afar.shared.leads { Afar.shared.move(to: from) } else { try await mouse(.mouseMoved, at: from) }
        var left = CGVector(dx: by[0] * screen.width, dy: by[1] * screen.height)
        for _ in 0..<50 where left != .zero {
          let step = CGVector(dx: max(-400, min(400, left.dx)), dy: max(-400, min(400, left.dy)))
          Touch.wheel(by: step)
          left = CGVector(dx: left.dx - step.dx, dy: left.dy - step.dy)
          try await Task.sleep(for: .milliseconds(20))
        }
        return .did(.scroll)
      }
      try await Lock.press(at: from, right: ask.right == true, count: ask.again == true ? 2 : 1)
      return .did(.pointer)
    }
    if let keys = ask.keys {
      let pressed = try Shortcut(keys)
      try await Lock.key(pressed.code, flags: pressed.flags)
    }
    if let words = ask.words, !(try await Lock.type(words, while: { !Lock.locked })) { return .not(.locked) }
    return .did(.keys)
  }

  /// The fields are read before the picture and after it, and both readings are black: a field that moved meanwhile
  /// is covered where it was and where it is.
  static func look(_ ask: Ask.ScreenLook, marks: Marks) async throws -> ScreenSight {
    guard !Lock.locked else { throw Sorry("Your Mac is locked.") }
    guard CGPreflightScreenCaptureAccess() else { throw Sorry("Pact may not see the screen yet.") }
    let hidden = try Private(ask.blank)
    let screen = CGDisplayBounds(CGMainDisplayID()), black = Set(ask.black.compactMap(CGWindowID.init(exactly:)))
    func taken() async throws -> (before: Shade.Read, picture: (CGImage, scale: Double), after: Shade.Read) {
      let before = await Shade.read(on: screen, black: black, hidden: hidden, within: readWithin)
      let picture = try await WindowStream.picture(longest: ask.longest)
      return (before, picture, await Shade.read(on: screen, black: black, hidden: hidden, within: readWithin))
    }
    var (before, (image, scale), after) = try await taken()
    // A page that was slow to be read is black in that picture, and the AI can do nothing with that.
    if let front = ask.tags.flatMap(CGWindowID.init(exactly:)), !black.contains(front), before.windows[front] == nil || after.windows[front] == nil {
      (before, (image, scale), after) = try await taken()
    }
    func place(_ rect: CGRect) -> Frame { Frame(x: rect.minX - screen.minX, y: rect.minY - screen.minY, w: rect.width, h: rect.height) }
    var tags: [(number: String, at: Frame)] = []
    if let window = ask.tags, let id = CGWindowID(exactly: window), let got = after.windows[id], !black.contains(id) {
      let names = await marks.keep(got.controls, nodes: got.nodes, window: window)
      let cover = after.cover[id] ?? []
      for (named, name) in zip(got.controls, names) {
        let at = CGRect(x: got.seen.frame.minX + named.control.at.x, y: got.seen.frame.minY + named.control.at.y, width: named.control.at.w, height: named.control.at.h)
        if !cover.contains(where: { $0.contains(CGPoint(x: at.midX, y: at.midY)) }) { tags.append((name, place(at))) }
      }
    }
    let drawn = Picture.draw(image, scale: scale, tags: tags, black: (before.black + after.black).map(place))
    let shown = Windows.list(bundle: nil).filter {
      CGRect(x: $0.frame.x, y: $0.frame.y, width: $0.frame.w, height: $0.frame.h).intersects(screen)
    }
    return ScreenSight(picture: Picture.jpeg(drawn).base64EncodedString(), scale: scale, windows: shown)
  }

  private static let readWithin = Duration.milliseconds(1500)
}

/// Nothing of the clipboard is kept, logged or said anywhere here.
enum Clip {
  static func get() -> String { NSPasteboard.general.string(forType: .string) ?? "" }

  static func set(_ text: String) {
    let board = NSPasteboard.general
    board.clearContents()
    board.setString(text, forType: .string)
  }
}
