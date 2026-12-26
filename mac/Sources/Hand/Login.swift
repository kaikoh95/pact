import ServiceManagement

enum Login {
  static var on: Bool { SMAppService.mainApp.status == .enabled }

  static func set(_ wanted: Bool?) throws -> Bool {
    guard let wanted, wanted != on else { return on }
    do {
      if wanted { try SMAppService.mainApp.register() } else { try SMAppService.mainApp.unregister() }
    } catch {
      throw Sorry("Pact couldn’t change that. Turn it on under Login Items in the Mac’s settings.")
    }
    return on
  }
}
