// Gives each request to its part. Those for one window are done one at a time, in the order they came.

/// An answer with nothing in it.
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
  /// What the last request for each window leaves behind, for the next one to wait for.
  private var last: [Int: Task<Void, Never>] = [:]

  public init(say: @escaping @Sendable (Told) -> Void) {
    self.say = say
    self.doing = nil
  }

  /// For tests of the line: `doing` stands in for the parts.
  init(say: @escaping @Sendable (Told) -> Void, doing: @escaping Doing) {
    self.say = say
    self.doing = doing
  }

  /// Takes its place in the window's queue now, so that the order of calls is the order of work.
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

  /// Waits for what is under way.
  public func end() async {
    for one in last.values { await one.value }
    // Task 5: end the recordings and the watching here.
  }

  private func done(_ request: Request) async throws -> Got {
    if let doing { return try await doing(request) }
    switch request {
    case .windows(let ask): return ["windows": Windows.list(bundle: ask.bundle)]
    case .see(let ask): return try await See.sight(ask, marks: marks)
    case .glance(let ask): return try await See.glance(ask)
    case .still(let ask): return try await See.still(ask)
    case .press(let ask): return try await act { try await Acts.press(ask, marks: marks) }
    case .choose(let ask): return try await act { try await Acts.choose(ask, marks: marks) }
    case .point(let ask): return try await act { try await Acts.point(ask) }
    case .type(let ask): return try await act { try await Acts.type(ask, marks: marks) }
    case .keys(let ask): return try await act { try await Acts.keys(ask) }
    case .scroll(let ask): return try await act { try await Acts.scroll(ask, marks: marks) }
    case .front(let ask): return try await act { try Acts.front(ask) }

    // MARK: - Task 5: apps
    case .apps: throw Self.notYet
    // MARK: - Task 5: open
    case .open: throw Self.notYet
    // MARK: - Task 5: watch
    case .watch: throw Self.notYet
    // MARK: - Task 5/6: stage
    case .stage: throw Self.notYet
    // MARK: - Task 5: record
    case .record: throw Self.notYet
    // MARK: - Task 5: recordNext
    case .recordNext: throw Self.notYet
    // MARK: - Task 5: recordEnd
    case .recordEnd: throw Self.notYet
    // MARK: - Task 5: switches
    case .switches: throw Self.notYet
    // MARK: - Task 5: openSwitch
    case .openSwitch: throw Self.notYet
    // MARK: - Task 5: icon
    case .icon: throw Self.notYet
    // MARK: - Task 5: trash
    case .trash: throw Self.notYet
    // MARK: - Task 5: reveal
    case .reveal: throw Self.notYet
    }
  }

  /// An act that was refused before it happened answers why.
  private func act(_ work: @Sendable () async throws -> Did) async throws -> Did {
    do { return try await work() }
    catch Refused.no(let why) { return why }
  }

  private static let notYet = Sorry("Not in this version yet.")
}
