// A job's one video. A page of Pact's own draws it in a web view that nobody sees, because the avatars and their light
// are drawn there everywhere else too (pages/src/film). What it asks for comes from here, and nothing from a network.
import AppKit
import AVFoundation
import WebKit

public struct Filming: Decodable, Sendable {
  public struct Part: Decodable, Sendable { public var file: String, at: Double, from: Double, seconds: Double }
  public struct Sound: Decodable, Sendable { public var to: String, films: [Part], calls: [Part] }
  public var pages: String, films: [String], to: String, small: String, sound: Sound
}

public struct CantFilm: Error { public let why: String }

@MainActor public final class Filmer: NSObject {
  private let asked: Filming, plan: Data, told: (Double) -> Void, done: (CantFilm?) -> Void
  private var view: WKWebView?, writing: [String: FileHandle] = [:], sounds = false

  public init(_ asked: Filming, plan: Data, told: @escaping (Double) -> Void, done: @escaping (CantFilm?) -> Void) {
    (self.asked, self.plan, self.told, self.done) = (asked, plan, told, done)
  }

  public func begin() async throws {
    sounds = try await mix(asked.sound)
    for (name, path) in [("full", asked.to), ("small", asked.small)] {
      guard FileManager.default.createFile(atPath: path, contents: nil, attributes: [.posixPermissions: 0o600]), let file = FileHandle(forWritingAtPath: path) else { throw CantFilm(why: "no file") }
      writing[name] = file
    }
    let configuration = WKWebViewConfiguration()
    configuration.websiteDataStore = .nonPersistent()
    configuration.preferences.inactiveSchedulingPolicy = .none // it is never on a screen, and would be put to sleep
    configuration.setURLSchemeHandler(self, forURLScheme: "pact-film")
    configuration.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "film")
    let view = WKWebView(frame: CGRect(x: 0, y: 0, width: 100, height: 100), configuration: configuration)
    view.navigationDelegate = self
    self.view = view
    view.load(URLRequest(url: URL(string: "pact-film://film/film.html")!))
  }

  private func answer(_ path: String, _ query: [URLQueryItem]) throws -> (Data, String) {
    func number(_ name: String) -> Int? { query.first { $0.name == name }?.value.flatMap(Int.init) }
    func piece(_ file: String) throws -> Data {
      guard let from = number("from"), let to = number("to"), from >= 0, to >= from else {
        return Data("\((try FileManager.default.attributesOfItem(atPath: file)[.size] as? Int) ?? 0)".utf8)
      }
      let handle = try FileHandle(forReadingFrom: URL(fileURLWithPath: file))
      defer { try? handle.close() }
      try handle.seek(toOffset: UInt64(from))
      return try handle.read(upToCount: to - from) ?? Data()
    }
    if path == "/plan" { return (plan, "application/json") }
    if path == "/sound" { return (sounds ? try piece(asked.sound.to) : Data("0".utf8), "application/octet-stream") }
    if path.hasPrefix("/take/") {
      guard let n = Int(path.dropFirst(6)), asked.films.indices.contains(n) else { throw CantFilm(why: "no such film") }
      return (try piece(asked.films[n]), "application/octet-stream")
    }
    let pages = URL(fileURLWithPath: asked.pages).standardizedFileURL, file = pages.appending(path: path).standardizedFileURL
    guard file.path.hasPrefix(pages.path + "/") else { throw CantFilm(why: "not a page") }
    let types = ["html": "text/html", "js": "text/javascript", "css": "text/css", "webp": "image/webp", "png": "image/png", "woff2": "font/woff2"]
    return (try Data(contentsOf: file), types[file.pathExtension] ?? "application/octet-stream")
  }
}

extension Filmer: WKURLSchemeHandler, WKScriptMessageHandlerWithReply, WKNavigationDelegate {
  public func webView(_ webView: WKWebView, start task: any WKURLSchemeTask) {
    guard let url = task.request.url, let parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return }
    do {
      let (body, type) = try answer(parts.path, parts.queryItems ?? [])
      task.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: ["Content-Type": type, "Content-Length": "\(body.count)", "Cache-Control": "no-store"])!)
      task.didReceive(body)
      task.didFinish()
    } catch { task.didFailWithError(error) }
  }
  public func webView(_ webView: WKWebView, stop task: any WKURLSchemeTask) {}

  public func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) async -> (Any?, String?) {
    guard let said = message.body as? [String: Any] else { return (nil, "not understood") }
    if let name = said["write"] as? String, let at = said["at"] as? Double, let text = said["data"] as? String, let bytes = Data(base64Encoded: text), let file = writing[name] {
      do {
        try file.seek(toOffset: UInt64(at))
        try file.write(contentsOf: bytes)
      } catch { return (nil, "not written") }
    } else if let share = said["share"] as? Double { told(share) }
    else if let why = said["failed"] as? String { done(CantFilm(why: why)) }
    else if said["done"] != nil {
      for file in writing.values { try? file.close() }
      done(nil)
    }
    return (true, nil)
  }

  public func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: any Error) { done(CantFilm(why: "no page")) }
  public func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: any Error) { done(CantFilm(why: "no page")) }
  public func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { done(CantFilm(why: "the page is gone")) }
}

/// False where there is nothing to hear.
func mix(_ asked: Filming.Sound) async throws -> Bool {
  let all = AVMutableComposition(), scale: CMTimeScale = 48_000
  let time = { (seconds: Double) in CMTime(seconds: seconds, preferredTimescale: scale) }
  for parts in [asked.films, asked.calls] {
    guard let track = all.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid) else { continue }
    for part in parts {
      let asset = AVURLAsset(url: URL(fileURLWithPath: part.file))
      guard let sound = try await asset.loadTracks(withMediaType: .audio).first else { continue }
      let has = try await sound.load(.timeRange)
      let wanted = CMTimeRange(start: time(part.from), duration: time(part.seconds)).intersection(has)
      guard wanted.duration > .zero else { continue }
      try track.insertTimeRange(wanted, of: sound, at: time(part.at + wanted.start.seconds - part.from))
    }
    if track.segments.isEmpty { all.removeTrack(track) }
  }
  guard !all.tracks.isEmpty else { return false }
  let pcm: [String: Any] = [AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: 48_000, AVNumberOfChannelsKey: 1, AVLinearPCMBitDepthKey: 16, AVLinearPCMIsFloatKey: false, AVLinearPCMIsBigEndianKey: false, AVLinearPCMIsNonInterleaved: false]
  let reader = try AVAssetReader(asset: all), from = AVAssetReaderAudioMixOutput(audioTracks: all.tracks, audioSettings: pcm)
  reader.add(from)
  let writer = try AVAssetWriter(outputURL: URL(fileURLWithPath: asked.to), fileType: .m4a)
  let to = AVAssetWriterInput(mediaType: .audio, outputSettings: [AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 48_000, AVNumberOfChannelsKey: 1, AVEncoderBitRateKey: 64_000])
  writer.add(to)
  guard reader.startReading(), writer.startWriting() else { throw CantFilm(why: "the sound can't be read") }
  writer.startSession(atSourceTime: .zero)
  while let some = from.copyNextSampleBuffer() {
    while !to.isReadyForMoreMediaData {
      guard writer.status == .writing else { throw CantFilm(why: "the sound stopped") }
      try await Task.sleep(for: .milliseconds(5))
    }
    guard to.append(some) else { throw CantFilm(why: "the sound stopped") }
  }
  guard reader.status == .completed else { throw CantFilm(why: "the sound wasn't read to its end") }
  to.markAsFinished()
  await writer.finishWriting()
  guard writer.status == .completed else { throw CantFilm(why: "the sound didn't finish") }
  return true
}
