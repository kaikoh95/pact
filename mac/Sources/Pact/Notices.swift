// The Mac's own notices: a room has something new, a promise has news, or Pact needs its person, while Pact's window is
// closed, hidden or on another page. The service says what each one says (service/src/mac-news.ts): the room and who
// wrote, or the promise, and never what anybody wrote. Whether, how and where they show is macOS's own setting for Pact.
import AppKit
import UserNotifications

struct Notice: Equatable, Sendable {
  let id, title: String
  let body: String?
  let thread, go: String
  let here: [String]

  /// Nil for anything that isn't a whole notice with an address in Pact's own window.
  init?(_ said: Any) {
    guard let one = said as? [String: Any], let id = one["id"] as? String, let title = one["title"] as? String, !title.isEmpty,
          let thread = one["thread"] as? String, let go = one["go"] as? String, ToApp.isOurs(go) else { return nil }
    (self.id, self.title, self.thread, self.go) = (id, title, thread, go)
    body = one["body"] as? String
    here = one["here"] as? [String] ?? []
  }

  /// Whether the window in front, at this address, shows it already: on one of its pages, or on a page under one.
  func shown(at address: String?) -> Bool {
    guard let address else { return false }
    return here.contains { address == $0 || ($0 != "/" && address.hasPrefix($0 + "/")) }
  }
}

@MainActor final class Notices: NSObject, UNUserNotificationCenterDelegate {
  private let center: UNUserNotificationCenter?
  private let inFrontAt: () -> String?
  private let open: (String) -> Void
  private var told: Set<String> = []

  /// `inFrontAt`: the address Pact's window shows while it is the one in front. `open`: a click on a notice.
  /// Only the app itself has notices: a build that is run from a folder, or tried, has none.
  init(quiet: Bool, inFrontAt: @escaping () -> String?, open: @escaping (String) -> Void) {
    (self.inFrontAt, self.open) = (inFrontAt, open)
    center = !quiet && Bundle.main.bundleURL.pathExtension == "app" && Bundle.main.bundleIdentifier != nil ? .current() : nil
    super.init()
    center?.delegate = self
  }

  /// The last minute's notices, as the service lists them. Each is shown once.
  func came(_ list: [Notice]) {
    let new = list.filter { !told.contains($0.id) }
    told = Set(list.map(\.id))
    let at = inFrontAt()
    for one in new where !one.shown(at: at) { show(one) }
  }

  /// macOS asks the person once whether Pact may show notices, when the first one comes. After that its own settings say.
  private func show(_ notice: Notice) {
    guard let center else { return }
    let content = UNMutableNotificationContent()
    content.title = notice.title
    if let body = notice.body { content.body = body }
    content.threadIdentifier = notice.thread // macOS stands those of one room together
    content.userInfo = ["go": notice.go]
    content.sound = .default
    let request = UNNotificationRequest(identifier: notice.id, content: content, trigger: nil)
    Task {
      if await center.notificationSettings().authorizationStatus == .notDetermined {
        _ = try? await center.requestAuthorization(options: [.alert, .sound])
      }
      try? await center.add(request)
    }
  }

  /// With Pact in front on another page, it shows as it would with Pact behind.
  nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
    [.banner, .list, .sound]
  }

  /// A click opens Pact's window at the page the notice was about.
  nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
    guard response.actionIdentifier == UNNotificationDefaultActionIdentifier,
          let go = response.notification.request.content.userInfo["go"] as? String, ToApp.isOurs(go) else { return }
    await MainActor.run { open(go) }
  }
}
