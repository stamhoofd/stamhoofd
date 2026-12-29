import XCTest

/// Safari with a page of `createPhoneWebshop`.
final class Safari: Phone {
    init() {
        super.init(bundleIdentifier: "com.apple.mobilesafari")
    }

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
                let hasBars = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in self.bar != nil && self.statusBarBottom > 0 }, object: nil)
                XCTAssertEqual(XCTWaiter().wait(for: [hasBars], timeout: 60), .completed, "The address or status bar has another name in this version of iOS, see bar and statusBarBottom")
                limitWaitForAnimations(to: 2)
                return
            }
        }
        XCTFail("\(url) did not open")
    }

    /// The webshop runs as our users get it. Safari did not lose taps in CI so far.
    override var countsInput: Bool { false }

    /// At the bottom of the screen, or small and above the keyboard.
    override var bar: CGRect? {
        frame(app.otherElements.matching(NSPredicate(format: "identifier BEGINSWITH 'CapsuleNavigationBar'")).firstMatch)
    }
}
