import XCTest

/// Safari with a page of `createPhoneWebshop`, which gives every button and field a label.
///
/// Positions are in points of the screen, and come from iOS: they do not depend on what Safari tells the page. All taps are
/// real taps on a place of the screen. `XCUIElement.tap()` would first scroll to the element, and hide what we test.
final class Safari {
    let app = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")

    /// The part of the screen where the bars of Safari and the keyboard do not cover the page.
    struct Area {
        var top: CGFloat
        var bottom: CGFloat
        var isKeyboardOpen: Bool
    }

    var page: XCUIElement { app.webViews.firstMatch }

    /// Opens a page, and waits until it has this button. Tries again when Safari did not get all files: that happens on the
    /// slow runners in CI, and the page then stays empty or has no styles.
    func open(_ url: URL, until button: String) {
        // A new iPhone explains Safari with balloons over the page. A tap would close the balloon and not reach the page.
        app.launchArguments = ["-com.apple.TipKit.HideAllTips", "1"]
        for _ in 0..<3 {
            app.launch()
            app.open(url)
            if self.button(button).waitForExistence(timeout: 90) {
                // Without these bars, a field behind them would count as visible
                let hasBars = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in self.addressBar() != nil && self.statusBarBottom > 0 }, object: nil)
                XCTAssertEqual(XCTWaiter().wait(for: [hasBars], timeout: 60), .completed, "The address or status bar has another name in this version of iOS, see addressBar() and statusBarBottom")
                limitWaitForAnimations(to: 2)
                return
            }
        }
        XCTFail("\(url) did not open")
    }

    /// Xcode waits before and after every tap until Safari has no animations. On iOS 26, Safari sometimes never tells that the
    /// ones of its own bars ended, and every tap then takes a minute. `waitForLayout` already waits until nothing moves.
    /// This function of Xcode is not documented. Without it, the test only takes longer.
    private func limitWaitForAnimations(to seconds: Double) {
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

    private lazy var screen = CGRect(origin: .zero, size: XCUIScreen.main.screenshot().image.size)

    func area() -> Area {
        var bars = [addressBar()].compactMap { $0 }
        var isKeyboardOpen = false
        if let keyboard = frame(app.keyboards.firstMatch), keyboard.minY < screen.maxY - 50 {
            isKeyboardOpen = true
            // The bar with the arrows. Not the bar of Safari at the bottom of the screen, that is behind the keyboard.
            bars += [keyboard] + app.toolbars.allElementsBoundByIndex.compactMap(frame).filter { $0.height > 0 && $0.minY < keyboard.minY }
        }
        return Area(top: statusBarBottom, bottom: bars.map(\.minY).min() ?? screen.maxY, isKeyboardOpen: isKeyboardOpen)
    }

    /// At the bottom of the screen, or small and above the keyboard.
    private func addressBar() -> CGRect? {
        frame(app.otherElements.matching(NSPredicate(format: "identifier BEGINSWITH 'CapsuleNavigationBar'")).firstMatch)
    }

    /// Does not change during the test. The status bar is part of the home screen, not of Safari.
    private var statusBarBottom: CGFloat {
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
        point(CGPoint(x: frames[0].midX, y: frames[0].midY)).tap()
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

    /// Our own scrolling does not always stop at the same pixel, the end of the page does. For a screenshot.
    func scrollToEnd(with element: XCUIElement) throws {
        try scroll(element, to: -10_000)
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
        // A tap on every key, as a person does. `typeText` acts as a separate keyboard: on a slow runner, iOS then sometimes
        // closes the one on the screen, and types nothing.
        for character in text {
            guard let key = findKey(String(character)) else {
                XCTFail("The keyboard has no key \(character)", file: file, line: line)
                throw LayoutError()
            }
            point(CGPoint(x: key.midX, y: key.midY)).tap()
        }
        let value = NSPredicate(format: "value == %@", text)
        let result = XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: value, object: field)], timeout: 30)
        if result != .completed {
            XCTFail("Typed \(text), but the field has \(field.value ?? "nothing")", file: file, line: line)
            throw LayoutError()
        }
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
                point(CGPoint(x: shift.frame.midX, y: shift.frame.midY)).tap()
            }
            RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.3))
        }
        return nil
    }

    /// Closes the keyboard with the last button of the bar above it.
    func closeKeyboard() {
        let last = app.toolbars.buttons.allElementsBoundByIndex.compactMap(frame).max { $0.maxX < $1.maxX }
        if let last {
            point(CGPoint(x: last.midX, y: last.midY)).tap()
        }
    }

    // MARK: - Screenshots

    /// Saves the part of the screen from the top of the page to the end of the element, for `toMatchSnapshot` in the
    /// Playwright test. Without the bars of Safari and the keyboard: we do not control those.
    func saveScreenshot(_ name: String, to element: XCUIElement) throws {
        guard let folder = ProcessInfo.processInfo.environment["OUTPUT_FOLDER"] else {
            return
        }
        let (area, frames) = try waitForLayout([element])
        let part = CGRect(x: 0, y: area.top, width: screen.width, height: frames[0].maxY - area.top)

        // A color can still be changing when nothing moves anymore
        var screenshot = try takeScreenshot(of: part)
        for _ in 0..<20 {
            RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.4))
            let next = try takeScreenshot(of: part)
            if next == screenshot {
                try screenshot.write(to: URL(fileURLWithPath: folder).appendingPathComponent("\(name).png"))
                return
            }
            screenshot = next
        }
        XCTFail("The page keeps changing: no two screenshots of \(name) are the same")
    }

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
                    let isField = (try? element.snapshot())?.elementType == .textField
                    return ["name": isField ? "field" : "button", "left": frame.minX, "right": frame.maxX, "top": frame.minY, "bottom": frame.maxY]
                }
            }
        }
        try? screenshot.pngRepresentation.write(to: folder.appendingPathComponent("failure.png"))
        try? JSONSerialization.data(withJSONObject: failure).write(to: folder.appendingPathComponent("failure.json"))
    }

    private func takeScreenshot(of part: CGRect) throws -> Data {
        let image = XCUIScreen.main.screenshot().image
        let pixels = part.applying(CGAffineTransform(scaleX: image.scale, y: image.scale)).integral
        let cropped = try XCTUnwrap(image.cgImage?.cropping(to: pixels))
        return try XCTUnwrap(UIImage(cgImage: cropped).pngData())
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
