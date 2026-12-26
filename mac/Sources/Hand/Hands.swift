import AppKit
import ApplicationServices
import Foundation

private final class Token: @unchecked Sendable {
  let value: any NSObjectProtocol
  init(_ value: any NSObjectProtocol) { self.value = value }
}

struct Nothing: Encodable, Sendable {
  func encode(to encoder: any Encoder) throws {
    var value = encoder.singleValueContainer()
    try value.encodeNil()
  }
}

public actor Hands {
  public typealias Got = any Encodable & Sendable
  typealias Doing = @Sendable (Request) async throws -> Got

  private let say: @Sendable (Told) -> Void
  private let doing: Doing?
  private let marks = Marks()
  private var last: [Int: Task<Void, Never>] = [:]
  private var stage: (@Sendable (Seen?) async -> Void)?
  var live: Live?
  var picture: (@Sendable (Data) async -> Void)?
  private var usable: Usable?
  private var made: Watching?
  private lazy var cleans = Cleans(say: say)

  public init(say: @escaping @Sendable (Told) -> Void) {
    self.say = say
    self.doing = nil
  }

  init(say: @escaping @Sendable (Told) -> Void, doing: @escaping Doing) {
    self.say = say
    self.doing = doing
  }

  func start(_ request: Request) -> Task<Got, any Error> {
    let before = request.window.flatMap { last[$0] }
    let work = Task<Got, any Error> {
      await before?.value
      return try await self.done(request)
    }
    if let window = request.window { last[window] = Task { _ = await work.result } }
    return work
  }

  public func answer(_ request: Request) async throws -> Got {
    try await start(request).value
  }

  public func end() async {
    await endCleans()
    await Self.finish(waiting: Array(last.values), made)
  }

  func endCleans() async { await cleans.end() }

  private func open(clean ask: Ask.Clean, _ url: String, in window: Int?) async throws -> Window {
    if let window, try cleans.part(of: Windows.find(window).pid) != ask.part { throw Windows.gone }
    let pid = try cleans.open(ask, url: url)
    if let window { return try Windows.describe(window) }
    for _ in 0..<100 {
      let own = Screen.windows(of: pid)
      if let id = Windows.order().first(where: own.contains) { return try Windows.describe(Int(id)) }
      try await Task.sleep(for: .milliseconds(100))
    }
    await cleans.end(part: ask.part)
    throw Sorry("Pact couldn't make a clean window.")
  }

  static func finish(waiting: [Task<Void, Never>], _ watching: Watching?) async {
    await within(.milliseconds(4500)) {
      await withTaskGroup(of: Void.self) { group in
        group.addTask { await watching?.end() }
        group.addTask { for one in waiting { await one.value } }
      }
    }
  }

  var watching: Watching {
    if let made { return made }
    let one = Watching(say: say)
    made = one
    return one
  }

  private func done(_ request: Request) async throws -> Got {
    let got: Got
    note(request)
    defer { note(request) }
    do { got = try await answered(request) }
    catch let error as Sorry where error == Windows.away {
      if let window = request.window { await waitForReturn(window) }
      throw error
    }
    if let did = got as? Did, case .not(.away, _) = did, let window = request.window { await waitForReturn(window) }
    return got
  }

  private func note(_ request: Request) {
    switch request {
    case .press, .choose, .point, .type, .keys, .scroll, .front, .open:
      guard let id = request.window.flatMap(CGWindowID.init(exactly:)), let seen = Screen.window(id) else { return }
      Deeds.shared.acted(seen.pid, window: id)
    default: break
    }
  }

  private func waitForReturn(_ window: Int) async {
    guard let id = CGWindowID(exactly: window) else { return }
    let waits = usable ?? Usable(say: say, listen: Self.listen)
    usable = waits
    await waits.waitForReturn(window) { Windows.isOnScreen(id) }
  }

  private func answered(_ request: Request) async throws -> Got {
    if let doing { return try await doing(request) }
    switch request {
    case .windows(let ask): return ["windows": Windows.list(bundle: ask.bundle)]
    case .see(let ask):
      let watching = made
      return try await See.sight(ask, marks: marks) { await watching?.settle($0, most: $1) ?? false }
    case .glance(let ask): return try await See.glance(ask)
    case .still(let ask): return try await See.still(ask)
    case .press(let ask): return try await act { try await Acts.press(ask, marks: marks) }
    case .choose(let ask): return try await tellWhenUsable(ask.window, after: act { try await Acts.choose(ask, marks: marks) })
    case .point(let ask): return try await act { try await stillThere(ask.window, ask.seen, ask.at) ? Acts.point(ask, marks: marks) : .not(.gone) }
    case .drag(let ask): return try await act { try await stillThere(ask.window, ask.seen, ask.from) ? Acts.drag(ask) : .not(.gone) }
    case .type(let ask): return try await tellWhenUsable(ask.window, after: act { try await Acts.type(ask, marks: marks) })
    case .keys(let ask): return try await tellWhenUsable(ask.window, after: act { try await Acts.keys(ask) })
    case .scroll(let ask): return try await act { try await Acts.scroll(ask, marks: marks) }
    case .front(let ask): return try await act { try Acts.front(ask) }

    case .apps: return Apps(Opening.apps())
    case .open(let ask):
      if let clean = ask.clean { return ["window": try await open(clean: clean, ask.url ?? "", in: ask.window)] }
      do {
        let opened = try await Opening.open(ask)
        if let id = CGWindowID(exactly: opened.id), let seen = Screen.window(id) { Deeds.shared.acted(seen.pid, window: id) }
        return ["window": opened]
      }
      catch let busy as Opening.Busy {
        await waitFor(Int(busy.window), focusedCounts: busy.given)
        throw Sorry("busy") // exactly this: there is no window to answer with
      }
    case .cleanEnd(let ask): await cleans.end(part: ask.part); return Nothing()
    case .pick: return ["files": await Files.pick()]
    case .textOf(let ask): return ["pages": try Files.text(of: ask.file)]
    case .watch(let ask):
      if ask.windows.isEmpty { await marks.reset() }
      await watching.watch(ask.windows)
      return Nothing()
    case .stage(let ask):
      try await layer(over: ask.window)
      return Nothing()
    case .record(let ask): return ["started": try await watching.record(try Windows.find(ask.window), file: ask.file)]
    case .recordNext(let ask): try await watching.recordings.next(ask.file, try Windows.find(ask.window)); return Nothing()
    case .recordEnd(let ask): return try await watching.recordings.end(ask.file)
    case .switches: return await watching.state()
    case .openSwitch(let ask): await watching.switches.open(ask.which); return Nothing()
    case .icon(let ask): return ["picture": try Opening.icon(bundle: ask.bundle).base64EncodedString()]
    case .trash(let ask): return ["bytes": try Opening.trash(ask.files)]
    case .reveal(let ask): try Opening.reveal(ask.file); return Nothing()
    case .stay(let ask): Stay.shared.set(ask.on, display: ask.display ?? false); return Nothing()
    case .login(let ask): return ["on": try Login.set(ask.on)]
    case .live(let ask):
      try await living.start(window: ask.window, longest: ask.longest, rate: ask.rate, blank: ask.blank, whole: ask.whole == true, over: ask.over == true)
      return Nothing()
    case .liveNext: await living.next(); return Nothing()
    case .liveChange(let ask): await living.change(rate: ask.rate, fresh: ask.fresh == true); return Nothing()
    case .unlock(let ask): return try await Lock.act(ask)
    case .screen(let ask): return try await Whole.act(ask)
    case .screenLook(let ask): return try await Whole.look(ask)
    case .clipGet: return ["text": Clip.get()]
    case .clipSet(let ask): Clip.set(ask.text); return Nothing()
    case .wake: return ["woke": await Lock.wakeForWork()]
    }
  }

  private func act(_ work: @Sendable () async throws -> Did) async throws -> Did {
    do { return try await work() }
    catch Refused.no(let why) { return why }
  }

  private func tellWhenUsable(_ window: Int, after did: Did) async -> Did {
    if case .not(.busy, _) = did { await waitFor(window) } else { await usable?.forget(window) }
    return did
  }

  private func waitFor(_ window: Int, focusedCounts: Bool = true) async {
    guard let seen = try? Windows.find(window) else { return }
    let app = await Borrow.App.of(seen)
    let waits = usable ?? Usable(say: say, listen: Self.listen)
    usable = waits
    await waits.wait(for: window, app: app) { (focusedCounts && Acts.isFocused(seen), Borrow.isActive(seen.pid), Borrow.idle()) }
  }

  private static let listen: @Sendable (Int, @escaping @Sendable () -> Void) -> @Sendable () -> Void = { window, again in
    guard let seen = CGWindowID(exactly: window).flatMap(Windows.there) else { return {} }
    let loop = Loop()
    let notices = Notices(pid: seen.pid, loop: loop) { _, _ in again() }
    notices.listen([kAXFocusedWindowChangedNotification, kAXApplicationDeactivatedNotification,
                    kAXWindowDeminiaturizedNotification, kAXApplicationShownNotification], to: Element.app(seen.pid))
    // The window server needs a moment before it says the window is there.
    let token = NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.activeSpaceDidChangeNotification, object: nil, queue: nil) { _ in
      DispatchQueue.global().asyncAfter(deadline: .now() + 0.3, execute: again)
    }
    let heard = Token(token)
    return {
      NSWorkspace.shared.notificationCenter.removeObserver(heard.value)
      notices.stop()
      loop.stop()
    }
  }

  private static let notYet = Sorry("Not in this version yet.")
}

extension Hands {
  public func onStage(_ show: @escaping @Sendable (Seen?) async -> Void) { stage = show }

  private func layer(over window: Int?) async throws {
    guard let stage else { throw Self.notYet }
    do {
      await stage(try window.map(Windows.find))
    } catch {
      await stage(nil)
      throw error
    }
  }
}

extension Hands {
  func onPicture(_ send: @escaping @Sendable (Data) async -> Void) { picture = send }

  var living: Live {
    if let live { return live }
    let one = Live(send: picture ?? { _ in })
    live = one
    return one
  }

  func stillThere(_ window: Int, _ seen: Double?, _ at: [Double]) async -> Bool {
    guard let seen else { return true }
    guard at.count == 2, let live else { return false }
    return await live.unchanged(window: window, since: seen, at: CGPoint(x: at[0], y: at[1]))
  }

  func stopLive() async { await live?.end() }
}
