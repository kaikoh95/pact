// The service says what each notice says (service/src/mac-news.ts): never what anybody wrote.
import AppKit
import UserNotifications

struct Notice: Equatable, Sendable {
  let id, title: String
  let body: String?
  let thread, go: String
  let here: [String]

  init?(_ said: Any) {
    guard let one = said as? [String: Any], let id = one["id"] as? String, let title = one["title"] as? String, !title.isEmpty,
          let thread = one["thread"] as? String, let go = one["go"] as? String, ToApp.isOurs(go) else { return nil }
    (self.id, self.title, self.thread, self.go) = (id, title, thread, go)
    body = one["body"] as? String
    here = one["here"] as? [String] ?? []
  }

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

  /// Only the app itself has notices: a build that is run from a folder, or tried, has none.
  init(quiet: Bool, inFrontAt: @escaping () -> String?, open: @escaping (String) -> Void) {
    (self.inFrontAt, self.open) = (inFrontAt, open)
    center = !quiet && Bundle.main.bundleURL.pathExtension == "app" && Bundle.main.bundleIdentifier != nil ? .current() : nil
    super.init()
    center?.delegate = self
  }

  func came(_ list: [Notice]) {
    let new = list.filter { !told.contains($0.id) }
    told = Set(list.map(\.id))
    let at = inFrontAt()
    for one in new where !one.shown(at: at) { show(one) }
  }

  private func show(_ notice: Notice) {
    guard let center else { return }
    let content = UNMutableNotificationContent()
    content.title = notice.title
    if let body = notice.body { content.body = body }
    content.threadIdentifier = notice.thread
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

  nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
    [.banner, .list, .sound]
  }

  nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
    guard response.actionIdentifier == UNNotificationDefaultActionIdentifier,
          let go = response.notification.request.content.userInfo["go"] as? String, ToApp.isOurs(go) else { return }
    await MainActor.run { open(go) }
  }
}
