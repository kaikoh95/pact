import Testing
@testable import Hand

struct TagsTests {
  /// With `all`, a control that doesn't show may have a place that lies under a toolbar: it gets no number there.
  @Test func onlyWhatShowsIsNumbered() {
    let at = [Frame(x: 1, y: 2, w: 3, h: 4), Frame(x: 5, y: 6, w: 7, h: 8)]
    #expect(See.tags(at, shows: [false, true]) == [Frame(x: 0, y: 0, w: 0, h: 0), at[1]])
  }
}
