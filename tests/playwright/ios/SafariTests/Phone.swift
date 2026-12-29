import XCTest

/// An app that shows a page. iOS only knows the texts and labels in it.
///
/// Positions are in points of the screen, and come from iOS: they do not depend on what the app tells the page. All taps are
/// real taps on a place of the screen. `XCUIElement.tap()` would first scroll to the element, and hide what we test.
class Phone {
    let app: XCUIApplication

    init(bundleIdentifier: String) {
        app = XCUIApplication(bundleIdentifier: bundleIdentifier)
    }

    /// The bar of the app itself, at the bottom of the screen or above the keyboard.
    var bar: CGRect? { nil }

    /// Whether the page counts the taps and keys that it gets, see `IPhone.installApp`.
    var countsInput: Bool { true }

    /// The part of the screen where the bars and the keyboard do not cover the page.
    struct Area {
        var top: CGFloat
        var bottom: CGFloat
        var isKeyboardOpen: Bool
    }

    var page: XCUIElement { app.webViews.firstMatch }

    /// Xcode waits before and after every tap until the app has no animations. On iOS 26, Safari sometimes never tells that the
    /// ones of its own bars ended, and every tap then takes a minute. `waitForLayout` already waits until nothing moves.
    /// This function of Xcode is not documented. Without it, the test only takes longer.
    func limitWaitForAnimations(to seconds: Double) {
        guard let function = dlsym(UnsafeMutableRawPointer(bitPattern: -2), "_XCTSetApplicationStateTimeout") else {
            return
        }
        unsafeBitCast(function, to: (@convention(c) (Double) -> Void).self)(seconds)
    }

    func button(_ label: String) -> XCUIElement { page.buttons[label].firstMatch }

    func field(_ label: String) -> XCUIElement { page.textFields[label].firstMatch }

    func text(_ text: String) -> XCUIElement { page.staticTexts[text].firstMatch }

    // MARK: - Positions

    /// Nil when the element is not there (anymore). `XCUIElement.frame` fails the test when the element disappears right after
    /// `exists`. An element that just appeared can have an infinite size.
    func frame(_ element: XCUIElement) -> CGRect? {
        guard element.exists, let frame = (try? element.snapshot())?.frame, !frame.isInfinite, !frame.isNull, frame.maxY.isFinite else {
            return nil
        }
        return frame
    }

    private(set) lazy var screen = CGRect(origin: .zero, size: XCUIScreen.main.screenshot().image.size)

    func area() -> Area {
        var bars = [bar].compactMap { $0 }
        var isKeyboardOpen = false
        if let keyboard = frame(app.keyboards.firstMatch), keyboard.minY < screen.maxY - 50 {
            isKeyboardOpen = true
            // Safari has a bar with arrows above the keyboard, and our own app can have a bar with passwords. Not the bar of
            // Safari at the bottom of the screen, that is behind the keyboard.
            let above = app.toolbars.allElementsBoundByIndex + ["inputView", "SystemInputAssistantView"].map { app.otherElements[$0].firstMatch }
            bars += [keyboard] + above.compactMap(frame).filter { $0.height > 0 && $0.minY < keyboard.minY }
        }
        return Area(top: statusBarBottom, bottom: bars.map(\.minY).min() ?? screen.maxY, isKeyboardOpen: isKeyboardOpen)
    }

    /// Does not change during the test. The status bar is part of the home screen, not of the app.
    var statusBarBottom: CGFloat {
        if let knownStatusBarBottom {
            return knownStatusBarBottom
        }
        knownStatusBarBottom = frame(XCUIApplication(bundleIdentifier: "com.apple.springboard").statusBars.firstMatch)?.maxY
        return knownStatusBarBottom ?? 0
    }
    private var knownStatusBarBottom: CGFloat?

    /// Waits until nothing moves anymore and `check` returns no problem. The page only follows the keyboard after a while, so
    /// a wrong layout is only an error when it stays wrong. Returns where everything is.
    ///
    /// - Parameter uncovered: The middle of these elements has to be on the screen, with nothing over it.
    @discardableResult
    func waitForLayout(_ elements: [XCUIElement], uncovered: [XCUIElement] = [], file: StaticString = #filePath, line: UInt = #line, _ check: (Area, [CGRect]) -> String? = { _, _ in nil }) throws -> (area: Area, frames: [CGRect]) {
        let deadline = Date(timeIntervalSinceNow: 30)
        // The runners in CI sometimes stand still for half a minute
        var remaining = 10
        var problem: String?
        var previous: [CGRect] = []
        repeat {
            let area = area()
            let frames = elements.compactMap(frame)
            lastLayout = (area, elements, frames)
            if frames.count < elements.count {
                problem = "Not on the page: \(elements.filter { !$0.exists })"
                previous = []
            } else {
                let current = frames + [CGRect(x: 0, y: area.top, width: 0, height: area.bottom)]
                problem = check(area, frames)
                if problem == nil {
                    // Only ask this when nothing moves: it fails the test for an element that is not on the screen yet
                    problem = current != previous ? "The page keeps moving" : uncovered.first { !isUncovered($0) }.map { "\($0) is not visible" }
                }
                guard let found = problem else {
                    return (area, frames)
                }
                problem = found + ". Free: \(area.top) to \(area.bottom), elements: \(frames)"
                previous = current
            }
            RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.4))
            remaining -= 1
        } while Date() < deadline || remaining > 0
        XCTFail(problem!, file: file, line: line)
        throw LayoutError()
    }

    private var lastLayout: (area: Area, elements: [XCUIElement], frames: [CGRect])?

    private func isUncovered(_ element: XCUIElement) -> Bool {
        guard let frame = frame(element) else {
            return false
        }
        return screen.contains(CGPoint(x: frame.midX, y: frame.midY)) && element.isHittable
    }

    struct LayoutError: Error {}

    // MARK: - Fingers

    /// Taps the middle of an element that is already visible.
    func tap(_ element: XCUIElement, file: StaticString = #filePath, line: UInt = #line) throws {
        let (_, frames) = try waitForLayout([element], uncovered: [element], file: file, line: line) { area, frames in
            frames[0].midY > area.top && frames[0].midY < area.bottom ? nil : "\(element) is not visible"
        }
        try tap(at: CGPoint(x: frames[0].midX, y: frames[0].midY), file: file, line: line)
    }

    /// Taps the page. The simulator of a slow runner sometimes loses a tap. Only a tap that never reached the app is repeated, so
    /// a tap that does nothing still fails.
    func tap(at position: CGPoint, file: StaticString = #filePath, line: UInt = #line) throws {
        guard countsInput else {
            touch(position)
            return
        }
        for _ in 1...4 {
            let before = try requireCount(of: "Touches", file: file, line: line)
            var after: Int?
            touch(position)
            _ = waitUntil {
                after = self.count(of: "Touches") ?? after
                return after != nil && after != before
            }
            // Nil when the tap opened another page, that is still loading
            if after != before {
                return
            }
            reportLost("tap at \(position)")
        }
        XCTFail("The app did not get a tap at \(position)", file: file, line: line)
        throw LayoutError()
    }

    /// How many the app got. Nil when the page is loading.
    private func count(of name: String) -> Int? {
        let counter = page.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "\(name): ")).firstMatch
        guard counter.exists, let label = (try? counter.snapshot())?.label else {
            return nil
        }
        return Int(label.dropFirst(name.count + 2))
    }

    private func requireCount(of name: String, file: StaticString, line: UInt) throws -> Int {
        var result: Int?
        guard waitUntil(seconds: 30, { result = self.count(of: name); return result != nil }), let result else {
            XCTFail("The app does not show the counter \(name)", file: file, line: line)
            throw LayoutError()
        }
        return result
    }

    /// Visible in the log of Xcode.
    private func reportLost(_ what: String) {
        XCTContext.runActivity(named: "The simulator lost a \(what)") { _ in }
    }

    private func touch(_ position: CGPoint) {
        point(position).tap()
    }

    /// Every check asks the app something, so after a few checks it also handled everything from before.
    private func waitUntil(seconds: Double = 3, _ condition: () -> Bool) -> Bool {
        let deadline = Date(timeIntervalSinceNow: seconds)
        // The runners in CI sometimes stand still for half a minute
        var remaining = 10
        repeat {
            if condition() {
                return true
            }
            RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.1))
            remaining -= 1
        } while Date() < deadline || remaining > 0
        return false
    }

    /// Drags the page until the bottom of the element is just above `bottom`, or as close as the page allows. Holds the
    /// finger still before letting go: the page would slide on.
    func scroll(_ element: XCUIElement, to bottom: CGFloat, file: StaticString = #filePath, line: UInt = #line) throws {
        var previous: CGFloat?
        for _ in 0..<15 {
            let (area, frames) = try waitForLayout([element], file: file, line: line)
            let distance = frames[0].maxY - bottom
            if distance <= 0 && distance > -40 {
                return
            }
            if let previous, abs(previous - distance) < 1 {
                // The end of the page
                return
            }
            previous = distance

            let middle = (area.top + area.bottom) / 2
            let length = min(max(abs(distance + 20), 20), (area.bottom - area.top) * 0.35)
            let step = distance > 0 ? length : -length
            // Next to the fields: a finger on a field could move its cursor
            let start = CGPoint(x: 6, y: middle + step / 2)
            point(start).press(forDuration: 0.05, thenDragTo: point(CGPoint(x: start.x, y: start.y - step)), withVelocity: 300, thenHoldForDuration: 0.3)
        }
    }

    private func point(_ position: CGPoint) -> XCUICoordinate {
        app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: position.x, dy: position.y))
    }

    /// Types with the keyboard, and checks what is in the field.
    func type(_ text: String, in field: XCUIElement, file: StaticString = #filePath, line: UInt = #line) throws {
        // The keyboard can still be open for the previous field
        let focus = XCTNSPredicateExpectation(predicate: NSPredicate(format: "hasKeyboardFocus == true"), object: field)
        if XCTWaiter().wait(for: [focus], timeout: 30) != .completed {
            XCTFail("\(field) does not have the focus", file: file, line: line)
            throw LayoutError()
        }
        for attempt in 1...3 {
            if attempt > 1 {
                try erase(field, file: file, line: line)
            }
            if try typeKeys(text, in: field, file: file, line: line) {
                return
            }
        }
        XCTFail("Typed \(text), but the field has \(content(of: field) ?? "nothing")", file: file, line: line)
        throw LayoutError()
    }

    /// Taps every key, as a person does. `typeText` acts as a separate keyboard: on a slow runner, iOS then sometimes closes the
    /// one on the screen, and types nothing.
    ///
    /// Returns false when a repeated key arrived twice. Fails when the app got every key once and the field is still wrong.
    private func typeKeys(_ text: String, in field: XCUIElement, file: StaticString, line: UInt) throws -> Bool {
        // The value of a password field has a dot for every character
        let expected = field.elementType == .secureTextField ? String(repeating: "•", count: text.count) : text
        let keysBefore = countsInput ? try requireCount(of: "Keys", file: file, line: line) : 0
        for (index, character) in text.enumerated() {
            guard let key = findKey(String(character)) else {
                XCTFail("The keyboard has no key \(character)", file: file, line: line)
                throw LayoutError()
            }
            let result = String(expected.prefix(index + 1))
            if try press(key, in: field, until: { $0 == result }, file: file, line: line) {
                continue
            }
            guard countsInput, try requireCount(of: "Keys", file: file, line: line) - keysBefore == index + 1 else {
                return false
            }
            XCTFail("The field has \(content(of: field) ?? "nothing") after the key \(character) of \(text)", file: file, line: line)
            throw LayoutError()
        }
        return true
    }

    /// Taps a key, again when the simulator lost it. Returns whether the field then has the right content.
    private func press(_ key: CGRect, in field: XCUIElement, until isRight: (String) -> Bool, file: StaticString, line: UInt) throws -> Bool {
        let isDone = { self.content(of: field).map(isRight) ?? false }
        for _ in 1...5 {
            let keys = countsInput ? try requireCount(of: "Keys", file: file, line: line) : nil
            let before = try requireContent(of: field, file: file, line: line)
            touch(CGPoint(x: key.midX, y: key.midY))
            if waitUntil(isDone) {
                return true
            }
            let isLost = countsInput
                ? try requireCount(of: "Keys", file: file, line: line) == keys
                : try requireContent(of: field, file: file, line: line) == before
            if !isLost {
                // The app can still be busy
                return waitUntil(seconds: 15, isDone)
            }
            reportLost("key")
        }
        return false
    }

    /// Removes everything from the field that has the focus.
    func erase(_ field: XCUIElement, file: StaticString = #filePath, line: UInt = #line) throws {
        guard let key = (try? app.keyboards.firstMatch.snapshot())?.find(.key, where: { $0.identifier == "delete" }) else {
            XCTFail("The keyboard has no key to remove a character", file: file, line: line)
            throw LayoutError()
        }
        // Every key removes a character
        for _ in 0..<(try requireContent(of: field, file: file, line: line).count + 5) {
            let before = try requireContent(of: field, file: file, line: line)
            if before.isEmpty {
                return
            }
            guard try press(key.frame, in: field, until: { $0.count < before.count }, file: file, line: line) else {
                break
            }
        }
        XCTFail("The field still has \(content(of: field) ?? "something")", file: file, line: line)
        throw LayoutError()
    }

    private func requireContent(of field: XCUIElement, file: StaticString, line: UInt) throws -> String {
        var result: String?
        guard waitUntil(seconds: 30, { result = self.content(of: field); return result != nil }), let result else {
            XCTFail("\(field) is not on the page", file: file, line: line)
            throw LayoutError()
        }
        return result
    }

    /// Nil when iOS could not read the field.
    private func content(of field: XCUIElement) -> String? {
        guard let snapshot = try? field.snapshot() else {
            return nil
        }
        // An empty field has its placeholder as value
        let value = snapshot.value as? String ?? ""
        return value == snapshot.placeholderValue ? "" : value
    }

    /// The place of a key. Uses shift when the keyboard has the letter in the other case.
    private func findKey(_ label: String) -> CGRect? {
        for attempt in 1...12 {
            let keyboard = try? app.keyboards.firstMatch.snapshot()
            if let key = keyboard?.find(.key, where: { $0.label == label }) {
                return key.frame
            }
            // Shift ends by itself after a capital, but not always immediately
            if attempt % 4 == 0, let shift = keyboard?.find(.button, where: { $0.identifier == "shift" }) {
                touch(CGPoint(x: shift.frame.midX, y: shift.frame.midY))
            }
            RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.3))
        }
        return nil
    }

    /// Closes the keyboard with the last button of the bar above it.
    func closeKeyboard() {
        for _ in 1...4 where area().isKeyboardOpen {
            guard let last = app.toolbars.buttons.allElementsBoundByIndex.compactMap(frame).max(by: { $0.maxX < $1.maxX }) else {
                return
            }
            touch(CGPoint(x: last.midX, y: last.midY))
            if waitUntil({ !self.area().isKeyboardOpen }) {
                return
            }
            reportLost("tap on the button that closes the keyboard")
        }
    }

    // MARK: - Failures

    /// Saves what was on the screen and where everything was, as `PhoneFailure` in the Playwright tests.
    func saveFailure(_ message: String) {
        guard let folder = ProcessInfo.processInfo.environment["OUTPUT_FOLDER"].map(URL.init(fileURLWithPath:)) else {
            return
        }
        let screenshot = XCUIScreen.main.screenshot()
        var failure: [String: Any] = ["message": message, "pixelRatio": screenshot.image.scale, "keyboardTop": NSNull(), "elements": []]
        if let (area, elements, frames) = lastLayout {
            if area.isKeyboardOpen {
                failure["keyboardTop"] = area.bottom
            }
            if frames.count == elements.count {
                failure["elements"] = zip(elements, frames).map { element, frame -> [String: Any] in
                    let isField = [.textField, .secureTextField, .searchField].contains((try? element.snapshot())?.elementType)
                    return ["name": isField ? "field" : "button", "left": frame.minX, "right": frame.maxX, "top": frame.minY, "bottom": frame.maxY]
                }
            }
        }
        try? screenshot.pngRepresentation.write(to: folder.appendingPathComponent("failure.png"))
        try? JSONSerialization.data(withJSONObject: failure).write(to: folder.appendingPathComponent("failure.json"))
    }
}

private extension XCUIElementSnapshot {
    func find(_ type: XCUIElement.ElementType, where matches: (XCUIElementSnapshot) -> Bool) -> XCUIElementSnapshot? {
        if elementType == type, matches(self) {
            return self
        }
        for child in children {
            if let found = child.find(type, where: matches) {
                return found
            }
        }
        return nil
    }
}
