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

struct ReaderWordAnchor: Record {
  @Field var word = ""
  @Field var character = 0
}

public final class ReedReaderTextModule: Module {
  private lazy var pullRefreshImpact = UIImpactFeedbackGenerator(style: .medium)

  public func definition() -> ModuleDefinition {
    Name("ReedReaderText")
    Constant("available") { true }
    Constant("keyboardDockAvailable") { true }
    Constant("supportsReadingFontStyles") { true }
    Constant("supportsDirectWordLookup") { true }

    Constant("supportsWordSelection") { true }

    AsyncFunction("preparePullRefreshFeedback") { [weak self] () -> Void in
      self?.pullRefreshImpact.prepare()
    }.runOnQueue(.main)

    AsyncFunction("pullRefreshFeedback") { [weak self] () -> Void in
      self?.pullRefreshImpact.impactOccurred()
    }.runOnQueue(.main)

    View(ReedReaderTextView.self) {
      Events("onContentHeightChange", "onArticleDoubleTap", "onLookupWord", "onWordAnchorOffset")
      Prop("document") { (view: ReedReaderTextView, document: ReaderTextDocument) in
        view.setDocument(document)
      }
      Prop("lookupEnabled") { (view: ReedReaderTextView, enabled: Bool) in
        view.lookupEnabled = enabled
      }
      Prop("savedWords") { (view: ReedReaderTextView, words: [String]?) in
        view.setSavedWords(words ?? [])
      }
      Prop("selectedWord") { (view: ReedReaderTextView, selection: ReaderWordAnchor?) in
        view.setSelectedWord(selection)
      }
      Prop("wordAnchor") { (view: ReedReaderTextView, anchor: ReaderWordAnchor?) in
        view.setWordAnchor(anchor)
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
  let onLookupWord = EventDispatcher()
  let onWordAnchorOffset = EventDispatcher()
  var lookupEnabled = false
  private let reader: SelectableReaderTextView
  private let wordHighlight = CAShapeLayer()
  private let selectedHighlight = CAShapeLayer()
  private let wordPattern = try? NSRegularExpression(pattern: #"^[\p{L}\p{M}]+(?:['’‑-][\p{L}\p{M}]+)*$"#)
  private let wordTokens = try? NSRegularExpression(pattern: #"[\p{L}\p{M}]+(?:['’‑-][\p{L}\p{M}]+)*"#)
  private var savedWords = Set<String>()
  private var savedRanges: [NSRange] = []
  private var wordAnchor: ReaderWordAnchor?
  private var selectedWord: ReaderWordAnchor?
  private var lastAnchorOffset: CGFloat?
  private var measuredWidth: CGFloat = 0
  private var measuredHeight: CGFloat = 0
  private var needsMeasurement = true
  private var baselineCompensation: CGFloat = 0
  private var document: ReaderTextDocument?
  private lazy var doubleTap = UITapGestureRecognizer(target: self, action: #selector(handleDoubleTap(_:)))
  private lazy var wordPress = UILongPressGestureRecognizer(target: self, action: #selector(handleWordPress(_:)))
  private lazy var wordTap = UITapGestureRecognizer(target: self, action: #selector(handleWordTap(_:)))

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
    layer.addSublayer(wordHighlight)
    layer.addSublayer(selectedHighlight)
    addSubview(reader)

    doubleTap.numberOfTapsRequired = 2
    doubleTap.delegate = self
    reader.addGestureRecognizer(doubleTap)
    wordPress.minimumPressDuration = 0.45
    wordPress.delegate = self
    reader.addGestureRecognizer(wordPress)
    wordTap.delegate = self
    wordTap.cancelsTouchesInView = false
    wordTap.require(toFail: doubleTap)
    wordTap.require(toFail: wordPress)
    reader.addGestureRecognizer(wordTap)
  }

  func setDocument(_ document: ReaderTextDocument) {
    self.document = document
    reader.isSelectable = document.selectable
    doubleTap.isEnabled = document.selectable
    baselineCompensation = max(0, document.size * 0.17)
    reader.attributedText = attributedDocument(document)
    refreshSavedRanges()
    lastAnchorOffset = nil
    needsMeasurement = true
    setNeedsLayout()
  }

  func setWordAnchor(_ anchor: ReaderWordAnchor?) {
    guard wordAnchor?.word != anchor?.word || wordAnchor?.character != anchor?.character else { return }
    wordAnchor = anchor
    lastAnchorOffset = nil
    setNeedsLayout()
  }

  func setSelectedWord(_ selection: ReaderWordAnchor?) {
    selectedWord = selection
    updateSelectedHighlight()
  }

  func setSavedWords(_ words: [String]) {
    let next = Set(words)
    guard next != savedWords else { return }
    savedWords = next
    refreshSavedRanges()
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
    if needsMeasurement || measuredWidth != bounds.width {
      let fit = reader.sizeThatFits(CGSize(width: bounds.width, height: CGFloat.greatestFiniteMagnitude))
      let scale = max(1, traitCollection.displayScale)
      let height = ceil((fit.height - baselineCompensation) * scale) / scale
      guard height.isFinite, height > 0 else { return }
      needsMeasurement = false
      measuredWidth = bounds.width
      if measuredHeight != height {
        measuredHeight = height
        onContentHeightChange(["height": height])
      }
    }
    renderHighlights(savedRanges, on: wordHighlight, color: UIColor.systemYellow.withAlphaComponent(0.30))
    updateSelectedHighlight()
    updateWordAnchor()
  }

  private func inputRange(_ range: NSRange) -> UITextRange? {
    guard range.location >= 0, range.length > 0, range.location <= (reader.text ?? "").utf16.count - range.length,
          let start = reader.position(from: reader.beginningOfDocument, offset: range.location),
          let end = reader.position(from: start, offset: range.length) else { return nil }
    return reader.textRange(from: start, to: end)
  }

  private func wordOffset(for range: UITextRange) -> CGFloat? {
    let rect = reader.convert(reader.firstRect(for: range), to: self)
    guard !rect.isEmpty, rect.minY.isFinite else { return nil }
    return max(0, rect.minY)
  }

  private func refreshSavedRanges() {
    let text = reader.text ?? ""
    let source = text as NSString
    savedRanges = savedWords.isEmpty ? [] : (wordTokens?.matches(in: text, range: NSRange(location: 0, length: source.length)) ?? [])
      .map(\.range)
      .filter { savedWords.contains(normalizedWord(source.substring(with: $0))) }
  }

  private func updateSelectedHighlight() {
    let range = selectedWord.flatMap { selection -> NSRange? in
      let range = NSRange(location: selection.character, length: selection.word.utf16.count)
      guard let input = inputRange(range), reader.text(in: input) == selection.word else { return nil }
      return range
    }
    renderHighlights(range.map { [$0] } ?? [], on: selectedHighlight, color: UIColor.systemBlue.withAlphaComponent(0.30))
  }

  private func renderHighlights(_ ranges: [NSRange], on layer: CAShapeLayer, color: UIColor) {
    let path = CGMutablePath()
    if bounds.height > 1 {
      for range in ranges {
        guard let selection = inputRange(range) else { continue }
        for fragment in reader.selectionRects(for: selection) where !fragment.rect.isEmpty {
          let rect = reader.convert(fragment.rect, to: self)
          path.addRoundedRect(in: rect, cornerWidth: 4, cornerHeight: 4)
        }
      }
    }
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    layer.fillColor = color.cgColor
    layer.path = path.isEmpty ? nil : path
    CATransaction.commit()
  }

  private func updateWordAnchor() {
    guard bounds.height > 1, let wordAnchor,
          let range = inputRange(NSRange(location: wordAnchor.character, length: wordAnchor.word.utf16.count)),
          let text = reader.text(in: range), normalizedWord(text) == normalizedWord(wordAnchor.word),
          let offset = wordOffset(for: range), lastAnchorOffset != offset else { return }
    lastAnchorOffset = offset
    onWordAnchorOffset(["offsetY": offset])
  }

  private func word(at point: CGPoint) -> NSRange? {
    if let saved = savedWord(at: point) { return saved }
    guard reader.bounds.contains(point), let position = reader.closestPosition(to: point) else { return nil }
    for direction in [UITextDirection.storage(.forward), UITextDirection.storage(.backward)] {
      guard let range = reader.tokenizer.rangeEnclosingPosition(position, with: .word, inDirection: direction),
            let word = reader.text(in: range), word.utf16.count <= 80,
            wordPattern?.firstMatch(in: word, range: NSRange(word.startIndex..., in: word)) != nil,
            reader.selectionRects(for: range).contains(where: { $0.rect.contains(point) }) else { continue }
      let start = reader.offset(from: reader.beginningOfDocument, to: range.start)
      return NSRange(location: start, length: word.utf16.count)
    }
    return nil
  }

  private func normalizedWord(_ word: String) -> String {
    word.precomposedStringWithCanonicalMapping.lowercased().replacingOccurrences(of: "’", with: "'")
  }

  private func savedWord(at point: CGPoint) -> NSRange? {
    guard !savedRanges.isEmpty, let position = reader.closestPosition(to: point) else { return nil }
    let character = reader.offset(from: reader.beginningOfDocument, to: position)
    return savedRanges.first { range in
      guard character >= range.location, character <= NSMaxRange(range), let textRange = inputRange(range) else { return false }
      return reader.selectionRects(for: textRange).contains { $0.rect.contains(point) }
    }
  }

  private func openVocabulary(for range: NSRange) {
    guard let selection = inputRange(range), let word = reader.text(in: selection), let offset = wordOffset(for: selection) else { return }
    reader.selectedTextRange = nil
    onLookupWord(["word": word, "character": range.location, "offsetY": offset])
  }

  func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
    if gestureRecognizer === wordTap || gestureRecognizer === wordPress {
      return lookupEnabled && reader.selectedRange.length == 0 && word(at: touch.location(in: reader)) != nil
    }
    return gestureRecognizer !== doubleTap || reader.selectedRange.length == 0
  }

  func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer,
                         shouldBeRequiredToFailBy otherGestureRecognizer: UIGestureRecognizer) -> Bool {
    guard let view = otherGestureRecognizer.view, view === reader || view.isDescendant(of: reader) else { return false }
    if gestureRecognizer === wordPress {
      return otherGestureRecognizer !== wordPress && otherGestureRecognizer is UILongPressGestureRecognizer
    }
    guard gestureRecognizer === doubleTap, let textTap = otherGestureRecognizer as? UITapGestureRecognizer,
          textTap !== doubleTap else { return false }
    return textTap.numberOfTapsRequired == 2
  }

  @objc private func handleWordPress(_ gesture: UILongPressGestureRecognizer) {
    guard gesture.state == .began, let range = word(at: gesture.location(in: reader)) else { return }
    openVocabulary(for: range)
  }

  @objc private func handleDoubleTap(_ gesture: UITapGestureRecognizer) {
    guard gesture.state == .recognized else { return }
    let point = gesture.location(in: self)
    guard bounds.contains(point) else { return }
    onArticleDoubleTap(["x": point.x, "y": point.y])
  }

  @objc private func handleWordTap(_ gesture: UITapGestureRecognizer) {
    guard gesture.state == .recognized, let range = word(at: gesture.location(in: reader)) else { return }
    openVocabulary(for: range)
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
