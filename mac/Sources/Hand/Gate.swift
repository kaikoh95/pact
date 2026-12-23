// Keys can't name a window: they land in whichever window the app has focused when they arrive (measured in both
// engines). So that is asked again before every key and every piece, since the person can click another window of the
// same app, or come to it, while Pact types.

struct Gate {
  private let open: () -> Bool
  private var sent = false
  init(_ open: @escaping () -> Bool) { self.open = open }

  /// Throws `busy` if nothing has gone yet, and `unsure` if some has: it may have happened.
  mutating func pass() throws {
    guard open() else { throw Refused.no(.not(sent ? .unsure : .busy)) }
    sent = true
  }
}
