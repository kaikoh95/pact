import CoreGraphics
import Testing
@testable import Hand

struct NamingTests {
  @Test(arguments: [
    ("AXButton", Role.button), ("AXLink", .link), ("AXTextField", .field), ("AXTextArea", .field), ("AXComboBox", .field), ("AXCheckBox", .box),
    ("AXRadioButton", .choice), ("AXPopUpButton", .menu), ("AXMenuButton", .menu), ("AXSlider", .slider), ("AXMenuItem", .item),
  ])
  func roles(role: String, becomes: Role) throws {
    var page = Page()
    page.add(role, in: page.web()) { $0.title = "x" }
    let control = try #require(page.controls.first?.control)
    #expect(control.role == becomes)
    #expect(control.opens == (["AXComboBox", "AXPopUpButton", "AXMenuButton"].contains(role) ? true : nil))
    #expect(control.many == (role == "AXTextArea" ? true : nil))
  }

  @Test func aChoiceInATabGroupIsATab() {
    var page = Page()
    let group = page.add("AXTabGroup", in: page.web())
    page.add("AXRadioButton", in: group) { $0.title = "Details"; $0.value = "1" }
    #expect(page.controls.first?.control.role == .tab)
    #expect(page.controls.first?.control.on == true)
  }

  @Test func anythingElseIsAControlOnlyIfItCanBePressedAndHasWords() {
    var page = Page()
    let web = page.web()
    page.add("AXImage", in: web) { $0.about = "Map"; $0.presses = true }
    page.add("AXImage", in: web) { $0.about = "Photo" }
    page.add("AXGroup", in: web) { $0.presses = true }
    #expect(page.controls.map(\.control.role) == [.other])
    #expect(page.names == ["Map"])
  }

  @Test func names() {
    var page = Page()
    let web = page.web()
    page.add("AXButton", in: web, at: CGRect(x: 0, y: 100, width: 50, height: 20)) { $0.title = "  Buy \n now "; $0.about = "no" }
    page.add("AXButton", in: web, at: CGRect(x: 0, y: 130, width: 50, height: 20)) { $0.title = ""; $0.about = "Close" }
    page.add("AXTextField", in: web, at: CGRect(x: 0, y: 160, width: 50, height: 20)) { $0.placeholder = "Your town" }
    let link = page.add("AXLink", in: web, at: CGRect(x: 0, y: 190, width: 50, height: 20))
    let group = page.add("AXGroup", in: link)
    page.add("AXStaticText", in: group) { $0.value = "See" }
    page.add("AXStaticText", in: group) { $0.value = "lamp 1" }
    page.add("AXButton", in: web, at: CGRect(x: 0, y: 220, width: 50, height: 20)) { $0.title = String(repeating: "a", count: 300) }
    #expect(Array(page.names.prefix(4)) == ["Buy now", "Close", "Your town", "See lamp 1"])
    #expect(page.names[4].count == 200)
  }

  /// What is typed in a field is never its name, nor among the words.
  @Test func whatIsTypedIsNeitherNameNorWords() {
    var page = Page()
    let web = page.web()
    let rich = page.add("AXTextArea", in: web) { $0.value = "my secret note" }
    page.add("AXStaticText", in: rich) { $0.value = "my secret note" }
    #expect(page.names == [""])
    #expect(page.controls[0].control.value == "my secret note")
    #expect(Naming.words(page.nodes, in: Page.window) == [])
  }

  @Test func secrets() {
    var page = Page()
    let web = page.web()
    page.add("AXTextField", in: web, at: CGRect(x: 0, y: 100, width: 50, height: 20)) { $0.subrole = "AXSecureTextField"; $0.value = "•••" }
    page.add("AXTextField", in: web, at: CGRect(x: 0, y: 130, width: 50, height: 20)) { $0.subrole = Node.unread; $0.value = "hunter2" }
    page.add("AXTextField", in: web, at: CGRect(x: 0, y: 160, width: 50, height: 20)) { $0.about = "Card number"; $0.value = "4111" }
    page.add("AXButton", in: web, at: CGRect(x: 0, y: 190, width: 50, height: 20)) { $0.subrole = Node.unread; $0.title = "Go" }
    #expect(page.controls.map(\.control.secret) == [true, true, nil, nil])
    #expect(page.controls.map(\.control.value) == [nil, nil, "4111", nil])
  }

  @Test func searchFieldsAndTheAddressBar() {
    var page = Page()
    let toolbar = page.add("AXToolbar", in: 0, at: CGRect(x: 0, y: 40, width: 800, height: 40))
    page.add("AXTextField", in: toolbar, at: CGRect(x: 0, y: 50, width: 300, height: 20)) { $0.about = "Adresse" }
    let web = page.web()
    page.add("AXTextField", in: web, at: CGRect(x: 0, y: 100, width: 50, height: 20)) { $0.subrole = "AXSearchField"; $0.about = "Search" }
    page.add("AXTextField", in: web, at: CGRect(x: 0, y: 130, width: 50, height: 20)) { $0.about = "Name" }
    #expect(page.controls.map(\.control.search) == [true, true, nil])
  }

  @Test func states() {
    var page = Page()
    let web = page.web()
    page.add("AXCheckBox", in: web, at: CGRect(x: 0, y: 100, width: 50, height: 20)) { $0.title = "Gift"; $0.value = "1" }
    page.add("AXCheckBox", in: web, at: CGRect(x: 0, y: 130, width: 50, height: 20)) { $0.title = "Card"; $0.value = "0" }
    page.add("AXButton", in: web, at: CGRect(x: 0, y: 160, width: 50, height: 20)) { $0.title = "Not yet"; $0.enabled = false; $0.focused = true }
    page.add("AXPopUpButton", in: web, at: CGRect(x: 0, y: 190, width: 50, height: 20)) { $0.about = "Size"; $0.value = "Small" }
    let controls = page.controls.map(\.control)
    #expect(controls.map(\.on) == [true, false, nil, nil])
    #expect(controls.map(\.off) == [nil, nil, true, nil])
    #expect(controls.map(\.focused) == [nil, nil, true, nil])
    #expect(controls.map(\.value) == [nil, nil, nil, "Small"])
    #expect(controls[0].at == Frame(x: 0, y: 100, w: 50, h: 20))
  }

  @Test func near() {
    var page = Page()
    let web = page.web()
    let list = page.add("AXList", in: web)
    for (number, y) in [(1, 100.0), (2, 130.0)] {
      let row = page.add("AXGroup", in: list)
      let heading = page.add("AXHeading", in: row, at: CGRect(x: 0, y: y, width: 80, height: 20))
      page.add("AXStaticText", in: heading, at: CGRect(x: 0, y: y, width: 80, height: 20)) { $0.value = "Lamp \(number)" }
      page.add("AXStaticText", in: row, at: CGRect(x: 90, y: y, width: 40, height: 20)) { $0.value = "$18.00" }
      page.add("AXButton", in: row, at: CGRect(x: 200, y: y, width: 50, height: 20)) { $0.title = "Add" }
    }
    page.add("AXButton", in: web, at: CGRect(x: 0, y: 300, width: 50, height: 20)) { $0.title = "Checkout" }
    let controls = page.controls
    #expect(controls.map(\.control.near) == ["Lamp 1", "Lamp 2", nil]) // the only one of its name has none shown
    #expect(controls.map(\.beside) == ["Lamp 1", "Lamp 2", "Lamp 2"]) // the nearest
  }

  /// Within the closest thing that has words: the nearest heading above, else the nearest words. So it stays the same
  /// however far the page is scrolled.
  @Test func besideIsTheNearest() {
    var page = Page()
    let web = page.web()
    let text = { (page: inout Page, words: String, y: Double) in _ = page.add("AXStaticText", in: web, at: CGRect(x: 0, y: y, width: 50, height: 20)) { $0.value = words } }
    let heading = { (page: inout Page, words: String, y: Double) in _ = page.add("AXHeading", in: web, at: CGRect(x: 0, y: y, width: 50, height: 20)) { $0.title = words } }
    let button = { (page: inout Page, y: Double) in _ = page.add("AXButton", in: web, at: CGRect(x: 0, y: y, width: 50, height: 20)) { $0.title = "Go" } }
    button(&page, 90)
    text(&page, "first words", 120)
    button(&page, 150)
    heading(&page, "One", 180)
    button(&page, 210)
    heading(&page, "Two", 240)
    text(&page, "a price", 270)
    button(&page, 300)
    #expect(page.controls.map(\.beside) == ["One", "first words", "One", "Two"])
  }

  /// Else a heading changing in the page would change the mark of the browser's own buttons.
  @Test func thePagesWordsAreNotBesideTheAppsOwnButtons() {
    var page = Page()
    page.add("AXButton", in: 0, at: CGRect(x: 0, y: 10, width: 50, height: 20)) { $0.title = "Back" }
    let web = page.web()
    page.add("AXHeading", in: web) { $0.title = "Lamp shop" }
    page.add("AXButton", in: web, at: CGRect(x: 0, y: 130, width: 50, height: 20)) { $0.title = "Buy" }
    #expect(page.controls.map(\.beside) == ["", "Lamp shop"])
  }

  @Test func order() {
    var page = Page()
    let web = page.web()
    let add = { (name: String, x: Double, y: Double, h: Double) in
      _ = page.add("AXButton", in: web, at: CGRect(x: x, y: y, width: 40, height: h)) { $0.title = name }
    }
    add("c", 300, 100, 20)
    add("d", 10, 131, 20)
    add("b", 200, 109, 20) // half over the row of a and c
    add("a", 10, 102, 20)
    #expect(page.names == ["a", "b", "c", "d"])
  }

  @Test func squeezed() {
    var page = Page()
    let web = page.web()
    page.add("AXButton", in: web) { $0.title = "Seen" }
    page.add("AXButton", in: web, at: CGRect(x: 0, y: 599, width: 50, height: 1)) { $0.title = "Below" }
    #expect(page.names == ["Seen"])
    #expect(Naming.more(page.nodes, in: Page.window) == More(up: false, down: true))
    #expect(Naming.controls(page.nodes, in: Page.window, all: true).count == 2)
  }

  /// Chromium squeezes what is scrolled away, sometimes to nothing. All of it is still listed, in the page's order.
  @Test func allListsWhatIsSqueezedToNothing() {
    var page = Page()
    let web = page.web()
    page.add("AXButton", in: web, at: CGRect(x: 300, y: 600, width: 50, height: 0)) { $0.title = "Add 1" }
    page.add("AXButton", in: web, at: CGRect(x: 10, y: 600, width: 50, height: 0)) { $0.title = "Add 2" }
    page.add("AXButton", in: web, at: CGRect(x: 200, y: 80, width: 50, height: 1)) { $0.title = "Gone up" }
    page.add("AXButton", in: web) { $0.title = "Seen" }
    #expect(page.names == ["Seen"])
    #expect(Naming.controls(page.nodes, in: Page.window, all: true).map(\.control.name) == ["Gone up", "Seen", "Add 1", "Add 2"])
  }

  /// Chromium lists a closed list's items with no words and no place to speak of.
  @Test func anItemWithNoWordsIsNothingToPress() {
    var page = Page()
    let web = page.web()
    page.add("AXMenuItem", in: web, at: CGRect(x: 0, y: 100, width: 70, height: 5))
    page.add("AXMenuItem", in: web) { $0.title = "Price" }
    #expect(page.names == ["Price"])
  }

  /// Pressing the window's own close button would close the person's window.
  @Test func theWindowsOwnButtonsAreLeftOut() {
    var page = Page()
    for subrole in ["AXCloseButton", "AXMinimizeButton", "AXZoomButton", "AXFullScreenButton"] {
      page.add("AXButton", in: 0, at: CGRect(x: 10, y: 10, width: 14, height: 14)) { $0.subrole = subrole }
    }
    #expect(page.controls.isEmpty)
  }

  /// WebKit gives true places: the page itself sticks out of its scroll area.
  @Test func moreWherePlacesAreTrue() {
    var page = Page()
    let scroll = page.add("AXScrollArea", in: 0, at: CGRect(x: 0, y: 80, width: 800, height: 520))
    let web = page.add("AXWebArea", in: scroll, at: CGRect(x: 0, y: -120, width: 800, height: 2000))
    page.add("AXButton", in: web, at: CGRect(x: 0, y: 900, width: 50, height: 20)) { $0.title = "Far" }
    page.add("AXButton", in: web, at: CGRect(x: 0, y: 70, width: 50, height: 11)) { $0.title = "Just under the bar" } // 1 point shows
    page.add("AXButton", in: web, at: CGRect(x: 0, y: 590, width: 50, height: 20)) { $0.title = "Half" }
    #expect(page.names == ["Half"])
    #expect(Naming.more(page.nodes, in: Page.window) == More(up: true, down: true))
  }

  @Test func words() {
    var page = Page()
    let web = page.web()
    let heading = page.add("AXHeading", in: web) { $0.title = "Lamp shop" }
    page.add("AXStaticText", in: heading) { $0.value = "Lamp shop" }
    page.add("AXStaticText", in: web, at: CGRect(x: 0, y: 130, width: 50, height: 20)) { $0.value = "Free  delivery" }
    let button = page.add("AXButton", in: web, at: CGRect(x: 0, y: 160, width: 50, height: 20)) { $0.title = "Pay" }
    page.add("AXStaticText", in: button, at: CGRect(x: 0, y: 160, width: 30, height: 20)) { $0.value = "Pay" }
    page.add("AXStaticText", in: web, at: CGRect(x: 0, y: 900, width: 50, height: 20)) { $0.value = "Far below" }
    #expect(Naming.words(page.nodes, in: Page.window) == ["Lamp shop", "Free delivery"])
    #expect(Naming.words(page.nodes, in: Page.window, all: true) == ["Lamp shop", "Free delivery", "Far below"])
  }
}
