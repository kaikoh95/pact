// Whether the app is as it was made. macOS looks at a signature only when an app first arrives, so a file changed
// inside it afterwards would run with Pact's name and permissions. Node starts only once this holds.
//
// It is no defence against somebody who signs the whole app anew: macOS then takes it for another app, and gives it
// none of Pact's permissions.
import Foundation
import Security

enum Whole {
  static let changed = "Pact was changed after it was made, so it won't start. Get it again from where you got it."

  /// Every file of the app at `url`, and every byte of the programs inside it, against its signature.
  ///
  /// The app's own seal says who each program inside has to be signed by, but not whether that program is as it was
  /// signed. Each is read for that on its own: asked for in one go (kSecCSCheckNestedCode), macOS takes twice as long.
  /// Never on a thread of Swift's tasks: inside, macOS waits for work of its own, which never gets its turn while
  /// several of those threads wait.
  static func holds(_ url: URL) async -> Bool {
    await withCheckedContinuation { answer in
      ownTurn.async {
        let programs = (try? FileManager.default.contentsOfDirectory(at: url.appending(path: "Contents/MacOS"), includingPropertiesForKeys: nil)) ?? []
        answer.resume(returning: ([url] + programs).allSatisfy(asSigned))
      }
    }
  }

  private static let ownTurn = DispatchQueue(label: "io.kaikoh.pact.whole", qos: .userInitiated)

  private static func asSigned(_ url: URL) -> Bool {
    var code: SecStaticCode?
    guard SecStaticCodeCreateWithPath(url as CFURL, [], &code) == errSecSuccess, let code else { return false }
    let flags = SecCSFlags(rawValue: kSecCSCheckAllArchitectures | kSecCSStrictValidate)
    return SecStaticCodeCheckValidity(code, flags, nil) == errSecSuccess
  }
}
