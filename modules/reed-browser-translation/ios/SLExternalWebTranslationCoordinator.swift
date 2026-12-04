//
//  SLExternalWebTranslationCoordinator.swift
//  Ported from Digg’s external web translation coordinator.
//

import Foundation
import WebKit

enum SLExternalWebTranslationStatus {
    case initiated
    case completed
    case failed(Error)
}

enum SLBrowserTranslationLanguage: String {
    case simplifiedChinese = "zh-CN"
    case traditionalChinese = "zh-TW"
    case english = "en"
    case japanese = "ja"
    case korean = "ko"
    case french = "fr"
    case german = "de"
    case spanish = "es"
    case portuguese = "pt"
    case italian = "it"
    case russian = "ru"
    case arabic = "ar"

    init?(documentTag: String) {
        let parts = documentTag.lowercased()
            .replacingOccurrences(of: "_", with: "-")
            .split(separator: "-")
        guard let language = parts.first else { return nil }
        if language == "zh" {
            let variants = parts.dropFirst()
            if variants.contains("hant") {
                self = .traditionalChinese
            } else if variants.contains("hans") {
                self = .simplifiedChinese
            } else if variants.contains("tw") || variants.contains("hk") || variants.contains("mo") {
                self = .traditionalChinese
            } else if variants.contains("cn") || variants.contains("sg") {
                self = .simplifiedChinese
            } else {
                return nil
            }
        } else {
            self.init(rawValue: String(language))
        }
    }
}

enum SLBrowserTranslationDisplay: String {
    case bilingual
    case translation

    var userscriptMode: String { self == .bilingual ? "dual" : "translation" }
    var fallbackMode: String { self == .bilingual ? "dual" : "replace" }
}

final class SLExternalWebTranslationCoordinator: NSObject {
    private enum Constants {
        static let messageHandlerName = "imtBridge"
        static let contentWorld = WKContentWorld.world(name: "ReedBrowserTranslation")
        static let completionPollInterval: TimeInterval = 0.5
        static let completionPollAttempts = 80
        static let originalStartupGracePeriod = DispatchTimeInterval.seconds(6)
        static let originalReadyPollAttempts = 30
        static let pageReadyPollInterval: TimeInterval = 0.25
        static let pageReadyPollAttempts = 40
    }

    private enum TranslationPipeline {
        case originalUserscript
        case wkWebViewFallback
    }

    private struct TranslationEdition: Equatable {
        let language: SLBrowserTranslationLanguage
        let display: SLBrowserTranslationDisplay
    }

    private struct OriginalTranslationStartup {
        let deadline: DispatchTime
        let canRetry: Bool
    }

    private enum OriginalBridgeSoftTimeoutBehavior {
        case completeAsPending
        case waitForCompletion
    }

    private static let configStore = SLImmersiveWebConfigStore()
    private static let originalUserscript = Result {
        try adaptOriginalUserscript(SLImmersiveTranslationAssets.string(.originalUserscriptJavaScript))
    }
    private static let startReadingAnchor = """
    (() => {
        window.__reedTranslationReadingAnchor?.stop();
        if (scrollY < 2 || typeof ResizeObserver !== 'function') return;

        const y = Math.min(innerHeight * 0.22, 160);
        const x = innerWidth / 2;
        const blocks = 'p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, figcaption, dt, dd, td';
        let anchor;
        for (const offset of [0, 24, 48, -24, -48, 72]) {
            const candidate = document.elementFromPoint(x, y + offset)?.closest(blocks);
            if (!candidate) continue;
            let overlaysPage = false;
            for (let node = candidate; node && node !== document.body; node = node.parentElement) {
                const position = getComputedStyle(node).position;
                if (position === 'fixed' || position === 'sticky') {
                    overlaysPage = true;
                    break;
                }
            }
            if (!overlaysPage) {
                anchor = candidate;
                break;
            }
        }
        if (!anchor) return;

        const originalTop = anchor.getBoundingClientRect().top;
        let adjustment = 0;
        let timeout = 0;
        const userScrollKeys = new Set([
            ' ', 'ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End'
        ]);
        const onKey = event => { if (userScrollKeys.has(event.key)) stop(); };
        const adjust = () => {
            adjustment = 0;
            if (!anchor.isConnected) return;
            const rect = anchor.getBoundingClientRect();
            if (!rect.height) return;
            const delta = rect.top - originalTop;
            if (Math.abs(delta) > 1) window.scrollBy({ top: delta, behavior: 'instant' });
        };
        const scheduleAdjustment = () => {
            if (!adjustment) adjustment = setTimeout(adjust, 32);
        };
        const observer = new ResizeObserver(scheduleAdjustment);
        const translatedText = new MutationObserver(scheduleAdjustment);
        function stop() {
            observer.disconnect();
            translatedText.disconnect();
            clearTimeout(adjustment);
            clearTimeout(timeout);
            removeEventListener('touchmove', stop, true);
            removeEventListener('wheel', stop, true);
            removeEventListener('keydown', onKey, true);
            delete window.__reedTranslationReadingAnchor;
        }
        window.__reedTranslationReadingAnchor = {
            stop,
            finish() {
                clearTimeout(adjustment);
                adjust();
                clearTimeout(timeout);
                // Keep the position while the remaining visible paragraphs settle.
                timeout = setTimeout(stop, 4000);
            },
        };
        observer.observe(document.body);
        observer.observe(anchor);
        translatedText.observe(anchor.closest('article, main, [role="main"]') || anchor.parentElement, {
            subtree: true, characterData: true, childList: true,
            attributes: true, attributeFilter: ['data-imt-translation-only'],
        });
        addEventListener('touchmove', stop, { capture: true, passive: true });
        addEventListener('wheel', stop, { capture: true, passive: true });
        addEventListener('keydown', onKey, true);
        timeout = setTimeout(stop, 15000);
    })();
    """

    private weak var webView: WKWebView?
    private let userAgentProvider: () -> String
    var interfaceLanguage: String?
    private(set) var isShowingTranslatedContent = false
    private var activePipeline: TranslationPipeline?
    private var activeEdition: TranslationEdition?
    private var attemptedDocument: URL?
    private var originalLanguage: SLBrowserTranslationLanguage?
    private var generation = 0
    private var authorizedURL: URL?
    private var hasStartedOriginalProvider = false
    private var isRestoringStalledOriginalTranslation = false
    private var requests: [String: (id: UUID, task: URLSessionDataTask)] = [:]
    private let translationSession = URLSession(
        configuration: SLTranslationRequestPolicy.sessionConfiguration(),
        delegate: SLTranslationRequestPolicy(),
        delegateQueue: nil
    )

    init(webView: WKWebView, userAgentProvider: @escaping () -> String) {
        self.webView = webView
        self.userAgentProvider = userAgentProvider
        super.init()
        webView.configuration.userContentController.add(
            SLWeakScriptMessageHandler(target: self),
            contentWorld: Constants.contentWorld,
            name: Constants.messageHandlerName
        )
    }

    deinit {
        translationSession.invalidateAndCancel()
        webView?.configuration.userContentController.removeScriptMessageHandler(
            forName: Constants.messageHandlerName,
            contentWorld: Constants.contentWorld
        )
    }

    private func evaluateScript(_ script: String, completionHandler: ((Any?, Error?) -> Void)? = nil) {
        guard let webView else {
            completionHandler?(nil, SLExternalWebTranslationError.webViewReleased)
            return
        }
        let generation = generation
        let document = authorizedURL
        if let document, webView.url.map({ Self.sameDocument(document, $0) }) != true {
            completionHandler?(nil, SLExternalWebTranslationError.documentChanged)
            return
        }
        webView.evaluateJavaScript(script, in: nil, in: Constants.contentWorld) { [weak self] result in
            guard let self, self.generation == generation else { return }
            if let document, self.webView?.url.map({ Self.sameDocument(document, $0) }) != true {
                completionHandler?(nil, SLExternalWebTranslationError.documentChanged)
                return
            }
            switch result {
            case .success(let value): completionHandler?(value, nil)
            case .failure(let error): completionHandler?(nil, error)
            }
        }
    }

    private func schedule(after interval: TimeInterval, _ work: @escaping () -> Void) {
        let generation = generation
        DispatchQueue.main.asyncAfter(deadline: .now() + interval) { [weak self] in
            guard self?.generation == generation else { return }
            work()
        }
    }

    private func cancelRequests() {
        requests.values.forEach { $0.task.cancel() }
        requests.removeAll()
    }

    private func stopSendingPageContent() {
        let document = authorizedURL
        authorizedURL = nil
        let requestKeys = Array(requests.keys)
        cancelRequests()
        guard let document, let current = webView?.url, Self.sameOrigin(document, current),
              !requestKeys.isEmpty else { return }
        let gmRequests = requestKeys.compactMap { $0.hasPrefix("gm:") ? String($0.dropFirst(3)) : nil }
        let fetchRequests = requestKeys.compactMap { $0.hasPrefix("fetch:") ? Int($0.dropFirst(6)) : nil }
        guard let gm = jsonLiteral(gmRequests), let fetch = jsonLiteral(fetchRequests) else { return }
        // A history navigation can change the URL while keeping the original engine and its requests.
        evaluateScript("""
        (() => {
            for (const id of \(gm)) {
                window.__slImtOriginalBridge?.resolveGMXmlHttpRequest(id, { aborted: true, statusText: 'abort' });
            }
            for (const id of \(fetch)) {
                window.__imt_bridge?.resolveRequest(id, { ok: false, status: 0, error: 'Request cancelled' });
            }
        })();
        """)
    }

    func translateCurrentPage(
        to language: SLBrowserTranslationLanguage,
        display: SLBrowserTranslationDisplay = .bilingual,
        expectedURL: URL? = nil,
        statusHandler: @escaping (SLExternalWebTranslationStatus) -> Void
    ) {
        guard let webView, let expectedURL = expectedURL ?? webView.url else {
            emit(.failed(SLExternalWebTranslationError.webViewReleased), to: statusHandler)
            return
        }
        guard Self.isWebPage(expectedURL) else {
            emit(.failed(SLExternalWebTranslationError.blockedURL), to: statusHandler)
            return
        }
        if let attemptedDocument {
            let currentDocument = webView.url.map { Self.sameDocument(attemptedDocument, $0) } == true
            if !currentDocument || !Self.sameDocument(expectedURL, attemptedDocument) {
                resetTranslationState()
            }
        }
        let edition = TranslationEdition(language: language, display: display)
        if activeEdition == edition {
            emit(.completed, to: statusHandler)
            return
        }
        if activePipeline != nil {
            restoreOriginalContent { [weak self] result in
                guard let self else { return }
                switch result {
                case .success:
                    self.translateCurrentPage(to: language, display: display, expectedURL: expectedURL, statusHandler: statusHandler)
                case .failure(let error):
                    self.schedule(after: 0) { statusHandler(.failed(error)) }
                }
            }
            return
        }

        waitForTranslationPageReady(
            webView: webView,
            expectedURL: expectedURL,
            edition: edition,
            remainingAttempts: Constants.pageReadyPollAttempts,
            statusHandler: statusHandler
        )
    }

    private func waitForTranslationPageReady(webView: WKWebView,
                                             expectedURL: URL,
                                             edition: TranslationEdition,
                                             remainingAttempts: Int,
                                             statusHandler: @escaping (SLExternalWebTranslationStatus) -> Void) {
        guard remainingAttempts > 0 else {
            emit(.failed(SLExternalWebTranslationError.pageReadinessTimedOut), to: statusHandler)
            return
        }

        let script = """
        ({ readyState: document.readyState, language: document.documentElement?.lang || '',
           url: location.href, hasBody: Boolean(document.body) })
        """
        self.evaluateScript(script) { [weak self, weak webView] result, error in
            guard let self else { return }
            guard let webView else {
                self.emit(.failed(SLExternalWebTranslationError.webViewReleased), to: statusHandler)
                return
            }

            let page = result as? [String: Any]
            let readyState = page?["readyState"] as? String
            // An interactive DOM is readable even while images or other resources are pending.
            // A provisional load can still expose the previous complete document.
            let isReadable = readyState == "interactive" || (readyState == "complete" && !webView.isLoading)
            let document = (page?["url"] as? String).flatMap { URL(string: $0) }
            let isReady = error == nil && isReadable && page?["hasBody"] as? Bool == true
                && document.map { Self.sameDocument(expectedURL, $0) } == true
                && webView.url.map { Self.sameDocument(expectedURL, $0) } == true
            if isReady {
                self.originalLanguage = (page?["language"] as? String).flatMap(SLBrowserTranslationLanguage.init(documentTag:))
                self.startTranslationPipeline(edition: edition, statusHandler: statusHandler)
                return
            }

            self.schedule(after: Constants.pageReadyPollInterval) { [weak self, weak webView] in
                guard let self, let webView else { return }
                self.waitForTranslationPageReady(
                    webView: webView,
                    expectedURL: expectedURL,
                    edition: edition,
                    remainingAttempts: remainingAttempts - 1,
                    statusHandler: statusHandler
                )
            }
        }
    }

    private func startTranslationPipeline(
        edition: TranslationEdition,
        statusHandler: @escaping (SLExternalWebTranslationStatus) -> Void
    ) {
        guard let webView else {
            emit(.failed(SLExternalWebTranslationError.webViewReleased), to: statusHandler)
            return
        }
        guard let url = webView.url, Self.isWebPage(url), !Self.configStore.isBlockedURL(url) else {
            emit(.failed(SLExternalWebTranslationError.blockedURL), to: statusHandler)
            return
        }
        authorizedURL = url
        attemptedDocument = url
        evaluateScript(Self.startReadingAnchor) { [weak self] _, _ in
            guard let self else { return }
            self.ensureOriginalUserscriptReady { [weak self] result in
                guard let self else { return }
                switch result {
                case .success:
                    self.executeOriginalTranslation(edition: edition, statusHandler: statusHandler)
                case .failure:
                    self.executeFallbackTranslation(edition: edition, statusHandler: statusHandler)
                }
            }
        }
    }

    func restoreOriginalContent(completion: @escaping (Result<Void, Error>) -> Void) {
        guard let activePipeline else {
            completion(.success(()))
            return
        }
        evaluateScript(Self.startReadingAnchor) { [weak self] _, _ in
            guard let self else { return }
            self.restore(pipeline: activePipeline) { result in
                self.finishReadingAnchor { completion(result) }
            }
        }
    }

    private func restore(pipeline: TranslationPipeline, completion: @escaping (Result<Void, Error>) -> Void) {
        if pipeline == .originalUserscript {
            restoreOriginalUserscriptContent(completion: completion)
            return
        }

        ensureImmersiveBridgeReady { [weak self] result in
            guard let self else { return }
            switch result {
            case .success:
                self.startBridgeTask(method: "toggleTranslatePage", data: [:]) { taskResult in
                    switch taskResult {
                    case .success:
                        self.stopSendingPageContent()
                        self.isShowingTranslatedContent = false
                        self.activePipeline = nil
                        self.activeEdition = nil
                        completion(.success(()))
                    case .failure(let error):
                        completion(.failure(error))
                    }
                }
            case .failure(let error):
                completion(.failure(error))
            }
        }
    }

    func resetTranslationState() {
        generation += 1
        stopSendingPageContent()
        evaluateScript("window.__reedTranslationReadingAnchor?.stop()")
        isShowingTranslatedContent = false
        activePipeline = nil
        activeEdition = nil
        attemptedDocument = nil
        originalLanguage = nil
        hasStartedOriginalProvider = false
        isRestoringStalledOriginalTranslation = false
    }

    private static func isWebPage(_ url: URL) -> Bool {
        ["https", "http"].contains(url.scheme?.lowercased() ?? "")
            && url.host != nil && url.user == nil && url.password == nil
    }

    private static func sameOrigin(_ first: URL, _ second: URL) -> Bool {
        guard let scheme = first.scheme?.lowercased(), scheme == second.scheme?.lowercased(),
              let host = first.host?.lowercased(), host == second.host?.lowercased() else { return false }
        let defaultPort = scheme == "https" ? 443 : 80
        return (first.port ?? defaultPort) == (second.port ?? defaultPort)
    }

    private static func sameDocument(_ first: URL, _ second: URL) -> Bool {
        guard var first = URLComponents(url: first, resolvingAgainstBaseURL: false),
              var second = URLComponents(url: second, resolvingAgainstBaseURL: false) else { return false }
        first.fragment = nil
        second.fragment = nil
        if first.path.isEmpty { first.path = "/" }
        if second.path.isEmpty { second.path = "/" }
        return first == second
    }

    private func executeFallbackTranslation(
        edition: TranslationEdition,
        statusHandler: @escaping (SLExternalWebTranslationStatus) -> Void
    ) {
        ensureImmersiveBridgeReady { [weak self] result in
            guard let self else { return }
            switch result {
            case .success:
                self.injectConfigForCurrentPage(display: edition.display) { configResult in
                    switch configResult {
                    case .success:
                        self.executeWKWebViewFallbackTranslation(edition: edition, statusHandler: statusHandler)
                    case .failure(let error):
                        self.emit(.failed(error), to: statusHandler)
                    }
                }
            case .failure(let error):
                self.emit(.failed(error), to: statusHandler)
            }
        }
    }

    private func executeWKWebViewFallbackTranslation(
        edition: TranslationEdition,
        statusHandler: @escaping (SLExternalWebTranslationStatus) -> Void
    ) {
        emit(.initiated, to: statusHandler)
        startBridgeTask(
            method: "toggleTranslatePage",
            data: [
                "targetLang": edition.language.rawValue,
                "targetLanguage": edition.language.rawValue,
                "to": edition.language.rawValue,
                "mode": edition.display.fallbackMode,
                "translationMode": edition.display.fallbackMode,
            ]
        ) { [weak self] result in
            guard let self else { return }
            switch result {
            case .success(let payload):
                if let error = payload["error"] as? String {
                    self.emit(.failed(SLExternalWebTranslationError.unexpectedStatus(error)), to: statusHandler)
                    return
                }
                self.activePipeline = .wkWebViewFallback
                guard let nodeCount = self.intValue(payload["nodeCount"]), nodeCount > 0 else {
                    let error: SLExternalWebTranslationError =
                        (self.intValue(payload["paragraphCount"]) ?? 0) > 0
                            ? .providerUnavailable : self.emptyTranslationError(for: edition.language)
                    self.restoreOriginalContent { _ in self.emit(.failed(error), to: statusHandler) }
                    return
                }
                self.isShowingTranslatedContent = true
                self.activeEdition = edition
                self.emit(.completed, to: statusHandler)
            case .failure(let error):
                self.emit(.failed(error), to: statusHandler)
            }
        }
    }

    private func executeOriginalTranslation(
        edition: TranslationEdition,
        allowStartupRetry: Bool = true,
        statusHandler: @escaping (SLExternalWebTranslationStatus) -> Void
    ) {
        isRestoringStalledOriginalTranslation = false
        hasStartedOriginalProvider = false
        if allowStartupRetry { emit(.initiated, to: statusHandler) }
        // The mobile bridge's switchTranslationMode also starts translating when the page is original.
        // Give a single translatePage call the explicit edition so two passes cannot race for the same DOM.
        startOriginalBridgeTask(
            handler: "setMiniConfig",
            data: originalMiniConfig(edition: edition),
            softTimeoutBehavior: .waitForCompletion,
            pollAttempts: 12
        ) { [weak self] configResult in
            guard let self else { return }
            switch configResult {
            case .success:
                self.activePipeline = .originalUserscript
                let startup = OriginalTranslationStartup(
                    deadline: DispatchTime.now() + Constants.originalStartupGracePeriod,
                    canRetry: allowStartupRetry
                )
                self.startOriginalBridgeTask(
                    handler: "translatePage",
                    data: self.originalTranslatePayload(edition: edition)
                ) { [weak self] translateResult in
                    guard let self else { return }
                    switch translateResult {
                    case .success(let payload):
                        if let error = payload["error"] as? String {
                            self.restoreAfterFailedTranslation(
                                SLExternalWebTranslationError.unexpectedStatus(error), statusHandler: statusHandler
                            )
                            return
                        }
                        self.waitForOriginalTranslationCompletion(
                            edition: edition,
                            remainingAttempts: Constants.completionPollAttempts,
                            startup: startup,
                            statusHandler: statusHandler
                        )
                    case .failure(let error):
                        self.restoreAfterFailedTranslation(error, statusHandler: statusHandler)
                    }
                }
            case .failure(let error):
                self.emit(.failed(error), to: statusHandler)
            }
        }
    }

    private func waitForOriginalTranslationCompletion(edition: TranslationEdition,
                                                      remainingAttempts: Int,
                                                      startup: OriginalTranslationStartup,
                                                      deadline: DispatchTime = .now() + 45,
                                                      statusHandler: @escaping (SLExternalWebTranslationStatus) -> Void) {
        guard remainingAttempts > 0 && DispatchTime.now() < deadline else {
            restoreAfterFailedTranslation(SLExternalWebTranslationError.completionTimedOut, statusHandler: statusHandler)
            return
        }

        self.schedule(after: Constants.completionPollInterval) { [weak self] in
            guard let self else { return }
            self.startOriginalBridgeTask(
                handler: "getPageStatus",
                data: [:],
                softTimeoutBehavior: .waitForCompletion,
                pollAttempts: 3
            ) { [weak self] result in
                guard let self else { return }
                if case .failure(let error) = result,
                   let error = error as? SLExternalWebTranslationError, case .documentChanged = error {
                    self.emit(.failed(error), to: statusHandler)
                    return
                }
                // The original bridge acknowledges dispatch before it prepares the page or calls Bing.
                let startupStalled = !self.hasStartedOriginalProvider && DispatchTime.now() >= startup.deadline
                let payload = try? result.get()
                let reportedTranslated = (payload?["pageTranslated"] as? Bool) == true
                    || payload?["status"] as? String == "Translated"
                if reportedTranslated || startupStalled {
                    self.checkRenderedTranslation(
                        edition: edition,
                        remainingAttempts: remainingAttempts,
                        startup: startup,
                        deadline: deadline,
                        statusHandler: statusHandler
                    )
                    return
                }
                self.waitForOriginalTranslationCompletion(
                    edition: edition,
                    remainingAttempts: remainingAttempts - 1,
                    startup: startup,
                    deadline: deadline,
                    statusHandler: statusHandler
                )
            }
        }
    }

    private func checkRenderedTranslation(
        edition: TranslationEdition,
        remainingAttempts: Int,
        startup: OriginalTranslationStartup,
        deadline: DispatchTime,
        statusHandler: @escaping (SLExternalWebTranslationStatus) -> Void
    ) {
        let script = """
        (function() {
            const output = document.querySelectorAll(
                '[data-imt-translation-only="1"], .immersive-translate-target-inner'
            );
            for (const segment of output) {
                if (segment.textContent.trim() &&
                    !segment.closest('.immersive-translate-error') &&
                    !segment.querySelector('.immersive-translate-error')) { return 'translated'; }
            }
            if (document.querySelector('[data-immersive-translate-loading-id]')) { return 'loading'; }
            if (document.querySelector('.immersive-translate-error')) { return 'failed'; }
            return output.length || document.querySelector('.immersive-translate-target-wrapper')
                ? 'loading' : 'empty';
        })();
        """
        evaluateScript(script) { [weak self] result, _ in
            guard let self else { return }
            let state = result as? String
            let requestsInFlight = self.requests.values.contains {
                $0.task.originalRequest.map(SLTranslationRequestPolicy.isBingTranslation) == true
            }
            if state == "translated" {
                self.isShowingTranslatedContent = true
                self.activePipeline = .originalUserscript
                self.activeEdition = edition
                self.emit(.completed, to: statusHandler)
            } else if state != nil, !self.hasStartedOriginalProvider, DispatchTime.now() >= startup.deadline {
                if self.originalLanguage == edition.language {
                    self.restoreAfterFailedTranslation(SLExternalWebTranslationError.alreadyTargetLanguage, statusHandler: statusHandler)
                } else if startup.canRetry {
                    self.retryStalledOriginalTranslation(edition: edition, statusHandler: statusHandler)
                } else {
                    self.restoreAfterFailedTranslation(SLExternalWebTranslationError.completionTimedOut, statusHandler: statusHandler)
                }
            } else if state == "failed", !requestsInFlight {
                self.restoreAfterFailedTranslation(SLExternalWebTranslationError.providerUnavailable, statusHandler: statusHandler)
            } else if state == "empty", !requestsInFlight,
                      self.hasStartedOriginalProvider && remainingAttempts < Constants.completionPollAttempts - 4 {
                self.restoreAfterFailedTranslation(self.emptyTranslationError(for: edition.language), statusHandler: statusHandler)
            } else if remainingAttempts == 1 {
                self.restoreAfterFailedTranslation(SLExternalWebTranslationError.completionTimedOut, statusHandler: statusHandler)
            } else {
                self.waitForOriginalTranslationCompletion(
                    edition: edition,
                    remainingAttempts: remainingAttempts - 1,
                    startup: startup,
                    deadline: deadline,
                    statusHandler: statusHandler
                )
            }
        }
    }

    private func retryStalledOriginalTranslation(
        edition: TranslationEdition,
        statusHandler: @escaping (SLExternalWebTranslationStatus) -> Void
    ) {
        guard let document = authorizedURL else {
            emit(.failed(SLExternalWebTranslationError.documentChanged), to: statusHandler)
            return
        }
        // Reject late requests during cleanup and finish restoring the original before retrying the command.
        isRestoringStalledOriginalTranslation = true
        restoreOriginalUserscriptContent { [weak self] result in
            guard let self else { return }
            switch result {
            case .success:
                guard let current = self.webView?.url, Self.sameDocument(document, current) else {
                    self.emit(.failed(SLExternalWebTranslationError.documentChanged), to: statusHandler)
                    return
                }
                self.authorizedURL = document
                self.executeOriginalTranslation(edition: edition, allowStartupRetry: false, statusHandler: statusHandler)
            case .failure(let error):
                self.emit(.failed(error), to: statusHandler)
            }
        }
    }

    private func emptyTranslationError(for language: SLBrowserTranslationLanguage) -> SLExternalWebTranslationError {
        originalLanguage == language ? .alreadyTargetLanguage : .noTranslatableText
    }

    private func restoreAfterFailedTranslation(
        _ error: Error,
        statusHandler: @escaping (SLExternalWebTranslationStatus) -> Void
    ) {
        restoreOriginalUserscriptContent { [weak self] _ in
            self?.emit(.failed(error), to: statusHandler)
        }
    }

    private func restoreOriginalUserscriptContent(completion: @escaping (Result<Void, Error>) -> Void) {
        ensureOriginalUserscriptReady { [weak self] readyResult in
            guard let self else { return }
            switch readyResult {
            case .success:
                self.startOriginalBridgeTask(handler: "restorePage", data: [:], pollAttempts: 6) { [weak self] restoreResult in
                    guard let self else { return }
                    switch restoreResult {
                    case .success:
                        self.waitForOriginalDisplay { [weak self] result in
                            guard let self else { return }
                            if case .success = result {
                                self.stopSendingPageContent()
                                self.isShowingTranslatedContent = false
                                self.activePipeline = nil
                                self.activeEdition = nil
                            }
                            completion(result)
                        }
                    case .failure(let error):
                        completion(.failure(error))
                    }
                }
            case .failure(let error):
                completion(.failure(error))
            }
        }
    }

    private func waitForOriginalDisplay(
        deadline: DispatchTime = .now() + 8,
        completion: @escaping (Result<Void, Error>) -> Void
    ) {
        guard DispatchTime.now() < deadline else {
            completion(.failure(SLExternalWebTranslationError.restoreTimedOut))
            return
        }
        // The mobile userscript acknowledges restorePage before its asynchronous cleanup.
        startOriginalBridgeTask(
            handler: "getPageStatus", data: [:], softTimeoutBehavior: .waitForCompletion, pollAttempts: 3
        ) { [weak self] result in
            guard let self else { return }
            if case .success(let payload) = result, payload["status"] as? String == "Original" {
                self.evaluateScript("""
                !document.querySelector('[data-imt-translation-only="1"], .immersive-translate-target-wrapper')
                """) { [weak self] clean, _ in
                    guard let self else { return }
                    if (clean as? Bool) == true {
                        completion(.success(()))
                    } else {
                        self.waitForOriginalDisplay(deadline: deadline, completion: completion)
                    }
                }
            } else {
                self.waitForOriginalDisplay(deadline: deadline, completion: completion)
            }
        }
    }

    private func ensureOriginalUserscriptReady(completion: @escaping (Result<Void, Error>) -> Void) {
        checkOriginalUserscriptAvailability { [weak self] isReady in
            guard let self else { return }
            if isReady {
                completion(.success(()))
                return
            }

            self.injectThemeCSS { [weak self] themeResult in
                guard let self else { return }
                if case .failure(let error) = themeResult {
                    completion(.failure(error))
                    return
                }
                self.injectOriginalBridgeShim { [weak self] shimResult in
                    guard let self else { return }
                    if case .failure(let error) = shimResult {
                        completion(.failure(error))
                        return
                    }
                    self.injectOriginalUserscript { [weak self] scriptResult in
                        guard let self else { return }
                        if case .failure(let error) = scriptResult {
                            completion(.failure(error))
                            return
                        }
                        self.pollOriginalUserscriptAvailability(
                            remainingAttempts: Constants.originalReadyPollAttempts,
                            completion: completion
                        )
                    }
                }
            }
        }
    }

    private func checkOriginalUserscriptAvailability(completion: @escaping (Bool) -> Void) {
        guard webView != nil else {
            completion(false)
            return
        }

        let script = """
        (function() {
            return !!(window.__slImtOriginalBridge
                && typeof window.__slImtOriginalBridge.hasHandler === 'function'
                && window.__slImtOriginalBridge.hasHandler('translatePage')
                && window.__slImtOriginalBridge.hasHandler('restorePage')
                && window.__slImtOriginalBridge.hasHandler('getPageStatus')
                && window.__slImtOriginalBridge.hasHandler('setMiniConfig'));
        })();
        """
        self.evaluateScript(script) { result, _ in
            completion((result as? Bool) == true)
        }
    }

    private func readOriginalUserscriptError(completion: @escaping (String?) -> Void) {
        guard webView != nil else {
            completion(nil)
            return
        }

        let script = """
        (function() {
            return window.__slImtOriginalUserscriptError || null;
        })();
        """
        self.evaluateScript(script) { result, _ in
            completion(result as? String)
        }
    }

    private func pollOriginalUserscriptAvailability(remainingAttempts: Int,
                                                    completion: @escaping (Result<Void, Error>) -> Void) {
        checkOriginalUserscriptAvailability { [weak self] isReady in
            guard let self else { return }
            if isReady {
                completion(.success(()))
                return
            }
            guard remainingAttempts > 0 else {
                self.readOriginalUserscriptError { errorMessage in
                    if let errorMessage, !errorMessage.isEmpty {
                        completion(.failure(SLExternalWebTranslationError.unexpectedStatus("original_userscript_error: \(errorMessage)")))
                    } else {
                        completion(.failure(SLExternalWebTranslationError.bridgeInjectionFailed))
                    }
                }
                return
            }
            self.schedule(after: 0.2) { [weak self] in
                self?.pollOriginalUserscriptAvailability(
                    remainingAttempts: remainingAttempts - 1,
                    completion: completion
                )
            }
        }
    }

    private func injectOriginalBridgeShim(completion: @escaping (Result<Void, Error>) -> Void) {
        guard webView != nil else {
            completion(.failure(SLExternalWebTranslationError.webViewReleased))
            return
        }
        guard let userAgent = jsonLiteral(userAgentProvider()) else {
            completion(.failure(SLExternalWebTranslationError.assetSerializationFailed))
            return
        }
        let script: String
        do {
            let shim = try SLImmersiveTranslationAssets.string(.originalBridgeShimJavaScript)
            // The legacy iOS handler selects its bridge from navigator.userAgent.
            // Keep that marker inside the content world so sites still see the real browser.
            script = """
            Object.defineProperty(navigator, 'userAgent', {
                configurable: true,
                value: \(userAgent)
            });
            \(shim)
            """
        } catch {
            completion(.failure(error))
            return
        }
        self.evaluateScript(script) { _, error in
            if let error {
                completion(.failure(error))
            } else {
                completion(.success(()))
            }
        }
    }

    private func injectOriginalUserscript(completion: @escaping (Result<Void, Error>) -> Void) {
        guard webView != nil else {
            completion(.failure(SLExternalWebTranslationError.webViewReleased))
            return
        }
        let script: String
        do {
            script = try Self.originalUserscript.get()
        } catch {
            completion(.failure(error))
            return
        }
        self.evaluateScript(script) { _, error in
            if let error {
                completion(.failure(error))
            } else {
                completion(.success(()))
            }
        }
    }

    private static func adaptOriginalUserscript(_ script: String) throws -> String {
        // 用户脚本的通用 Modal 在插入节点之前锁定 body/html 的滚动。WebView 外层
        // 不展示这些产品弹窗，因此必须在入口返回，避免“弹窗被 shim 拦截后其关闭
        // 回调没有运行”造成页面无法滚动。bridge shim 保留为这层防护的兜底。
        //
        // 该标记基于当前同步的 userscript 1.33.3：已验证唯一，并紧邻其 overflow
        // 写入逻辑。上游资源更新时必须重新验证；不能静默跳过此保护。
        let modalConstructorMarker = "onOverlayClick:x,onClose:S,enableEnterActive:C=!1}){"
        let markerParts = script.components(separatedBy: modalConstructorMarker)
        guard markerParts.count == 2 else {
            throw SLExternalWebTranslationError.productModalPatchFailed
        }
        let withoutProductModal = markerParts.joined(separator: modalConstructorMarker + "return()=>{};")

        // 1.33.3 migrates the legacy Bing service into its Free Model experiment.
        // Keep Digg's explicitly configured Bing service instead of the experiment's routing.
        let serviceMarker = "async function dVe(e,t,n=$i){"
        let serviceParts = withoutProductModal.components(separatedBy: serviceMarker)
        guard serviceParts.count == 2 else {
            throw SLExternalWebTranslationError.legacyServicePatchFailed
        }
        let legacyMode = serviceParts.joined(separator: serviceMarker + "e.isFreeModelMode=!1;return;")
        let resolveMarker = "function Vx(e,t){"
        let resolveParts = legacyMode.components(separatedBy: resolveMarker)
        guard resolveParts.count == 2 else { throw SLExternalWebTranslationError.legacyServicePatchFailed }
        // Cold stores can resolve the alias before the experiment flag settles.
        let useBing = "if(e==='bing'||e==='bing-free'||e==='free-model'){return 'bing';}"
        return resolveParts.joined(separator: resolveMarker + useBing)
    }

    private func ensureImmersiveBridgeReady(completion: @escaping (Result<Void, Error>) -> Void) {
        checkBridgeAvailability { [weak self] isReady in
            guard let self else { return }
            if isReady {
                completion(.success(()))
                return
            }

            self.injectThemeCSS { [weak self] themeResult in
                guard let self else { return }
                if case .failure(let error) = themeResult {
                    completion(.failure(error))
                    return
                }
                self.injectBridgeScript { [weak self] bridgeResult in
                    guard let self else { return }
                    if case .failure(let error) = bridgeResult {
                        completion(.failure(error))
                        return
                    }
                    self.checkBridgeAvailability { isReady in
                        isReady ? completion(.success(())) : completion(.failure(SLExternalWebTranslationError.bridgeInjectionFailed))
                    }
                }
            }
        }
    }

    private func checkBridgeAvailability(completion: @escaping (Bool) -> Void) {
        guard webView != nil else {
            completion(false)
            return
        }

        let script = """
        (function() {
            return !!(window.__imt_bridge
                && typeof window.__imt_bridge.routeMessage === 'function'
                && window.chrome
                && window.chrome.runtime
                && window.chrome.runtime.onMessage);
        })();
        """
        self.evaluateScript(script) { result, _ in
            completion((result as? Bool) == true)
        }
    }

    private func injectThemeCSS(completion: @escaping (Result<Void, Error>) -> Void) {
        guard webView != nil else {
            completion(.failure(SLExternalWebTranslationError.webViewReleased))
            return
        }
        let css: String
        do {
            css = try SLImmersiveTranslationAssets.string(.themeCSS)
        } catch {
            completion(.failure(error))
            return
        }
        guard let cssLiteral = jsonLiteral(css) else {
            completion(.failure(SLExternalWebTranslationError.assetSerializationFailed))
            return
        }

        let script = """
        (function() {
            if (window.__slImtThemeInjected) { return 'already'; }
            var style = document.createElement('style');
            style.textContent = \(cssLiteral) + "\\n"
                + "#immersive-translate-popup,"
                + "#immersive-translate-float-ball,"
                + "#immersive-translate-modal-root,"
                + "#immersive-translate-popup-root,"
                + ".immersive-translate-float-ball,"
                + ".immersive-translate-float-ball-wrapper,"
                + ".immersive-translate-error-modal-shadow-root,"
                + ".immersive-translate-error-toast,"
                + "[id*='immersive-translate'][id*='modal'],"
                + "[id*='immersive-translate'][id*='popup'],"
                + "[id*='immersive-translate'][id*='toast'],"
                + "[id*='immersive-translate'][id*='float'],"
                + "[class*='immersive-translate-popup'],"
                + "[class*='immersive-translate-modal'],"
                + "[class*='immersive-translate-toast'],"
                + "[class*='immersive-translate-float'],"
                + "[class*='imt-popup'],"
                + "[class*='imt-modal'],"
                + "[class*='imt-toast'],"
                + "[class*='imt-float'],"
                + "[role='status'][class*='imt-notranslate'],"
                + "[aria-live][class*='imt-notranslate']{display:none!important;visibility:hidden!important;pointer-events:none!important;}"
                + ".immersive-translate-error-wrapper .immersive-translate-help-button,"
                + ".immersive-translate-error-wrapper .immersive-translate-tooltip,"
                + ".immersive-translate-error-wrapper .immersive-translate-tooltip-content{display:none!important;visibility:hidden!important;pointer-events:none!important;}";
            style.setAttribute('data-sl-imt-theme', 'true');
            (document.head || document.documentElement).appendChild(style);
            window.__slImtThemeInjected = true;
            return 'injected';
        })();
        """
        self.evaluateScript(script) { _, error in
            if let error {
                completion(.failure(error))
            } else {
                completion(.success(()))
            }
        }
    }

    private func injectBridgeScript(completion: @escaping (Result<Void, Error>) -> Void) {
        guard webView != nil else {
            completion(.failure(SLExternalWebTranslationError.webViewReleased))
            return
        }
        let script: String
        do {
            script = try SLImmersiveTranslationAssets.string(.bridgeJavaScript)
        } catch {
            completion(.failure(error))
            return
        }
        self.evaluateScript(script) { _, error in
            if let error {
                completion(.failure(error))
            } else {
                completion(.success(()))
            }
        }
    }

    private func injectConfigForCurrentPage(display: SLBrowserTranslationDisplay,
                                            completion: @escaping (Result<Void, Error>) -> Void) {
        guard let webView else {
            completion(.failure(SLExternalWebTranslationError.webViewReleased))
            return
        }
        let descriptors = Self.configStore.selectorRuleDescriptors(for: webView.url)
        guard !descriptors.isEmpty else {
            injectBridgeConfig(Self.configStore.bridgeConfig(for: webView.url, selectorRuleIndexes: [], display: display),
                               selectorRuleIndexes: [],
                               completion: completion)
            return
        }
        guard let descriptorsLiteral = jsonLiteral(descriptors) else {
            completion(.failure(SLExternalWebTranslationError.configSerializationFailed))
            return
        }

        let script = """
        (function() {
            var rules = \(descriptorsLiteral);
            function hasAnySelector(selectors) {
                if (!Array.isArray(selectors)) { selectors = selectors ? [selectors] : []; }
                for (var i = 0; i < selectors.length; i += 1) {
                    var selector = selectors[i];
                    if (!selector) { continue; }
                    try {
                        if (document.querySelector(selector)) { return true; }
                    } catch (error) {
                        // Keep parity with Immersive Translate's forgiving rule matching.
                    }
                }
                return false;
            }

            var matched = [];
            for (var i = 0; i < rules.length; i += 1) {
                var rule = rules[i];
                if (hasAnySelector(rule.selectorMatches) && !hasAnySelector(rule.selectorExcludeMatches)) {
                    matched.push(rule.index);
                }
            }
            return matched;
        })();
        """

        self.evaluateScript(script) { [weak self] result, _ in
            guard let self else { return }
            let selectorRuleIndexes = self.intArray(result)
            self.injectBridgeConfig(Self.configStore.bridgeConfig(for: webView.url,
                                                                  selectorRuleIndexes: selectorRuleIndexes,
                                                                  display: display),
                                    selectorRuleIndexes: selectorRuleIndexes,
                                    completion: completion)
        }
    }

    private func injectBridgeConfig(_ config: [String: Any],
                                    selectorRuleIndexes: [Int],
                                    completion: @escaping (Result<Void, Error>) -> Void) {
        guard webView != nil else {
            completion(.failure(SLExternalWebTranslationError.webViewReleased))
            return
        }
        guard let configLiteral = jsonLiteral(config) else {
            completion(.failure(SLExternalWebTranslationError.configSerializationFailed))
            return
        }

        let script = """
        (function() {
            if (!window.__imt_bridge || typeof window.__imt_bridge.setConfig !== 'function') {
                return 'missing_bridge';
            }
            window.__imt_bridge.setConfig(\(configLiteral));
            return 'configured';
        })();
        """

        self.evaluateScript(script) { result, error in
            if let error {
                completion(.failure(error))
                return
            }
            let status = (result as? String) ?? "unknown"
            guard status == "configured" else {
                completion(.failure(SLExternalWebTranslationError.unexpectedStatus(status)))
                return
            }
            completion(.success(()))
        }
    }

    private func startBridgeTask(method: String,
                                 data: [String: Any],
                                 completion: @escaping (Result<[String: Any], Error>) -> Void) {
        guard webView != nil else {
            completion(.failure(SLExternalWebTranslationError.webViewReleased))
            return
        }
        guard let methodLiteral = jsonLiteral(method),
              let dataLiteral = jsonLiteral(data) else {
            completion(.failure(SLExternalWebTranslationError.assetSerializationFailed))
            return
        }

        let taskToken = UUID().uuidString.replacingOccurrences(of: "-", with: "")
        let script = """
        (function() {
            if (!window.__imt_bridge || typeof window.__imt_bridge.routeMessage !== 'function') {
                return 'missing_bridge';
            }
            var token = '\(taskToken)';
            window.__slImtTask = { id: token, state: 'running', result: null, error: null };
            try {
                var routed = window.__imt_bridge.routeMessage(\(methodLiteral), \(dataLiteral));
                Promise.resolve(routed).then(function(result) {
                    window.__slImtTask = { id: token, state: 'completed', result: result || {}, error: null };
                }).catch(function(error) {
                    window.__slImtTask = { id: token, state: 'failed', result: null, error: error && error.message ? error.message : String(error) };
                });
                return 'started';
            } catch (error) {
                window.__slImtTask = { id: token, state: 'failed', result: null, error: error && error.message ? error.message : String(error) };
                return 'failed_start';
            }
        })();
        """

        self.evaluateScript(script) { [weak self] result, error in
            guard let self else { return }
            if let error {
                completion(.failure(error))
                return
            }
            let status = (result as? String) ?? "unknown"
            guard status == "started" else {
                completion(.failure(SLExternalWebTranslationError.unexpectedStatus(status)))
                return
            }
            self.pollBridgeTask(token: taskToken,
                                remainingAttempts: Constants.completionPollAttempts,
                                completion: completion)
        }
    }

    private func pollBridgeTask(token: String,
                                remainingAttempts: Int,
                                completion: @escaping (Result<[String: Any], Error>) -> Void) {
        guard remainingAttempts > 0 else {
            completion(.failure(SLExternalWebTranslationError.completionTimedOut))
            return
        }
        guard webView != nil else {
            completion(.failure(SLExternalWebTranslationError.webViewReleased))
            return
        }

        self.schedule(after: Constants.completionPollInterval) { [weak self] in
            guard let self else { return }
            let script = """
            (function() {
                var task = window.__slImtTask;
                if (!task || task.id !== '\(token)') { return null; }
                return task;
            })();
            """
            self.evaluateScript(script) { [weak self] result, error in
                guard let self else { return }
                if let error {
                    completion(.failure(error))
                    return
                }
                guard let task = result as? [String: Any],
                      let state = task["state"] as? String else {
                    self.pollBridgeTask(token: token,
                                        remainingAttempts: remainingAttempts - 1,
                                        completion: completion)
                    return
                }

                if state == "completed" {
                    completion(.success(task["result"] as? [String: Any] ?? [:]))
                    return
                }
                if state == "failed" {
                    completion(.failure(SLExternalWebTranslationError.unexpectedStatus(task["error"] as? String ?? "bridge_task_failed")))
                    return
                }
                self.pollBridgeTask(token: token,
                                    remainingAttempts: remainingAttempts - 1,
                                    completion: completion)
            }
        }
    }

    private func startOriginalBridgeTask(handler: String,
                                         data: [String: Any],
                                         softTimeoutBehavior: OriginalBridgeSoftTimeoutBehavior = .completeAsPending,
                                         pollAttempts: Int = Constants.completionPollAttempts,
                                         completion: @escaping (Result<[String: Any], Error>) -> Void) {
        guard webView != nil else {
            completion(.failure(SLExternalWebTranslationError.webViewReleased))
            return
        }
        guard let handlerLiteral = jsonLiteral(handler),
              let dataLiteral = jsonLiteral(data) else {
            completion(.failure(SLExternalWebTranslationError.assetSerializationFailed))
            return
        }

        let script = """
        (function() {
            if (!window.__slImtOriginalBridge
                || typeof window.__slImtOriginalBridge.startHandlerCall !== 'function') {
                return 'missing_bridge';
            }
            try {
                return window.__slImtOriginalBridge.startHandlerCall(\(handlerLiteral), \(dataLiteral)) || 'failed_start';
            } catch (error) {
                return 'failed_start';
            }
        })();
        """

        self.evaluateScript(script) { [weak self] result, error in
            guard let self else { return }
            if let error {
                completion(.failure(error))
                return
            }
            guard let callId = result as? String,
                  callId.hasPrefix("handler_") else {
                let status = (result as? String) ?? "unknown"
                completion(.failure(SLExternalWebTranslationError.unexpectedStatus(status)))
                return
            }
            self.pollOriginalBridgeTask(callId: callId,
                                        handler: handler,
                                        softTimeoutBehavior: softTimeoutBehavior,
                                        remainingAttempts: pollAttempts,
                                        completion: completion)
        }
    }

    private func pollOriginalBridgeTask(callId: String,
                                        handler: String,
                                        softTimeoutBehavior: OriginalBridgeSoftTimeoutBehavior,
                                        remainingAttempts: Int,
                                        completion: @escaping (Result<[String: Any], Error>) -> Void) {
        guard remainingAttempts > 0 else {
            clearOriginalBridgeTask(callId: callId)
            completion(.failure(SLExternalWebTranslationError.completionTimedOut))
            return
        }
        guard webView != nil else {
            completion(.failure(SLExternalWebTranslationError.webViewReleased))
            return
        }

        self.schedule(after: Constants.completionPollInterval) { [weak self] in
            guard let self else { return }
            guard let callIdLiteral = self.jsonLiteral(callId) else {
                completion(.failure(SLExternalWebTranslationError.assetSerializationFailed))
                return
            }
            let script = """
            (function() {
                if (!window.__slImtOriginalBridge
                    || typeof window.__slImtOriginalBridge.getHandlerCall !== 'function') {
                    return null;
                }
                return window.__slImtOriginalBridge.getHandlerCall(\(callIdLiteral));
            })();
            """
            self.evaluateScript(script) { [weak self] result, error in
                guard let self else { return }
                if let error {
                    completion(.failure(error))
                    return
                }
                guard let task = result as? [String: Any],
                      let state = task["state"] as? String else {
                    self.pollOriginalBridgeTask(callId: callId,
                                                handler: handler,
                                                softTimeoutBehavior: softTimeoutBehavior,
                                                remainingAttempts: remainingAttempts - 1,
                                                completion: completion)
                    return
                }

                if state == "completed" {
                    self.clearOriginalBridgeTask(callId: callId)
                    completion(.success(task["result"] as? [String: Any] ?? [:]))
                    return
                }
                if state == "failed" {
                    self.clearOriginalBridgeTask(callId: callId)
                    completion(.failure(SLExternalWebTranslationError.unexpectedStatus(task["error"] as? String ?? "original_bridge_task_failed")))
                    return
                }

                if state == "soft_timeout", softTimeoutBehavior == .completeAsPending {
                    completion(.success([
                        "result": true,
                        "pending": true,
                        "softTimeout": true,
                        "handler": handler,
                        "callId": callId,
                    ]))
                    return
                }

                self.pollOriginalBridgeTask(callId: callId,
                                            handler: handler,
                                            softTimeoutBehavior: softTimeoutBehavior,
                                            remainingAttempts: remainingAttempts - 1,
                                            completion: completion)
            }
        }
    }

    private func clearOriginalBridgeTask(callId: String) {
        guard let callIdLiteral = jsonLiteral(callId) else { return }
        let script = """
        (function() {
            if (window.__slImtOriginalBridge
                && typeof window.__slImtOriginalBridge.clearHandlerCall === 'function') {
                window.__slImtOriginalBridge.clearHandlerCall(\(callIdLiteral));
            }
        })();
        """
        evaluateScript(script)
    }

    private func originalMiniConfig(edition: TranslationEdition) -> [String: Any] {
        var config: [String: Any] = [
            "targetLanguage": edition.language.rawValue,
            "translationMode": edition.display.userscriptMode,
            "translationPosition": "after",
            "translationService": "bing",
            "serviceConfig": [
                "enableFallback": false,
                "disableTokensRatioFallback": true,
                "disableAIMultipleFallback": true,
            ],
            "forceAutoTranslate": false,
            "enableMouseHover": false,
            "enableInputTranslation": false,
            "enableFloatShare": false,
            "disableOpenUpgradePage": true,
            "showUnconfiguredTranslationServiceInPopup": false,
            "popupConfig": [
                "enableTrialPro": false,
            ],
            "storeGuide": [
                "enable": false,
            ],
            "powerUser": [
                "enabled": false,
            ],
            "discountActivity": [
                "enable": false,
            ],
            "tokenUsageTips": [
                "enableMaxTips": false,
            ],
            "enableSelfServiceReport": false,
            "enableTranslateLeaveReport": false,
            "enableNewUserActivity": false,
            "triggerSource": "diggExternalWebView",
            "pcFloatBall": [
                "enable": false,
                "enableSidePanel": false,
                "enablePinSidePanel": false,
            ],
            "monkeyH5FloatBall": [
                "enable": false,
                "enableSidePanel": false,
                "enablePinSidePanel": false,
            ],
        ]
        if let interfaceLanguage, ["en", "zh-CN"].contains(interfaceLanguage) {
            config["interfaceLanguage"] = interfaceLanguage
        }
        return config
    }

    private func originalTranslatePayload(edition: TranslationEdition) -> [String: Any] {
        [
            "translationService": "bing",
            "targetLanguage": edition.language.rawValue,
            "targetLang": edition.language.rawValue,
            "to": edition.language.rawValue,
            "translationMode": edition.display.userscriptMode,
            "mode": edition.display.userscriptMode,
            "translationPosition": "after",
            "triggerSource": "diggExternalWebView",
        ]
    }

    private func emit(_ status: SLExternalWebTranslationStatus,
                      to statusHandler: @escaping (SLExternalWebTranslationStatus) -> Void) {
        switch status {
        case .initiated:
            schedule(after: 0) { statusHandler(status) }
        case .completed:
            finishReadingAnchor { statusHandler(status) }
        case .failed:
            stopSendingPageContent()
            finishReadingAnchor { statusHandler(status) }
        }
    }

    private func finishReadingAnchor(completion: @escaping () -> Void) {
        evaluateScript("window.__reedTranslationReadingAnchor?.finish()") { _, _ in completion() }
    }

    private func jsonLiteral(_ value: Any) -> String? {
        guard JSONSerialization.isValidJSONObject(value) || value is String else { return nil }
        let options: JSONSerialization.WritingOptions = value is String ? [.fragmentsAllowed] : []
        guard let data = try? JSONSerialization.data(withJSONObject: value, options: options) else { return nil }
        return String(data: data, encoding: .utf8)
    }

    private func intArray(_ value: Any?) -> [Int] {
        if let values = value as? [Any] {
            return values.compactMap { intValue($0) }
        }
        if let int = intValue(value) {
            return [int]
        }
        return []
    }

    private func intValue(_ value: Any?) -> Int? {
        if let int = value as? Int { return int }
        if let number = value as? NSNumber { return number.intValue }
        if let string = value as? String { return Int(string) }
        return nil
    }
}

extension SLExternalWebTranslationCoordinator: WKScriptMessageHandler {
    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage) {
        guard message.name == Constants.messageHandlerName,
              let webView, message.webView === webView, message.frameInfo.isMainFrame,
              let currentURL = webView.url, let authorizedURL,
              Self.sameDocument(currentURL, authorizedURL),
              let senderURL = message.frameInfo.request.url,
              Self.sameDocument(senderURL, authorizedURL),
              let body = message.body as? [String: Any],
              let command = body["command"] as? String else { return }

        switch command {
        case "runtimeMessage":
            handleRuntimeMessage(body["args"])
        case "originalRuntimeMessage":
            handleOriginalRuntimeMessage(body["args"])
        case "originalGMXmlHttpRequest":
            handleOriginalGMXmlHttpRequest(body["args"])
        case "originalGMXmlHttpRequestAbort":
            handleOriginalGMXmlHttpRequestAbort(body["args"])
        default:
            break
        }
    }

    private func handleRuntimeMessage(_ args: Any?) {
        guard let dict = args as? [String: Any],
              let messageId = intValue(dict["messageId"]),
              let message = dict["message"] as? [String: Any],
              let method = message["method"] as? String else { return }

        switch method {
        case "nativeFetch":
            handleNativeFetch(messageId: messageId, data: message["data"])
        default:
            resolveRequest(messageId: messageId, response: ["error": "unknown method: \(method)"])
        }
    }

    private func handleOriginalRuntimeMessage(_ args: Any?) {
        guard let dict = args as? [String: Any],
              let callbackId = dict["callbackId"] as? String,
              let message = dict["message"] as? [String: Any],
              let type = message["type"] as? String else { return }

        let response: [String: Any]
        switch type {
        case "getUserInfo":
            response = ["result": true, "data": NSNull()]
        case "getBaseInfo":
            response = [
                "result": true,
                "data": [
                    "platform": "imtIOS",
                    "appVersion": "2.3.2",
                    "version": "2.3.2",
                    "userAgent": userAgentProvider(),
                ],
            ]
        case "showToast":
            response = ["result": true, "suppressed": true]
        case "showErrorModal", "translationUsageLimitHard", "hiddenModal", "ai_context_upgrade", "subscriptionAct":
            response = ["result": true, "suppressed": true]
        case "updatePageStatus", "openPage", "shareImage", "saveFileToLocal", "syncUserLoginSetting", "updateUserInfo":
            response = ["result": true]
        case "imageTextRecognition":
            response = ["result": false, "errMsg": "image translation disabled"]
        default:
            response = ["result": false, "error": "unknown original bridge method: \(type)"]
        }
        resolveOriginalRuntimeRequest(callbackId: callbackId, response: response)
    }

    private func handleNativeFetch(messageId: Int, data: Any?) {
        guard let details = data as? [String: Any],
              let request = SLTranslationRequestPolicy.request(details, userAgent: userAgentProvider()) else {
            resolveRequest(messageId: messageId, response: [
                "ok": false, "status": 0, "error": "Translation endpoint not allowed",
            ])
            return
        }
        let responseType = details["responseType"] as? String ?? "json"
        sendTranslationRequest(request, key: "fetch:\(messageId)") { [weak self] data, response, error in
            guard let self else { return }
            guard let response, error == nil else {
                self.resolveRequest(messageId: messageId, response: [
                    "ok": false, "status": 0, "error": error?.localizedDescription ?? "No HTTP response",
                ])
                return
            }
            let body = Self.translationResponseBody(data, responseType: responseType)
            self.resolveRequest(messageId: messageId, response: [
                "ok": (200...299).contains(response.statusCode),
                "status": response.statusCode,
                "statusText": HTTPURLResponse.localizedString(forStatusCode: response.statusCode),
                "headers": Self.translationResponseHeaders(response),
                "body": body,
            ])
        }
    }

    private func handleOriginalGMXmlHttpRequestAbort(_ args: Any?) {
        guard let details = args as? [String: Any], let requestId = details["requestId"] as? String else { return }
        requests.removeValue(forKey: "gm:\(requestId)")?.task.cancel()
    }

    private func handleOriginalGMXmlHttpRequest(_ args: Any?) {
        guard let wrapper = args as? [String: Any],
              let requestId = wrapper["requestId"] as? String,
              let details = wrapper["details"] as? [String: Any] else { return }
        if isRestoringStalledOriginalTranslation {
            resolveOriginalGMXmlHttpRequest(requestId: requestId, response: ["aborted": true, "statusText": "abort"])
            return
        }
        guard let request = SLTranslationRequestPolicy.request(details, userAgent: userAgentProvider()) else {
            resolveOriginalGMXmlHttpRequest(requestId: requestId, response: [
                "ok": false, "status": 0, "error": "Translation endpoint not allowed",
            ])
            return
        }
        if SLTranslationRequestPolicy.isBingTranslation(request) { hasStartedOriginalProvider = true }

        let responseType = details["responseType"] as? String ?? ""
        sendTranslationRequest(request, key: "gm:\(requestId)") { [weak self] data, response, error in
            guard let self else { return }
            guard let response, error == nil else {
                self.resolveOriginalGMXmlHttpRequest(requestId: requestId, response: [
                    "ok": false,
                    "status": 0,
                    "statusText": "",
                    "error": error?.localizedDescription ?? "No HTTP response",
                    "responseText": "",
                    "response": NSNull(),
                    "responseHeaders": "",
                    "finalUrl": request.url?.absoluteString ?? "",
                ])
                return
            }
            let headers = Self.translationResponseHeaders(response)
            self.resolveOriginalGMXmlHttpRequest(requestId: requestId, response: [
                // GM XMLHTTP requests deliver HTTP failures to onload with their status code.
                "ok": true,
                "status": response.statusCode,
                "statusText": HTTPURLResponse.localizedString(forStatusCode: response.statusCode),
                "responseText": String(data: data, encoding: .utf8) ?? "",
                "response": Self.translationResponseBody(data, responseType: responseType),
                "responseHeaders": self.headerString(from: headers),
                "headers": headers,
                "finalUrl": response.url?.absoluteString ?? "",
            ])
        }
    }

    private func sendTranslationRequest(
        _ request: URLRequest,
        key: String,
        canRetry: Bool = true,
        completion: @escaping (Data, HTTPURLResponse?, Error?) -> Void
    ) {
        let generation = generation
        let id = UUID()
        let task = translationSession.dataTask(with: request) { [weak self] data, response, error in
            DispatchQueue.main.async {
                guard let self, self.generation == generation,
                      self.requests[key]?.id == id else { return }
                let httpResponse = response as? HTTPURLResponse
                if canRetry, let delay = Self.bingRetryDelay(request, response: httpResponse, error: error) {
                    self.schedule(after: delay) { [weak self] in
                        guard let self, self.requests[key]?.id == id else { return }
                        guard let document = self.authorizedURL, let current = self.webView?.url,
                              Self.sameDocument(document, current) else {
                            self.requests.removeValue(forKey: key)
                            return
                        }
                        self.sendTranslationRequest(request, key: key, canRetry: false, completion: completion)
                    }
                    return
                }
                self.requests.removeValue(forKey: key)
                completion(data ?? Data(), httpResponse, error)
            }
        }
        requests.updateValue((id, task), forKey: key)?.task.cancel()
        task.resume()
    }

    private static func bingRetryDelay(_ request: URLRequest, response: HTTPURLResponse?, error: Error?) -> TimeInterval? {
        guard SLTranslationRequestPolicy.isBingTranslation(request) else { return nil }
        if let response, [502, 503, 504].contains(response.statusCode) {
            if let retryAfter = response.value(forHTTPHeaderField: "Retry-After") {
                guard let seconds = TimeInterval(retryAfter), (0...2).contains(seconds) else { return nil }
                return max(0.4, seconds)
            }
            return 0.4
        }
        guard let code = (error as? URLError)?.code, code == .networkConnectionLost else { return nil }
        return 0.4
    }

    private static func translationResponseBody(_ data: Data, responseType: String) -> Any {
        if responseType == "json", let json = try? JSONSerialization.jsonObject(with: data) {
            return json
        }
        return String(data: data, encoding: .utf8) ?? ""
    }

    private static func translationResponseHeaders(_ response: HTTPURLResponse) -> [String: String] {
        response.allHeaderFields.reduce(into: [:]) { headers, field in
            let key = String(describing: field.key)
            guard !["set-cookie", "set-cookie2"].contains(key.lowercased()) else { return }
            headers[key] = String(describing: field.value)
        }
    }

    private func resolveRequest(messageId: Int, response: Any) {
        let payload = jsonLiteral(response) ?? "null"
        let script = """
        (function() {
            if (window.__imt_bridge && typeof window.__imt_bridge.resolveRequest === 'function') {
                window.__imt_bridge.resolveRequest(\(messageId), \(payload));
            }
        })();
        """
        evaluateScript(script)
    }

    private func resolveOriginalRuntimeRequest(callbackId: String, response: Any) {
        let payload = jsonLiteral(response) ?? "null"
        guard let callbackIdLiteral = jsonLiteral(callbackId) else { return }
        let script = """
        (function() {
            if (window.__slImtOriginalBridge
                && typeof window.__slImtOriginalBridge.resolveNativeResponse === 'function') {
                window.__slImtOriginalBridge.resolveNativeResponse(\(callbackIdLiteral), \(payload));
            }
        })();
        """
        evaluateScript(script)
    }

    private func resolveOriginalGMXmlHttpRequest(requestId: String, response: Any) {
        let payload = jsonLiteral(response) ?? "null"
        guard let requestIdLiteral = jsonLiteral(requestId) else { return }
        let script = """
        (function() {
            if (window.__slImtOriginalBridge
                && typeof window.__slImtOriginalBridge.resolveGMXmlHttpRequest === 'function') {
                window.__slImtOriginalBridge.resolveGMXmlHttpRequest(\(requestIdLiteral), \(payload));
            }
        })();
        """
        evaluateScript(script)
    }

    private func headerString(from headers: [String: String]) -> String {
        headers
            .map { "\($0.key): \($0.value)" }
            .sorted()
            .joined(separator: "\r\n")
    }


}

private final class SLTranslationRequestPolicy: NSObject, URLSessionTaskDelegate {
    private static let configHosts: Set<String> = [
        "config.immersivetranslate.com", "config.imtintl.com", "config.imtedge.com",
    ]
    private static let configPaths: Set<String> = [
        "/default_config.json", "/tags-config.json", "/dynamic-i18n.json",
    ]
    private static let clientHeaders: Set<String> = [
        "accept", "accept-language", "content-type", "user-agent",
        "x-client-version", "x-ms-client-version", "x-requestid",
    ]

    static func sessionConfiguration() -> URLSessionConfiguration {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.httpShouldSetCookies = false
        configuration.httpCookieStorage = nil
        configuration.urlCredentialStorage = nil
        configuration.urlCache = nil
        return configuration
    }

    static func isBingTranslation(_ request: URLRequest) -> Bool {
        guard request.httpMethod == "POST", let url = request.url else { return false }
        return (url.host == "edge.microsoft.com" && url.path == "/translate/translatetext")
            || (url.host == "api-edge.cognitive.microsofttranslator.com" && url.path == "/translate")
    }

    static func request(_ details: [String: Any], userAgent: String) -> URLRequest? {
        let method = (details["method"] as? String ?? "GET").uppercased()
        guard let address = details["url"] as? String, let url = URL(string: address),
              isAllowed(url, method: method) else { return nil }

        var request = URLRequest(url: url)
        request.httpMethod = method
        request.httpShouldHandleCookies = false
        let timeout = (details["timeout"] as? NSNumber)?.doubleValue
            ?? (details["timeout"] as? String).flatMap(Double.init)
            ?? 30000
        request.timeoutInterval = timeout.isFinite ? max(1, min(60, timeout / 1000)) : 30
        request.setValue(userAgent, forHTTPHeaderField: "User-Agent")

        let canUseBearer = url.host?.lowercased() == "api-edge.cognitive.microsofttranslator.com"
        for (name, value) in details["headers"] as? [String: Any] ?? [:] {
            let name = name.lowercased()
            guard let value = value as? String, value.rangeOfCharacter(from: .newlines) == nil,
                  clientHeaders.contains(name) || (canUseBearer && name == "authorization" && value.hasPrefix("Bearer ")) else { continue }
            request.setValue(value, forHTTPHeaderField: name)
        }

        if method == "POST", let body = details["data"] ?? details["body"] {
            if let body = body as? String {
                request.httpBody = Data(body.utf8)
            } else if JSONSerialization.isValidJSONObject(body) {
                request.httpBody = try? JSONSerialization.data(withJSONObject: body)
            }
            guard let body = request.httpBody, body.count <= 1_048_576 else { return nil }
        }
        return request
    }

    private static func isAllowed(_ url: URL, method: String) -> Bool {
        guard let components = URLComponents(url: url, resolvingAgainstBaseURL: false),
              components.scheme?.lowercased() == "https",
              components.user == nil, components.password == nil,
              components.port == nil || components.port == 443,
              let host = components.host?.lowercased() else { return false }
        let path = components.percentEncodedPath
        switch (host, method, path) {
        case ("edge.microsoft.com", "POST", "/translate/translatetext"),
            ("edge.microsoft.com", "GET", "/translate/auth"),
            ("api-edge.cognitive.microsofttranslator.com", "POST", "/translate"):
            return true
        default:
            return method == "GET" && configHosts.contains(host) && configPaths.contains(path)
        }
    }

    func urlSession(
        _ session: URLSession,
        task: URLSessionTask,
        willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest,
        completionHandler: @escaping (URLRequest?) -> Void
    ) {
        guard let previous = response.url, let next = request.url,
              previous.host?.lowercased() == next.host?.lowercased(),
              let method = request.httpMethod,
              method == task.originalRequest?.httpMethod,
              Self.isAllowed(next, method: method) else {
            completionHandler(nil)
            return
        }
        var request = request
        request.httpShouldHandleCookies = false
        completionHandler(request)
    }
}

private final class SLWeakScriptMessageHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?

    init(target: WKScriptMessageHandler) {
        self.target = target
    }

    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage) {
        target?.userContentController(userContentController, didReceive: message)
    }
}

private final class SLImmersiveWebConfigStore {
    private let globalConfig: [String: Any]
    private let contentConfig: [String: Any]
    private let generalRule: [String: Any]
    private let siteRules: [[String: Any]]
    private let blockUrls: [String]

    init() {
        var globalConfigString: String
        var contentConfigString: String
        do {
            globalConfigString = try SLImmersiveTranslationAssets.string(.defaultConfigJSON)
            contentConfigString = try SLImmersiveTranslationAssets.string(.defaultContentConfigJSON)
        } catch {
            globalConfigString = "{}"
            contentConfigString = "{}"
        }

        self.globalConfig = Self.parseJSON(globalConfigString)
        self.contentConfig = Self.parseJSON(contentConfigString)
        self.generalRule = (contentConfig["generalRule"] as? [String: Any])
            ?? (globalConfig["generalRule"] as? [String: Any])
            ?? [:]
        self.siteRules = globalConfig["rules"] as? [[String: Any]] ?? []
        self.blockUrls = Self.stringArray(contentConfig["blockUrls"]) + Self.stringArray(globalConfig["blockUrls"])
    }

    func bridgeConfig(for url: URL?, selectorRuleIndexes: [Int], display: SLBrowserTranslationDisplay) -> [String: Any] {
        let matchedRules = matchingRules(for: url, selectorRuleIndexes: selectorRuleIndexes)
        let rules = expandedRulesWithSafeAdvanceConfig(matchedRules, display: display)
        var config: [String: Any] = [
            "excludeSelectors": unique(mergedArray("excludeSelectors", base: baseArray("excludeSelectors"), rules: rules) + mergedArray("additionalExcludeSelectors", base: baseArray("additionalExcludeSelectors"), rules: rules) + attributeExcludeSelectors(rules: rules)),
            "excludeTags": mergedArray("excludeTags", base: baseArray("excludeTags"), rules: rules),
            "inlineTags": unique(mergedArray("inlineTags", base: baseArray("inlineTags"), rules: rules) + mergedArray("additionalInlineTags", base: baseArray("additionalInlineTags"), rules: rules)),
            "allBlockTags": mergedArray("allBlockTags", base: baseArray("allBlockTags"), rules: rules),
            "stayOriginalSelectors": unique(mergedArray("stayOriginalSelectors", base: baseArray("stayOriginalSelectors"), rules: rules) + mergedArray("additionalStayOriginalSelectors", base: baseArray("additionalStayOriginalSelectors"), rules: rules)),
            "stayOriginalTags": unique(mergedArray("stayOriginalTags", base: baseArray("stayOriginalTags"), rules: rules) + mergedArray("additionalStayOriginalTags", base: baseArray("additionalStayOriginalTags"), rules: rules)),
            "extraInlineSelectors": unique(mergedArray("extraInlineSelectors", base: baseArray("extraInlineSelectors"), rules: rules) + mergedArray("additionalInlineSelectors", base: baseArray("additionalInlineSelectors"), rules: rules)),
            "extraBlockSelectors": mergedArray("extraBlockSelectors", base: baseArray("extraBlockSelectors"), rules: rules),
            "atomicBlockSelectors": mergedArray("atomicBlockSelectors", base: baseArray("atomicBlockSelectors"), rules: rules),
            "mutationExcludeSelectors": mergedArray("mutationExcludeSelectors", base: baseArray("mutationExcludeSelectors"), rules: rules),
            "mutationExcludeContainsSelectors": mergedArray("mutationExcludeContainsSelectors", base: baseArray("mutationExcludeContainsSelectors"), rules: rules),
            "mutationObserverLimitTargetSelectors": mergedArray("mutationObserverLimitTargetSelectors", base: baseArray("mutationObserverLimitTargetSelectors"), rules: rules),
            "skipDynamicMarkSelectors": mergedArray("skipDynamicMarkSelectors", base: baseArray("skipDynamicMarkSelectors"), rules: rules),
            "mainFrameSelectors": unique(mergedArray("mainFrameSelector", base: baseArray("mainFrameSelector"), rules: rules) + mergedArray("mainFrameSelectors", base: baseArray("mainFrameSelectors"), rules: rules)),
            "buildContainerSelectors": mergedArray("buildContainerSelectors", base: baseArray("buildContainerSelectors"), rules: rules),
            "skipBuildContainerSelectors": mergedArray("skipBuildContainerSelectors", base: baseArray("skipBuildContainerSelectors"), rules: rules),
            "enableSkipBuildContainer": boolValue(lastValue("enableSkipBuildContainer", rules: rules) ?? generalRule["enableSkipBuildContainer"]) ?? false,
            "bodyRuleSelectors": bodyRuleSelectors(rules: rules),
            "likePreSelectors": mergedArray("likePreSelectors", base: baseArray("likePreSelectors"), rules: rules),
            "additionalSelectors": unique(mergedArray("selectors", base: baseArray("selectors"), rules: rules) + mergedArray("additionalSelectors", base: baseArray("additionalSelectors"), rules: rules)),
            "excludeSelectorsRegexes": mergedStringArrayDictionary("excludeSelectorsRegexes", rules: rules),
            "skipTrailTextRegexes": mergedArray("skipTrailTextRegex", base: baseArray("skipTrailTextRegex"), rules: rules),
            "paragraphMinTextCount": intValue(firstValue("paragraphMinTextCount", rules: rules) ?? generalRule["paragraphMinTextCount"]) ?? 2,
            "paragraphMinWordCount": intValue(firstValue("paragraphMinWordCount", rules: rules) ?? generalRule["paragraphMinWordCount"]) ?? 1,
            "blockMinTextCount": intValue(firstValue("blockMinTextCount", rules: rules) ?? generalRule["blockMinTextCount"]) ?? 8,
            "blockMinWordCount": intValue(firstValue("blockMinWordCount", rules: rules) ?? generalRule["blockMinWordCount"]) ?? 2,
            "mainFrameMinTextCount": intValue(lastValue("mainFrameMinTextCount", rules: rules) ?? generalRule["mainFrameMinTextCount"]) ?? 0,
            "mainFrameMinWordCount": intValue(lastValue("mainFrameMinWordCount", rules: rules) ?? generalRule["mainFrameMinWordCount"]) ?? 0,
            "domCheckTimeout": intValue(lastValue("domCheckTimeout", rules: rules) ?? generalRule["domCheckTimeout"]) ?? 700,
            "domReadyDetectTimeout": intValue(globalConfig["domReadyDetectTimeout"] ?? contentConfig["domReadyDetectTimeout"]) ?? 3000,
            "waitForSelectors": mergedArray("waitForSelectors", base: baseArray("waitForSelectors"), rules: rules),
            "waitForSelectorsTimeout": intValue(lastValue("waitForSelectorsTimeout", rules: rules) ?? generalRule["waitForSelectorsTimeout"]) ?? 700,
            "shadowRootSelectors": mergedArray("shadowRootSelectors", base: baseArray("shadowRootSelectors"), rules: rules),
            "longBuildPageLength": intValue(lastValue("longBuildPageLength", rules: rules) ?? generalRule["longBuildPageLength"]) ?? 50,
            "longBuildDomLength": intValue(lastValue("longBuildDomLength", rules: rules) ?? generalRule["longBuildDomLength"]) ?? 3000,
            "isTransformPreTagNewLine": boolValue(lastValue("isTransformPreTagNewLine", rules: rules) ?? generalRule["isTransformPreTagNewLine"]) ?? false,
            "forceFormatPre": boolValue(lastValue("forceFormatPre", rules: rules) ?? generalRule["forceFormatPre"]) ?? false,
            "targetWrapperTag": stringValue(lastValue("targetWrapperTag", rules: rules) ?? generalRule["targetWrapperTag"]) ?? "span",
            "enableRichTranslate": boolValue(lastValue("enableRichTranslate", rules: rules)) ?? true,
            "sameLangCheck": boolValue(globalConfig["sameLangCheck"] ?? contentConfig["sameLangCheck"]) ?? true,
            "rtlLanguages": Self.stringArray(globalConfig["rtlLanguages"] ?? contentConfig["rtlLanguages"]).isEmpty ? ["ar", "arc", "az", "dv", "he", "ckb", "fa", "ur", "ug"] : Self.stringArray(globalConfig["rtlLanguages"] ?? contentConfig["rtlLanguages"]),
            "translationRetryCount": 1,
            "translationMode": display.fallbackMode,
            "dynamicDebounceMs": 120,
            "pageChunkSize": 80,
            "preferLeafParagraphs": false,
            "replaceTextOnly": false,
            "uiChromeMaxTextLength": 64,
            "uiChromeMaxWordCount": 7,
            "matchedRuleCount": matchedRules.count,
            "matchedRuleIds": matchedRules.compactMap { $0["id"] as? String },
            "interpretedAdvanceRuleCount": max(0, rules.count - matchedRules.count),
            "matchedSelectorRuleIndexes": selectorRuleIndexes,
        ]

        if let observeUrlChange = boolValue(lastValue("observeUrlChange", rules: rules) ?? generalRule["observeUrlChange"]) {
            config["observeUrlChange"] = observeUrlChange
        }
        if let urlChangeDelay = intValue(lastValue("urlChangeDelay", rules: rules) ?? generalRule["urlChangeDelay"]) {
            config["urlChangeDelay"] = urlChangeDelay
        }

        let mutationConfig = mergedDictionary("mutationConfig",
                                              base: generalRule["mutationConfig"] as? [String: Any] ?? [:],
                                              rules: rules)
        if !mutationConfig.isEmpty {
            config["mutationConfig"] = mutationConfig
        }

        let preTranslateLimiter = mergedDictionary("preTranslateLimiter",
                                                   base: generalRule["preTranslateLimiter"] as? [String: Any] ?? [:],
                                                   rules: rules)
        if !preTranslateLimiter.isEmpty {
            config["preTranslateLimiter"] = preTranslateLimiter
        }

        if let wrapperPrefix = stringValue(lastValue("wrapperPrefix", rules: rules) ?? generalRule["wrapperPrefix"]) {
            config["wrapperPrefix"] = wrapperPrefix
        }

        let css = additionalCSS(rules: rules)
        if !css.isEmpty {
            config["additionalCSS"] = css
        }
        return config
    }

    func selectorRuleDescriptors(for url: URL?) -> [[String: Any]] {
        siteRules.enumerated().compactMap { index, rule in
            let selectorMatches = unique(stringValues(rule, matching: "selectorMatches"))
            guard !selectorMatches.isEmpty else { return nil }
            guard isRuleURLAllowed(rule, url: url, requireURLMatchWhenPresent: true) else { return nil }

            let selectorExcludeMatches = unique(
                stringValues(rule, matching: "selectorExcludeMatches")
                + stringValues(rule, matching: "excludeSelectorMatches")
            )
            var descriptor: [String: Any] = [
                "index": index,
                "selectorMatches": selectorMatches,
            ]
            if !selectorExcludeMatches.isEmpty {
                descriptor["selectorExcludeMatches"] = selectorExcludeMatches
            }
            if let id = rule["id"] as? String {
                descriptor["id"] = id
            }
            return descriptor
        }
    }

    func isBlockedURL(_ url: URL) -> Bool {
        let absoluteString = url.absoluteString
        return blockUrls.contains { matchGlob($0, absoluteString) }
    }

    private func matchingRules(for url: URL?, selectorRuleIndexes: [Int]) -> [[String: Any]] {
        let selectorIndexSet = Set(selectorRuleIndexes)
        return siteRules.enumerated().compactMap { index, rule in
            if isURLMatchedRule(rule, url: url) {
                return rule
            }
            if selectorIndexSet.contains(index),
               isRuleURLAllowed(rule, url: url, requireURLMatchWhenPresent: true) {
                return rule
            }
            return nil
        }
    }

    private func expandedRulesWithSafeAdvanceConfig(_ matchedRules: [[String: Any]], display: SLBrowserTranslationDisplay) -> [[String: Any]] {
        var result = safeAdvanceConfigRules(from: generalRule, display: display)
        for rule in matchedRules {
            result.append(rule)
            result.append(contentsOf: safeAdvanceConfigRules(from: rule, display: display))
        }
        return result
    }

    private func safeAdvanceConfigRules(from rule: [String: Any], display: SLBrowserTranslationDisplay) -> [[String: Any]] {
        var result: [[String: Any]] = []
        for item in dictionaryArrayValues(rule, matching: "advanceMergeConfig") {
            guard let condition = stringValue(item["condition"]),
                  conditionMatches(condition, display: display),
                  var advanceConfig = item["advanceConfig"] as? [String: Any] else {
                continue
            }

            if let generalAdvance = advanceConfig["generalRule"] as? [String: Any] {
                result.append(generalAdvance)
            }
            advanceConfig.removeValue(forKey: "generalRule")
            if !advanceConfig.isEmpty {
                result.append(advanceConfig)
            }
        }
        return result
    }

    private func conditionMatches(_ rawCondition: String, display: SLBrowserTranslationDisplay) -> Bool {
        rawCondition
            .components(separatedBy: "||")
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .contains { orClause in
                !orClause.isEmpty && orClause
                    .components(separatedBy: "&&")
                    .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
                    .allSatisfy { conditionAtomMatches($0, display: display) }
            }
    }

    private func conditionAtomMatches(_ rawAtom: String, display: SLBrowserTranslationDisplay) -> Bool {
        let atom = rawAtom
            .trimmingCharacters(in: CharacterSet(charactersIn: "() "))
            .trimmingCharacters(in: .whitespacesAndNewlines)
        if atom == "true" { return true }
        if atom == "false" { return false }

        for op in ["==", "!="] {
            guard let range = atom.range(of: op) else { continue }
            let key = String(atom[..<range.lowerBound]).trimmingCharacters(in: .whitespacesAndNewlines)
            let expected = normalizedConditionValue(String(atom[range.upperBound...]))
            guard let actual = advanceConditionValue(for: key, display: display) else { return false }
            return op == "==" ? actual == expected : actual != expected
        }
        return false
    }

    private func advanceConditionValue(for key: String, display: SLBrowserTranslationDisplay) -> String? {
        switch key {
        case "translationMode":
            return display.userscriptMode
        case "translationService",
             "inputTranslationService",
             "mouseHoverTranslationService",
             "clientImageTranslationService",
             "subtitleTranslateService":
            return "bing"
        case "platform":
            return "imtIOS"
        case "isMobile":
            return "true"
        case "isSteam":
            return "false"
        default:
            return nil
        }
    }

    private func normalizedConditionValue(_ rawValue: String) -> String {
        rawValue
            .trimmingCharacters(in: CharacterSet(charactersIn: "\"' "))
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private func isURLMatchedRule(_ rule: [String: Any], url: URL?) -> Bool {
        guard let url else { return false }
        guard stringValues(rule, matching: "selectorMatches").isEmpty else { return false }
        let matches = Self.stringArray(rule["matches"])
        guard !matches.isEmpty else { return false }
        return isRuleURLAllowed(rule, url: url, requireURLMatchWhenPresent: true)
    }

    private func isRuleURLAllowed(_ rule: [String: Any],
                                  url: URL?,
                                  requireURLMatchWhenPresent: Bool) -> Bool {
        let matches = Self.stringArray(rule["matches"])
        if let url {
            let absoluteString = url.absoluteString
            if !matches.isEmpty && !matches.contains(where: { matchGlob($0, absoluteString) }) {
                return false
            }
            let excludes = Self.stringArray(rule["excludeMatches"])
            if excludes.contains(where: { matchGlob($0, absoluteString) }) {
                return false
            }
            return true
        }
        return !requireURLMatchWhenPresent || matches.isEmpty
    }

    private func mergedArray(_ key: String, base: [String], rules: [[String: Any]]) -> [String] {
        var result = base
        for rule in rules {
            let exact = Self.stringArray(rule[key])
            if !exact.isEmpty { result = exact }
            for rawKey in rule.keys.sorted() {
                guard let value = rule[rawKey] else { continue }
                if isOperationKey(rawKey, key: key, operation: "replace") {
                    result = Self.stringArray(value)
                } else if isOperationKey(rawKey, key: key, operation: "add") {
                    result.append(contentsOf: Self.stringArray(value))
                } else if isOperationKey(rawKey, key: key, operation: "remove") {
                    let removals = Set(Self.stringArray(value))
                    result.removeAll { removals.contains($0) }
                }
            }
        }
        return unique(result)
    }

    private func mergedStringArrayDictionary(_ key: String, rules: [[String: Any]]) -> [String: [String]] {
        var result = stringArrayDictionary(generalRule[key])
        for rule in rules {
            if let exact = stringArrayDictionaryIfPresent(rule[key]) {
                result = exact
            }
            for rawKey in rule.keys.sorted() {
                guard let value = rule[rawKey] else { continue }
                if isOperationKey(rawKey, key: key, operation: "replace") {
                    result = stringArrayDictionary(value)
                } else if isOperationKey(rawKey, key: key, operation: "add") {
                    for (selector, patterns) in stringArrayDictionary(value) {
                        result[selector] = unique((result[selector] ?? []) + patterns)
                    }
                } else if isOperationKey(rawKey, key: key, operation: "remove") {
                    let removals = stringArrayDictionary(value)
                    if removals.isEmpty {
                        Self.stringArray(value).forEach { result.removeValue(forKey: $0) }
                    } else {
                        for (selector, patterns) in removals {
                            guard !patterns.isEmpty else {
                                result.removeValue(forKey: selector)
                                continue
                            }
                            let removedPatterns = Set(patterns)
                            result[selector]?.removeAll { removedPatterns.contains($0) }
                        }
                    }
                }
            }
        }
        return result
    }

    private func mergedDictionary(_ key: String, base: [String: Any], rules: [[String: Any]]) -> [String: Any] {
        var result = base
        for rule in rules {
            if let exact = rule[key] as? [String: Any] {
                result = exact
            }
            for rawKey in rule.keys.sorted() {
                guard let value = rule[rawKey] else { continue }
                if isOperationKey(rawKey, key: key, operation: "replace"),
                   let dict = value as? [String: Any] {
                    result = dict
                } else if isOperationKey(rawKey, key: key, operation: "add"),
                          let dict = value as? [String: Any] {
                    for (entryKey, entryValue) in dict {
                        result[entryKey] = entryValue
                    }
                } else if isOperationKey(rawKey, key: key, operation: "remove") {
                    for entryKey in Self.stringArray(value) {
                        result.removeValue(forKey: entryKey)
                    }
                }
            }
        }
        return result
    }

    private func bodyRuleSelectors(rules: [[String: Any]]) -> [String] {
        var selectors: [String] = []
        for dict in [generalRule] + rules {
            for bodyRule in dictionaryValues(dict, matching: "bodyRule") {
                if boolValue(bodyRule["enable"]) == false { continue }
                selectors.append(contentsOf: Self.stringArray(bodyRule["bodySelector"]))
                selectors.append(contentsOf: Self.stringArray(bodyRule["articleSelector"]))
            }
        }
        return unique(selectors)
    }

    private func additionalCSS(rules: [[String: Any]]) -> String {
        var chunks = stringValues(generalRule, matching: "injectedCss")
        chunks.append(contentsOf: stringValues(generalRule, matching: "additionalInjectedCss"))
        chunks.append(contentsOf: globalStylesCSSValues(generalRule, matching: "globalStyles"))
        chunks.append(contentsOf: attributeStylesCSSValues(generalRule, matching: "initialGlobalAttributes"))
        chunks.append(contentsOf: attributeStylesCSSValues(generalRule, matching: "globalAttributes"))
        chunks.append(contentsOf: attributeStylesCSSValues(generalRule, matching: "initialSelectorGlobalAttributes"))
        for rule in rules {
            chunks.append(contentsOf: stringValues(rule, matching: "injectedCss"))
            chunks.append(contentsOf: stringValues(rule, matching: "additionalInjectedCss"))
            chunks.append(contentsOf: globalStylesCSSValues(rule, matching: "globalStyles"))
            chunks.append(contentsOf: attributeStylesCSSValues(rule, matching: "initialGlobalAttributes"))
            chunks.append(contentsOf: attributeStylesCSSValues(rule, matching: "globalAttributes"))
            chunks.append(contentsOf: attributeStylesCSSValues(rule, matching: "initialSelectorGlobalAttributes"))
        }
        return chunks.joined(separator: "\n")
    }

    private func dictionaryArrayValues(_ dict: [String: Any], matching key: String) -> [[String: Any]] {
        dict.keys.sorted().flatMap { rawKey -> [[String: Any]] in
            guard rawKey == key || isOperationKey(rawKey, key: key, operation: "add") || isOperationKey(rawKey, key: key, operation: "replace") else {
                return []
            }
            if let values = dict[rawKey] as? [[String: Any]] {
                return values
            }
            if let value = dict[rawKey] as? [String: Any] {
                return [value]
            }
            return []
        }
    }

    private func dictionaryValues(_ dict: [String: Any], matching key: String) -> [[String: Any]] {
        dict.keys.sorted().compactMap { rawKey -> [String: Any]? in
            guard rawKey == key || isOperationKey(rawKey, key: key, operation: "add") || isOperationKey(rawKey, key: key, operation: "replace") else {
                return nil
            }
            return dict[rawKey] as? [String: Any]
        }
    }

    private func stringArrayDictionaryIfPresent(_ value: Any?) -> [String: [String]]? {
        guard value != nil else { return nil }
        return stringArrayDictionary(value)
    }

    private func stringArrayDictionary(_ value: Any?) -> [String: [String]] {
        guard let dict = value as? [String: Any] else { return [:] }
        var result: [String: [String]] = [:]
        for (key, rawValue) in dict {
            let strings = Self.stringArray(rawValue)
            if !strings.isEmpty {
                result[key] = strings
            }
        }
        return result
    }

    private func stringValues(_ dict: [String: Any], matching key: String) -> [String] {
        dict.keys.sorted().flatMap { rawKey -> [String] in
            guard rawKey == key || isOperationKey(rawKey, key: key, operation: "add") || isOperationKey(rawKey, key: key, operation: "replace") else {
                return []
            }
            return Self.stringArray(dict[rawKey])
        }
    }

    private func globalStylesCSS(_ value: Any?) -> [String] {
        guard let styles = value as? [String: Any] else { return [] }
        return styles.keys.sorted().compactMap { selector in
            if selector == "css", let css = styles[selector] as? String { return css }
            guard let body = styles[selector] as? String else { return nil }
            return "\(selector){\(body)}"
        }
    }

    private func globalStylesCSSValues(_ dict: [String: Any], matching key: String) -> [String] {
        dictionaryValues(dict, matching: key).flatMap { globalStylesCSS($0) }
    }

    private func attributeStylesCSSValues(_ dict: [String: Any], matching key: String) -> [String] {
        dictionaryValues(dict, matching: key).flatMap { value in
            value.keys.sorted().compactMap { selector in
                guard let attrs = value[selector] as? [String: Any],
                      let style = attrs["style"] as? String,
                      !style.isEmpty else { return nil }
                return "\(selector){\(style)}"
            }
        }
    }

    private func attributeExcludeSelectors(rules: [[String: Any]]) -> [String] {
        var result: [String] = []
        for dict in [generalRule] + rules {
            for key in ["initialGlobalAttributes", "globalAttributes", "initialSelectorGlobalAttributes"] {
                for value in dictionaryValues(dict, matching: key) {
                    for selector in value.keys.sorted() {
                        guard let attrs = value[selector] as? [String: Any] else { continue }
                        let translate = (attrs["translate"] as? String)?.lowercased()
                        let className = attrs["class"] as? String
                        if translate == "no" || className == "notranslate" {
                            result.append(selector)
                        }
                    }
                }
            }
        }
        return result
    }

    private func baseArray(_ key: String) -> [String] {
        Self.stringArray(generalRule[key])
    }

    private func firstValue(_ key: String, rules: [[String: Any]]) -> Any? {
        rules.compactMap { directOrReplacementValue($0, key: key) }.first
    }

    private func lastValue(_ key: String, rules: [[String: Any]]) -> Any? {
        rules.reversed().compactMap { directOrReplacementValue($0, key: key) }.first
    }

    private func lastDictionary(_ key: String, rules: [[String: Any]]) -> [String: Any]? {
        rules.reversed().compactMap { directOrReplacementValue($0, key: key) as? [String: Any] }.first
    }

    private func directOrReplacementValue(_ dict: [String: Any], key: String) -> Any? {
        if let value = dict[key] {
            return value
        }
        for rawKey in dict.keys.sorted() where isOperationKey(rawKey, key: key, operation: "replace") {
            return dict[rawKey]
        }
        return nil
    }

    private func isOperationKey(_ rawKey: String, key: String, operation: String) -> Bool {
        let prefix = "\(key).\(operation)"
        return rawKey == prefix || rawKey.hasPrefix("\(prefix).") || rawKey.hasPrefix("\(prefix)_")
    }

    private func unique(_ values: [String]) -> [String] {
        var seen = Set<String>()
        return values.filter { seen.insert($0).inserted }
    }

    private func matchGlob(_ pattern: String, _ value: String) -> Bool {
        let regexPattern = pattern.replacingOccurrences(of: "*", with: ".*")
        do {
            let regex = try NSRegularExpression(pattern: regexPattern, options: .caseInsensitive)
            let range = NSRange(location: 0, length: value.utf16.count)
            return regex.firstMatch(in: value, options: [], range: range) != nil
        } catch {
            return value.localizedCaseInsensitiveContains(pattern)
        }
    }

    private static func parseJSON(_ string: String) -> [String: Any] {
        guard let data = string.data(using: .utf8),
              let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            return [:]
        }
        return object
    }

    private static func stringArray(_ value: Any?) -> [String] {
        if let strings = value as? [String] { return strings }
        if let string = value as? String { return [string] }
        if let values = value as? [Any] { return values.compactMap { $0 as? String } }
        return []
    }

    private func stringValue(_ value: Any?) -> String? {
        value as? String
    }

    private func intValue(_ value: Any?) -> Int? {
        if let int = value as? Int { return int }
        if let number = value as? NSNumber { return number.intValue }
        if let string = value as? String { return Int(string) }
        return nil
    }

    private func boolValue(_ value: Any?) -> Bool? {
        if let bool = value as? Bool { return bool }
        if let number = value as? NSNumber { return number.boolValue }
        if let string = value as? String { return Bool(string) }
        return nil
    }
}

enum SLExternalWebTranslationError: LocalizedError {
    case webViewReleased
    case documentChanged
    case blockedURL
    case bridgeInjectionFailed
    case assetSerializationFailed
    case assetLoadFailed(String)
    case configSerializationFailed
    case productModalPatchFailed
    case legacyServicePatchFailed
    case pageReadinessTimedOut
    case completionTimedOut
    case restoreTimedOut
    case providerUnavailable
    case noTranslatableText
    case alreadyTargetLanguage
    case unexpectedStatus(String)

    var errorDescription: String? {
        switch self {
        case .webViewReleased:
            return "网页容器已释放，请重试"
        case .documentChanged:
            return "网页已切换"
        case .blockedURL:
            return "当前网页被翻译规则标记为不应翻译"
        case .bridgeInjectionFailed:
            return "沉浸式翻译脚本注入后未生效"
        case .assetSerializationFailed:
            return "沉浸式翻译资源序列化失败"
        case .assetLoadFailed(let fileName):
            return "沉浸式翻译资源读取失败：\(fileName)"
        case .configSerializationFailed:
            return "沉浸式翻译规则注入失败"
        case .productModalPatchFailed:
            return "沉浸式翻译弹窗保护与当前资源版本不匹配"
        case .legacyServicePatchFailed:
            return "沉浸式翻译服务设置与当前资源版本不匹配"
        case .pageReadinessTimedOut:
            return "网页仍在加载，请等待页面打开后重试"
        case .completionTimedOut:
            return "已发起翻译，但暂未检测到完成回调"
        case .restoreTimedOut:
            return "网页仍在恢复原文，请稍后重试"
        case .providerUnavailable:
            return "网页翻译服务暂不可用，请重试"
        case .noTranslatableText:
            return "当前网页没有可翻译的文字"
        case .alreadyTargetLanguage:
            return "网页已是所选语言"
        case .unexpectedStatus(let status):
            return "沉浸式翻译状态异常：\(status)"
        }
    }

}

private enum SLImmersiveTranslationAsset: String, CaseIterable {
    case originalBridgeShimJavaScript = "sl_imt_original_bridge_shim"
    case originalUserscriptJavaScript = "sl_imt_original_userscript"
    case bridgeJavaScript = "sl_imt_fallback_bridge"
    case themeCSS = "sl_imt_theme"
    case defaultConfigJSON = "sl_imt_default_config"
    case defaultContentConfigJSON = "sl_imt_default_content_config"

    var fileExtension: String {
        switch self {
        case .themeCSS:
            return "css"
        case .defaultConfigJSON, .defaultContentConfigJSON:
            return "json"
        case .originalBridgeShimJavaScript, .originalUserscriptJavaScript, .bridgeJavaScript:
            return "js"
        }
    }

    var fileName: String {
        "\(rawValue).\(fileExtension)"
    }
}

private enum SLImmersiveTranslationAssets {
    private static var cache: [SLImmersiveTranslationAsset: String] = [:]
    private static let cacheLock = NSLock()

    static func string(_ asset: SLImmersiveTranslationAsset) throws -> String {
        cacheLock.lock()
        if let cached = cache[asset] {
            cacheLock.unlock()
            return cached
        }
        cacheLock.unlock()

        let bundles = [Bundle(for: SLExternalWebTranslationCoordinator.self), Bundle.main]
        let url = bundles.lazy.compactMap { host in
            host.url(forResource: "ReedBrowserTranslationResources", withExtension: "bundle")
                .flatMap(Bundle.init(url:))
                .flatMap { $0.url(forResource: asset.rawValue, withExtension: asset.fileExtension) }
        }.first

        guard let url else {
            throw SLExternalWebTranslationError.assetLoadFailed(asset.fileName)
        }

        do {
            let value = try String(contentsOf: url, encoding: .utf8)
            cacheLock.lock()
            cache[asset] = value
            cacheLock.unlock()
            return value
        } catch {
            throw SLExternalWebTranslationError.assetLoadFailed(asset.fileName)
        }
    }
}
