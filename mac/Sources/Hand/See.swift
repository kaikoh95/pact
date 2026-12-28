import CoreGraphics
import Foundation

struct Eye: Sendable {
  var find: @Sendable (_ window: Int) throws -> Seen
  var settle: @Sendable (Seen, Duration) async throws -> Void
  var look: @Sendable (Seen, _ all: Bool) async throws -> ([Node], [Named])
  var take: @Sendable (Seen, _ longest: Int) async throws -> (image: CGImage, scale: Double)
  var words: @Sendable (Seen, Frame) async throws -> String
  var describe: @Sendable (_ window: Int) throws -> Window
  var over: @Sendable (Seen) -> [(entry: Windows.Entry, system: Bool)] = { _ in [] }

  static let this = Eye(
    find: { try Windows.find($0) },
    settle: { try await See.settle($0, limit: $1) },
    look: { seen, all in
      let nodes = try await Tree.read(seen, all: all)
      return (nodes, Naming.controls(nodes, in: seen.frame, all: all))
    },
    take: { try await Picture.take($0, longest: $1) },
    words: { try await Picture.words($0, at: $1) },
    describe: { try Windows.describe($0) },
    over: { Windows.over($0) })
}

enum See {
  private static func same(_ a: Seen, _ b: Seen) -> Bool {
    let (a, b) = (a.frame, b.frame)
    return max(abs(a.minX - b.minX), abs(a.minY - b.minY), abs(a.width - b.width), abs(a.height - b.height)) <= 1
  }

  static func sight(_ ask: Ask.See, marks: Marks, eye: Eye = .this,
                    stream: @Sendable (CGWindowID, Duration) async -> Bool = { _, _ in false }) async throws -> Sight {
    var seen = try eye.find(ask.window)
    let hidden = try Private(ask.blank)
    if let kind = Windows.prompt(seen) { return try await prompt(seen, kind, window: ask.window, all: ask.all ?? false, hidden: hidden, marks: marks, eye: eye) }
    _ = Picture.warm
    if ask.settle > 0 {
      let first = seen
      try await settle(limit: .milliseconds(ask.settle), stream: { await stream(first.id, $0) }, pictures: { try await eye.settle(first, $0) })
      seen = try eye.find(ask.window)
    }
    let all = ask.all ?? false
    let above = eye.over(seen)
    var prompts = await cleared(above.filter(\.system).map(\.entry), hidden: hidden)
    seen.over = above.filter { !$0.system || prompts[$0.entry.id] != nil }.map(\.entry.id)

    var taken: Taken?
    if let wanted = ask.picture { taken = try await blanked(&seen, ask.window, hidden: hidden, longest: wanted.longest, all: all, eye: eye) }
    if taken != nil, !prompts.isEmpty {
      // A prompt that changed while the picture was taken may be in it with something private.
      let again = await cleared(above.map(\.entry).filter { prompts[$0.id] != nil }, hidden: hidden)
      if again.count != prompts.count { taken = nil }
      prompts = again
    }
    var (nodes, controls): ([Node], [Named]) = ([], [])
    if let taken {
      (nodes, controls) = taken.listed
    } else {
      for _ in 0..<3 {
        (nodes, controls) = try await eye.look(seen, all)
        var now = try eye.find(ask.window)
        if same(now, seen) { break }
        now.over = seen.over
        seen = now
      }
    }

    let names = await marks.keep(controls, nodes: nodes, window: ask.window, all: all)
    var picture: String?
    if let taken, let wanted = ask.picture {
      let shown = Set(taken.shown.1.map { taken.shown.0[$0.node].element })
      let shows = controls.map { shown.contains(nodes[$0.node].element) }
      let tagged = wanted.tags ? Array(zip(names, tags(controls.map(\.control.at), shows: shows))).map { (number: $0, at: $1) } : []
      picture = Picture.jpeg(Picture.draw(taken.image, scale: taken.scale, tags: tagged, black: taken.black)).base64EncodedString()
    }
    let listed = zip(controls, names).map { named, mark in
      var control = named.control
      control.mark = mark
      if hidden.hides(named) { control.value = nil }
      return control
    }
    var window = try eye.describe(ask.window)
    window.frame = Frame(x: seen.frame.minX, y: seen.frame.minY, w: seen.frame.width, h: seen.frame.height)
    var sight = Sight(window: window, picture: picture, scale: taken?.scale ?? 1, controls: listed,
                      words: Naming.words(nodes, in: seen.frame, all: all), more: Naming.more(nodes, in: seen.frame))
    let figures = Naming.figures(nodes, in: seen.frame, all: all)
    if !figures.isEmpty { sight.figures = figures }
    if !above.isEmpty { sight.over = above.map { Windows.describe($0, in: seen, prompt: prompts[$0.entry.id]) } }
    let display = CGDisplayBounds(CGMainDisplayID())
    sight.screen = [display.width, display.height]
    return sight
  }

  /// A prompt of the Mac itself as a window of its own, with no picture.
  private static func prompt(_ seen: Seen, _ kind: Windows.Prompt, window number: Int, all: Bool, hidden: Private, marks: Marks, eye: Eye) async throws -> Sight {
    let nodes = kind == .plain ? await Windows.cleared(seen, hidden: hidden, within: promptLimit) : nil
    var window = try eye.describe(number)
    window.frame = Frame(x: seen.frame.minX, y: seen.frame.minY, w: seen.frame.width, h: seen.frame.height)
    var sight = Sight(window: window, scale: 1, controls: [], words: [], more: More(up: false, down: false))
    if let nodes {
      let read = Naming.read(nodes, in: seen.frame, all: all)
      let names = await marks.keep(read.controls, nodes: nodes, window: number, all: all)
      sight.controls = zip(read.controls, names).map { named, mark in
        var control = named.control
        control.mark = mark
        return control
      }
      sight.words = read.words
      sight.prompt = .open
    } else {
      sight.window.title = ""
      sight.prompt = .shut
    }
    let display = CGDisplayBounds(CGMainDisplayID())
    sight.screen = [display.width, display.height]
    return sight
  }

  private static let promptLimit = Duration.milliseconds(1500)

  private static func cleared(_ entries: [Windows.Entry], hidden: Private) async -> [CGWindowID: [Node]] {
    var found: [CGWindowID: [Node]] = [:]
    for entry in entries {
      let seen = Seen(id: entry.id, pid: entry.pid, bundle: Windows.bundle(of: entry.pid), frame: entry.frame)
      guard Windows.prompt(seen.bundle, owner: entry.owner) == .plain else { continue }
      found[entry.id] = await Windows.cleared(seen, hidden: hidden, within: promptLimit)
    }
    return found
  }

  static func still(_ ask: Ask.Still, eye: Eye = .this) async throws -> [String: String] {
    var seen = try eye.find(ask.window)
    let hidden = try Private(ask.blank)
    guard let taken = try await blanked(&seen, ask.window, hidden: hidden, longest: ask.longest, all: false, eye: eye) else {
      throw Sorry("What is private there kept moving, so Pact took no picture.")
    }
    return ["picture": Picture.jpeg(Picture.draw(taken.image, scale: taken.scale, tags: [], black: taken.black)).base64EncodedString()]
  }

  /// Nothing for a place that touches a password field, and nothing of a window that moved while it was read.
  static func glance(_ ask: Ask.Glance, eye: Eye = .this) async throws -> [String: String] {
    var seen = try eye.find(ask.window)
    // Text recognition never runs over a prompt of the Mac.
    seen.over = eye.over(seen).filter { !$0.system }.map(\.entry.id)
    let at = CGRect(x: ask.at.x, y: ask.at.y, width: ask.at.w, height: ask.at.h).insetBy(dx: -4, dy: -4)
    func secretThere() async throws -> Bool {
      try await eye.look(seen, false).1.contains {
        $0.control.secret == true && at.intersects(CGRect(x: $0.control.at.x, y: $0.control.at.y, width: $0.control.at.w, height: $0.control.at.h))
      }
    }
    if try await secretThere() { return ["words": ""] }
    let words: String
    do { words = try await eye.words(seen, ask.at) }
    catch {
      if try same(eye.find(ask.window), seen) { throw error }
      return ["words": ""]
    }
    let secret = try await secretThere()
    return ["words": try secret || !same(eye.find(ask.window), seen) ? "" : words]
  }

  private struct Taken { let image: CGImage, scale: Double, black: [Frame], listed: ([Node], [Named]), shown: ([Node], [Named]) }

  static func tags(_ places: [Frame], shows: [Bool]) -> [Frame] {
    zip(places, shows).map { $1 ? $0 : Frame(x: 0, y: 0, w: 0, h: 0) }
  }

  private static func blanked(_ seen: inout Seen, _ window: Int, hidden: Private, longest: Int, all: Bool, eye: Eye) async throws -> Taken? {
    func places(_ controls: [Named]) -> [Frame] { controls.filter(hidden.hides).map(\.control.at) }
    var before: [Frame]?
    for _ in 0..<3 {
      if before == nil { before = places(try await eye.look(seen, false).1) }
      let image: CGImage, scale: Double
      do { (image, scale) = try await eye.take(seen, longest) }
      catch {
        var now = try eye.find(window)
        if same(now, seen) { throw error }
        now.over = seen.over
        (seen, before) = (now, nil)
        continue
      }
      let shown = try await eye.look(seen, false)
      let listed = all ? try await eye.look(seen, true) : shown
      let after = places(shown.1)
      var now = try eye.find(window)
      if !same(now, seen) {
        now.over = seen.over
        (seen, before) = (now, nil)
        continue
      }
      if !Picture.moved(before!, after) { return Taken(image: image, scale: scale, black: after + before!, listed: listed, shown: shown) }
      before = after
    }
    return nil
  }

  static func settle(limit: Duration, stream: (Duration) async -> Bool, pictures: (Duration) async throws -> Void) async throws {
    if await !stream(limit) { try await pictures(limit) }
  }

  static func settle(limit: Duration, now: () -> Duration, sleep: (Duration) async throws -> Void, take: () async throws -> Patches) async throws {
    let quiet = Duration.milliseconds(300), every = Duration.milliseconds(150)
    var still = Stillness(quiet: quiet)
    let began = now()
    var lastNew = began
    while now() - began < limit {
      if still.saw(try await take(), at: now()) { lastNew = now() }
      if now() - lastNew >= quiet { return }
      try await sleep(min(every, limit - (now() - began)))
    }
  }

  fileprivate static func settle(_ seen: Seen, limit: Duration) async throws {
    let clock = ContinuousClock(), began = clock.now
    try await settle(limit: limit, now: { clock.now - began }, sleep: { try await Task.sleep(for: $0) }) {
      Stillness.patches(of: try await Picture.buffer(seen, longest: 640).buffer)
    }
  }
}
