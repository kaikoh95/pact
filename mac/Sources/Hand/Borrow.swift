// Keys can't name a window. They go to the app's focused one, so for another window of the app the focus is borrowed.
// Measured: in WebKit and in Chromium, making a window main keeps the front app. In Chromium, giving it back would
// lift that window over other apps', so it isn't given back while the app is behind.
import AppKit
import ApplicationServices

enum Borrow {
  enum App: Sendable, Equatable {
    case webkit, chromium, other
    init(pageSays names: [String]?) {
      self = names?.contains("ChromeAXNodeId") == true ? .chromium : names?.contains("AXCaretBrowsingEnabled") == true ? .webkit : .other
    }

    static func of(_ window: Seen) async -> App {
      _ = await Tree.wake(window)
      var queue = Windows.element(window).map { [Element($0)] } ?? [], next = 0
      while next < queue.count, next < 500, queue[next].role != "AXWebArea" {
        queue += queue[next].children
        next += 1
      }
      guard next < queue.count, next < 500 else { return .other }
      var names: CFArray?
      AXUIElementCopyAttributeNames(queue[next].ref, &names)
      return App(pageSays: names as? [String])
    }
  }

  enum Way: Equatable { case direct, borrow, busy }

  /// Seconds.
  static let away = 60.0

  static func way(focused: Bool, active: Bool, asked: Bool, idle: Double, app: App) -> Way {
    if focused { return .direct }
    if asked { return .borrow }
    if app == .other { return .busy }
    return !active || idle >= away ? .borrow : .busy
  }

  static func stop(active: Bool, startedActive: Bool, asked: Bool, idle: Double) -> Bool {
    !asked && active && (!startedActive || idle < away)
  }

  static func givesBack(app: App, interrupted: Bool, stillOurs: Bool, previousThere: Bool) -> Bool {
    stillOurs && previousThere && (app != .chromium || interrupted)
  }

  static func idle() -> Double { idleSince() }
  /// The bench stands in for a person who is at the app, since it only runs while nobody is at the Mac.
  @TaskLocal static var idleSince: @Sendable () -> Double = { untouched() }

  private static func untouched() -> Double {
    let kinds: [CGEventType] = [.keyDown, .flagsChanged, .leftMouseDown, .rightMouseDown, .otherMouseDown, .mouseMoved, .leftMouseDragged, .scrollWheel]
    return [CGEventSourceStateID.hidSystemState, .combinedSessionState].flatMap { table in
      kinds.map { CGEventSource.secondsSinceLastEventType(table, eventType: $0) }
    }.min() ?? 0
  }

  static func sinceKey() -> Double {
    [CGEventSourceStateID.hidSystemState, .combinedSessionState].map { CGEventSource.secondsSinceLastEventType($0, eventType: .keyDown) }.min() ?? 0
  }

  /// By who is in front, not by what the app says of itself: a Chromium that never came forward can say it did.
  static func isActive(_ pid: pid_t) -> Bool { front() == pid }

  /// Asked afresh: the workspace's answer is only as new as the last turn of the run loop.
  static func front() -> pid_t {
    let app: Element? = Element(AXUIElementCreateSystemWide()).element(kAXFocusedApplicationAttribute)
    var pid: pid_t = 0
    if let app, AXUIElementGetPid(app.ref, &pid) == .success { return pid }
    return NSWorkspace.shared.frontmostApplication?.processIdentifier ?? 0
  }

  static func bringBack(_ pid: pid_t) async {
    Running.app(pid)?.activate()
    for _ in 0..<50 where front() != pid { try? await Task.sleep(for: .milliseconds(20)) }
  }
}

struct Borrowed: Sendable {
  private let window: Seen
  private var from: (previous: Element?, app: Borrow.App, startedActive: Bool, asked: Bool)?

  static func take(_ window: Seen, asked: Bool) async throws -> Borrowed {
    if Acts.isFocused(window) { return Borrowed(window: window) }
    let app = await Borrow.App.of(window)
    let active = Borrow.isActive(window.pid)
    guard Borrow.way(focused: false, active: active, asked: asked, idle: Borrow.idle(), app: app) == .borrow,
          let element = Windows.element(window).map(Element.init) else { throw Refused.no(.not(.busy)) }
    let previous = Element.app(window.pid).element(kAXFocusedWindowAttribute)
    let front = Borrow.front()
    element.set(kAXMainAttribute, kCFBooleanTrue)
    let held = Borrowed(window: window, from: (previous, app, active, asked))
    for _ in 0..<10 where !Acts.isFocused(window) { try await Task.sleep(for: .milliseconds(20)) }
    if front != window.pid {
      try await Task.sleep(for: .milliseconds(40))
      if Borrow.front() == window.pid { await Borrow.bringBack(front) }
    }
    guard Acts.isFocused(window) else {
      await held.giveBack()
      throw Refused.no(.not(.busy))
    }
    return held
  }

  private var interrupted: Bool {
    guard let from else { return false }
    return Borrow.stop(active: Borrow.isActive(window.pid), startedActive: from.startedActive, asked: from.asked, idle: Borrow.idle())
  }

  var open: Bool { Acts.isFocused(window) && !interrupted }

  func giveBack() async {
    guard let from, let previous = from.previous else { return }
    let interrupted = interrupted
    if !interrupted { try? await Task.sleep(for: .milliseconds(80)) } // the last key is on its way
    if Borrow.givesBack(app: from.app, interrupted: interrupted || Borrow.isActive(window.pid), stillOurs: Acts.isFocused(window),
                        previousThere: previous.role != nil) {
      previous.set(kAXMainAttribute, kCFBooleanTrue)
    }
  }
}

extension Acts {
  private static let keyboard = Turns()

  static func withKeys<T: Sendable>(_ window: Seen, asked: Bool, _ work: @escaping @Sendable (inout Gate) async throws -> T) async throws -> T {
    try await keyboard.take {
      let held = try await Borrowed.take(window, asked: asked)
      var gate = Gate { held.open }
      do {
        let got = try await work(&gate)
        await held.giveBack()
        return got
      } catch {
        await held.giveBack()
        throw error
      }
    }
  }
}

actor Turns {
  private var last: Task<Void, Never>?
  func take<T: Sendable>(_ work: @escaping @Sendable () async throws -> T) async throws -> T {
    let before = last
    let task = Task<T, any Error> {
      await before?.value
      return try await work()
    }
    last = Task { _ = await task.result }
    return try await task.value
  }
}

actor Usable {
  typealias Look = @Sendable () -> (focused: Bool, active: Bool, idle: Double)
  private struct One { let app: Borrow.App; let look: Look; let deaf: @Sendable () -> Void; var timer: Task<Void, Never>? }
  private var waiting: [Int: One] = [:]
  private let say: @Sendable (Told) -> Void
  private let sleep: @Sendable (Double) async throws -> Void
  private let listen: @Sendable (_ window: Int, _ again: @escaping @Sendable () -> Void) -> @Sendable () -> Void

  init(say: @escaping @Sendable (Told) -> Void,
       sleep: @escaping @Sendable (Double) async throws -> Void = { try await Task.sleep(for: .seconds($0)) },
       listen: @escaping @Sendable (Int, @escaping @Sendable () -> Void) -> @Sendable () -> Void = { _, _ in {} }) {
    (self.say, self.sleep, self.listen) = (say, sleep, listen)
  }

  func wait(for window: Int, app: Borrow.App, look: @escaping Look) {
    forget(window)
    let deaf = listen(window) { [weak self] in Task { await self?.something(window) } }
    waiting[window] = One(app: app, look: look, deaf: deaf)
    waiting[window]?.timer = Task { await self.time(window) }
  }

  func waitForReturn(_ window: Int, there: @escaping @Sendable () -> Bool) {
    forget(window)
    let deaf = listen(window) { [weak self] in Task { await self?.something(window) } }
    waiting[window] = One(app: .other, look: { (there(), false, 0) }, deaf: deaf)
  }

  func something(_ window: Int) {
    guard let one = waiting[window] else { return }
    let now = one.look()
    guard Borrow.way(focused: now.focused, active: now.active, asked: false, idle: now.idle, app: one.app) != .busy else { return }
    forget(window)
    say(.usable(window: window))
  }

  func forget(_ window: Int) {
    guard let one = waiting.removeValue(forKey: window) else { return }
    one.timer?.cancel()
    one.deaf()
  }

  private func time(_ window: Int) async {
    something(window)
    while let one = waiting[window], one.app != .other {
      do { try await sleep(max(1, Borrow.away - one.look().idle)) } catch { return }
      if Task.isCancelled { return }
      something(window)
    }
  }
}
