// What the service is started with. An app opened from the Finder doesn't get the terminal's PATH, and the service
// has to find the person's own AI tools, which are often installed beside their own Node.
import Foundation

enum Surroundings {
  /// The person's home folder as the Mac has it, not as whoever started the app says: the service keeps Pact's
  /// keys and record under it.
  static var accountHome: URL {
    getpwuid(getuid()).map { URL(fileURLWithPath: String(cString: $0.pointee.pw_dir)) } ?? FileManager.default.homeDirectoryForCurrentUser
  }

  /// Only what is needed: whatever else the app was started with stays here.
  static func of(_ mine: [String: String], home: URL, pactHome: URL?) -> [String: String] {
    var env = mine.filter { ["USER", "LOGNAME", "SHELL", "TMPDIR", "LANG", "LC_ALL", "LC_CTYPE"].contains($0.key) }
    let path = ["/usr/bin", "/bin", "/usr/sbin", "/sbin"] + nodeFolders(home: home)
      + ["/opt/homebrew/bin", "/usr/local/bin", home.appending(path: ".local/bin").path]
    env["HOME"] = home.path
    env["PATH"] = path.joined(separator: ":")
    env["PACT_HOME"] = pactHome?.path
    // ws would look for two packages to be faster with, which the app doesn't bring: whoever put them beside it
    // would get their code run as Pact's.
    env["WS_NO_BUFFER_UTIL"] = "1"
    env["WS_NO_UTF_8_VALIDATE"] = "1"
    return env
  }

  /// The newest Node a version manager of theirs holds, and the folders of those that pick for them.
  static func nodeFolders(home: URL) -> [String] {
    let files = FileManager.default
    func hasNode(_ folder: URL) -> Bool { files.isExecutableFile(atPath: folder.appending(path: "node").path) }
    let managers = [(".nvm/versions/node", "bin"), (".local/share/nvm", "bin"), (".local/share/fnm/node-versions", "installation/bin")]
    let versions = managers.flatMap { at, bin in
      ((try? files.contentsOfDirectory(atPath: home.appending(path: at).path)) ?? [])
        .map { (version: $0, folder: home.appending(path: "\(at)/\($0)/\(bin)")) }
    }.filter { hasNode($0.folder) }
    let newest = versions.max { $0.version.compare($1.version, options: .numeric) == .orderedAscending }
    let pickers = [".volta/bin", ".local/share/mise/shims", ".asdf/shims"].map { home.appending(path: $0) }.filter(hasNode)
    return ([newest?.folder].compactMap { $0 } + pickers).map(\.path)
  }
}
