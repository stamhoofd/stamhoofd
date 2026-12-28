import XCTest

/// Places one order in Safari with the real keyboard. Started by `webshop-order.ios.spec.ts`, which creates the webshop.
final class WebshopOrderTests: XCTestCase {
    private let safari = Safari()

    override func setUp() {
        continueAfterFailure = false
    }

    override func record(_ issue: XCTIssue) {
        safari.saveFailure(issue.compactDescription)
        super.record(issue)
    }

    func testKeepsTheFieldAndTheButtonAboveTheKeyboard() throws {
        let url = try XCTUnwrap(ProcessInfo.processInfo.environment["WEBSHOP_URL"].flatMap(URL.init(string:)), "WEBSHOP_URL is missing")
        safari.open(url, until: "cart-button")

        try XCTContext.runActivity(named: "Fill in the last question of a product") { _ in
            try safari.tap(safari.text("Teamshirt"))
            let field = safari.field("cart-item-view-5")
            let button = safari.button("save-button")
            let before = try openKeyboard(field: field, button: button)
            // The button of a product stays above the keyboard
            try checkVisible(field: field, button: button)
            try safari.type("Emma", in: field)
            try safari.scrollToEnd(with: field)
            try safari.saveScreenshot("product", to: button)

            safari.closeKeyboard()
            try safari.waitForLayout([button]) { area, frames in
                if area.isKeyboardOpen {
                    return "The keyboard is still open"
                }
                return abs(frames[0].minY - before.minY) <= 1 ? nil : "The button did not go back to \(before)"
            }
            try safari.tap(button)
            XCTAssertTrue(field.waitForNonExistence(timeout: 60), "The product closed")
        }

        try XCTContext.runActivity(named: "Go to the checkout") { _ in
            try safari.tap(safari.button("cart-button"))
            try safari.tap(safari.button("cart-checkout-button"))
        }

        try XCTContext.runActivity(named: "Fill in the contact details") { _ in
            let button = safari.button("save-button")
            for (index, text) in ["Emma", "Peeters", "emma@example.com"].enumerated() {
                let field = safari.field("customer-step-\(index)")
                try safari.tap(field)
                try checkVisible(field: field)
                try safari.type(text, in: field)
            }
            safari.closeKeyboard()

            let field = safari.field("customer-step-6")
            try openKeyboard(field: field, button: button)
            try checkVisible(field: field)
            try safari.type("Paars", in: field)
            // On an iPhone, the button of a step is at the end of the page: it has to be reachable while the keyboard is open
            let (area, frames) = try safari.waitForLayout([button])
            if frames[0].maxY > area.bottom {
                try safari.scroll(button, to: area.bottom)
            }
            try safari.waitForLayout([button]) { area, frames in
                if !area.isKeyboardOpen {
                    return "Scrolling closed the keyboard"
                }
                return frames[0].minY >= area.top && frames[0].maxY <= area.bottom ? nil : "Scrolling to the end does not show the button above the keyboard"
            }
            try safari.scrollToEnd(with: field)
            try safari.saveScreenshot("customer", to: button)
            try safari.tap(button)
        }

        try XCTContext.runActivity(named: "Pay") { _ in
            let button = safari.button("pay-button")
            XCTAssertTrue(button.waitForExistence(timeout: 60), "The payment step opened")
            try safari.waitForLayout([button]) { area, frames in
                if area.isKeyboardOpen {
                    return "The keyboard is still open"
                }
                return frames[0].minY >= area.top && frames[0].maxY <= area.bottom ? nil : "The button is not visible"
            }
            try safari.saveScreenshot("payment", to: button)
            try safari.tap(button)
            XCTAssertTrue(button.waitForNonExistence(timeout: 60), "The order was placed")
        }
    }

    /// Opens the keyboard with a tap on a field that is so low on the screen that the keyboard would cover it. Returns where
    /// the button was before.
    @discardableResult
    private func openKeyboard(field: XCUIElement, button: XCUIElement) throws -> CGRect {
        let closed = try safari.waitForLayout([field, button]) { area, _ in area.isKeyboardOpen ? "The keyboard is still open" : nil }
        // The button can be at the end of the page, below the screen
        try safari.scroll(field, to: min(closed.frames[1].minY - 10, closed.area.bottom - 20))

        let before = try safari.waitForLayout([field, button])
        try safari.tap(field)
        let after = try safari.waitForLayout([field]) { area, _ in area.isKeyboardOpen ? nil : "The keyboard did not open" }
        XCTAssertGreaterThan(before.frames[0].maxY, after.area.bottom, "The keyboard opens over the place where the field was, otherwise this tests nothing")
        return before.frames[1]
    }

    private func checkVisible(field: XCUIElement, button: XCUIElement? = nil) throws {
        let elements = [field] + (button.map { [$0] } ?? [])
        try safari.waitForLayout(elements, uncovered: elements) { area, frames in
            if !area.isKeyboardOpen {
                return "The keyboard did not open"
            }
            let bottom = frames.count > 1 ? frames[1].minY : area.bottom
            if frames.count > 1, frames[1].maxY > area.bottom {
                return "The button is not above the keyboard"
            }
            if frames[0].maxY > bottom {
                return "The field is not above the \(frames.count > 1 ? "button" : "keyboard")"
            }
            return frames[0].minY >= area.top ? nil : "The field is above the top of the page"
        }
    }
}
