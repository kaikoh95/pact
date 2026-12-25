// The messages of service/src/hand.ts. Names and optional fields are exactly those; ContractTests.sameKeys holds us to it.
import Foundation

public struct Frame: Codable, Equatable, Sendable {
  public var x, y, w, h: Double
  public init(x: Double, y: Double, w: Double, h: Double) { (self.x, self.y, self.w, self.h) = (x, y, w, h) }
  public init(from decoder: any Decoder) throws {
    var list = try decoder.unkeyedContainer()
    x = try list.decode(Double.self)
    y = try list.decode(Double.self)
    w = try list.decode(Double.self)
    h = try list.decode(Double.self)
  }
  public func encode(to encoder: any Encoder) throws {
    var list = encoder.unkeyedContainer()
    for one in [x, y, w, h] { try list.encode(one) }
  }
}

public enum Role: String, Codable, Sendable { case button, link, field, box, choice, menu, tab, slider, item, other }

public struct Window: Codable, Equatable, Sendable {
  public var id: Int
  public var app, bundle, title: String
  public var url: String?
  public var frame: Frame
  public var front: Bool
  /// Another window hides all of it, so its app may not be drawing it: what a picture shows may be old.
  public var covered: Bool?
  public init(id: Int, app: String, bundle: String, title: String, url: String? = nil, frame: Frame, front: Bool) {
    self.id = id; self.app = app; self.bundle = bundle; self.title = title; self.url = url; self.frame = frame; self.front = front
  }
}

public struct Control: Codable, Equatable, Sendable {
  public var mark: String
  public var role: Role
  public var name: String
  public var value: String?
  public var at: Frame
  public var after = 0
  public var on, off, focused: Bool?
  public var options: [String]?
  public var secret, search, many, opens: Bool?
  public var near: String?
  public init(mark: String, role: Role, name: String, at: Frame) { self.mark = mark; self.role = role; self.name = name; self.at = at }
}

public struct More: Codable, Equatable, Sendable {
  public var up, down: Bool
  public init(up: Bool, down: Bool) { self.up = up; self.down = down }
}

/// Where a line of `words` that has a digit in it stands in the window. `line`: its place in `words`, from 0.
public struct Figure: Codable, Equatable, Sendable {
  public var line: Int, at: Frame
  public init(line: Int, at: Frame) { (self.line, self.at) = (line, at) }
}

/// A window that lies over the one looked at and belongs with it: a sheet or a bubble of the same app, or one of the
/// Mac's own prompts. `at`: in points from the top left of the window under it. `system`: the Mac's own, which only
/// the person answers.
public struct Over: Codable, Equatable, Sendable {
  public var app, title: String
  public var system: Bool?
  public var at: Frame
  public var words: [String]
  public init(app: String, title: String, at: Frame, words: [String]) { (self.app, self.title, self.at, self.words) = (app, title, at, words) }
}

/// The whole screen, looked at once. `front`: the windows on it, front to back.
public struct ScreenSight: Codable, Sendable {
  public struct Front: Codable, Sendable { public var app, title: String }
  public var picture: String
  public var front: [Front]
}

public struct Sight: Codable, Sendable {
  public var window: Window
  public var picture: String?
  public var scale: Double
  public var controls: [Control]
  public var words: [String]
  public var more: More
  public var figures: [Figure]?
  public var over: [Over]?
  public init(window: Window, picture: String? = nil, scale: Double, controls: [Control], words: [String], more: More) {
    self.window = window; self.picture = picture; self.scale = scale; self.controls = controls; self.words = words; self.more = more
  }
}

public enum How: String, Codable, Sendable { case press, pointer, value, keys, scroll }
public enum WhyNot: String, Codable, Sendable { case gone, covered, off, secret, notAllowed = "not allowed", locked, unsure, busy, away }
// busy: the person is using another window of this app. away: the window is minimised or on another Space.

public enum Did: Codable, Equatable, Sendable {
  case did(How)
  case not(WhyNot, options: [String]? = nil)

  private enum Key: String, CodingKey { case did, how, why, options }
  public init(from decoder: any Decoder) throws {
    let values = try decoder.container(keyedBy: Key.self)
    if try values.decode(Bool.self, forKey: .did) {
      self = .did(try values.decode(How.self, forKey: .how))
    } else {
      self = .not(try values.decode(WhyNot.self, forKey: .why), options: try values.decodeIfPresent([String].self, forKey: .options))
    }
  }
  public func encode(to encoder: any Encoder) throws {
    var values = encoder.container(keyedBy: Key.self)
    switch self {
    case .did(let how):
      try values.encode(true, forKey: .did)
      try values.encode(how, forKey: .how)
    case .not(let why, let options):
      try values.encode(false, forKey: .did)
      try values.encode(why, forKey: .why)
      try values.encodeIfPresent(options, forKey: .options)
    }
  }
}

public enum Told: Codable, Equatable, Sendable {
  public enum Touch: String, Codable, Sendable { case click, type, scroll }
  public enum Ended: String, Codable, Sendable { case disk, sleep, gone }

  case touched(window: Int, how: Touch)
  case switches(see: Bool, click: Bool, mic: Bool)
  case changed(window: Int)
  case front(window: Int?)
  case gone(window: Int)
  case opened(window: Window)
  case awake(awake: Bool, locked: Bool)
  case recordingEnded(file: String, why: Ended)
  case downloaded(part: String, file: String, from: String) // by a clean window, once for each file
  case usable(window: Int) // said once after busy: keys can go to this window now
  case covered(window: Int, covered: Bool) // a watched window: another one hides all of it, or no longer does

  private enum Kind: String, Codable, CaseIterable { case touched, switches, changed, front, gone, opened, awake, recordingEnded, usable, downloaded, covered }
  static var kinds: [String] { Kind.allCases.map(\.rawValue) }

  private enum Key: String, CodingKey { case told, window, how, see, click, mic, awake, locked, file, why, part, from, covered }
  public init(from decoder: any Decoder) throws {
    let values = try decoder.container(keyedBy: Key.self)
    func read<T: Decodable>(_ key: Key) throws -> T { try values.decode(T.self, forKey: key) }
    switch try read(.told) as Kind {
    case .touched: self = .touched(window: try read(.window), how: try read(.how))
    case .switches: self = .switches(see: try read(.see), click: try read(.click), mic: try read(.mic))
    case .changed: self = .changed(window: try read(.window))
    case .front: self = .front(window: try values.decodeIfPresent(Int.self, forKey: .window))
    case .gone: self = .gone(window: try read(.window))
    case .opened: self = .opened(window: try read(.window))
    case .awake: self = .awake(awake: try read(.awake), locked: try read(.locked))
    case .recordingEnded: self = .recordingEnded(file: try read(.file), why: try read(.why))
    case .usable: self = .usable(window: try read(.window))
    case .covered: self = .covered(window: try read(.window), covered: try read(.covered))
    case .downloaded: self = .downloaded(part: try read(.part), file: try read(.file), from: try read(.from))
    }
  }
  public func encode(to encoder: any Encoder) throws {
    var values = encoder.container(keyedBy: Key.self)
    func write(_ kind: Kind) throws { try values.encode(kind, forKey: .told) }
    switch self {
    case .touched(let window, let how):
      try write(.touched); try values.encode(window, forKey: .window); try values.encode(how, forKey: .how)
    case .switches(let see, let click, let mic):
      try write(.switches); try values.encode(see, forKey: .see); try values.encode(click, forKey: .click); try values.encode(mic, forKey: .mic)
    case .changed(let window): try write(.changed); try values.encode(window, forKey: .window)
    case .front(let window): try write(.front); try values.encode(window, forKey: .window) // null is part of the news
    case .gone(let window): try write(.gone); try values.encode(window, forKey: .window)
    case .downloaded(let part, let file, let from): try write(.downloaded); try values.encode(part, forKey: .part); try values.encode(file, forKey: .file); try values.encode(from, forKey: .from)
    case .usable(let window): try write(.usable); try values.encode(window, forKey: .window)
    case .covered(let window, let covered): try write(.covered); try values.encode(window, forKey: .window); try values.encode(covered, forKey: .covered)
    case .opened(let window): try write(.opened); try values.encode(window, forKey: .window)
    case .awake(let awake, let locked):
      try write(.awake); try values.encode(awake, forKey: .awake); try values.encode(locked, forKey: .locked)
    case .recordingEnded(let file, let why):
      try write(.recordingEnded); try values.encode(file, forKey: .file); try values.encode(why, forKey: .why)
    }
  }
}

/// What each request comes with.
public enum Ask {
  public struct Windows: Decodable, Sendable { public var bundle: String? }
  public struct Nothing: Decodable, Sendable {}
  public struct Open: Decodable, Sendable { public var bundle, url: String?; public var window: Int?; public var borrow: Bool?; public var clean: Clean? } // borrow: the person has said yes to taking the keyboard of their app
  public struct Clean: Decodable, Sendable { public var part: String; public var door: Int; public var folder: String } // the clean window of a part of somebody else's job
  public struct CleanEnd: Decodable, Sendable { public var part: String }
  public struct See: Decodable, Sendable {
    public struct Wanted: Decodable, Sendable { public var longest: Int; public var tags: Bool }
    public var window: Int; public var picture: Wanted?; public var blank: [String]; public var settle: Int; public var all: Bool?
  }
  public struct Glance: Decodable, Sendable { public var window: Int; public var at: Frame }
  public struct Press: Decodable, Sendable { public var window: Int; public var mark: String }
  public struct Choose: Decodable, Sendable { public var window: Int; public var mark, option: String; public var borrow: Bool? }
  public struct Point: Decodable, Sendable { public var window: Int; public var at: [Double]; public var times: Int?; public var again: Bool?; public var right: Bool?; public var seen: Double?; public var mark: String? }
  public struct Drag: Decodable, Sendable { public var window: Int; public var from, to: [Double]; public var seen: Double? }
  public struct Type_: Decodable, Sendable { public var window: Int; public var mark: String?; public var words: String; public var clear, borrow: Bool?; public var secret: Bool?; public var blank: [String]? }
  public struct Keys: Decodable, Sendable { public var window: Int; public var keys: String; public var borrow: Bool? }
  public struct Scroll: Decodable, Sendable { public var window: Int; public var mark: String?; public var by: [Double]; public var at: [Double]? }
  public struct OneWindow: Decodable, Sendable { public var window: Int }
  public struct Watch: Decodable, Sendable { public var windows: [Int] }
  public struct Stage: Decodable, Sendable { public var window: Int? }
  public struct Record: Decodable, Sendable { public var window: Int; public var file: String }
  public struct File: Decodable, Sendable { public var file: String }
  public struct OpenSwitch: Decodable, Sendable {
    public enum Which: String, Decodable, Sendable { case see, click, mic }
    public var which: Which
  }
  public struct Still: Decodable, Sendable { public var window, longest: Int; public var blank: [String] }
  public struct Icon: Decodable, Sendable { public var bundle: String }
  public struct Trash: Decodable, Sendable { public var files: [String] }
  public struct Live: Decodable, Sendable { public var window: Int?; public var longest, rate: Int; public var blank: [String]; public var whole, over: Bool? } // whole: window 0 is the whole screen, while the Mac is unlocked. over: with what lies over the window
  public struct Screen: Decodable, Sendable { public var at, to, by: [Double]?; public var right, again: Bool?; public var words, keys: String? } // on the whole screen, by the person themselves
  public struct ScreenLook: Decodable, Sendable { public var longest: Int; public var black: [Int]; public var window: Int?; public var blank: [String] }
  public struct ClipSet: Decodable, Sendable { public var text: String }
  public struct LiveChange: Decodable, Sendable { public var rate: Int?; public var fresh: Bool? }
  public struct Unlock: Decodable, Sendable { public var at: [Double]?; public var words, keys, password: String? } // on the locked screen, by the person themselves
  public struct Stay: Decodable, Sendable { public var on: Bool } // keep the Mac from falling asleep by itself, while a room it opened is on
}

/// A request that couldn't be read. With a number it can still be answered.
public struct Unread: Error { public let id: Int? }

public enum Request: Sendable {
  case windows(Ask.Windows), apps, open(Ask.Open), see(Ask.See), glance(Ask.Glance), press(Ask.Press), choose(Ask.Choose)
  case point(Ask.Point), type(Ask.Type_), keys(Ask.Keys), scroll(Ask.Scroll), front(Ask.OneWindow), watch(Ask.Watch), stage(Ask.Stage)
  case record(Ask.Record), recordNext(Ask.Record), recordEnd(Ask.File), switches, openSwitch(Ask.OpenSwitch), still(Ask.Still)
  case icon(Ask.Icon), trash(Ask.Trash), reveal(Ask.File)
  case cleanEnd(Ask.CleanEnd), pick, textOf(Ask.File)
  case stay(Ask.Stay)
  case live(Ask.Live), liveNext, liveChange(Ask.LiveChange), drag(Ask.Drag)
  case unlock(Ask.Unlock)
  case screen(Ask.Screen), screenLook(Ask.ScreenLook), clipGet, clipSet(Ask.ClipSet), wake

  private typealias Reader = @Sendable (Data) throws -> Request
  private struct Envelope<With: Decodable>: Decodable { var with: With }
  private static func with<T: Decodable & SendableMetatype>(_ make: @escaping @Sendable (T) -> Request) -> Reader {
    { line in make(try JSONDecoder().decode(Envelope<T>.self, from: line).with) }
  }
  private static let readers: [String: Reader] = [
    "windows": with(Request.windows), "apps": with { (_: Ask.Nothing) in .apps }, "open": with(Request.open), "see": with(Request.see),
    "glance": with(Request.glance), "press": with(Request.press), "choose": with(Request.choose), "point": with(Request.point),
    "type": with(Request.type), "keys": with(Request.keys), "scroll": with(Request.scroll), "front": with(Request.front),
    "watch": with(Request.watch), "stage": with(Request.stage), "record": with(Request.record), "recordNext": with(Request.recordNext),
    "recordEnd": with(Request.recordEnd), "switches": with { (_: Ask.Nothing) in .switches }, "openSwitch": with(Request.openSwitch),
    "still": with(Request.still), "icon": with(Request.icon), "trash": with(Request.trash), "reveal": with(Request.reveal),
    "live": with(Request.live), "liveNext": with { (_: Ask.Nothing) in .liveNext }, "liveChange": with(Request.liveChange), "drag": with(Request.drag),
    "cleanEnd": with(Request.cleanEnd), "pick": with { (_: Ask.Nothing) in .pick }, "textOf": with(Request.textOf),
    "stay": with(Request.stay), "unlock": with(Request.unlock),
    "screen": with(Request.screen), "screenLook": with(Request.screenLook), "clipGet": with { (_: Ask.Nothing) in .clipGet }, "clipSet": with(Request.clipSet), "wake": with { (_: Ask.Nothing) in .wake },
  ]
  static var kinds: [String] { Array(readers.keys) }

  public static func read(_ line: Data) throws -> (id: Int, Request) {
    struct Head: Decodable { var id: Int; var `do`: String }
    guard let head = try? JSONDecoder().decode(Head.self, from: line) else {
      struct Numbered: Decodable { var id: Int }
      throw Unread(id: (try? JSONDecoder().decode(Numbered.self, from: line))?.id)
    }
    guard let reader = readers[head.do], let request = try? reader(line) else { throw Unread(id: head.id) }
    return (head.id, request)
  }

  var kind: String { Mirror(reflecting: self).children.first?.label ?? "\(self)" }

  /// The window a request works on. Those for one window are done one at a time, in the order they came.
  public var window: Int? {
    switch self {
    case .open(let a): a.window
    case .see(let a): a.window
    case .glance(let a): a.window
    case .press(let a): a.window
    case .choose(let a): a.window
    case .point(let a): a.window
    case .drag(let a): a.window
    case .type(let a): a.window
    case .keys(let a): a.window
    case .scroll(let a): a.window
    case .front(let a): a.window
    case .record(let a), .recordNext(let a): a.window
    case .still(let a): a.window
    case .windows, .apps, .watch, .stage, .recordEnd, .switches, .openSwitch, .icon, .trash, .reveal, .live, .liveNext, .liveChange, .cleanEnd, .stay, .pick, .textOf, .unlock, .screen, .screenLook, .clipGet, .clipSet, .wake: nil
    }
  }
}

/// A failure in plain words, safe to show to the person.
public struct Sorry: Error, Equatable {
  public let words: String
  public init(_ words: String) { self.words = words }
}
