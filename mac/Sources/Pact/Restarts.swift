struct Restarts {
  private let waits: [Duration]
  private var tried = 0
  init(waits: [Duration] = [.seconds(1), .seconds(5), .seconds(15)]) { self.waits = waits }

  mutating func next(ranFor: Duration) -> Duration? {
    if ranFor >= .seconds(60) { tried = 0 }
    guard tried < waits.count else { return nil }
    defer { tried += 1 }
    return waits[tried]
  }
}
