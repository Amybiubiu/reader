import BrowserEngineKit
import CoreText
import ExpoModulesCore
import NaturalLanguage
import SwiftUI
import Translation
import UIKit

struct ReaderTextDocument: Record {
  @Field var paragraphs: [String] = []
  @Field var richText: String? = nil
  @Field var contentWidth: CGFloat = 0
  @Field var maxImageHeight: CGFloat = 0
  @Field var color: UIColor? = nil
  @Field var pageColor: UIColor? = nil
  @Field var elevatedColor: UIColor? = nil
  @Field var borderColor: UIColor? = nil
  @Field var secondaryColor: UIColor? = nil
  @Field var size: CGFloat = 16
  @Field var lineHeight: CGFloat = 27.52
  @Field var paragraphSpacing: CGFloat = 20
  @Field var language: String = "zh-CN"
  @Field var serif = false
  @Field var fontStyle: String? = nil
  @Field var latinSerifLoaded = false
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
    Constant("supportsSourceSerif") { true }
    Constant("supportsRichText") {
      if #available(iOS 16.0, *) { return true }
      return false
    }
    Constant("supportsVocabularySelection") {
      if #available(iOS 16.0, *) { return true }
      return false
    }
    Constant("supportsSelectionMenuTap") {
      if #available(iOS 16.0, *) { return true }
      return false
    }
    Constant("supportsArticleWebSelectionMenu") {
      if #available(iOS 16.0, *) { return true }
      return false
    }
    Constant("supportsSentenceTranslation") {
      if #available(iOS 18.0, *) { return true }
      return false
    }

    Function("isVocabularyWord") { (text: String) -> Bool in
      let tokenizer = NLTokenizer(unit: .word)
      tokenizer.string = text
      return tokenizer.tokens(for: text.startIndex..<text.endIndex).count == 1
    }

    AsyncFunction("preparePullRefreshFeedback") { [weak self] () -> Void in
      self?.pullRefreshImpact.prepare()
    }.runOnQueue(.main)

    AsyncFunction("pullRefreshFeedback") { [weak self] () -> Void in
      self?.pullRefreshImpact.impactOccurred()
    }.runOnQueue(.main)

    View(ReedReaderTextView.self) {
      Events("onContentHeightChange", "onArticleDoubleTap", "onVocabularyAction", "onWordAnchorOffset",
        "onLinkTap", "onImageTap", "onRichTextError")
      Prop("document") { (view: ReedReaderTextView, document: ReaderTextDocument) in
        view.setDocument(document)
      }
      Prop("addVocabularyTitle") { (view: ReedReaderTextView, title: String?) in
        view.addVocabularyTitle = title
      }
      Prop("savedWords") { (view: ReedReaderTextView, words: [String]?) in
        view.setSavedWords(words ?? [])
      }
      Prop("wordAnchor") { (view: ReedReaderTextView, anchor: ReaderWordAnchor?) in
        view.setWordAnchor(anchor)
      }
    }

    View(ReedKeyboardDockView.self) {
      ViewName("KeyboardDock")
    }

    View(ReedSelectionMenuView.self) {
      ViewName("SelectionMenu")
    }

    View(ReedSentenceTranslationView.self) {
      ViewName("SentenceTranslation")
      Events("onTranslationResult")
      Prop("request") { (view: ReedSentenceTranslationView, request: ReedSentenceTranslationRequest) in
        view.translate(request)
      }
    }
  }
}

final class ReedSelectionMenuView: ExpoView, UIGestureRecognizerDelegate {
  private lazy var selectionTap = UITapGestureRecognizer(target: self, action: #selector(showSelectionMenu(_:)))
  private weak var selectionInput: (UIView & UITextInput)?
  private weak var selectionMenu: (any UIInteraction)?
  private var textViewMenu: (any UIInteraction)?

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    guard #available(iOS 16.0, *) else { return }
    textViewMenu = UIEditMenuInteraction(delegate: self)
    selectionTap.delaysTouchesBegan = true
    selectionTap.delegate = self
    addGestureRecognizer(selectionTap)
  }

  func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
    guard #available(iOS 16.0, *) else { return false }
    selectionInput = nil
    selectionMenu = nil
    var view = touch.view
    while let candidate = view, candidate !== self {
      if let input = candidate as? (UIView & UITextInput), let range = input.selectedTextRange, !range.isEmpty {
        let point = touch.location(in: input.textInputView ?? input)
        guard input.selectionRects(for: range).contains(where: { $0.rect.contains(point) }),
              let menu = menuInteraction(in: input) else { return false }
        selectionInput = input
        selectionMenu = menu
        return true
      }
      view = candidate.superview
    }
    return false
  }

  func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer,
                         shouldBeRequiredToFailBy otherGestureRecognizer: UIGestureRecognizer) -> Bool {
    guard gestureRecognizer === selectionTap, let input = selectionInput,
          let otherTap = otherGestureRecognizer as? UITapGestureRecognizer, let view = otherTap.view else { return false }
    // Give the selected-text tap priority over the text view's own tap that would clear the selection.
    return view === input || view.isDescendant(of: input)
  }

  @available(iOS 16.0, *)
  private func menuInteraction(in input: UIView & UITextInput) -> (any UIInteraction)? {
    if input is UITextView { return textViewMenu }
    let coordinateView = input.textInputView ?? input
    let interactions = input.interactions + (coordinateView === input ? [] : coordinateView.interactions)
    if #available(iOS 17.4, *), let browserInteraction = interactions.first(where: { $0 is BETextInteraction }) {
      return browserInteraction
    }
    return interactions.first { $0 is UIEditMenuInteraction }
  }

  @objc private func showSelectionMenu(_ tap: UITapGestureRecognizer) {
    guard #available(iOS 16.0, *), let input = selectionInput,
          let range = input.selectedTextRange, !range.isEmpty, let menu = selectionMenu else { return }
    if #available(iOS 17.4, *), let browserMenu = menu as? BETextInteraction {
      browserMenu.presentEditMenuForSelection()
    } else if let editMenu = menu as? UIEditMenuInteraction {
      if editMenu === textViewMenu && editMenu.view !== input { input.addInteraction(editMenu) }
      guard let view = editMenu.view else { return }
      editMenu.presentEditMenu(with: UIEditMenuConfiguration(identifier: nil, sourcePoint: tap.location(in: view)))
    }
  }
}

@available(iOS 16.0, *)
extension ReedSelectionMenuView: UIEditMenuInteractionDelegate {
  func editMenuInteraction(_ interaction: UIEditMenuInteraction, menuFor configuration: UIEditMenuConfiguration,
                           suggestedActions: [UIMenuElement]) -> UIMenu? {
    guard let input = selectionInput as? UITextView, input.selectedRange.length > 0 else { return nil }
    if #available(iOS 26.0, *) {
      return input.delegate?.textView?(input, editMenuForTextInRanges: [NSValue(range: input.selectedRange)],
                                      suggestedActions: suggestedActions)
    }
    return input.delegate?.textView?(input, editMenuForTextIn: input.selectedRange, suggestedActions: suggestedActions)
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
    UIPasteboard.general.string = selection.replacingOccurrences(of: "\u{200B}", with: "")
      .replacingOccurrences(of: "\n", with: "\n\n")
      .replacingOccurrences(of: "\u{2028}", with: "\n")
  }
}

final class ReedReaderTextView: ExpoView, UIGestureRecognizerDelegate, UITextViewDelegate {
  let onContentHeightChange = EventDispatcher()
  let onArticleDoubleTap = EventDispatcher()
  let onVocabularyAction = EventDispatcher()
  let onWordAnchorOffset = EventDispatcher()
  let onLinkTap = EventDispatcher()
  let onImageTap = EventDispatcher()
  let onRichTextError = EventDispatcher()
  var addVocabularyTitle: String?
  private let reader: SelectableReaderTextView
  private let wordHighlight = CAShapeLayer()
  private let decorationView = ReaderDecorationView(frame: .zero)
  private let wordPattern = try? NSRegularExpression(pattern: #"^[A-Za-z]+(?:['’‑-][A-Za-z]+)*$"#)
  private let wordTokens = try? NSRegularExpression(pattern: #"[\p{L}\p{M}]+(?:['’‑-][\p{L}\p{M}]+)*"#)
  private var savedWords = Set<String>()
  private var savedRanges: [NSRange] = []
  private var tappedSavedRange: NSRange?
  private var wordAnchor: ReaderWordAnchor?
  private var lastAnchorOffset: CGFloat?
  private var measuredWidth: CGFloat = 0
  private var measuredHeight: CGFloat = 0
  private var needsMeasurement = true
  private var baselineCompensation: CGFloat = 0
  private var document: ReaderTextDocument?
  private var textMap: ReaderTextMap?
  private var richDecorations: [ReaderDecoration] = []
  private var richRevision = 0
  private var colors: ReaderColors?
  private lazy var doubleTap = UITapGestureRecognizer(target: self, action: #selector(handleDoubleTap(_:)))
  private lazy var savedTap = UITapGestureRecognizer(target: self, action: #selector(handleSavedTap(_:)))
  private lazy var linkTap = UITapGestureRecognizer(target: self, action: #selector(handleLinkTap(_:)))
  private var tappedLink: URL?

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
    reader.delegate = self
    // Keep decorations outside the text view so UIKit can never reorder them above the text.
    addSubview(decorationView)
    layer.addSublayer(wordHighlight)
    addSubview(reader)

    doubleTap.numberOfTapsRequired = 2
    doubleTap.delegate = self
    reader.addGestureRecognizer(doubleTap)
    savedTap.delegate = self
    reader.addGestureRecognizer(savedTap)
    linkTap.numberOfTapsRequired = 1
    linkTap.delegate = self
    reader.addGestureRecognizer(linkTap)
  }

  func setDocument(_ document: ReaderTextDocument) {
    self.document = document
    reader.isSelectable = document.selectable
    doubleTap.isEnabled = document.selectable
    baselineCompensation = max(0, document.size * 0.17)
    colors = ReaderColors(document: document)
    richRevision += 1

    if let richText = document.richText {
      if let data = richText.data(using: .utf8),
         let rich = try? JSONDecoder().decode(RichReaderDocument.self, from: data) {
        let result = ReaderRichRenderer(document: rich, config: document, traits: traitCollection).build()
        reader.attributedText = result.attributed
        textMap = result.map
        richDecorations = result.decorations
        for image in result.images {
          image.onTap = { [weak self] url in
            self?.onImageTap(["src": url])
          }
        }
        if #available(iOS 16.0, *), reader.textLayoutManager == nil {
          // TextKit 2 must not silently fall back; the rich path relies on its layout model.
          assertionFailure("Rich reader lost its TextKit 2 layout manager")
        }
      } else {
        // A malformed document must hand back to the WebView rather than show a blank article.
        onRichTextError([:])
        reader.attributedText = attributedDocument(document)
        textMap = nil
        richDecorations = []
      }
    } else {
      reader.attributedText = attributedDocument(document)
      textMap = nil
      richDecorations = []
    }
    // The web reader draws links in the body ink with an underline; UITextView otherwise
    // overrides `.link` text with its blue tint. Apply after `attributedText`, which can
    // reset link styling on some iOS versions.
    decorationView.decorations = richDecorations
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
    decorationView.frame = reader.frame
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
    if #available(iOS 16.0, *) {
      decorationView.refresh(textLayoutManager: reader.textLayoutManager, width: reader.bounds.width,
                             colors: colors, revision: richRevision)
    }
    renderHighlights(savedRanges, on: wordHighlight,
                     color: UIColor(red: 101 / 255, green: 215 / 255, blue: 141 / 255, alpha: 82 / 255))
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
    for word in savedWords where wordPattern?.firstMatch(in: word, range: NSRange(word.startIndex..., in: word)) == nil {
      var remaining = NSRange(location: 0, length: source.length)
      while remaining.length >= word.utf16.count {
        let match = source.range(of: word, options: .caseInsensitive, range: remaining)
        if match.location == NSNotFound { break }
        if !savedRanges.contains(match) { savedRanges.append(match) }
        remaining = NSRange(location: NSMaxRange(match), length: source.length - NSMaxRange(match))
      }
    }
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
          let range = anchorRange(for: wordAnchor),
          let offset = wordOffset(for: range), lastAnchorOffset != offset else { return }
    lastAnchorOffset = offset
    onWordAnchorOffset(["offsetY": offset])
  }

  /// Word anchors travel in document (source) coordinates. Rich text inserts attachments,
  /// list markers and decorative breaks, so resolve through the map before touching UIKit.
  private func anchorRange(for anchor: ReaderWordAnchor) -> UITextRange? {
    let wordLength = anchor.word.utf16.count
    guard wordLength > 0 else { return nil }
    let sourceRange = NSRange(location: anchor.character, length: wordLength)
    if let textMap {
      if let mapped = textMap.renderedRange(forSource: sourceRange),
         let range = inputRange(mapped),
         let text = reader.text(in: range), normalizedWord(text) == normalizedWord(anchor.word) {
        return range
      }
      let approximate = textMap.renderedLocation(forSource: anchor.character) ?? 0
      return nearestWordRange(anchor.word, near: approximate).flatMap(inputRange)
    }
    if let range = inputRange(sourceRange),
       let text = reader.text(in: range), normalizedWord(text) == normalizedWord(anchor.word) {
      return range
    }
    return nearestWordRange(anchor.word, near: anchor.character).flatMap(inputRange)
  }

  /// Legacy positions and rebuilt documents can land one word off. Prefer the occurrence
  /// nearest to the requested location instead of dropping the anchor entirely.
  private func nearestWordRange(_ word: String, near location: Int) -> NSRange? {
    guard !word.isEmpty, let text = reader.text, !text.isEmpty else { return nil }
    let source = text as NSString
    let length = word.utf16.count
    guard source.length >= length else { return nil }
    var search = source.range(of: word, options: [.caseInsensitive])
    var best: NSRange?
    while search.location != NSNotFound {
      if best == nil || abs(search.location - location) < abs(best!.location - location) {
        best = search
      }
      let next = NSMaxRange(search)
      guard next < source.length else { break }
      search = source.range(of: word, options: [.caseInsensitive],
        range: NSRange(location: next, length: source.length - next))
    }
    return best
  }

  private func normalizedWord(_ word: String) -> String {
    word.precomposedStringWithCanonicalMapping.lowercased().replacingOccurrences(of: "’", with: "'")
  }

  func textView(_ textView: UITextView, shouldInteractWith URL: URL, in characterRange: NSRange,
                interaction: UITextItemInteraction) -> Bool {
    onLinkTap(["url": URL.absoluteString])
    return false
  }

  @available(iOS 17.0, *)
  func textView(_ textView: UITextView, primaryActionFor textItem: UITextItem,
                defaultAction: UIAction) -> UIAction? {
    guard case let .link(url) = textItem.content else { return defaultAction }
    return UIAction { [weak self] _ in
      self?.onLinkTap(["url": url.absoluteString])
    }
  }

  @available(iOS 16.0, *)
  func textView(_ textView: UITextView, editMenuForTextIn range: NSRange,
                suggestedActions: [UIMenuElement]) -> UIMenu? {
    vocabularyMenu(for: range, suggestedActions: suggestedActions)
  }

  @available(iOS 26.0, *)
  func textView(_ textView: UITextView, editMenuForTextInRanges ranges: [NSValue],
                suggestedActions: [UIMenuElement]) -> UIMenu? {
    guard ranges.count == 1, let range = ranges.first?.rangeValue else { return nil }
    return vocabularyMenu(for: range, suggestedActions: suggestedActions)
  }

  private func vocabularyHit(for range: NSRange) -> [String: Any]? {
    guard range.length <= 8000, let selection = inputRange(range), let text = reader.text(in: selection) else { return nil }
    let raw = text.trimmingCharacters(in: .whitespacesAndNewlines)
    // Long tokens carry zero-width break opportunities; the word handed to JS must not.
    let excerpt = raw.replacingOccurrences(of: "\u{200B}", with: "")
    guard !excerpt.isEmpty, excerpt.rangeOfCharacter(from: .alphanumerics) != nil else { return nil }
    let renderedStart = range.location + (text as NSString).range(of: raw).location
    let renderedRange = NSRange(location: renderedStart, length: raw.utf16.count)
    guard let trimmedRange = inputRange(renderedRange), let offset = wordOffset(for: trimmedRange) else { return nil }

    // JS stores and validates vocabulary offsets against the semantic document text,
    // which excludes attachments and list markers. Translate before emitting the hit.
    let source: NSString
    let wordRange: NSRange
    if let textMap {
      source = textMap.sourceText as NSString
      wordRange = textMap.sourceRange(forRendered: renderedRange)
        ?? NSRange(location: textMap.sourceLocation(forRendered: renderedStart) ?? renderedStart,
                   length: excerpt.utf16.count)
    } else {
      source = (reader.text ?? "") as NSString
      wordRange = renderedRange
    }
    let character = min(max(0, wordRange.location), source.length)
    let paragraph = source.paragraphRange(for: NSRange(location: character,
      length: min(wordRange.length, max(0, source.length - character))))
    let contextStart = max(paragraph.location, character - 28000)
    let contextEnd = min(NSMaxRange(paragraph), NSMaxRange(wordRange) + 28000)
    // The document joins blocks with "\n"; the web reader hands JS U+2028 instead,
    // so mirror that here and keep saved passages on a single rendered line.
    let context = source.substring(with: NSRange(location: contextStart,
      length: max(0, contextEnd - contextStart)))
      .replacingOccurrences(of: "\n", with: "\u{2028}")
    return ["word": excerpt, "character": character, "offsetY": offset,
            "context": ["text": context, "character": contextStart]]
  }

  @available(iOS 16.0, *)
  private func vocabularyMenu(for range: NSRange, suggestedActions: [UIMenuElement]) -> UIMenu? {
    guard let addVocabularyTitle, let hit = vocabularyHit(for: range) else { return nil }
    var nativeTitle: String?
    let remaining = excludingSystemLookup(suggestedActions, nativeTitle: &nativeTitle)
    let action = UIAction(title: nativeTitle ?? addVocabularyTitle, image: UIImage(systemName: "magnifyingglass")) { [weak self] _ in
      self?.reader.selectedTextRange = nil
      self?.onVocabularyAction(hit)
    }
    let lookup = UIMenu(options: .displayInline, children: [action])
    return UIMenu(children: [lookup] + remaining)
  }

  private func excludingSystemLookup(_ elements: [UIMenuElement], nativeTitle: inout String?) -> [UIMenuElement] {
    elements.compactMap { element in
      if let command = element as? UICommand {
        switch NSStringFromSelector(command.action) {
        case "lookup:", "_lookup:", "define:", "_define:":
          if nativeTitle == nil && !command.title.isEmpty { nativeTitle = command.title }
          return nil
        default: return command
        }
      }
      guard let menu = element as? UIMenu, !menu.children.isEmpty else { return element }
      // UIKit groups Find Selection and Translate with Look Up. Keep the other commands.
      let remaining = excludingSystemLookup(menu.children, nativeTitle: &nativeTitle)
      return remaining.isEmpty ? nil : menu.replacingChildren(remaining)
    }
  }

  private func savedRange(at point: CGPoint) -> NSRange? {
    guard let position = reader.closestPosition(to: point) else { return nil }
    let character = reader.offset(from: reader.beginningOfDocument, to: position)
    return savedRanges.filter { $0.location <= character && character <= NSMaxRange($0) }
      .sorted { $0.length < $1.length }.first { range in
        guard let selection = inputRange(range) else { return false }
        return reader.selectionRects(for: selection).contains { $0.rect.contains(point) }
    }
  }

  /// Resolves the link run under a tap. `closestPosition` also answers for taps in the margins,
  /// so the glyph rect is checked before treating the tap as a link activation.
  private func linkURL(at point: CGPoint) -> URL? {
    guard let position = reader.closestPosition(to: point) else { return nil }
    let character = reader.offset(from: reader.beginningOfDocument, to: position)
    guard character >= 0, character < reader.textStorage.length,
          let raw = reader.textStorage.attribute(ReaderLinkAttribute, at: character, effectiveRange: nil) as? String,
          let url = URL(string: raw),
          let start = reader.position(from: reader.beginningOfDocument, offset: character),
          let end = reader.position(from: start, offset: 1),
          let range = reader.textRange(from: start, to: end) else { return nil }
    return reader.selectionRects(for: range).contains { $0.rect.insetBy(dx: -6, dy: -6).contains(point) }
      ? url : nil
  }

  func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
    if gestureRecognizer === savedTap {
      tappedSavedRange = nil
      guard addVocabularyTitle != nil, reader.isSelectable, reader.selectedRange.length == 0, !savedRanges.isEmpty else { return false }
      tappedSavedRange = savedRange(at: touch.location(in: reader))
      return tappedSavedRange != nil
    }
    if gestureRecognizer === linkTap {
      tappedLink = nil
      guard reader.isSelectable, reader.selectedRange.length == 0 else { return false }
      let point = touch.location(in: reader)
      guard savedRange(at: point) == nil else { return false }
      tappedLink = linkURL(at: point)
      return tappedLink != nil
    }
    return gestureRecognizer !== doubleTap || reader.selectedRange.length == 0
  }

  func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer,
                         shouldBeRequiredToFailBy otherGestureRecognizer: UIGestureRecognizer) -> Bool {
    guard let textTap = otherGestureRecognizer as? UITapGestureRecognizer, textTap !== doubleTap, textTap !== savedTap,
          textTap !== linkTap, let view = textTap.view, view === reader || view.isDescendant(of: reader) else {
      return false
    }
    if gestureRecognizer === savedTap || gestureRecognizer === linkTap { return textTap.numberOfTapsRequired == 1 }
    // The reaction and UIKit's own double-tap word selection recognize together; the web
    // reader likewise reacted while the selection menu was available.
    return false
  }

  func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer,
                         shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer) -> Bool {
    gestureRecognizer === doubleTap || otherGestureRecognizer === doubleTap
  }

  @objc private func handleSavedTap(_ gesture: UITapGestureRecognizer) {
    guard gesture.state == .recognized, let range = tappedSavedRange,
          savedRanges.contains(range), let hit = vocabularyHit(for: range) else { return }
    tappedSavedRange = nil
    onVocabularyAction(hit)
  }

  @objc private func handleLinkTap(_ gesture: UITapGestureRecognizer) {
    guard gesture.state == .recognized, let url = tappedLink else { return }
    tappedLink = nil
    onLinkTap(["url": url.absoluteString])
  }

  @objc private func handleDoubleTap(_ gesture: UITapGestureRecognizer) {
    guard gesture.state == .recognized else { return }
    let point = gesture.location(in: self)
    guard bounds.contains(point) else { return }
    guard canReact(at: gesture.location(in: reader)) else { return }
    onArticleDoubleTap(["x": point.x, "y": point.y])
  }

  /// The web reader ignores double taps on links, images and code; mirror those exclusions.
  private func canReact(at point: CGPoint) -> Bool {
    guard let position = reader.closestPosition(to: point) else { return true }
    let character = reader.offset(from: reader.beginningOfDocument, to: position)
    guard character >= 0, character < reader.textStorage.length else { return true }
    if reader.textStorage.attribute(.attachment, at: character, effectiveRange: nil) != nil { return false }
    if reader.textStorage.attribute(ReaderCodeAttribute, at: character, effectiveRange: nil) != nil { return false }
    return savedRange(at: point) == nil && linkURL(at: point) == nil
  }

  private func attributedDocument(_ document: ReaderTextDocument) -> NSAttributedString {
    // Plain text goes through the same system-font resolver as rich text so switching
    // renderers never changes the typeface the reader chose.
    let fonts = ReaderFontManager(document: document, traits: traitCollection)
    let fontSize = fonts.baseSize
    let style = NSMutableParagraphStyle()
    style.lineBreakMode = .byWordWrapping
    style.lineBreakStrategy = .standard
    style.minimumLineHeight = max(1, document.lineHeight.rounded(.down))
    style.maximumLineHeight = style.minimumLineHeight
    style.paragraphSpacing = max(0, document.paragraphSpacing)
    style.usesDefaultHyphenation = document.language.lowercased() == "en"
      || document.language.lowercased().hasPrefix("en-")

    // Soft breaks keep the source line within its paragraph, so paragraph spacing is applied only at blank lines.
    let plain = document.paragraphs.map { $0.replacingOccurrences(of: "\n", with: "\u{2028}") }.joined(separator: "\n")
    let attributed = NSMutableAttributedString(string: plain, attributes: [
      .font: fonts.latin(size: fontSize, bold: false, italic: false),
      .foregroundColor: document.color ?? UIColor.label,
      .paragraphStyle: style,
      NSAttributedString.Key(kCTLanguageAttributeName as String): document.language
    ])
    applyMixedScriptTypography(to: attributed, text: plain,
      chinese: fonts.chinese(size: fontSize, bold: false), ideographGap: fontSize * 0.125)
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

struct ReedSentenceTranslationRequest: Record {
  @Field var text = ""
}

final class ReedSentenceTranslationView: ExpoView {
  let onTranslationResult = EventDispatcher()
  private var text: String?
  private var host: UIViewController?

  func translate(_ request: ReedSentenceTranslationRequest) {
    guard text != request.text else { return }
    text = request.text
    removeHost()
    startTranslation()
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window == nil {
      removeHost()
    } else {
      startTranslation()
    }
  }

  private func startTranslation() {
    guard #available(iOS 18.0, *), window != nil, host == nil,
          let text, !text.isEmpty, let parent = reactViewController() else { return }

    let controller = UIHostingController(rootView: ReedSentenceTranslationTask(text: text) { [weak self] translation in
      guard let self, self.window != nil, self.text == text else { return }
      if let translation {
        self.onTranslationResult(["translation": translation])
      } else {
        self.onTranslationResult([:])
      }
    })
    controller.view.backgroundColor = .clear
    controller.view.isUserInteractionEnabled = false
    controller.view.accessibilityElementsHidden = true
    host = controller
    parent.addChild(controller)
    controller.view.frame = bounds
    controller.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    addSubview(controller.view)
    controller.didMove(toParent: parent)
  }

  private func removeHost() {
    guard let host else { return }
    host.willMove(toParent: nil)
    host.view.removeFromSuperview()
    host.removeFromParent()
    self.host = nil
  }
}

@available(iOS 18.0, *)
private struct ReedSentenceTranslationTask: View {
  let text: String
  let onResult: @MainActor (String?) -> Void

  var body: some View {
    let language = NLLanguageRecognizer.dominantLanguage(for: text)
    let isChinese = language == .simplifiedChinese || language == .traditionalChinese
    let target = Locale.Language(identifier: isChinese ? "en" : "zh-Hans")
    let source = language.map { Locale.Language(identifier: $0.rawValue) }
    Color.clear.translationTask(source: source, target: target) { session in
      let availability = LanguageAvailability()
      let status: LanguageAvailability.Status?
      if let source {
        status = await availability.status(from: source, to: target)
      } else {
        status = try? await availability.status(for: text, to: target)
      }
      guard !Task.isCancelled else { return }
      guard status == .installed else {
        onResult(nil)
        return
      }
      let response = try? await session.translate(text)
      guard !Task.isCancelled else { return }
      onResult(response?.targetText)
    }
  }
}
