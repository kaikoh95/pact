// What the recording and watching tests share: the bench page's server, the Bench windows and a look into a file.
import AVFoundation
import AppKit
import Network
import os
import Testing
@testable import Bench
@testable import Hand

let benchOn = ProcessInfo.processInfo.environment["PACT_BENCH"] == "1"

/// One of our own programs, spoken to by lines. It ends when its input does.
final class RigProcess: Sendable {
  private let process: Process
  private let input: FileHandle
  private let lines: OSAllocatedUnfairLock<[[String: any Sendable]]>

  init(_ executable: URL, _ arguments: [String]) throws {
    let process = Process(), into = Pipe(), out = Pipe()
    process.executableURL = executable
    process.arguments = arguments
    process.standardInput = into
    process.standardOutput = out
    let lines = OSAllocatedUnfairLock(initialState: [[String: any Sendable]]())
    out.fileHandleForReading.readabilityHandler = { handle in
      let data = handle.availableData
      if data.isEmpty { return handle.readabilityHandler = nil }
      for line in String(decoding: data, as: UTF8.self).split(separator: "\n") {
        guard let values = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any] else { continue }
        let kept = values.compactMapValues { "\($0)" }
        lines.withLock { $0.append(kept) }
      }
    }
    try process.run()
    (self.process, self.input, self.lines) = (process, into.fileHandleForWriting, lines)
  }

  var pid: pid_t { process.processIdentifier }
  var running: Bool { process.isRunning }
  func say(_ words: String) { try? input.write(contentsOf: Data((words + "\n").utf8)) }
  func first(_ key: String, within seconds: Double = 8) async throws -> String {
    for _ in 0..<Int(seconds * 50) {
      if let value = lines.withLock({ $0.compactMap { $0[key] as? String }.first }) { return value }
      try await Task.sleep(for: .milliseconds(20))
    }
    throw Sorry("The bench said nothing about \(key).")
  }
  func close() { try? input.close() }

  /// Closes its input, and so its windows. Says whether it saw the front app change.
  @discardableResult func end() async -> String? {
    try? input.close()
    let changed = try? await first("frontChanged")
    for _ in 0..<300 where process.isRunning { try? await Task.sleep(for: .milliseconds(20)) }
    if process.isRunning { process.terminate() }
    return changed
  }
}

enum Rig {
  static let root = URL(fileURLWithPath: #filePath).appending(path: "../../../..").standardized
  static let products = root.appending(path: "mac/.build/debug")

  /// Waits, looking every half second that nobody has come back. Throwing ends the test, and with it its windows.
  static func wait(_ seconds: Double) async throws {
    let end = ContinuousClock.now + .milliseconds(Int(seconds * 1000))
    while ContinuousClock.now < end {
      try Presence.check()
      try await Task.sleep(for: min(.milliseconds(500), end - .now))
    }
    try Presence.check()
  }

  static func ready() async throws {
    try Presence.check()
    try #require(CGPreflightScreenCaptureAccess(), "This terminal may not see the screen. Nothing is asked for.")
    _ = await MainActor.run { NSApplication.shared }
  }

  static func page() async throws -> (server: RigProcess, url: String) {
    let node = ProcessInfo.processInfo.environment["PACT_NODE"] ?? "/opt/homebrew/bin/node"
    let server = try RigProcess(URL(fileURLWithPath: node), [root.appending(path: "mac/bench/serve.mjs").path])
    return (server, "http://127.0.0.1:\(try await server.first("port"))/")
  }

  /// Every window of the tests is opened here.
  static func bench(_ arguments: [String]) throws -> RigProcess {
    try Presence.check()
    return try RigProcess(products.appending(path: "Bench"), arguments)
  }

  /// Our own WKWebView window, behind everything.
  static func window(_ url: String, x: Int, y: Int, width: Int = 640, height: Int = 440, seconds: Int = 60) async throws -> (RigProcess, Seen) {
    let process = try bench(["window", url, "\(x)", "\(y)", "\(width)", "\(height)", "\(seconds)"])
    let id = CGWindowID(try await process.first("window"))!
    return (process, try await seen { Screen.window(id) })
  }

  /// Playwright's Chromium with a profile of its own, behind.
  static func chromium(_ url: String, x: Int, y: Int, width: Int = 700, height: Int = 500, seconds: Int = 60) async throws -> (RigProcess, Seen) {
    let process = try bench(["chromium", url, "\(x)", "\(y)", "\(width)", "\(height)", "\(seconds)"])
    let pid = pid_t(try await process.first("pid"))!
    return (process, try await seen { Screen.windows(of: pid).compactMap(Screen.window).max { $0.frame.height < $1.frame.height } })
  }

  private static func seen(_ find: () -> Seen?) async throws -> Seen {
    for _ in 0..<200 {
      if let window = find(), (try? Windows.find(Int(window.id))) != nil {
        try await Rig.wait(1.2) // for the page to be drawn
        return Screen.window(window.id) ?? window
      }
      try await Task.sleep(for: .milliseconds(50))
    }
    throw Sorry("The bench window never showed.")
  }

  /// Where recordings of the tests go: the caller's scratch folder, or a temporary one.
  static func scratch() throws -> URL {
    let base = ProcessInfo.processInfo.environment["PACT_BENCH_SCRATCH"] ?? NSTemporaryDirectory()
    let folder = URL(fileURLWithPath: base).appending(path: "pact-record-\(UUID().uuidString)", directoryHint: .isDirectory)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false)
    return folder
  }
}

/// A file read through to its end: what decodes, where the key pictures are and how loud the sound is.
struct Watched {
  var seconds = 0.0, pictures = 0, soundTracks = 0, keyGap = 0.0, bytes = 0
  /// The loudest sample of each second.
  var loud: [Float] = []

  static func read(_ file: URL) async throws -> Watched {
    let asset = AVURLAsset(url: file)
    var all = Watched()
    all.seconds = try await asset.load(.duration).seconds
    all.bytes = Movie.size(of: file)
    let video = try #require(try await asset.loadTracks(withMediaType: .video).first)
    let decoded = try reader(asset, video, [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange])
    while let one = decoded.output.copyNextSampleBuffer() { if CMSampleBufferGetImageBuffer(one) != nil { all.pictures += 1 } }
    #expect(decoded.reader.status == .completed)
    let packed = try reader(asset, video, nil)
    var keys: [Double] = []
    while let one = packed.output.copyNextSampleBuffer() {
      guard CMSampleBufferGetNumSamples(one) > 0 else { continue }
      let attachments = CMSampleBufferGetSampleAttachmentsArray(one, createIfNecessary: false) as? [[CFString: Any]]
      if attachments?.first?[kCMSampleAttachmentKey_NotSync] as? Bool != true { keys.append(CMSampleBufferGetPresentationTimeStamp(one).seconds) }
    }
    keys.sort()
    all.keyGap = zip(keys.dropFirst(), keys).map(-).max() ?? 0
    let sound = try await asset.loadTracks(withMediaType: .audio)
    all.soundTracks = sound.count
    if let track = sound.first {
      let pcm = try reader(asset, track, [AVFormatIDKey: kAudioFormatLinearPCM, AVLinearPCMBitDepthKey: 32, AVLinearPCMIsFloatKey: true,
                                          AVLinearPCMIsNonInterleaved: false])
      while let one = pcm.output.copyNextSampleBuffer() {
        let second = max(0, Int(CMSampleBufferGetPresentationTimeStamp(one).seconds))
        guard let block = CMSampleBufferGetDataBuffer(one) else { continue }
        var floats = [Float](repeating: 0, count: CMBlockBufferGetDataLength(block) / 4)
        _ = floats.withUnsafeMutableBytes { CMBlockBufferCopyDataBytes(block, atOffset: 0, dataLength: $0.count, destination: $0.baseAddress!) }
        while all.loud.count <= second { all.loud.append(0) }
        all.loud[second] = max(all.loud[second], floats.map(abs).max() ?? 0)
      }
    }
    return all
  }

  private static func reader(_ asset: AVAsset, _ track: AVAssetTrack, _ settings: [String: Any]?) throws -> (reader: AVAssetReader, output: AVAssetReaderTrackOutput) {
    let reader = try AVAssetReader(asset: asset)
    let output = AVAssetReaderTrackOutput(track: track, outputSettings: settings)
    reader.add(output)
    #expect(reader.startReading())
    return (reader, output)
  }
}

/// A WebSocket standing in for the service, for the one test that needs pact-hand in a process of its own.
final class RigLine: @unchecked Sendable {
  private let listener: NWListener
  private let link = OSAllocatedUnfairLock<NWConnection?>(uncheckedState: nil)
  private let answers = OSAllocatedUnfairLock(initialState: [Data]())
  private(set) var address = ""

  init() async throws {
    let parameters = NWParameters.tcp
    parameters.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: .any)
    parameters.defaultProtocolStack.applicationProtocols.insert(NWProtocolWebSocket.Options(), at: 0)
    listener = try NWListener(using: parameters)
    listener.newConnectionHandler = { [link, answers] connection in
      @Sendable func receive() {
        connection.receiveMessage { data, context, _, error in
          if let data, !data.isEmpty { answers.withLock { $0.append(data) } }
          if error == nil, context != nil { receive() }
        }
      }
      link.withLockUnchecked { $0 = connection }
      connection.start(queue: .global())
      receive()
    }
    await withCheckedContinuation { ready in
      listener.stateUpdateHandler = { if case .ready = $0 { ready.resume() } }
      listener.start(queue: .global())
    }
    listener.stateUpdateHandler = nil
    address = "http://127.0.0.1:\(listener.port!.rawValue)"
  }
  deinit { listener.cancel() }

  /// What came in so far with this key, once something did.
  func next(_ key: String) async throws -> [String: Any] {
    for _ in 0..<500 {
      let all = answers.withLock { $0 }.compactMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
      if let found = all.first(where: { $0[key] != nil }) { return found }
      try await Task.sleep(for: .milliseconds(20))
    }
    throw Sorry("pact-hand never said \(key).")
  }
  func say(_ words: String) {
    let context = NWConnection.ContentContext(identifier: "text", metadata: [NWProtocolWebSocket.Metadata(opcode: .text)])
    link.withLockUnchecked { $0 }?.send(content: Data(words.utf8), contentContext: context, completion: .idempotent)
  }
}
