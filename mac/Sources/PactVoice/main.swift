// Reads frames from the service and writes frames back (see service/src/voice.ts). It opens no microphone and no
// loudspeaker: sound comes and goes as packets and samples.
import AppKit
import AVFoundation
import Voice

final class Out: @unchecked Sendable {
  private let lock = NSLock()

  func frame(_ kind: UInt8, _ body: Data) {
    lock.withLock { try? FileHandle.standardOutput.write(contentsOf: Frame(kind: kind, body: body).bytes) }
  }
  func say(_ message: some Encodable) {
    let encoder = JSONEncoder()
    encoder.outputFormatting = .withoutEscapingSlashes
    frame(Frame.said, try! encoder.encode(message))
  }
  func voice(_ kind: UInt8, _ voice: UInt8, _ number: UInt32, _ body: Data) {
    var all = Data([voice])
    all.append(number: number)
    frame(kind, all + body)
  }
}

private struct Asked: Decodable {
  var languages: Bool?, load: String?, hear: String?, end: Int?, again: [Int]?
  var speak: Int?, words: String?, language: String?, speed: Double?, voice: Int?, hush: Bool?
  var record: String?, recordEnd: Bool?
}
private struct VoicesSaid: Encodable { struct Voices: Encodable { var hears: [Hears]; var speaks: [Speaks] }; var voices: Voices }
private struct Loading: Encodable { var loading: String; var done: Double }
private struct Ready: Encodable { var ready = true }
private struct Draft: Encodable { var draft: String }
private struct HeardSaid: Encodable { var heard: Int; var words: String }
private struct SpeakingSaid: Encodable { var speaking: Int }
private struct Spoken: Encodable { var spoken: Int }
private struct Failed: Encodable { var failed: String }
private struct Recorded: Encodable { struct File: Encodable { var started: Int; var seconds: Double; var bytes: Int }; var recorded: File }

let out = Out()
let desk = Recording(failed: { out.say(Failed(failed: "The recording stopped. The call goes on.")) })
let mouth = Speaking()

actor Program {
  // A queue of its own, never one of Swift's threads: its converters, its file and the list of voices wait for macOS,
  // and with all of Swift's threads waiting nothing goes on.
  private let queue = DispatchSerialQueue(label: "io.kaikoh.pact.voice")
  nonisolated var unownedExecutor: UnownedSerialExecutor { queue.asUnownedSerialExecutor() }

  private var ears: Any? // Hearing, where the Mac is new enough for it
  private var decoders: [UInt8: (decoder: OpusDecoder, line: Incoming)] = [:]
  private var spoken: UInt32 = 0
  private var numbers = Counter()

  final class Counter: @unchecked Sendable {
    private let lock = NSLock()
    private var next: UInt32 = 0
    func take() -> UInt32 { lock.withLock { defer { next &+= 1 }; return next } }
  }

  private func hear(_ samples: [Int16]) async {
    if #available(macOS 26, *), let ears = ears as? Hearing { await ears.take(samples) }
  }

  func packet(_ body: Data) async {
    guard body.count >= 5 else { return }
    let voice = body[body.startIndex], number = body.number(at: body.startIndex + 1)
    var one = decoders[voice] ?? (OpusDecoder(), Incoming())
    guard let missing = one.line.take(number: number) else { return decoders[voice] = one }
    var samples = [Int16](repeating: 0, count: missing * 320)
    samples += one.decoder.samples(Data(body.dropFirst(5)))
    decoders[voice] = one
    desk.add(samples, voice: .heard(Int(voice)), number: Int(number) - missing)
    out.voice(Frame.samples, voice, number &- UInt32(missing), Data(samples: samples))
    if voice == 0 { await hear(samples) } // only the person here is turned into words
  }

  func samples(_ body: Data) async { await hear(body.samples) }

  fileprivate func ask(_ asked: Asked) async {
    if asked.languages == true {
      var hears: [Hears] = []
      if #available(macOS 26, *) { hears = await Hearing.languages() }
      let speaks = hears.map { one in
        let voice = Speaking.voice(for: one.language)
        return Speaks(language: one.language, voice: voice?.name, better: (voice?.quality.rawValue ?? 1) > 1)
      }
      out.say(VoicesSaid(voices: .init(hears: hears, speaks: speaks)))
    }
    if let language = asked.hear { await listen(language) }
    if let language = asked.load {
      guard #available(macOS 26, *) else { return out.say(Failed(failed: "Hearing needs macOS 26 or newer.")) }
      do {
        try await Hearing(draft: { _ in }).download(language) { out.say(Loading(loading: language, done: $0)) }
      } catch { out.say(Failed(failed: "The download didn't finish.")) }
    }
    if let number = asked.end, #available(macOS 26, *), let ears = ears as? Hearing {
      out.say(HeardSaid(heard: number, words: await ears.end(number)))
    }
    if let numbers = asked.again, let last = numbers.last, #available(macOS 26, *), let ears = ears as? Hearing {
      if let words = await ears.again(numbers) { out.say(HeardSaid(heard: last, words: words)) }
    }
    if let id = asked.speak { speak(id, asked.words ?? "", language: asked.language ?? "en", speed: asked.speed ?? 1, voice: asked.voice ?? 0) }
    if asked.hush == true {
      mouth.hush()
      desk.hush()
    }
    if let path = asked.record, !desk.start(URL(fileURLWithPath: path)) { out.say(Failed(failed: "The call's sound can't be recorded.")) }
    if asked.recordEnd == true { end() }
  }

  func end() {
    if let done = desk.end() { out.say(Recorded(recorded: .init(started: done.started, seconds: done.seconds, bytes: done.bytes))) }
  }

  private func listen(_ language: String) async {
    guard #available(macOS 26, *) else { return out.say(Failed(failed: "Hearing needs macOS 26 or newer. You can type.")) }
    let ears = (self.ears as? Hearing) ?? Hearing(draft: { out.say(Draft(draft: $0)) })
    self.ears = ears
    do {
      try await ears.listen(in: language)
      mouth.ready(language)
      // The silent sentence has the voice to itself for a moment before anything real is asked of it.
      try? await Task.sleep(for: .milliseconds(300))
      out.say(Ready())
    } catch { out.say(Failed(failed: (error as? CantHear)?.why ?? "The Mac's hearing didn't start.")) }
  }

  private func speak(_ id: Int, _ words: String, language: String, speed: Double, voice: Int) {
    let numbers = numbers
    let spoke = mouth.say(words, in: language, speed: speed, voice: voice, .init(
      packet: { out.voice(Frame.packet, 0, numbers.take(), $0) },
      samples: { desk.add($0, voice: .spoken, number: 0) },
      began: { out.say(SpeakingSaid(speaking: id)) },
      done: { out.say(Spoken(spoken: id)) }))
    if !spoke { out.say(Failed(failed: "No voice on this Mac speaks \(language).")) }
  }
}

let program = Program()
let (frames, feed) = AsyncStream<Frame>.makeStream()

let reading = Thread {
  var reader = FrameReader()
  // What is there now. read(upToCount:) would wait until it had that much.
  while case let bytes = FileHandle.standardInput.availableData, !bytes.isEmpty {
    guard let got = try? reader.take(bytes) else { break }
    for frame in got { feed.yield(frame) }
  }
  feed.finish()
}
// Once, with what to make on its input, for a job's one video (service/src/filming.ts). No call is begun.
if CommandLine.arguments.dropFirst().first == "film" {
  let given = FileHandle.standardInput.readDataToEndOfFile()
  func stop(_ error: any Error) -> Never {
    FileHandle.standardError.write(Data("\(error)".utf8))
    exit(1)
  }
  let app = NSApplication.shared
  app.setActivationPolicy(.prohibited)
  let busy = ProcessInfo.processInfo.beginActivity(options: [.userInitiatedAllowingIdleSystemSleep], reason: "A job's video")
  do {
    let asked = try JSONDecoder().decode(Filming.self, from: given)
    let plan = try JSONSerialization.data(withJSONObject: (JSONSerialization.jsonObject(with: given) as? [String: Any])?["plan"] ?? [:])
    let filmer = Filmer(asked, plan: plan, told: { print($0); fflush(stdout) }, done: { if let error = $0 { stop(error) } else { exit(0) } })
    Task { do { try await filmer.begin() } catch { stop(error) } }
    app.run()
    withExtendedLifetime((filmer, busy)) {}
  } catch { stop(error) }
}

reading.start()

Task {
  for await frame in frames {
    switch frame.kind {
    case Frame.packet: await program.packet(frame.body)
    case Frame.samples: await program.samples(frame.body)
    default:
      // Words that can't be read are passed over: nothing of them goes into a log.
      if let asked = try? JSONDecoder().decode(Asked.self, from: frame.body) { await program.ask(asked) }
    }
  }
  await program.end()
  exit(0)
}
dispatchMain()
