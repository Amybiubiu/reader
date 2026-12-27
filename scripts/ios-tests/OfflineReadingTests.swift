import XCTest

final class OfflineReadingTests: XCTestCase {
    private let reed = XCUIApplication(bundleIdentifier: ProcessInfo.processInfo.environment["REED_APP_ID"] ?? "com.reeddaily.reednative")
    private var usesFixture: Bool { ProcessInfo.processInfo.environment["REED_OFFLINE_TRANSPORT"] == "fixture" }

    @discardableResult private func control(_ query: String = "") throws -> [String: Any] {
        guard let url = URL(string: "http://127.0.0.1:42027/control?" + query) else { throw URLError(.badURL) }
        return try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
    }

    private func element(_ identifier: String) -> XCUIElement {
        reed.descendants(matching: .any).matching(identifier: identifier).firstMatch
    }
    private let settings = XCUIApplication(bundleIdentifier: "com.apple.Preferences")

    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    private func airplaneSwitch() throws -> XCUIElement {
        settings.launch()
        let airplane = settings.switches.matching(NSPredicate(format: "label CONTAINS[c] %@ OR label CONTAINS %@", "Airplane", "飞行")).firstMatch
        let rootBack = settings.navigationBars.buttons.matching(NSPredicate(format: "label == %@ OR label == %@", "Settings", "设置")).firstMatch
        if !airplane.exists && rootBack.exists { rootBack.tap() }
        guard airplane.waitForExistence(timeout: 6) else {
            throw XCTSkip("This device does not expose the Airplane Mode switch to XCTest")
        }
        return airplane
    }

    private func withWiFiSwitch(_ action: (XCUIElement) throws -> Void) throws {
        let entry = settings.cells.matching(NSPredicate(format: "label BEGINSWITH[c] %@ OR label CONTAINS %@", "Wi-Fi", "无线局域网")).firstMatch
        guard entry.exists else { throw XCTSkip("This device does not expose Wi-Fi settings to XCTest") }
        entry.tap()
        let toggle = settings.switches.firstMatch
        defer {
            let back = settings.navigationBars.buttons.firstMatch
            if back.exists { back.tap() }
        }
        guard toggle.waitForExistence(timeout: 5) else { throw XCTSkip("This device does not expose the Wi-Fi switch to XCTest") }
        try action(toggle)
    }

    private func read(_ article: XCUIElement) {
        XCTAssertTrue(article.waitForExistence(timeout: 8))
        article.tap()
        let reading = element("article-reading-scroll")
        XCTAssertTrue(reading.waitForExistence(timeout: 8))
        XCTAssertTrue(element("article-author").waitForExistence(timeout: 8))
        XCTAssertTrue(element("article-body-content").waitForExistence(timeout: 8))
        reading.swipeUp()
        XCTAssertTrue(reading.exists)
    }

    private func firstArticle() -> XCUIElement {
        reed.descendants(matching: .any).matching(NSPredicate(format: "identifier BEGINSWITH %@", "article-open-")).firstMatch
    }

    private func archiveArticles(_ id: Int) -> [XCUIElement] {
        reed.descendants(matching: .any).matching(identifier: "article-open-\(id)").allElementsBoundByIndex
    }

    private func visibleArticle(_ id: Int) -> XCUIElement? {
        archiveArticles(id).first { $0.isHittable }
    }

    private func revealArchiveArticle(_ id: Int, aheadOfTargetId: Int, pastTargetId: Int?) -> XCUIElement? {
        var nearTarget = false
        var passedTarget = false
        let screen = reed.frame
        for _ in 0..<160 {
            let candidates = archiveArticles(id)
            if let article = candidates.first(where: { $0.isHittable }) { return article }
            if let article = candidates.first(where: { screen.minX < $0.frame.midX && $0.frame.midX < screen.maxX }) {
                nearTarget = true
                passedTarget = article.frame.maxY < screen.minY + 128
            } else if !nearTarget, visibleArticle(aheadOfTargetId) != nil {
                nearTarget = true
            } else if let pastTargetId, visibleArticle(pastTargetId) != nil {
                nearTarget = true
                passedTarget = true
            }
            if passedTarget { reed.swipeDown(velocity: .slow) }
            else { reed.swipeUp(velocity: nearTarget ? .slow : .fast) }
        }
        XCTFail("Offline scrolling should reveal the requested deep-archive article")
        return nil
    }

    private func closeArticle() {
        let back = reed.buttons.matching(NSPredicate(format: "label ==[c] %@ OR label == %@", "Back", "返回")).firstMatch
        if back.waitForExistence(timeout: 3) { back.tap() }
        else { reed.swipeRight(velocity: .fast) }
    }

    private func revealSecondPageArticle() throws -> XCUIElement? {
        let pageTwoID = usesFixture ? try XCTUnwrap(control()["pageTwoArticleId"] as? Int) : nil
        let rows = reed.descendants(matching: .any).matching(NSPredicate(format: "identifier BEGINSWITH %@", "article-open-"))
        var visibleIDs = Set<String>()
        for _ in 0..<45 {
            if let pageTwoID {
                if let visible = visibleArticle(pageTwoID) { return visible }
            } else {
                for row in rows.allElementsBoundByIndex where row.isHittable { visibleIDs.insert(row.identifier) }
                if visibleIDs.count > 20 { return nil }
            }
            reed.swipeUp(velocity: .slow)
        }
        XCTFail("Swiping offline should reveal an article from the second For You page")
        return nil
    }

    func testColdLaunchPagesAndOpensOfflineRSS() throws {
        if usesFixture {
            try control("online=0&reset=1")
            addTeardownBlock { try self.control("online=1") }
        } else {
            let airplane = try airplaneSwitch()
            let originalAirplane = airplane.value as? String
            var originalWiFi: String?
            try withWiFiSwitch { originalWiFi = $0.value as? String }
            addTeardownBlock {
                let airplane = try self.airplaneSwitch()
                if airplane.value as? String != originalAirplane { airplane.tap() }
                try self.withWiFiSwitch { wifi in
                    if wifi.value as? String != originalWiFi { wifi.tap() }
                }
            }
            if originalAirplane != "1" { airplane.tap() }
            XCTAssertEqual(airplane.value as? String, "1")
            try withWiFiSwitch { wifi in
                if wifi.value as? String == "1" { wifi.tap() }
                XCTAssertEqual(wifi.value as? String, "0")
            }
        }
        reed.launch()
        let today = element("home-channel-today")
        XCTAssertTrue(today.waitForExistence(timeout: 15))
        XCTAssertTrue(firstArticle().waitForExistence(timeout: 12))
        element("home-channel-discover").tap()
        let first = firstArticle()
        XCTAssertTrue(first.waitForExistence(timeout: 10))
        read(first)
        let pinned = element("article-pinned-author")
        if pinned.isHittable { pinned.tap() }
        else { element("article-author").tap() }
        let rss = element("profile-rss-link")
        XCTAssertTrue(rss.waitForExistence(timeout: 10))
        rss.tap()

        let sourcePosts = reed.descendants(matching: .any).matching(NSPredicate(format: "identifier BEGINSWITH %@", "article-open-"))
        var ids: [String] = []
        for _ in 0..<8 {
            for element in sourcePosts.allElementsBoundByIndex where !ids.contains(element.identifier) {
                ids.append(element.identifier)
            }
            if ids.count >= 3 { break }
            reed.swipeUp(velocity: .slow)
        }
        XCTAssertGreaterThanOrEqual(ids.count, 3)
        for id in ids.prefix(3).reversed() {
            let row = element(id)
            for _ in 0..<5 {
                if row.isHittable { break }
                reed.swipeDown(velocity: .slow)
            }
            read(row)
            closeArticle()
            XCTAssertTrue(rss.waitForExistence(timeout: 8))
        }
        closeArticle()

        let home = element("home-channel-discover")
        if !home.exists { closeArticle() }
        XCTAssertTrue(home.waitForExistence(timeout: 10))
        if let row = try revealSecondPageArticle() {
            read(row)
            closeArticle()
        }
        reed.terminate()
        reed.launch()
        XCTAssertTrue(today.waitForExistence(timeout: 10))
        XCTAssertTrue(firstArticle().waitForExistence(timeout: 10))
    }
    func testEmptyResponseInvalidatesCachedArticle() throws {
        guard usesFixture else { throw XCTSkip("Run with the local offline API fixture") }
        try control("online=1&reset=1")
        addTeardownBlock { try self.control("online=1&reset=1") }
        reed.launch()
        XCTAssertTrue(element("home-channel-today").waitForExistence(timeout: 15))
        let first = firstArticle()
        XCTAssertTrue(first.waitForExistence(timeout: 10))
        let id = try XCTUnwrap(Int(first.identifier.replacingOccurrences(of: "article-open-", with: "")))
        let url = try XCTUnwrap(URL(string: "com.reeddaily.reednative:///post/\(id)"))
        read(first)
        closeArticle()
        try control("deletedArticleId=\(id)")
        reed.open(url)
        let missing = reed.staticTexts.matching(NSPredicate(format: "label IN %@",
            ["内容已删除或不存在", "This article was deleted or does not exist"])).firstMatch
        XCTAssertTrue(missing.waitForExistence(timeout: 8))
        XCTAssertFalse(element("article-body-content").exists)
        XCTAssertFalse(element("article-reaction-actions").exists)
        closeArticle()
        try control("online=0")
        reed.open(url)
        let retry = reed.buttons.matching(NSPredicate(format: "label IN %@", ["重新加载", "Try again"])).firstMatch
        XCTAssertTrue(retry.waitForExistence(timeout: 10))
        XCTAssertFalse(element("article-body-content").exists)
    }

    func testNetworkLossKeepsPagingAndUploadsActionsAfterRelaunch() throws {
        guard usesFixture else { throw XCTSkip("Run with the local offline API fixture") }
        try control("online=1&reset=1")
        addTeardownBlock { try self.control("online=1") }
        reed.launch()
        XCTAssertTrue(element("home-channel-discover").waitForExistence(timeout: 12))
        element("home-channel-discover").tap()
        let first = firstArticle()
        XCTAssertTrue(first.waitForExistence(timeout: 8))
        let articleID = try XCTUnwrap(Int(first.identifier.replacingOccurrences(of: "article-open-", with: "")))
        read(first)
        let like = element("article-like")
        let bookmark = element("article-bookmark")
        XCTAssertTrue(like.waitForExistence(timeout: 8))
        if !like.isSelected && ["Like", "赞"].contains(like.label) {
            like.tap()
            let phone = reed.textFields.matching(NSPredicate(format: "label == %@ OR label == %@", "Phone Number", "手机号")).firstMatch
            if phone.waitForExistence(timeout: 5) {
                phone.tap()
                phone.typeText("13000000000")
                let code = reed.textFields.matching(NSPredicate(format: "label == %@ OR label == %@", "Verification Code", "验证码")).firstMatch
                code.tap()
                code.typeText("000000")
                reed.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@ OR label BEGINSWITH %@", "Agree to the Terms", "同意用户协议")).firstMatch.tap()
                reed.buttons.matching(NSPredicate(format: "label == %@ OR label == %@", "Sign In", "登录")).firstMatch.tap()
            }
        }
        XCTAssertTrue(bookmark.waitForExistence(timeout: 8))
        try control("online=0&reset=1")
        let didLike = ["Unlike", "取消赞"].contains(like.label)
        if didLike { like.tap() }
        like.tap()
        if bookmark.isSelected { bookmark.tap() }
        bookmark.tap()
        XCTAssertTrue(["Unlike", "取消赞"].contains(like.label))
        XCTAssertTrue(bookmark.isSelected)
        XCTAssertEqual((try control()["writes"] as? [[String: Any]])?.count, 0)
        closeArticle()
        let home = element("home-channel-discover")
        XCTAssertTrue(home.waitForExistence(timeout: 10))
        let secondPageArticle = try XCTUnwrap(revealSecondPageArticle())
        read(secondPageArticle)
        closeArticle()
        reed.terminate()
        reed.launch()
        XCTAssertTrue(home.waitForExistence(timeout: 10))
        home.tap()
        read(element("article-open-\(articleID)"))
        XCTAssertTrue(["Unlike", "取消赞"].contains(like.label))
        XCTAssertTrue(bookmark.isSelected)
        reed.terminate()
        try control("online=1")
        reed.launch()
        let deadline = Date().addingTimeInterval(25)
        var server: [String: Any] = [:]
        repeat {
            server = try control()
            if (server["writes"] as? [[String: Any]])?.count == 2 { break }
            Thread.sleep(forTimeInterval: 0.5)
        } while Date() < deadline
        let writes = try XCTUnwrap(server["writes"] as? [[String: Any]])
        XCTAssertEqual(writes.count, 2)
        XCTAssertEqual(Set(writes.compactMap { $0["path"] as? String }), ["/like", "/bookmarks/\(articleID)"])
        XCTAssertTrue(writes.allSatisfy { $0["id"] as? Int == articleID })
        XCTAssertEqual(server["liked"] as? [Int], [articleID])
        XCTAssertEqual(server["bookmarked"] as? [Int], [articleID])
    }

    func testExpandedArchiveReadsBeyond140AndOpensFiveRSSArticlesOffline() throws {
        guard usesFixture else { throw XCTSkip("Run with the local offline API fixture") }
        let offline = try control("online=0&reset=1")
        addTeardownBlock { try self.control("online=1") }
        let archive = try XCTUnwrap(offline["archive"] as? [String: Any])
        XCTAssertGreaterThanOrEqual(try XCTUnwrap(archive["articleCount"] as? Int), 400)
        let profileCount = try XCTUnwrap(archive["profileCount"] as? Int)
        XCTAssertGreaterThanOrEqual(try XCTUnwrap(archive["profilesWithFiveArticles"] as? Int), 90)
        XCTAssertEqual(archive["profilesWithThreeArticles"] as? Int, profileCount)
        let deepArticle = try XCTUnwrap(archive["deepArticle"] as? [String: Any])
        let position = try XCTUnwrap(deepArticle["position"] as? Int)
        XCTAssertGreaterThan(position, 140)
        let articleID = try XCTUnwrap(deepArticle["id"] as? Int)
        let aheadOfTargetId = try XCTUnwrap(deepArticle["aheadOfTargetId"] as? Int)
        let sourceArticleIds = try XCTUnwrap(deepArticle["sourceArticleIds"] as? [Int])
        XCTAssertEqual(Set(sourceArticleIds).count, 5)

        reed.launch()
        let discover = element("home-channel-discover")
        XCTAssertTrue(discover.waitForExistence(timeout: 15))
        discover.tap()
        XCTAssertTrue(firstArticle().waitForExistence(timeout: 12))
        let fixtureDeadline = Date().addingTimeInterval(5)
        var discoveryRequestObserved = false
        repeat {
            let requests = try XCTUnwrap(control()["requests"] as? [String])
            discoveryRequestObserved = requests.contains("/rec/feed")
            if discoveryRequestObserved { break }
            Thread.sleep(forTimeInterval: 0.25)
        } while Date() < fixtureDeadline
        XCTAssertTrue(discoveryRequestObserved, "For You should target the disconnected local fixture during this test")
        XCTAssertNil(visibleArticle(articleID))
        let row = try XCTUnwrap(revealArchiveArticle(articleID, aheadOfTargetId: aheadOfTargetId,
                                                    pastTargetId: deepArticle["pastTargetId"] as? Int))
        read(row)
        let pinned = element("article-pinned-author")
        if pinned.isHittable { pinned.tap() }
        else { element("article-author").tap() }
        let rss = element("profile-rss-link")
        XCTAssertTrue(rss.waitForExistence(timeout: 10))
        rss.tap()
        for postID in sourceArticleIds {
            for _ in 0..<8 {
                if visibleArticle(postID) != nil { break }
                reed.swipeUp(velocity: .slow)
            }
            read(try XCTUnwrap(visibleArticle(postID), "RSS article \(postID) should be available offline"))
            closeArticle()
            XCTAssertTrue(rss.waitForExistence(timeout: 8))
        }
        XCTAssertEqual(try control()["online"] as? Bool, false)
    }

}
