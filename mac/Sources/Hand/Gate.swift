// Keys land in whichever window the app has focused when they arrive (measured in both engines), so that is asked
// again before every key and every piece.

struct Gate {
  private let open: () -> Bool
  private var sent = false
  init(_ open: @escaping () -> Bool) { self.open = open }

  mutating func pass() throws {
    guard open() else { throw Refused.no(.not(sent ? .unsure : .busy)) }
    sent = true
  }
}
