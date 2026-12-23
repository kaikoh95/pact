// press, point, choose, type, keys, scroll and front. Every act checks first and happens once: what may have
// happened is `unsure`, never tried again.
import AppKit
import ApplicationServices

enum Acts {
  // MARK: - Pure

  /// The option's first letter again and again until the value is exactly the option. Coming round to a value a second
  /// time means it isn't there.
  static func choose(_ option: String, value: () -> String, press: (Character) async throws -> Void, pause: () async throws -> Void) async throws -> Did {
    var seen = [value()]
    var times = [seen[0]: 1]
    if seen[0] == option { return .did(.keys) }
    guard let letter = option.first else { return .not(.gone, options: seen) }
    for _ in 0..<60 {
      try await press(letter)
      try await pause()
      let now = value()
      if now == option { return .did(.keys) }
      times[now, default: 0] += 1
      if times[now] == 1 { seen.append(now) }
      // A value may be read before the key has arrived, so it has to be seen a third time.
      if times[now]! > 2 { break }
    }
    return .not(.gone, options: seen)
  }

  /// Whether what was typed is in the field. `before` is empty where the field was cleared first.
  static func arrived(_ words: String, now: String, before: String) -> Bool {
    func plain(_ text: String) -> String {
      text.replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n")
        .replacingOccurrences(of: "\u{a0}", with: " ").trimmingCharacters(in: .newlines)
    }
    if before.isEmpty { return plain(now) == plain(words) }
    return plain(now) != plain(before) && plain(now).contains(plain(words))
  }
}
