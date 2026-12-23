// Where a page may go: our own address inside, a link someone clicked in their browser, anything else nowhere.
import Foundation

enum Visit: Equatable {
  case load, outside, refuse

  static func to(_ url: URL?, ours: URL, secret: String, clicked: Bool) -> Visit {
    guard let url, let scheme = url.scheme?.lowercased() else { return .refuse }
    let host = url.host()?.lowercased()
    if scheme == "http", url.port == ours.port, url.user() == nil {
      if host == ours.host() { return .load }
      if host == "localhost" { return .refuse } // ourselves by another name, which would have another key store
    }
    // A browser keeps what it is given, so an address with the secret in it never goes there.
    guard clicked, ["http", "https", "mailto"].contains(scheme), !url.absoluteString.contains(secret) else { return .refuse }
    return .outside
  }
}
