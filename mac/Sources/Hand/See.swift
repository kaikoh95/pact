// The three ways of looking: see (controls, words and a picture), still (a picture for a list) and glance (the words
// drawn in one place).
import CoreGraphics
import Foundation

enum See {
  /// `stream` waits by the window's own stream, and says no if it has none.
  static func sight(_ ask: Ask.See, marks: Marks, stream: @Sendable (CGWindowID, Duration) async -> Bool = { _, _ in false }) async throws -> Sight {
    let seen = try Windows.find(ask.window)
    let hidden = try Private(ask.blank)
    _ = Picture.warm
    if ask.settle > 0 {
      try await settle(limit: .milliseconds(ask.settle), stream: { await stream(seen.id, $0) }, pictures: { try await settle(seen, limit: $0) })
    }
    let all = ask.all ?? false

    var (nodes, controls) = try await look(seen, all: all)
    var picture: String?, scale = 1.0
    var drawn: (taken: Taken, shows: [Bool], tags: Bool)?
    if let wanted = ask.picture {
      let visible = all ? try await look(seen, all: false).1 : controls
      if let taken = try await blanked(seen, visible: visible, hidden: hidden, longest: wanted.longest) {
        if !all { (nodes, controls) = (taken.nodes, taken.controls) }
        let shown = Set(taken.controls.map { taken.nodes[$0.node].element })
        drawn = (taken, controls.map { shown.contains(nodes[$0.node].element) }, wanted.tags)
        scale = taken.scale
      }
    }

    let names = await marks.keep(controls, nodes: nodes, window: ask.window, all: all)
    // the picture has the numbers of the list, so it is drawn once they are given
    if let (taken, shows, wanted) = drawn {
      let tagged = wanted ? Array(zip(names, tags(controls.map(\.control.at), shows: shows))).map { (number: $0, at: $1) } : []
      picture = Picture.jpeg(Picture.draw(taken.image, scale: taken.scale, tags: tagged, black: taken.black)).base64EncodedString()
    }
    let listed = zip(controls, names).map { named, mark in
      var control = named.control
      control.mark = mark
      if hidden.hides(named) { control.value = nil }
      return control
    }
    return Sight(window: try Windows.describe(ask.window), picture: picture, scale: scale, controls: listed,
                 words: Naming.words(nodes, in: seen.frame, all: all), more: Naming.more(nodes, in: seen.frame))
  }

  static func still(_ ask: Ask.Still) async throws -> [String: String] {
    let seen = try Windows.find(ask.window)
    let hidden = try Private(ask.blank)
    let visible = try await look(seen, all: false).1
    guard let taken = try await blanked(seen, visible: visible, hidden: hidden, longest: ask.longest) else {
      throw Sorry("What is private there kept moving, so Pact took no picture.")
    }
    return ["picture": Picture.jpeg(Picture.draw(taken.image, scale: taken.scale, tags: [], black: taken.black)).base64EncodedString()]
  }

  /// Nothing for a place that touches a password field.
  static func glance(_ ask: Ask.Glance) async throws -> [String: String] {
    let seen = try Windows.find(ask.window)
    let at = CGRect(x: ask.at.x, y: ask.at.y, width: ask.at.w, height: ask.at.h).insetBy(dx: -4, dy: -4)
    func secretThere() async throws -> Bool {
      try await look(seen, all: false).1.contains {
        $0.control.secret == true && at.intersects(CGRect(x: $0.control.at.x, y: $0.control.at.y, width: $0.control.at.w, height: $0.control.at.h))
      }
    }
    if try await secretThere() { return ["words": ""] }
    let words = try await Picture.words(seen, at: ask.at)
    return ["words": try await secretThere() ? "" : words]
  }

  private static func look(_ seen: Seen, all: Bool) async throws -> ([Node], [Named]) {
    let nodes = try await Tree.read(seen, all: all)
    return (nodes, Naming.controls(nodes, in: seen.frame, all: all))
  }

  private struct Taken { let image: CGImage, scale: Double, black: [Frame], nodes: [Node], controls: [Named] }

  /// A frame of no size is not drawn.
  static func tags(_ places: [Frame], shows: [Bool]) -> [Frame] {
    zip(places, shows).map { $1 ? $0 : Frame(x: 0, y: 0, w: 0, h: 0) }
  }

  /// A picture whose private fields were in the same place before and after it was taken. Nil after three tries.
  private static func blanked(_ seen: Seen, visible: [Named], hidden: Private, longest: Int) async throws -> Taken? {
    func places(_ controls: [Named]) -> [Frame] { controls.filter(hidden.hides).map(\.control.at) }
    var before = places(visible)
    for _ in 0..<3 {
      let (image, scale) = try await Picture.take(seen, longest: longest)
      let (nodes, controls) = try await look(seen, all: false)
      let after = places(controls)
      if !Picture.moved(before, after) { return Taken(image: image, scale: scale, black: after + before, nodes: nodes, controls: controls) }
      before = after
    }
    return nil
  }

  // MARK: - Waiting for it to stop changing

  /// By the watched window's stream, or else by pictures of its own.
  static func settle(limit: Duration, stream: (Duration) async -> Bool, pictures: (Duration) async throws -> Void) async throws {
    if await !stream(limit) { try await pictures(limit) }
  }

  /// Until nothing new came for 300 ms, or the time is up.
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

  /// With pictures of its own, 150 ms apart, for as long as it waits.
  private static func settle(_ seen: Seen, limit: Duration) async throws {
    let clock = ContinuousClock(), began = clock.now
    try await settle(limit: limit, now: { clock.now - began }, sleep: { try await Task.sleep(for: $0) }) {
      Stillness.patches(of: try await Picture.buffer(seen, longest: 640).buffer)
    }
  }
}
