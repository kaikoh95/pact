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
  /// What the last request for each window leaves behind, for the next one to wait for.
  private var last: [Int: Task<Void, Never>] = [:]
  /// Keeps the layer over a window, or takes it away. Only the app has one: see `onStage`.
  private var stage: (@Sendable (Seen?) async -> Void)?
  // Task 5: watching, recording and the switches, made when first needed.
  private var made: Watching?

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
    // Task 5: and finishes the recordings, without waiting for a request that hangs.
    await Self.finish(waiting: Array(last.values), made)
  }

  // Task 5: back within 5 seconds, whatever hangs.
  static func finish(waiting: [Task<Void, Never>], _ watching: Watching?) async {
    await within(.milliseconds(4500)) {
      await withTaskGroup(of: Void.self) { group in
        group.addTask { await watching?.end() }
        group.addTask { for one in waiting { await one.value } }
      }
    }
  }

  // Task 5
  var watching: Watching {
    if let made { return made }
    let one = Watching(say: say)
    made = one
    return one
  }

  private func done(_ request: Request) async throws -> Got {
    if let doing { return try await doing(request) }
    switch request {
    case .windows(let ask): return ["windows": Windows.list(bundle: ask.bundle)]
    case .see: throw Self.notYet
    case .glance: throw Self.notYet
    case .still: throw Self.notYet
    case .press: throw Self.notYet
    case .choose: throw Self.notYet
    case .point: throw Self.notYet
    case .type: throw Self.notYet
    case .keys: throw Self.notYet
    case .scroll: throw Self.notYet
    case .front: throw Self.notYet

    // MARK: - Task 5: apps
    case .apps: return Apps(Opening.apps())
    // MARK: - Task 5: open
    case .open: throw Self.notYet
    // MARK: - Task 5: watch
    case .watch(let ask): await watching.watch(ask.windows); return Nothing()
    // MARK: - Task 5/6: stage
    case .stage(let ask):
      try await layer(over: ask.window)
      return Nothing()
    // MARK: - Task 5: record
    case .record(let ask): return ["started": try await watching.record(try Windows.find(ask.window), file: ask.file)]
    // MARK: - Task 5: recordNext
    case .recordNext(let ask): try await watching.recordings.next(ask.file, try Windows.find(ask.window)); return Nothing()
    // MARK: - Task 5: recordEnd
    case .recordEnd(let ask): return try await watching.recordings.end(ask.file)
    // MARK: - Task 5: switches
    case .switches: return await watching.switches.state()
    // MARK: - Task 5: openSwitch
    case .openSwitch(let ask): await watching.switches.open(ask.which); return Nothing()
    // MARK: - Task 5: icon
    case .icon(let ask): return ["picture": try Opening.icon(bundle: ask.bundle).base64EncodedString()]
    // MARK: - Task 5: trash
    case .trash(let ask): return ["bytes": try Opening.trash(ask.files)]
    // MARK: - Task 5: reveal
    case .reveal(let ask): try Opening.reveal(ask.file); return Nothing()
    }
  }

  private static let notYet = Sorry("Not in this version yet.")
}

// MARK: - Task 5/6: stage

extension Hands {
  /// The app says here how it is told which window the layer belongs over.
  public func onStage(_ show: @escaping @Sendable (Seen?) async -> Void) { stage = show }

  private func layer(over window: Int?) async throws {
    guard let stage else { throw Self.notYet }
    do {
      await stage(try window.map(Windows.find))
    } catch {
      await stage(nil) // not over the one before
      throw error
    }
  }
}
