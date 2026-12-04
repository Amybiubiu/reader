import CoreText
import ExpoModulesCore
import UIKit

struct ReaderTextDocument: Record {
  @Field var paragraphs: [String] = []
  @Field var color: UIColor? = nil
  @Field var size: CGFloat = 16
  @Field var lineHeight: CGFloat = 27.52
  @Field var paragraphSpacing: CGFloat = 20
  @Field var language: String = "zh-CN"
  @Field var serif = false
  @Field var fontStyle: String? = nil
  @Field var chineseSerifLoaded = false
  @Field var selectable = true
}

public final class ReedReaderTextModule: Module {
  private lazy var pullRefreshImpact = UIImpactFeedbackGenerator(style: .medium)

  public func definition() -> ModuleDefinition {
    Name("ReedReaderText")
    Constant("available") { true }
    Constant("keyboardDockAvailable") { true }
    Constant("supportsReadingFontStyles") { true }

    AsyncFunction("preparePullRefreshFeedback") { [weak self] () -> Void in
      self?.pullRefreshImpact.prepare()
    }.runOnQueue(.main)

    AsyncFunction("pullRefreshFeedback") { [weak self] () -> Void in
      self?.pullRefreshImpact.impactOccurred()
    }.runOnQueue(.main)

    View(ReedReaderTextView.self) {
      Events("onContentHeightChange", "onArticleDoubleTap")
      Prop("document") { (view: ReedReaderTextView, document: ReaderTextDocument) in
        view.setDocument(document)
      }
    }

    View(ReedKeyboardDockView.self) {
      ViewName("KeyboardDock")
    }
  }
}

final class ReedKeyboardDockView: ExpoView {
  private let dock = UIView()

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    // Leave Fabric's child frames in their own full-height coordinate space while UIKit moves that space.
    dock.translatesAutoresizingMaskIntoConstraints = false
    addSubview(dock)
    NSLayoutConstraint.activate([
      dock.leadingAnchor.constraint(equalTo: leadingAnchor),
      dock.trailingAnchor.constraint(equalTo: trailingAnchor),
      dock.heightAnchor.constraint(equalTo: heightAnchor),
      dock.bottomAnchor.constraint(equalTo: keyboardLayoutGuide.topAnchor)
    ])
  }

  override func mountChildComponentView(_ childComponentView: UIView, index: Int) {
    dock.insertSubview(childComponentView, at: index)
  }

  override func unmountChildComponentView(_ childComponentView: UIView, index: Int) {
    childComponentView.endEditing(true)
    childComponentView.removeFromSuperview()
  }

  override func willMove(toWindow newWindow: UIWindow?) {
    if newWindow == nil { dock.endEditing(true) }
    super.willMove(toWindow: newWindow)
  }

  override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
    let hit = super.hitTest(point, with: event)
    return hit === self || hit === dock ? nil : hit
  }
}

private final class SelectableReaderTextView: UITextView {
  override func copy(_ sender: Any?) {
    guard let range = selectedTextRange, !range.isEmpty, let selection = text(in: range) else {
      super.copy(sender)
      return
    }
    UIPasteboard.general.string = selection.replacingOccurrences(of: "\n", with: "\n\n")
      .replacingOccurrences(of: "\u{2028}", with: "\n")
  }
}

final class ReedReaderTextView: ExpoView, UIGestureRecognizerDelegate {
  let onContentHeightChange = EventDispatcher()
  let onArticleDoubleTap = EventDispatcher()
  private let reader: SelectableReaderTextView
  private var measuredWidth: CGFloat = 0
  private var measuredHeight: CGFloat = 0
  private var needsMeasurement = true
  private var baselineCompensation: CGFloat = 0
  private var document: ReaderTextDocument?
  private lazy var doubleTap = UITapGestureRecognizer(target: self, action: #selector(handleDoubleTap(_:)))

  required init(appContext: AppContext? = nil) {
    if #available(iOS 16.0, *) {
      reader = SelectableReaderTextView(usingTextLayoutManager: true)
    } else {
      reader = SelectableReaderTextView(frame: .zero, textContainer: nil)
    }
    super.init(appContext: appContext)
    clipsToBounds = true
    isAccessibilityElement = false

    reader.backgroundColor = .clear
    reader.isEditable = false
    reader.isSelectable = true
    reader.isScrollEnabled = false
    reader.adjustsFontForContentSizeCategory = false
    reader.dataDetectorTypes = []
    reader.contentInsetAdjustmentBehavior = .never
    reader.textContainerInset = .zero
    reader.textContainer.lineFragmentPadding = 0
    reader.accessibilityIdentifier = "native-article-text-content"
    addSubview(reader)

    doubleTap.numberOfTapsRequired = 2
    doubleTap.delegate = self
    reader.addGestureRecognizer(doubleTap)
  }

  func setDocument(_ document: ReaderTextDocument) {
    self.document = document
    reader.isSelectable = document.selectable
    doubleTap.isEnabled = document.selectable
    baselineCompensation = max(0, document.size * 0.17)
    reader.attributedText = attributedDocument(document)
    needsMeasurement = true
    setNeedsLayout()
  }

  override func traitCollectionDidChange(_ previousTraitCollection: UITraitCollection?) {
    super.traitCollectionDidChange(previousTraitCollection)
    guard let document, document.fontStyle == "sans-light", let previousTraitCollection,
          previousTraitCollection.accessibilityContrast != traitCollection.accessibilityContrast
            || previousTraitCollection.legibilityWeight != traitCollection.legibilityWeight else { return }
    setDocument(document)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    guard bounds.width > 0 else { return }
    reader.frame = CGRect(x: 0, y: -baselineCompensation, width: bounds.width, height: bounds.height + baselineCompensation)
    guard needsMeasurement || measuredWidth != bounds.width else { return }
    let fit = reader.sizeThatFits(CGSize(width: bounds.width, height: CGFloat.greatestFiniteMagnitude))
    let scale = max(1, traitCollection.displayScale)
    let height = ceil((fit.height - baselineCompensation) * scale) / scale
    guard height.isFinite, height > 0 else { return }
    needsMeasurement = false
    measuredWidth = bounds.width
    guard measuredHeight != height else { return }
    measuredHeight = height
    onContentHeightChange(["height": height])
  }

  func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
    gestureRecognizer !== doubleTap || reader.selectedRange.length == 0
  }

  func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer,
                         shouldBeRequiredToFailBy otherGestureRecognizer: UIGestureRecognizer) -> Bool {
    // Keep long-press selection, while a two-tap text recognizer waits for the article gesture.
    guard gestureRecognizer === doubleTap, let textTap = otherGestureRecognizer as? UITapGestureRecognizer,
          textTap !== doubleTap, textTap.numberOfTapsRequired == 2, let view = textTap.view else { return false }
    return view === reader || view.isDescendant(of: reader)
  }

  @objc private func handleDoubleTap(_ gesture: UITapGestureRecognizer) {
    guard gesture.state == .recognized else { return }
    let point = gesture.location(in: self)
    guard bounds.contains(point) else { return }
    onArticleDoubleTap(["x": point.x, "y": point.y])
  }

  private func attributedDocument(_ document: ReaderTextDocument) -> NSAttributedString {
    let fontSize = max(1, document.size)
    let serif = document.fontStyle.map { $0 == "serif" } ?? document.serif
    let light = document.fontStyle == "sans-light" && traitCollection.accessibilityContrast != .high
      && traitCollection.legibilityWeight != .bold
    let system = UIFont.systemFont(ofSize: fontSize, weight: light ? .light : .regular)
    let latin = serif
      ? system.fontDescriptor.withDesign(.serif).map { UIFont(descriptor: $0, size: fontSize) } ?? system
      : system
    let locale = document.language.lowercased()
    let region = locale.contains("-hk") || locale.contains("-mo") ? "HK"
      : (locale.contains("hant") || locale.contains("-tw") ? "TC" : "SC")
    let chineseFamily = "PingFang\(region)"
    let songtiFamily = region == "SC" ? "STSongti-SC-Regular" : "STSongti-TC-Regular"
    let regularChinese = "\(chineseFamily)-Regular"
    let serifFallback = document.chineseSerifLoaded ? ["NotoSerifCJKsc-Regular"] : []
    let preferredChinese = serif ? [songtiFamily] + serifFallback + [regularChinese]
      : light ? ["\(chineseFamily)-Light", regularChinese] : [regularChinese]
    let chinese = preferredChinese.lazy.compactMap { UIFont(name: $0, size: fontSize) }.first ?? latin
    let style = NSMutableParagraphStyle()
    style.lineBreakMode = .byWordWrapping
    style.lineBreakStrategy = .standard
    style.minimumLineHeight = max(1, document.lineHeight.rounded(.down))
    style.maximumLineHeight = style.minimumLineHeight
    style.paragraphSpacing = max(0, document.paragraphSpacing)
    style.usesDefaultHyphenation = locale == "en" || locale.hasPrefix("en-")

    // Soft breaks keep the source line within its paragraph, so paragraph spacing is applied only at blank lines.
    let plain = document.paragraphs.map { $0.replacingOccurrences(of: "\n", with: "\u{2028}") }.joined(separator: "\n")
    let attributed = NSMutableAttributedString(string: plain, attributes: [
      .font: latin,
      .foregroundColor: document.color ?? UIColor.label,
      .paragraphStyle: style,
      NSAttributedString.Key(kCTLanguageAttributeName as String): document.language
    ])
    applyMixedScriptTypography(to: attributed, text: plain, chinese: chinese, ideographGap: fontSize * 0.125)
    return attributed
  }

  private enum Script {
    case cjk, cjkPunctuation, latinOrDigit, other
  }

  private func script(for character: Character) -> Script {
    guard let scalar = character.unicodeScalars.first else { return .other }
    switch scalar.value {
    case 0x3400...0x9FFF, 0xF900...0xFAFF, 0x20000...0x323AF:
      return .cjk
    case 0x3000...0x303F, 0xFF01...0xFF60, 0xFFE0...0xFFE6:
      return .cjkPunctuation
    case 0x0030...0x0039, 0x0041...0x005A, 0x0061...0x007A:
      return .latinOrDigit
    case 0x00C0...0x024F where scalar.properties.isAlphabetic:
      return .latinOrDigit
    default:
      return .other
    }
  }

  private func applyMixedScriptTypography(to attributed: NSMutableAttributedString, text: String, chinese: UIFont, ideographGap: CGFloat) {
    var offset = 0
    var chineseStart: Int?
    var previous: (script: Script, range: NSRange)?
    for character in text {
      let next = script(for: character)
      let length = character.utf16.count
      let range = NSRange(location: offset, length: length)
      if next == .cjk || next == .cjkPunctuation {
        if chineseStart == nil { chineseStart = offset }
      } else if let start = chineseStart {
        attributed.addAttribute(.font, value: chinese, range: NSRange(location: start, length: offset - start))
        chineseStart = nil
      }
      if let previous, (previous.script == .cjk && next == .latinOrDigit) || (previous.script == .latinOrDigit && next == .cjk) {
        attributed.addAttribute(.kern, value: ideographGap, range: previous.range)
      }
      previous = (next, range)
      offset += length
    }
    if let start = chineseStart {
      attributed.addAttribute(.font, value: chinese, range: NSRange(location: start, length: offset - start))
    }
  }
}
