// Whether the app is as it was made. macOS looks at a signature only when an app first arrives, so a file changed
// inside it afterwards would run with Pact's name and permissions. Node starts only once this holds.
//
// It is no defence against somebody who signs the whole app anew: macOS then takes it for another app, and gives it
// none of Pact's permissions.
import Foundation
import Security

enum Whole {
  static let changed = "Pact was changed after it was made, so it won't start. Get it again from where you got it."

  /// Every file of the app at `url` and the programs inside, against its signature.
  static func holds(_ url: URL) -> Bool {
    var code: SecStaticCode?
    guard SecStaticCodeCreateWithPath(url as CFURL, [], &code) == errSecSuccess, let code else { return false }
    let flags = SecCSFlags(rawValue: kSecCSCheckAllArchitectures | kSecCSCheckNestedCode | kSecCSStrictValidate)
    return SecStaticCodeCheckValidity(code, flags, nil) == errSecSuccess
  }
}
