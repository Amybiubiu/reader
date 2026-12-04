import ExpoModulesCore
import UIKit
import WebKit

public final class ReedBrowserTranslationModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ReedBrowserTranslation")
    Constant("supportsPageDrag") { true }
    Constant("supportsPageFocus") { true }
    Constant("supportsTranslationDisplay") { true }

    View(ReedBrowserTranslationView.self) {
      Events("onPageDrag")
      Prop("interfaceLanguage") { (view: ReedBrowserTranslationView, language: String?) in
        view.interfaceLanguage = language
      }
      Prop("tracksPageDrag") { (view: ReedBrowserTranslationView, tracks: Bool) in
        view.setPageDragEnabled(tracks)
      }
      Prop("focusAllowed") { (view: ReedBrowserTranslationView, allowed: Bool) in
        if !allowed { view.endEditing(true) }
      }
      AsyncFunction("translate") { (view: ReedBrowserTranslationView, url: String, targetLanguage: String, promise: Promise) in
        view.translate(url: url, targetLanguage: targetLanguage, display: .bilingual, promise: promise)
      }
      AsyncFunction("translateWithDisplay") { (view: ReedBrowserTranslationView, url: String, targetLanguage: String, display: String, promise: Promise) in
        guard let display = SLBrowserTranslationDisplay(rawValue: display) else {
          promise.reject("E_TRANSLATION_DISPLAY", "无法应用翻译显示方式")
          return
        }
        view.translate(url: url, targetLanguage: targetLanguage, display: display, promise: promise)
      }
      AsyncFunction("restore") { (view: ReedBrowserTranslationView, url: String, promise: Promise) in
        view.restore(url: url, promise: promise)
      }
      AsyncFunction("reset") { (view: ReedBrowserTranslationView) in
        view.reset()
      }
    }
  }
}

final class ReedBrowserTranslationView: ExpoView, UIGestureRecognizerDelegate {
  var interfaceLanguage: String?
  let onPageDrag = EventDispatcher()
  private let pagePan = UIPanGestureRecognizer()
  private weak var webView: WKWebView?
  private var translator: SLExternalWebTranslationCoordinator?
  private var pending: Promise?
  private var operation = 0

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    pagePan.delegate = self
    pagePan.maximumNumberOfTouches = 1
    pagePan.cancelsTouchesInView = false
    pagePan.isEnabled = false
    pagePan.addTarget(self, action: #selector(reportPageDrag(_:)))
    addGestureRecognizer(pagePan)
  }

  func setPageDragEnabled(_ enabled: Bool) {
    if pagePan.isEnabled != enabled { pagePan.isEnabled = enabled }
  }

  override func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
    guard gestureRecognizer === pagePan else { return super.gestureRecognizerShouldBegin(gestureRecognizer) }
    let velocity = pagePan.velocity(in: self)
    return -velocity.y > abs(velocity.x) * 1.25
  }

  func gestureRecognizer(
    _ gestureRecognizer: UIGestureRecognizer,
    shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer
  ) -> Bool {
    // Leave the original WebKit scroll and its inertia in charge of the document.
    guard let scroll = otherGestureRecognizer.view as? UIScrollView, scroll.isDescendant(of: self) else { return false }
    return otherGestureRecognizer === scroll.panGestureRecognizer
  }

  @objc private func reportPageDrag(_ pan: UIPanGestureRecognizer) {
    let phase: String
    switch pan.state {
    case .began: phase = "begin"
    case .changed: phase = "move"
    case .ended: phase = "end"
    case .cancelled: phase = "cancel"
    default: return
    }
    onPageDrag(["phase": phase, "distance": -pan.translation(in: self).y, "velocity": -pan.velocity(in: self).y])
  }

  deinit {
    pending?.reject("E_TRANSLATION_CANCELLED", "网页已关闭")
  }

  func translate(url: String, targetLanguage: String, display: SLBrowserTranslationDisplay, promise: Promise) {
    guard let language = SLBrowserTranslationLanguage(rawValue: targetLanguage) else {
      promise.reject("E_TRANSLATION_LANGUAGE", "暂不支持所选翻译语言")
      return
    }
    guard let translator = begin(url: url, allowsLoadingDocument: true, promise: promise),
          let expected = URL(string: url) else { return }
    translator.interfaceLanguage = interfaceLanguage
    let id = operation
    translator.translateCurrentPage(to: language, display: display, expectedURL: expected) { [weak self] status in
      guard let self, self.operation == id else { return }
      switch status {
      case .initiated: break
      case .completed: self.finish(.success(()))
      case .failed(let error): self.finish(.failure(error))
      }
    }
  }

  func restore(url: String, promise: Promise) {
    guard let translator = begin(url: url, promise: promise) else { return }
    let id = operation
    translator.restoreOriginalContent { [weak self] result in
      guard let self, self.operation == id else { return }
      self.finish(result)
    }
  }

  func reset() {
    operation += 1
    pending?.reject("E_TRANSLATION_CANCELLED", "网页已切换")
    pending = nil
    translator?.resetTranslationState()
  }

  private func begin(
    url: String,
    allowsLoadingDocument: Bool = false,
    promise: Promise
  ) -> SLExternalWebTranslationCoordinator? {
    guard pending == nil else {
      promise.reject("E_TRANSLATION_BUSY", "正在翻译")
      return nil
    }
    guard let expected = URL(string: url) else {
      promise.reject("E_TRANSLATION_CANCELLED", "网页已切换")
      return nil
    }
    guard let browser = Self.browser(in: self) else {
      promise.reject("E_TRANSLATION_PAGE_LOADING", "网页仍在加载，请稍后再试")
      return nil
    }
    guard allowsLoadingDocument || browser.url.flatMap(Self.document) == Self.document(expected) else {
      promise.reject("E_TRANSLATION_CANCELLED", "网页已切换")
      return nil
    }
    if webView !== browser || translator == nil {
      webView = browser
      translator = SLExternalWebTranslationCoordinator(webView: browser, userAgentProvider: Self.engineUserAgent)
    }
    operation += 1
    pending = promise
    return translator
  }

  private func finish(_ result: Result<Void, Error>) {
    let promise = pending
    pending = nil
    switch result {
    case .success: promise?.resolve(nil)
    case .failure(let error):
      if let translationError = error as? SLExternalWebTranslationError,
         case .alreadyTargetLanguage = translationError {
        promise?.reject("E_TRANSLATION_ALREADY_TARGET", translationError.localizedDescription)
      } else if let translationError = error as? SLExternalWebTranslationError,
                case .pageReadinessTimedOut = translationError {
        promise?.reject("E_TRANSLATION_PAGE_LOADING", translationError.localizedDescription)
      } else if let translationError = error as? SLExternalWebTranslationError,
                case .documentChanged = translationError {
        promise?.reject("E_TRANSLATION_CANCELLED", translationError.localizedDescription)
      } else {
        promise?.reject("E_TRANSLATION_FAILED", error.localizedDescription)
      }
    }
  }

  private static func browser(in view: UIView) -> WKWebView? {
    if let browser = view as? WKWebView { return browser }
    for child in view.subviews {
      if let browser = browser(in: child) { return browser }
    }
    return nil
  }

  private static func document(_ url: URL) -> URL? {
    var parts = URLComponents(url: url, resolvingAgainstBaseURL: false)
    parts?.fragment = nil
    if parts?.path.isEmpty == true { parts?.path = "/" }
    return parts?.url
  }

  private static func engineUserAgent() -> String {
    let device = UIDevice.current
    let os = device.systemVersion.replacingOccurrences(of: ".", with: "_")
    let safariVersion = device.systemVersion.split(separator: ".").prefix(2).joined(separator: ".")
    let platform = device.userInterfaceIdiom == .pad ? "iPad; CPU OS \(os) like Mac OS X"
      : "iPhone; CPU iPhone OS \(os) like Mac OS X"
    return "Mozilla/5.0 (\(platform)) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/\(safariVersion) Mobile/15E148 Safari/604.1 ImtiOS/2.3.2"
  }
}
