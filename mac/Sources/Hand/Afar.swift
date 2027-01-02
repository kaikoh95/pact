// The person's own mouse, from a browser of theirs. Their page draws the pointer itself, so while it leads, the picture
// leaves the pointer out.
import AppKit
import ApplicationServices
import CryptoKit
import os

final class Afar: Sendable {
  static let shared = Afar()

  struct Event: Equatable, Sendable {
    var type: CGEventType, at: CGPoint, right = false, count: Int64 = 0, flags: CGEventFlags = []
  }
  private struct Held { var right: Bool, at: CGPoint, count: Int64, flags: CGEventFlags, heard: ContinuousClock.Instant }
  private struct State { var held: Held?; var leads = false; var presses = 0 }

  private let state = OSAllocatedUnfairLock(initialState: State())
  private let post: @Sendable (Event) -> Void
  /// The page says where the mouse is every second while it holds: a line that drops must not leave the button down.
  private let quiet: Duration

  init(quiet: Duration = .seconds(3), post: @escaping @Sendable (Event) -> Void = Afar.post) {
    (self.quiet, self.post) = (quiet, post)
  }

  var leads: Bool { state.withLock { $0.leads } }

  func move(to at: CGPoint) {
    let held = state.withLock { state -> Held? in
      state.leads = true
      state.held?.at = at
      state.held?.heard = .now
      return state.held
    }
    guard let held else { return post(Event(type: .mouseMoved, at: at)) }
    post(Event(type: held.right ? .rightMouseDragged : .leftMouseDragged, at: at, right: held.right, count: held.count, flags: held.flags))
  }

  func press(at: CGPoint, right: Bool, count: Int64, flags: CGEventFlags) {
    release()
    post(Event(type: .mouseMoved, at: at, flags: flags))
    let mine = state.withLock { state in
      state.leads = true
      state.held = Held(right: right, at: at, count: count, flags: flags, heard: .now)
      state.presses += 1
      return state.presses
    }
    post(Event(type: right ? .rightMouseDown : .leftMouseDown, at: at, right: right, count: count, flags: flags))
    Task { [weak self, quiet] in
      while let heard = self?.state.withLock({ $0.presses == mine ? $0.held?.heard : nil }) {
        if ContinuousClock.now - heard >= quiet { self?.release(); return }
        try? await Task.sleep(until: heard + quiet, clock: .continuous)
      }
    }
  }

  func lift(at: CGPoint) {
    if state.withLock({ $0.held != nil }) { move(to: at) }
    release()
  }

  /// Someone else moves the pointer from here on, so the picture shows it again.
  func yield() {
    release()
    state.withLock { $0.leads = false }
  }

  private func release() {
    guard let held = state.withLock({ state -> Held? in defer { state.held = nil }; return state.held }) else { return }
    post(Event(type: held.right ? .rightMouseUp : .leftMouseUp, at: held.at, right: held.right, count: held.count, flags: held.flags))
  }

  static let post: @Sendable (Event) -> Void = { one in
    let event = CGEvent(mouseEventSource: CGEventSource(stateID: .hidSystemState), mouseType: one.type, mouseCursorPosition: one.at, mouseButton: one.right ? .right : .left)
    event?.flags = one.flags
    if one.type != .mouseMoved { event?.setIntegerValueField(.mouseEventClickState, value: one.count) }
    if [.mouseMoved, .leftMouseDragged, .rightMouseDragged].contains(one.type) {
      let by = Whole.push(from: CGEvent(source: nil)?.location, to: one.at, on: CGDisplayBounds(CGMainDisplayID()))
      event?.setIntegerValueField(.mouseEventDeltaX, value: by.x)
      event?.setIntegerValueField(.mouseEventDeltaY, value: by.y)
    }
    Touch.post(event)
  }

  func act(_ ask: Ask.Mouse) async throws -> Moused {
    if ask.act == .leave { yield(); return Moused(did: .did(.pointer)) }
    guard !Lock.locked else { return Moused(did: .not(.locked)) }
    guard AXIsProcessTrusted(), CGPreflightPostEventAccess() else { return Moused(did: .not(.notAllowed)) }
    guard let at = Whole.place(ask.at, on: CGDisplayBounds(CGMainDisplayID())) else { return Moused(did: .not(.gone)) }
    switch ask.act {
    case .move: move(to: at)
    case .press: press(at: at, right: ask.right == true, count: Int64(min(3, max(1, ask.times ?? 1))), flags: try Shortcut.flags(ask.with ?? ""))
    case .lift: lift(at: at)
    case .leave: break
    }
    return Moused(did: .did(.pointer), cursor: await Cursor.now(saw: ask.saw))
  }
}

struct Moused: Encodable {
  var did: Did, cursor: Cursor?
  private enum Key: String, CodingKey { case cursor }
  init(did: Did, cursor: Cursor? = nil) { (self.did, self.cursor) = (did, cursor) }
  func encode(to encoder: any Encoder) throws {
    try did.encode(to: encoder)
    var values = encoder.container(keyedBy: Key.self)
    try values.encodeIfPresent(cursor, forKey: .cursor)
  }
}

/// How the pointer looks now, such as a hand over a link. `png` only when the page doesn't have that one yet.
struct Cursor: Encodable, Equatable {
  var id: String, png: String?, size, spot: [Double]

  private static let most = 128.0 // the largest a browser takes

  @MainActor static func now(saw: String?) -> Cursor? {
    guard let cursor = NSCursor.currentSystem else { return nil }
    let size = cursor.image.size
    guard size.width > 0, size.height > 0, size.width <= most, size.height <= most, let png = drawn(cursor.image) else { return nil }
    let id = SHA256.hash(data: png).prefix(6).map { String(format: "%02x", $0) }.joined()
    return Cursor(id: id, png: id == saw ? nil : png.base64EncodedString(), size: [size.width, size.height], spot: [cursor.hotSpot.x, cursor.hotSpot.y])
  }

  /// Two pixels for each point, whatever the Mac's own screen has.
  @MainActor private static func drawn(_ image: NSImage) -> Data? {
    guard let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(image.size.width * 2), pixelsHigh: Int(image.size.height * 2), bitsPerSample: 8,
                                        samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0) else { return nil }
    bitmap.size = image.size
    NSGraphicsContext.saveGraphicsState()
    defer { NSGraphicsContext.restoreGraphicsState() }
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)
    image.draw(in: NSRect(origin: .zero, size: image.size))
    return bitmap.representation(using: .png, properties: [:])
  }
}
