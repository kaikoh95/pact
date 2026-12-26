// Keys land wherever the focus is when they arrive, so that is asked again before every key and every piece.

struct Gate {
  private let shut: () -> WhyNot?
  private var sent = false
  init(_ shut: @escaping () -> WhyNot?) { self.shut = shut }

  /// Once something has gone, a focus that left means it may have happened. Their hand on the Mac is always said as it is.
  mutating func pass() throws {
    try Mine.pass()
    if let why = shut() { throw Refused.no(.not(sent ? .unsure : why)) }
    sent = true
  }
}
