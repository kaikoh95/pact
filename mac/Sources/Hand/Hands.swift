import AppKit
import ApplicationServices
import Foundation

struct Opened: Encodable, Sendable {
  var window: Window
  var made: [Made]?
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
    note(request)
    defer { note(request) }
    return try await answered(request)
  }

  private func note(_ request: Request) {
    switch request {
    case .press, .choose, .point, .drag, .hold, .type, .keys, .scroll, .front, .open:
      guard let id = request.window.flatMap(CGWindowID.init(exactly:)), let seen = Screen.window(id) else { return }
      Deeds.shared.acted(seen.pid, window: id)
    default: break
    }
  }

  private func answered(_ request: Request) async throws -> Got {
    if let doing { return try await doing(request) }
    let marks = marks
    switch request {
    case .windows(let ask): return ["windows": Windows.list(bundle: ask.bundle)]
    case .see(let ask):
      let watching = made
      return try await See.sight(ask, marks: marks) { await watching?.settle($0, most: $1) ?? false }
    case .glance(let ask): return try await See.glance(ask)
    case .still(let ask): return try await See.still(ask)
    case .press(let ask): return try await act { try await Acts.press(ask, marks: marks) }
    case .choose(let ask): return try await act { try await Acts.choose(ask, marks: marks) }
    case .point(let ask): return try await act { try await self.stillThere(ask.window, ask.seen, ask.at) ? Acts.point(ask, marks: marks) : .not(.gone) }
    case .drag(let ask): return try await act { try await self.stillThere(ask.window, ask.seen, ask.from) ? Acts.drag(ask) : .not(.gone) }
    case .hold(let ask): return try await act { try await Acts.hold(ask) }
    case .under(let ask): return try await Desk.under(ask)
    case .type(let ask): return try await act { try await Acts.type(ask, marks: marks) }
    case .keys(let ask): return try await act { try await Acts.keys(ask) }
    case .scroll(let ask): return try await act { try await Acts.scroll(ask, marks: marks) }
    case .front(let ask): return try await act { try await Acts.front(ask) }

    case .apps: return Apps(Opening.apps())
    case .open(let ask):
      if let clean = ask.clean { return ["window": try await open(clean: clean, ask.url ?? "", in: ask.window)] }
      let (opened, made) = try await Turns.desktop.take {
        _ = Deeds.shared.takeFresh()
        let window = try await Mine.during { try await Opening.open(ask) }
        return (window, Deeds.shared.takeFresh())
      }
      if let id = CGWindowID(exactly: opened.id), let seen = Screen.window(id) { Deeds.shared.acted(seen.pid, window: id) }
      return Opened(window: opened, made: made.isEmpty ? nil : made)
    case .close(let ask): return ["left": try await Turns.desktop.take { try await Closing.close(ask.made) }]
    case .cleanEnd(let ask): await cleans.end(part: ask.part); return Nothing()
    case .pick: return ["files": await Files.pick()]
    case .textOf(let ask): return ["pages": try Files.text(of: ask.file)]
    case .watch(let ask):
      if ask.window == nil { await marks.reset() }
      await watching.watch(ask.window.map { [$0] } ?? [])
      return Nothing()
    case .stage(let ask):
      try await layer(on: ask.on)
      return Nothing()
    case .record(let ask): return ["started": try await watching.record(file: ask.file)]
    case .recordEnd(let ask): return try await watching.recordings.end(ask.file)
    case .switches: return await watching.state()
    case .openSwitch(let ask): await watching.switches.open(ask.which); return Nothing()
    case .icon(let ask): return ["picture": try Opening.icon(bundle: ask.bundle).base64EncodedString()]
    case .trash(let ask): return ["bytes": try Opening.trash(ask.files)]
    case .reveal(let ask): try Opening.reveal(ask.file); return Nothing()
    case .stay(let ask): Stay.shared.set(ask.on, display: ask.display ?? false, mains: ask.mains ?? false); return Nothing()
    case .login(let ask): return ["on": try Login.set(ask.on)]
    case .shortcut(let ask): try await HotKey.shared.set(ask.keys); return Nothing()
    case .live(let ask):
      try await living.start(window: ask.window, longest: ask.longest, rate: ask.rate, blank: ask.blank, whole: ask.whole == true, over: ask.over == true, off: ask.off ?? [])
      return Nothing()
    case .liveNext: await living.next(); return Nothing()
    case .liveChange(let ask): await living.change(rate: ask.rate, fresh: ask.fresh == true); return Nothing()
    case .unlock(let ask): return try await Lock.act(ask)
    case .screen(let ask):
      // Their own hand, from afar: it ends what Pact was doing, as the hand at the Mac does.
      Mine.shared.theirs(used: true)
      let display = CGDisplayBounds(CGMainDisplayID())
      let at = ask.at.map { zip($0, [display.width, display.height]).map(*) } ?? []
      return try await act { try await self.stillThere(Lock.window, ask.seen, at) ? Whole.act(ask) : .not(.gone) }
    case .mouse(let ask):
      if ask.act != .leave { Mine.shared.theirs(used: ask.act == .press) }
      let led = Afar.shared.leads
      let done = try await Turns.desktop.take { try await Afar.shared.act(ask) }
      if Afar.shared.leads != led { await live?.pointed() }
      return done
    case .screenLook(let ask): return try await Whole.look(ask, marks: marks)
    case .clipGet: return ["text": Clip.get()]
    case .clipSet(let ask): Clip.set(ask.text); return Nothing()
    case .wake: return ["woke": await Lock.wakeForWork()]
    }
  }

  /// One at a time, and ended by the person's hand on the Mac from the moment it began.
  private func act(_ work: @escaping @Sendable () async throws -> Did) async throws -> Did {
    try await Turns.desktop.take {
      do { return try await Mine.during(work) }
      catch Refused.no(let why) { return why }
    }
  }

  private static let notYet = Sorry("Not in this version yet.")
}

extension Hands {
  public func onStage(_ show: @escaping @Sendable (Seen?) async -> Void) { stage = show }

  private func layer(on: Bool) async throws {
    guard let stage else { throw Self.notYet }
    await stage(on ? Seen(id: 0, pid: 0, bundle: "", frame: CGDisplayBounds(CGMainDisplayID())) : nil)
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
