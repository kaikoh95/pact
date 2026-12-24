// A call's sound file: every voice where it was in time, added up. Everything is counted in samples at 16,000 a second.
public struct Mix {
  public enum Voice: Hashable, Sendable {
    case heard(Int) // somebody's packets, by the number of the voice
    case spoken // what Pact says on this Mac
  }

  private var samples: [Int32] = []
  private var start = 0 // where the first of them lies
  /// Heard: where number 0 would have been. Spoken: where the next goes.
  private var at: [Voice: Int] = [:]

  public init() {}

  /// `now` is how long the recording has gone on. A voice keeps the spacing its numbers give it; what Pact says is made
  /// faster than it is played, and follows itself.
  public mutating func add(_ more: [Int16], voice: Voice, number: Int, now: Int) {
    let place: Int
    switch voice {
    case .spoken:
      place = max(now, at[voice] ?? 0)
      at[voice] = place + more.count
    case .heard:
      let zero = at[voice].map { abs($0 + number * more.count - now) > 16_000 ? now - number * more.count : $0 } ?? now - number * more.count
      at[voice] = zero
      place = zero + number * more.count
    }
    let skipped = max(0, start - place)
    guard skipped < more.count else { return }
    let first = place + skipped - start
    if first + more.count - skipped > samples.count { samples += repeatElement(0, count: first + more.count - skipped - samples.count) }
    for i in skipped..<more.count { samples[first + i - skipped] += Int32(more[i]) }
    if voice == .spoken { spokenFrom.append((place, more)) }
  }

  // What Pact said and may not have been played, to take out again when it is told to be quiet.
  private var spokenFrom: [(Int, [Int16])] = []

  public mutating func hush(now: Int) {
    for (place, said) in spokenFrom where place + said.count > now {
      for i in max(0, now - place)..<said.count where place + i >= start { samples[place + i - start] -= Int32(said[i]) }
    }
    spokenFrom = []
    at[.spoken] = now
    while samples.last == 0, start + samples.count > now { samples.removeLast() }
  }

  /// What lies before this, which nothing more is added to.
  public mutating func take(upTo: Int) -> [Int16] {
    let count = min(max(0, upTo - start), samples.count)
    let done = samples.prefix(count).map { Int16(clamping: $0) }
    samples.removeFirst(count)
    start += count
    spokenFrom.removeAll { $0.0 + $0.1.count <= start }
    return done
  }

  /// The same, with quiet for as far as nothing was added, so that what comes of it is as long as the time.
  public mutating func take(through: Int) -> [Int16] {
    if through - start > samples.count { samples += repeatElement(0, count: through - start - samples.count) }
    return take(upTo: through)
  }

  public mutating func finish() -> [Int16] { take(upTo: start + samples.count) }
}
