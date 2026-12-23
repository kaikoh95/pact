// How long to wait before starting a service again that ended by itself. Nil: stop trying and tell the person.
struct Restarts {
  private static let waits: [Duration] = [.seconds(1), .seconds(5), .seconds(15)]
  private var tried = 0

  mutating func next(ranFor: Duration) -> Duration? {
    if ranFor >= .seconds(60) { tried = 0 } // it worked for a while, so this is a new trouble
    guard tried < Self.waits.count else { return nil }
    defer { tried += 1 }
    return Self.waits[tried]
  }
}
