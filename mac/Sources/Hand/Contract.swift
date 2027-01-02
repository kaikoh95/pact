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

public struct Figure: Codable, Equatable, Sendable {
  public var line: Int, at: Frame
  public init(line: Int, at: Frame) { (self.line, self.at) = (line, at) }
}

public struct Over: Codable, Equatable, Sendable {
  public var app, title: String
  public var system: Bool?
  public var at: Frame
  public var words: [String]
  public var window: Int?
  public init(app: String, title: String, at: Frame, words: [String]) { (self.app, self.title, self.at, self.words) = (app, title, at, words) }
}

public struct ScreenSight: Codable, Sendable {
  public var picture: String
  public var scale: Double
  public var windows: [Window]
}

public struct Under: Codable, Equatable, Sendable {
  public var window: Int?
  public var system, own: Bool?
  public init(window: Int?, system: Bool? = nil, own: Bool? = nil) { (self.window, self.system, self.own) = (window, system, own) }
  private enum Key: String, CodingKey { case window, system, own }
  public func encode(to encoder: any Encoder) throws {
    var values = encoder.container(keyedBy: Key.self)
    try values.encode(window, forKey: .window) // null is part of the answer
    try values.encodeIfPresent(system, forKey: .system)
    try values.encodeIfPresent(own, forKey: .own)
  }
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
  public var screen: [Double]?
  public var prompt: Shown?
  public enum Shown: String, Codable, Sendable { case open, shut }
  public init(window: Window, picture: String? = nil, scale: Double, controls: [Control], words: [String], more: More) {
    self.window = window; self.picture = picture; self.scale = scale; self.controls = controls; self.words = words; self.more = more
  }
}

public enum How: String, Codable, Sendable { case press, pointer, value, keys, scroll }
public enum WhyNot: String, Codable, Sendable { case gone, off, secret, notAllowed = "not allowed", locked, unsure, theirs }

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
  public enum Theirs: String, Codable, Sendable { case move, use }
  public enum Ended: String, Codable, Sendable { case disk, sleep, gone }

  case theirs(how: Theirs)
  case secure(on: Bool)
  case switches(see: Bool, click: Bool, mic: Bool)
  case changed(window: Int)
  case front(window: Int?)
  case gone(window: Int)
  case opened(window: Window, owner: String?)
  case awake(awake: Bool, locked: Bool)
  case recordingEnded(file: String, why: Ended)
  case downloaded(part: String, file: String, from: String)

  private enum Kind: String, Codable, CaseIterable { case theirs, secure, switches, changed, front, gone, opened, awake, recordingEnded, downloaded }
  static var kinds: [String] { Kind.allCases.map(\.rawValue) }

  private enum Key: String, CodingKey { case told, window, how, on, see, click, mic, awake, locked, file, why, part, from, owner }
  public init(from decoder: any Decoder) throws {
    let values = try decoder.container(keyedBy: Key.self)
    func read<T: Decodable>(_ key: Key) throws -> T { try values.decode(T.self, forKey: key) }
    switch try read(.told) as Kind {
    case .theirs: self = .theirs(how: try read(.how))
    case .secure: self = .secure(on: try read(.on))
    case .switches: self = .switches(see: try read(.see), click: try read(.click), mic: try read(.mic))
    case .changed: self = .changed(window: try read(.window))
    case .front: self = .front(window: try values.decodeIfPresent(Int.self, forKey: .window))
    case .gone: self = .gone(window: try read(.window))
    case .opened: self = .opened(window: try read(.window), owner: try values.decodeIfPresent(String.self, forKey: .owner))
    case .awake: self = .awake(awake: try read(.awake), locked: try read(.locked))
    case .recordingEnded: self = .recordingEnded(file: try read(.file), why: try read(.why))
    case .downloaded: self = .downloaded(part: try read(.part), file: try read(.file), from: try read(.from))
    }
  }
  public func encode(to encoder: any Encoder) throws {
    var values = encoder.container(keyedBy: Key.self)
    func write(_ kind: Kind) throws { try values.encode(kind, forKey: .told) }
    switch self {
    case .theirs(let how): try write(.theirs); try values.encode(how, forKey: .how)
    case .secure(let on): try write(.secure); try values.encode(on, forKey: .on)
    case .switches(let see, let click, let mic):
      try write(.switches); try values.encode(see, forKey: .see); try values.encode(click, forKey: .click); try values.encode(mic, forKey: .mic)
    case .changed(let window): try write(.changed); try values.encode(window, forKey: .window)
    case .front(let window): try write(.front); try values.encode(window, forKey: .window) // null is part of the news
    case .gone(let window): try write(.gone); try values.encode(window, forKey: .window)
    case .downloaded(let part, let file, let from): try write(.downloaded); try values.encode(part, forKey: .part); try values.encode(file, forKey: .file); try values.encode(from, forKey: .from)
    case .opened(let window, let owner): try write(.opened); try values.encode(window, forKey: .window); try values.encodeIfPresent(owner, forKey: .owner)
    case .awake(let awake, let locked):
      try write(.awake); try values.encode(awake, forKey: .awake); try values.encode(locked, forKey: .locked)
    case .recordingEnded(let file, let why):
      try write(.recordingEnded); try values.encode(file, forKey: .file); try values.encode(why, forKey: .why)
    }
  }
}

public enum Ask {
  public struct Windows: Decodable, Sendable { public var bundle: String? }
  public struct Nothing: Decodable, Sendable {}
  public struct Open: Decodable, Sendable { public var bundle, url: String?; public var window: Int?; public var clean: Clean? }
  public struct Clean: Decodable, Sendable { public var part: String; public var door: Int; public var folder: String }
  public struct Close: Decodable, Sendable { public var made: [Made] }
  public struct CleanEnd: Decodable, Sendable { public var part: String }
  public struct See: Decodable, Sendable {
    public struct Wanted: Decodable, Sendable { public var longest: Int; public var tags: Bool }
    public var window: Int; public var picture: Wanted?; public var blank: [String]; public var settle: Int; public var all: Bool?
  }
  public struct Glance: Decodable, Sendable { public var window: Int; public var at: Frame }
  public struct Press: Decodable, Sendable { public var window: Int; public var mark: String }
  public struct Choose: Decodable, Sendable { public var window: Int; public var mark, option: String }
  public struct Point: Decodable, Sendable { public var window: Int; public var at: [Double]; public var times: Int?; public var again: Bool?; public var right: Bool?; public var seen: Double?; public var mark: String? }
  public struct Drag: Decodable, Sendable { public var window: Int; public var from, to: [Double]; public var hold, seen: Double? }
  public struct Hold: Decodable, Sendable { public var window: Int; public var keys: String; public var ms: Double }
  public struct Under: Decodable, Sendable { public var at: [Double] }
  public struct Type_: Decodable, Sendable { public var window: Int; public var mark: String?; public var words: String; public var clear: Bool?; public var secret: Bool?; public var blank: [String]? }
  public struct Keys: Decodable, Sendable { public var window: Int; public var keys: String }
  public struct Scroll: Decodable, Sendable { public var window: Int; public var mark: String?; public var by: [Double]; public var at: [Double]? }
  public struct OneWindow: Decodable, Sendable { public var window: Int }
  public struct Watch: Decodable, Sendable { public var window: Int? }
  public struct Stage: Decodable, Sendable { public var on: Bool }
  public struct File: Decodable, Sendable { public var file: String }
  public struct OpenSwitch: Decodable, Sendable {
    public enum Which: String, Decodable, Sendable { case see, click, mic }
    public var which: Which
  }
  public struct Still: Decodable, Sendable { public var window, longest: Int; public var blank: [String] }
  public struct Icon: Decodable, Sendable { public var bundle: String }
  public struct Trash: Decodable, Sendable { public var files: [String] }
  public struct Live: Decodable, Sendable { public var window: Int?; public var longest, rate: Int; public var blank: [String]; public var whole, over: Bool?; public var off: [String]? }
  public struct Screen: Decodable, Sendable { public var at, to, by: [Double]?; public var right, again: Bool?; public var words, keys: String?; public var seen: Double? }
  public struct Mouse: Decodable, Sendable {
    public enum Act: String, Decodable, Sendable { case move, press, lift, leave }
    public var act: Act; public var at: [Double]; public var right: Bool?; public var times: Int?; public var with, saw: String?
  }
  public struct ScreenLook: Decodable, Sendable { public var longest: Int; public var black: [Int]; public var blank: [String]; public var tags: Int? }
  public struct ClipSet: Decodable, Sendable { public var text: String }
  public struct LiveChange: Decodable, Sendable { public var rate: Int?; public var fresh: Bool? }
  public struct Unlock: Decodable, Sendable { public var at: [Double]?; public var words, keys, password: String? }
  public struct Stay: Decodable, Sendable { public var on: Bool; public var display: Bool?; public var mains: Bool? }
  public struct Login: Decodable, Sendable { public var on: Bool? }
  public struct Shortcut: Decodable, Sendable { public var keys: String? }
}

public struct Unread: Error { public let id: Int? }

public enum Request: Sendable {
  case windows(Ask.Windows), apps, open(Ask.Open), see(Ask.See), glance(Ask.Glance), press(Ask.Press), choose(Ask.Choose)
  case point(Ask.Point), type(Ask.Type_), keys(Ask.Keys), scroll(Ask.Scroll), front(Ask.OneWindow), watch(Ask.Watch), stage(Ask.Stage)
  case record(Ask.File), recordEnd(Ask.File), switches, openSwitch(Ask.OpenSwitch), still(Ask.Still)
  case icon(Ask.Icon), trash(Ask.Trash), reveal(Ask.File)
  case close(Ask.Close), cleanEnd(Ask.CleanEnd), pick, textOf(Ask.File)
  case stay(Ask.Stay), login(Ask.Login), shortcut(Ask.Shortcut)
  case live(Ask.Live), liveNext, liveChange(Ask.LiveChange), drag(Ask.Drag), hold(Ask.Hold), under(Ask.Under)
  case unlock(Ask.Unlock)
  case screen(Ask.Screen), mouse(Ask.Mouse), screenLook(Ask.ScreenLook), clipGet, clipSet(Ask.ClipSet), wake

  private typealias Reader = @Sendable (Data) throws -> Request
  private struct Envelope<With: Decodable>: Decodable { var with: With }
  private static func with<T: Decodable & SendableMetatype>(_ make: @escaping @Sendable (T) -> Request) -> Reader {
    { line in make(try JSONDecoder().decode(Envelope<T>.self, from: line).with) }
  }
  private static let readers: [String: Reader] = [
    "windows": with(Request.windows), "apps": with { (_: Ask.Nothing) in .apps }, "open": with(Request.open), "see": with(Request.see),
    "glance": with(Request.glance), "press": with(Request.press), "choose": with(Request.choose), "point": with(Request.point),
    "type": with(Request.type), "keys": with(Request.keys), "scroll": with(Request.scroll), "front": with(Request.front),
    "watch": with(Request.watch), "stage": with(Request.stage), "record": with(Request.record), "hold": with(Request.hold), "under": with(Request.under),
    "recordEnd": with(Request.recordEnd), "switches": with { (_: Ask.Nothing) in .switches }, "openSwitch": with(Request.openSwitch),
    "still": with(Request.still), "icon": with(Request.icon), "trash": with(Request.trash), "reveal": with(Request.reveal),
    "live": with(Request.live), "liveNext": with { (_: Ask.Nothing) in .liveNext }, "liveChange": with(Request.liveChange), "drag": with(Request.drag),
    "close": with(Request.close), "cleanEnd": with(Request.cleanEnd), "pick": with { (_: Ask.Nothing) in .pick }, "textOf": with(Request.textOf),
    "stay": with(Request.stay), "login": with(Request.login), "shortcut": with(Request.shortcut), "unlock": with(Request.unlock),
    "screen": with(Request.screen), "mouse": with(Request.mouse), "screenLook": with(Request.screenLook), "clipGet": with { (_: Ask.Nothing) in .clipGet }, "clipSet": with(Request.clipSet), "wake": with { (_: Ask.Nothing) in .wake },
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

  public var window: Int? {
    switch self {
    case .open(let a): a.window
    case .see(let a): a.window
    case .glance(let a): a.window
    case .press(let a): a.window
    case .choose(let a): a.window
    case .point(let a): a.window
    case .drag(let a): a.window
    case .hold(let a): a.window
    case .type(let a): a.window
    case .keys(let a): a.window
    case .scroll(let a): a.window
    case .front(let a): a.window
    case .still(let a): a.window
    case .windows, .apps, .watch, .stage, .record, .recordEnd, .under, .switches, .openSwitch, .icon, .trash, .reveal, .live, .liveNext, .liveChange, .close, .cleanEnd, .stay, .login, .shortcut, .pick, .textOf, .unlock, .screen, .mouse, .screenLook, .clipGet, .clipSet, .wake: nil
    }
  }
}

/// A failure in plain words, safe to show to the person.
public struct Sorry: Error, Equatable {
  public let words: String
  public init(_ words: String) { self.words = words }
}
