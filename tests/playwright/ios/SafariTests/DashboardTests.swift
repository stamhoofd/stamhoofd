import XCTest

/// Uses our own app with the real keyboard. Started by `dashboard.ios-app.spec.ts`, which creates the organization.
final class DashboardTests: XCTestCase {
    private let phone = Phone(bundleIdentifier: "com.stamhoofd.stamhoofd")

    override func setUp() {
        continueAfterFailure = false
    }

    override func record(_ issue: XCTIssue) {
        phone.saveFailure(issue.compactDescription)
        super.record(issue)
    }

    func testKeepsTheFieldAndTheButtonAboveTheKeyboard() throws {
        let environment = ProcessInfo.processInfo.environment
        let organization = try XCTUnwrap(environment["ORGANIZATION"])
        let email = try XCTUnwrap(environment["EMAIL"])
        let password = try XCTUnwrap(environment["PASSWORD"])

        // The test searches texts of the app
        phone.app.launchArguments = ["-AppleLanguages", "(nl-BE)", "-AppleLocale", "nl_BE"]
        // The simulators of iOS 18.4 and 18.5 have a library of WebKit in the wrong place, so the app would crash:
        // https://developer.apple.com/forums/thread/780073
        if let root = environment["SIMULATOR_ROOT"] {
            phone.app.launchEnvironment["DYLD_FALLBACK_LIBRARY_PATH"] = root + "/System/Cryptexes/OS/usr/lib/swift"
        }

        try XCTContext.runActivity(named: "Search the organization") { _ in
            let field = phone.page.searchFields.firstMatch
            // Right after the start of a simulator, iOS sometimes does not answer whether it trusts the certificate of the
            // backend. The app then waits for its first request.
            let didOpen = (1...3).contains { _ in
                phone.app.launch()
                return field.waitForExistence(timeout: 90)
            }
            XCTAssertTrue(didOpen, "The app did not open")
            XCTAssertGreaterThan(phone.statusBarBottom, 0, "The status bar has another name in this version of iOS")
            phone.limitWaitForAnimations(to: 2)
            try phone.tap(field)
            try phone.type(organization, in: field)
            let result = button("label BEGINSWITH %@", organization)
            try checkVisible(field: field, other: result)
            try phone.tap(result)
        }

        var keyboardHeight: CGFloat = 0

        try XCTContext.runActivity(named: "Log in while the keyboard is open") { _ in
            let emailField = phone.page.textFields.firstMatch
            try phone.tap(emailField)
            try phone.type(email, in: emailField)
            let logIn = button("label ENDSWITH %@", "Inloggen")
            try checkVisible(field: emailField, other: logIn)
            let field = phone.page.secureTextFields.firstMatch
            try phone.tap(field)
            try phone.type(password, in: field)
            let area = try checkVisible(field: field, other: logIn)
            keyboardHeight = phone.screen.maxY - area.bottom
            try phone.tap(logIn)
            XCTAssertTrue(field.waitForNonExistence(timeout: 60), "The login did not close")
        }

        try XCTContext.runActivity(named: "Open a short sheet without a field") { _ in
            try openTab("Meer")
            let lastItem = button("label ENDSWITH %@", "Logboek")
            try phone.waitForLayout([lastItem], uncovered: [lastItem]) { area, frames in
                if area.isKeyboardOpen {
                    return "The keyboard is still open"
                }
                return phone.screen.maxY - frames[0].maxY < keyboardHeight / 2 ? nil : "The sheet still has room for the keyboard"
            }
            try phone.tap(lastItem)
        }

        try XCTContext.runActivity(named: "Search in a sheet") { _ in
            try phone.tap(button("label == %@", "Filter"))
            let field = phone.page.textFields["Filter op…"].firstMatch
            let title = phone.text("Filters")
            let before = try phone.waitForLayout([field, title]) { area, _ in area.isKeyboardOpen ? "The keyboard is still open" : nil }

            try phone.tap(field)
            // With one result, the sheet is so short that it is completely behind the keyboard without room for it
            try phone.type("filtergroep", in: field)
            let result = phone.page.otherElements["Filtergroep (en/of)"].firstMatch
            XCTAssertTrue(phone.page.otherElements["Categorie"].firstMatch.waitForNonExistence(timeout: 30), "The sheet still has other results")
            try checkVisible(field: field, other: result)

            try phone.erase(field)
            try phone.tap(title)
            try phone.waitForLayout([field, title]) { area, frames in
                if area.isKeyboardOpen {
                    return "The keyboard is still open"
                }
                return abs(frames[0].minY - before.frames[0].minY) <= 1 && abs(frames[1].minY - before.frames[1].minY) <= 1 ? nil : "The sheet did not go back to \(before.frames)"
            }
            // On the page behind the sheet
            try phone.tap(at: CGPoint(x: phone.screen.midX, y: (phone.statusBarBottom + before.frames[1].minY) / 2))
            XCTAssertTrue(field.waitForNonExistence(timeout: 60), "The sheet did not close")
        }

        try XCTContext.runActivity(named: "Fill in the last field of a form") { _ in
            try openTab("Instellingen")
            try phone.tap(button("label BEGINSWITH %@", "Algemeen"))
            try phone.tap(button("label CONTAINS %@", "Demostraat 12"))
            let field = phone.page.textFields.matching(NSPredicate(format: "placeholderValue == 'Optioneel'")).firstMatch
            let save = button("label == %@", "Opslaan")
            let before = try phone.waitForLayout([field, save])
            try phone.tap(field)
            let area = try checkVisible(field: field, other: save)
            XCTAssertGreaterThan(before.frames[0].maxY, area.bottom, "The keyboard opens over the place where the field was, otherwise this tests nothing")
            try phone.type("facturen@example.com", in: field)
            try checkVisible(field: field, other: save)

            // A tap next to the fields closes the keyboard
            try phone.tap(phone.text("Maatschappelijke zetel"))
            try phone.waitForLayout([field, save], uncovered: [field, save]) { area, _ in area.isKeyboardOpen ? "The keyboard is still open" : nil }
            try phone.tap(save)
            XCTAssertTrue(field.waitForNonExistence(timeout: 60), "The form did not close")
            try phone.tap(save)
            XCTAssertTrue(save.waitForNonExistence(timeout: 60), "The app did not save the settings")
        }
    }

    /// The field and a button or result are between the top of the page and the keyboard, and not on top of each other.
    @discardableResult
    private func checkVisible(field: XCUIElement, other: XCUIElement) throws -> Phone.Area {
        try phone.waitForLayout([field, other], uncovered: [field, other]) { area, frames in
            if !area.isKeyboardOpen {
                return "The keyboard did not open"
            }
            if frames.contains(where: { $0.minY < area.top || $0.maxY > area.bottom }) {
                return "Not everything is above the keyboard"
            }
            return frames[0].intersects(frames[1]) ? "The field and the other element lie over each other" : nil
        }.area
    }

    private func button(_ predicate: String, _ text: String) -> XCUIElement {
        // Icons are characters in the text
        phone.page.buttons.matching(NSPredicate(format: predicate, text)).firstMatch
    }

    /// The bubble behind the selected tab makes the frame of a tab too wide, but only on the left.
    private func openTab(_ name: String) throws {
        let (_, frames) = try phone.waitForLayout([button("label == %@", name)])
        try phone.tap(at: CGPoint(x: frames[0].maxX - 40, y: frames[0].midY))
    }
}
