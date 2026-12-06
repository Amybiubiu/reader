import CoreText
import Foundation
import ImageIO
import UIKit

// MARK: - Semantic document

/// UIKit's `.link` attribute forces the system blue on TextKit 2 regardless of
/// `linkTextAttributes`, so the reader carries the URL itself and resolves taps in
/// `ReedReaderTextView`. Underline styling still marks the run as a link.
let ReaderLinkAttribute = NSAttributedString.Key("ReedReaderLinkURL")
/// Marks code runs so the double-tap reaction can ignore them, as the web reader does.
let ReaderCodeAttribute = NSAttributedString.Key("ReedReaderCode")

struct RichReaderDocument: Decodable {
  let version: Int
  let text: String
  let blocks: [RichReaderBlock]
}

struct RichReaderRun: Decodable {
  let text: String
  let source: Int
  let strong: Bool?
  let emphasis: Bool?
  let code: Bool?
  let link: String?
  let underline: Bool?
  let strike: Bool?
  let highlight: Bool?
  let superscript: Bool?
  let subscripted: Bool?
  let small: Bool?
  let big: Bool?
  let ruby: String?

  enum CodingKeys: String, CodingKey {
    case text, source, strong, emphasis, code, link, underline, strike, highlight
    case superscript, small, big, ruby
    case subscripted = "subscript"
  }
}

struct RichReaderItem: Decodable {
  let level: Int
  let runs: [RichReaderRun]
}

struct RichReaderCell: Decodable {
  let runs: [RichReaderRun]
  let header: Bool?
  let colSpan: Int?
  let rowSpan: Int?
}

struct RichReaderRow: Decodable {
  let cells: [RichReaderCell]
}

struct RichReaderBlock: Decodable {
  let type: String
  let level: Int?
  let indent: String?
  let runs: [RichReaderRun]?
  let paragraphs: [[RichReaderRun]]?
  let ordered: Bool?
  let start: Int?
  let items: [RichReaderItem]?
  let rows: [RichReaderRow]?
  let text: String?
  let source: Int?
  let src: String?
  let originalSrc: String?
  let alt: String?
  let width: Double?
  let height: Double?
  let caption: [RichReaderRun]?
}

// MARK: - Fonts

/// Resolves the reader's typefaces from the fonts bundled with the app, so the article renders
/// the same way whatever the device happens to have installed. The document stays semantic;
/// this is the only place that turns emphasis, headings and code into concrete faces.
final class ReaderFontManager {
  enum Script {
    case cjk
    case latin
    case other
  }

  let serif: Bool
  let light: Bool
  let language: String
  let baseSize: CGFloat
  private let region: String
  private var cache: [String: UIFont] = [:]

  init(document: ReaderTextDocument, traits: UITraitCollection = .current) {
    serif = document.fontStyle.map { $0 == "serif" } ?? document.serif
    let highContrast = traits.accessibilityContrast == .high || traits.legibilityWeight == .bold
    light = document.fontStyle == "sans-light" && !highContrast
    language = document.language
    baseSize = max(1, document.size)
    let locale = document.language.lowercased()
    region = locale.contains("-hk") || locale.contains("-mo") ? "HK"
      : (locale.contains("hant") || locale.contains("-tw") ? "TC" : "SC")
  }

  static func script(for character: Character) -> Script {
    guard let scalar = character.unicodeScalars.first else { return .other }
    switch scalar.value {
    case 0x3400...0x9FFF, 0xF900...0xFAFF, 0x20000...0x323AF:
      return .cjk
    case 0x3000...0x303F, 0xFF01...0xFF60, 0xFFE0...0xFFE6:
      return .cjk
    case 0x0030...0x0039, 0x0041...0x005A, 0x0061...0x007A:
      return .latin
    case 0x00C0...0x024F where scalar.properties.isAlphabetic:
      return .latin
    default:
      return .other
    }
  }

  static func script(for codeUnit: unichar) -> Script {
    switch codeUnit {
    case 0x30...0x39, 0x41...0x5A, 0x61...0x7A, 0xC0...0x24F:
      return .latin
    case 0x3000...0x303F, 0x3400...0x9FFF, 0xF900...0xFAFF, 0xFF01...0xFF60, 0xFFE0...0xFFE6:
      return .cjk
    default:
      return .other
    }
  }

  func font(script: Script, size: CGFloat, bold: Bool, italic: Bool, code: Bool,
            medium: Bool = false) -> UIFont {
    switch script {
    case .cjk:
      return chinese(size: size, bold: bold, medium: medium)
    case .latin, .other:
      if code { return mono(size: size, bold: bold, italic: italic) }
      return latin(size: size, bold: bold, italic: italic, medium: medium)
    }
  }

  func latin(size: CGFloat, bold: Bool, italic: Bool, medium: Bool = false) -> UIFont {
    let key = "latin:\(size):\(bold):\(italic):\(medium)"
    if let cached = cache[key] { return cached }
    let font: UIFont
    if serif {
      if let face = serifLatinFace(size: size, bold: bold && !medium, italic: italic) {
        font = face
      } else {
        // Georgia has no medium face; keep the regular face instead of jumping to bold.
        let heavy = bold && !medium
        let names: [String]
        switch (heavy, italic) {
        case (true, true): names = ["Georgia-BoldItalic", "TimesNewRomanPS-BoldItalicMT"]
        case (true, false): names = ["Georgia-Bold", "TimesNewRomanPS-BoldMT"]
        case (false, true): names = ["Georgia-Italic", "TimesNewRomanPS-ItalicMT"]
        case (false, false): names = ["Georgia", "TimesNewRomanPSMT"]
        }
        font = named(names, size: size) ?? system(size: size, bold: heavy, italic: italic, medium: medium)
      }
    } else {
      font = system(size: size, bold: bold, italic: italic, medium: medium)
    }
    cache[key] = font
    return font
  }

  func chinese(size: CGFloat, bold: Bool, medium: Bool = false) -> UIFont {
    let key = "chinese:\(size):\(bold):\(medium)"
    if let cached = cache[key] { return cached }
    let font: UIFont
    if serif {
      if bold, let face = named(["NotoSerifCJKsc-Bold"], size: size) {
        // The bundled bold cut, so headings and strong spans keep the serif design instead of
        // relying on the text system's synthetic emboldening.
        font = face
      } else if let regular = named(["NotoSerifCJKsc-Regular", "Noto Serif CJK SC"], size: size) {
        // A bundle without the bold cut still renders; the text system synthesizes the weight.
        font = applying(regular, bold: bold, italic: false)
      } else if let face = named(["NotoSerifCJKsc-Bold"], size: size) {
        font = face
      } else {
        // Older systems may still carry Songti; fall back to it before the Heiti face.
        let names = bold
          ? ["STSongti-\(region)-Bold", "STSongti-\(region)-Black", "STSongti-\(region)-Regular", "Songti \(region)"]
          : ["STSongti-\(region)-Regular", "Songti \(region)"]
        font = named(names, size: size) ?? pingFang(size: size, bold: bold, medium: medium)
      }
    } else if medium && !bold {
      font = named(["PingFang\(region)-Medium", "PingFang\(region)-Regular"], size: size)
        ?? pingFang(size: size, bold: false)
    } else if light && !bold {
      font = named(["PingFang\(region)-Light", "PingFang\(region)-Regular"], size: size)
        ?? pingFang(size: size, bold: false)
    } else {
      font = pingFang(size: size, bold: bold)
    }
    cache[key] = font
    return font
  }

  func mono(size: CGFloat, bold: Bool, italic: Bool) -> UIFont {
    let key = "mono:\(size):\(bold):\(italic)"
    if let cached = cache[key] { return cached }
    let names: [String]
    switch (bold, italic) {
    case (true, true): names = ["Menlo-BoldItalic"]
    case (true, false): names = ["Menlo-Bold"]
    case (false, true): names = ["Menlo-Italic"]
    case (false, false): names = ["Menlo-Regular"]
    }
    let font = named(names, size: size)
      ?? UIFont.monospacedSystemFont(ofSize: size, weight: bold ? .bold : .regular)
    cache[key] = font
    return font
  }

  private func pingFang(size: CGFloat, bold: Bool, medium: Bool = false) -> UIFont {
    let names = bold
      ? ["PingFang\(region)-Semibold", "PingFang\(region)-Medium", "PingFang\(region)-Regular"]
      : medium ? ["PingFang\(region)-Medium", "PingFang\(region)-Regular"]
      : ["PingFang\(region)-Regular"]
    return named(names, size: size) ?? system(size: size, bold: bold, italic: false, medium: medium)
  }

  private func system(size: CGFloat, bold: Bool, italic: Bool, medium: Bool = false) -> UIFont {
    let weight: UIFont.Weight = bold ? .semibold : (medium ? .medium : (light ? .light : .regular))
    var descriptor = UIFont.systemFont(ofSize: size, weight: weight).fontDescriptor
    if italic, let italicDescriptor = descriptor.withSymbolicTraits(descriptor.symbolicTraits.union(.traitItalic)) {
      descriptor = italicDescriptor
    }
    return UIFont(descriptor: descriptor, size: size)
  }

  private func named(_ names: [String], size: CGFloat) -> UIFont? {
    for name in names {
      if let font = UIFont(name: name, size: size) { return font }
    }
    return nil
  }

  /// Picks the bundled Source Serif cut for the requested emphasis. The reader ships real bold
  /// and italic faces; synthetic traits only cover a bundle that is missing one of them.
  private func serifLatinFace(size: CGFloat, bold: Bool, italic: Bool) -> UIFont? {
    if bold {
      if italic, let face = named(["SourceSerif4-BoldIt"], size: size) { return face }
      if let face = named(["SourceSerif4-Bold"], size: size) {
        return italic ? applying(face, bold: false, italic: true) : face
      }
    } else if italic, let face = named(["SourceSerif4-It"], size: size) {
      return face
    }
    guard let regular = named(["SourceSerif4-Regular"], size: size) else { return nil }
    return applying(regular, bold: bold, italic: italic)
  }

  /// Emphasis fallback for a bundle that lacks the requested cut. Asking for the trait keeps the
  /// family and lets the text system synthesize the rest instead of switching design.
  private func applying(_ font: UIFont, bold: Bool, italic: Bool) -> UIFont {
    guard bold || italic else { return font }
    var traits = font.fontDescriptor.symbolicTraits
    if bold { traits.insert(.traitBold) }
    if italic { traits.insert(.traitItalic) }
    guard let descriptor = font.fontDescriptor.withSymbolicTraits(traits) else { return font }
    return UIFont(descriptor: descriptor, size: font.pointSize)
  }
}

// MARK: - Text coordinates

/// Maps UTF-16 offsets in the semantic document to offsets in the rendered attributed string.
/// Attachments and decorative characters occupy space in the text view but not in the document.
final class ReaderTextMap {
  struct Segment {
    let rendered: NSRange
    let source: NSRange
  }

  let sourceText: String
  private(set) var segments: [Segment] = []

  init(sourceText: String) {
    self.sourceText = sourceText
  }

  func append(renderedLocation: Int, source: Int, length: Int) {
    guard length > 0 else { return }
    let rendered = NSRange(location: renderedLocation, length: length)
    let sourceRange = NSRange(location: source, length: length)
    if let last = segments.last, NSMaxRange(last.rendered) == rendered.location,
       NSMaxRange(last.source) == sourceRange.location {
      segments[segments.count - 1] = Segment(
        rendered: NSRange(location: last.rendered.location, length: NSMaxRange(rendered) - last.rendered.location),
        source: NSRange(location: last.source.location, length: NSMaxRange(sourceRange) - last.source.location)
      )
    } else {
      segments.append(Segment(rendered: rendered, source: sourceRange))
    }
  }

  func sourceLocation(forRendered location: Int) -> Int? {
    guard let segment = segment(containingRendered: location) else { return nil }
    let offset = min(max(0, location - segment.rendered.location), segment.rendered.length - 1)
    return segment.source.location + offset
  }

  func sourceRange(forRendered range: NSRange) -> NSRange? {
    guard range.length > 0 else { return nil }
    guard let start = sourceLocation(forRendered: range.location),
          let endLocation = sourceLocation(forRendered: NSMaxRange(range) - 1) else { return nil }
    let end = endLocation + 1
    guard end >= start else { return nil }
    return NSRange(location: start, length: end - start)
  }

  func renderedRange(forSource range: NSRange) -> NSRange? {
    guard range.length > 0,
          let startSegment = segment(containingSource: range.location),
          let endSegment = segment(containingSource: NSMaxRange(range) - 1) else { return nil }
    let start = startSegment.rendered.location + (range.location - startSegment.source.location)
    let end = endSegment.rendered.location + (NSMaxRange(range) - endSegment.source.location)
    guard end >= start else { return nil }
    return NSRange(location: start, length: end - start)
  }

  /// Approximate rendered location for a source offset. Used when an anchor came from the
  /// WebView renderer (or from a slightly different rich build) and does not map exactly.
  func renderedLocation(forSource location: Int) -> Int? {
    guard !segments.isEmpty else { return nil }
    if let segment = segment(containingSource: location) {
      return segment.rendered.location + (location - segment.source.location)
    }
    if location < segments[0].source.location { return segments[0].rendered.location }
    if let last = segments.last, location >= NSMaxRange(last.source) { return NSMaxRange(last.rendered) }
    for index in 1..<segments.count where location < segments[index].source.location {
      let previous = segments[index - 1]
      let gap = segments[index].source.location - NSMaxRange(previous.source)
      let offset = min(max(0, location - NSMaxRange(previous.source)), max(0, gap))
      return NSMaxRange(previous.rendered) + offset
    }
    return NSMaxRange(segments[segments.count - 1].rendered)
  }

  private func segment(containingRendered location: Int) -> Segment? {
    guard !segments.isEmpty else { return nil }
    var low = 0
    var high = segments.count - 1
    while low <= high {
      let mid = (low + high) / 2
      let segment = segments[mid]
      if location < segment.rendered.location {
        high = mid - 1
      } else if location >= NSMaxRange(segment.rendered) {
        low = mid + 1
      } else {
        return segment
      }
    }
    return nil
  }

  private func segment(containingSource location: Int) -> Segment? {
    guard !segments.isEmpty else { return nil }
    var low = 0
    var high = segments.count - 1
    while low <= high {
      let mid = (low + high) / 2
      let segment = segments[mid]
      if location < segment.source.location {
        high = mid - 1
      } else if location >= NSMaxRange(segment.source) {
        low = mid + 1
      } else {
        return segment
      }
    }
    return nil
  }
}

// MARK: - Images

final class ReaderImageAttachment: NSTextAttachment {
  let source: String
  let originalSource: String
  let displaySize: CGSize
  let alt: String
  let placeholderColor: UIColor
  var onTap: ((String) -> Void)?

  init(source: String, originalSource: String, displaySize: CGSize, alt: String, placeholderColor: UIColor) {
    self.source = source
    self.originalSource = originalSource
    self.displaySize = displaySize
    self.alt = alt
    self.placeholderColor = placeholderColor
    super.init(data: nil, ofType: nil)
    allowsTextAttachmentView = true
  }

  required init?(coder: NSCoder) {
    fatalError("init(coder:) has not been implemented")
  }

  override var usesTextAttachmentView: Bool { true }

  override func viewProvider(for parentView: UIView?, location: any NSTextLocation,
                             textContainer: NSTextContainer?) -> NSTextAttachmentViewProvider? {
    ReaderImageAttachmentViewProvider(textAttachment: self, parentView: parentView,
      textLayoutManager: textContainer?.textLayoutManager, location: location)
  }
}

final class ReaderImageAttachmentViewProvider: NSTextAttachmentViewProvider {
  override init(textAttachment: NSTextAttachment, parentView: UIView?, textLayoutManager: NSTextLayoutManager?,
                location: any NSTextLocation) {
    super.init(textAttachment: textAttachment, parentView: parentView, textLayoutManager: textLayoutManager,
      location: location)
    // TextKit 2 only reserves the view's real size when it tracks the attachment view's bounds.
    tracksTextAttachmentViewBounds = true
  }

  override func loadView() {
    guard let attachment = textAttachment as? ReaderImageAttachment else { return }
    let view = ReaderImageView(attachment: attachment)
    self.view = view
    let scale = UIScreen.main.scale
    let maxPixel = max(attachment.displaySize.width, attachment.displaySize.height) * scale
    ReaderImageLoader.shared.load(attachment.source, maxPixelSize: maxPixel) { [weak view] image in
      guard let view else { return }
      if let image {
        view.image = image
        view.backgroundColor = .clear
      }
    }
  }

  override func attachmentBounds(for attributes: [NSAttributedString.Key: Any], location: any NSTextLocation,
                                 textContainer: NSTextContainer?, proposedLineFragment: CGRect,
                                 position: CGPoint) -> CGRect {
    guard let attachment = textAttachment as? ReaderImageAttachment else { return .zero }
    return CGRect(origin: .zero, size: attachment.displaySize)
  }
}

final class ReaderImageView: UIImageView {
  private let attachment: ReaderImageAttachment

  init(attachment: ReaderImageAttachment) {
    self.attachment = attachment
    super.init(frame: CGRect(origin: .zero, size: attachment.displaySize))
    backgroundColor = attachment.placeholderColor
    contentMode = .scaleAspectFit
    clipsToBounds = true
    layer.cornerRadius = 8
    layer.cornerCurve = .continuous
    isUserInteractionEnabled = true
    isAccessibilityElement = true
    accessibilityTraits = .image
    accessibilityLabel = attachment.alt.isEmpty ? NSLocalizedString("Image", comment: "Image") : attachment.alt
    addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(tapped)))
  }

  required init?(coder: NSCoder) {
    fatalError("init(coder:) has not been implemented")
  }

  @objc private func tapped() {
    attachment.onTap?(attachment.originalSource)
  }
}

final class ReaderImageLoader {
  static let shared = ReaderImageLoader()
  private let cache = NSCache<NSString, UIImage>()
  private let queue = DispatchQueue(label: "com.reed.reader.images", qos: .userInitiated,
    attributes: .concurrent)

  private init() {
    cache.countLimit = 80
  }

  func load(_ source: String, maxPixelSize: CGFloat, completion: @escaping (UIImage?) -> Void) {
    let pixelSize = max(1, min(2600, maxPixelSize))
    let key = "\(source.hashValue)|\(Int(pixelSize))" as NSString
    if let cached = cache.object(forKey: key) {
      completion(cached)
      return
    }
    if let data = localData(source) {
      queue.async { [weak self] in
        guard let self else { return }
        let image = self.decode(data, maxPixelSize: pixelSize)
        if let image { self.cache.setObject(image, forKey: key) }
        DispatchQueue.main.async { completion(image) }
      }
      return
    }
    guard let url = URL(string: source), let scheme = url.scheme?.lowercased(),
          scheme == "http" || scheme == "https" else {
      completion(nil)
      return
    }
    URLSession.shared.dataTask(with: url) { [weak self] data, _, _ in
      guard let self, let data else {
        DispatchQueue.main.async { completion(nil) }
        return
      }
      self.queue.async {
        let image = self.decode(data, maxPixelSize: pixelSize)
        if let image { self.cache.setObject(image, forKey: key) }
        DispatchQueue.main.async { completion(image) }
      }
    }.resume()
  }

  private func localData(_ source: String) -> Data? {
    if source.hasPrefix("data:") {
      guard let comma = source.firstIndex(of: ",") else { return nil }
      let metadata = source[source.startIndex..<comma]
      let payload = String(source[source.index(after: comma)...])
      if metadata.contains("base64") {
        let cleaned = payload.removingPercentEncoding ?? payload
        return Data(base64Encoded: cleaned, options: [.ignoreUnknownCharacters])
      }
      let decoded = payload.removingPercentEncoding ?? payload
      return decoded.data(using: .isoLatin1)
    }
    if source.hasPrefix("file://"), let url = URL(string: source) {
      return try? Data(contentsOf: url, options: [.mappedIfSafe])
    }
    if source.hasPrefix("/") {
      return try? Data(contentsOf: URL(fileURLWithPath: source), options: [.mappedIfSafe])
    }
    return nil
  }

  private func decode(_ data: Data?, maxPixelSize: CGFloat) -> UIImage? {
    guard let data, !data.isEmpty else { return nil }
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceThumbnailMaxPixelSize: maxPixelSize,
      kCGImageSourceShouldCacheImmediately: true,
    ]
    if let source = CGImageSourceCreateWithData(data as CFData, nil),
       let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) {
      return UIImage(cgImage: image)
    }
    return UIImage(data: data)
  }
}

// MARK: - Rendering

struct ReaderDecoration {
  enum Kind {
    case quote
    case code
    case rule
  }

  let kind: Kind
  let id: Int
  let range: NSRange
}

struct ReaderRenderResult {
  let attributed: NSAttributedString
  let map: ReaderTextMap
  let decorations: [ReaderDecoration]
  let images: [ReaderImageAttachment]
}

final class ReaderColors {
  let ink: UIColor
  let page: UIColor
  let elevated: UIColor
  let border: UIColor
  let secondary: UIColor

  init(document: ReaderTextDocument) {
    ink = document.color ?? .label
    page = document.pageColor ?? .systemBackground
    elevated = document.elevatedColor ?? .secondarySystemBackground
    border = document.borderColor ?? .separator
    secondary = document.secondaryColor ?? .secondaryLabel
  }

  var quoteInk: UIColor { ink.withAlphaComponent(0.88) }
}

final class ReaderRichRenderer {
  private let document: RichReaderDocument
  private let config: ReaderTextDocument
  private let fonts: ReaderFontManager
  private let colors: ReaderColors
  private let map: ReaderTextMap
  private let output = NSMutableAttributedString()
  private var decorations: [ReaderDecoration] = []
  private var images: [ReaderImageAttachment] = []
  private var decorationID = 0
  private var unitCount = 0

  init(document: RichReaderDocument, config: ReaderTextDocument, traits: UITraitCollection = .current) {
    self.document = document
    self.config = config
    fonts = ReaderFontManager(document: config, traits: traits)
    colors = ReaderColors(document: config)
    map = ReaderTextMap(sourceText: document.text)
  }

  func build() -> ReaderRenderResult {
    for block in document.blocks {
      append(block)
    }
    if output.length > 0, output.string.hasSuffix("\n") {
      output.deleteCharacters(in: NSRange(location: output.length - 1, length: 1))
      decorations = decorations.map { decoration in
        guard NSMaxRange(decoration.range) > output.length else { return decoration }
        return ReaderDecoration(kind: decoration.kind, id: decoration.id,
          range: NSRange(location: decoration.range.location,
            length: max(0, output.length - decoration.range.location)))
      }
    }
    applyScriptSpacing()
    #if DEBUG
    logSerifCoverage()
    #endif
    return ReaderRenderResult(attributed: output, map: map, decorations: decorations, images: images)
  }

  #if DEBUG
  /// Surfaces a silent fallback while developing: either the bundled serif did not register, or
  /// the article contains characters outside its subset. Both would mix Heiti into a serif body.
  private func logSerifCoverage() {
    guard fonts.serif else { return }
    let font = fonts.chinese(size: baseSize, bold: false)
    guard font.fontName.hasPrefix("NotoSerifCJKsc") else {
      NSLog("ReedReaderText: Chinese serif fell back to %@", font.fontName)
      return
    }
    var missing: [String] = []
    var missingCount = 0
    for scalar in output.string.unicodeScalars {
      let value = scalar.value
      guard value <= 0xFFFF, (0x3000...0x303F).contains(value) || (0x3400...0x9FFF).contains(value)
        || (0xF900...0xFAFF).contains(value) || (0xFF00...0xFFEF).contains(value) else { continue }
      var characters = Array(String(scalar).utf16)
      var glyphs = [CGGlyph](repeating: 0, count: characters.count)
      if !CTFontGetGlyphsForCharacters(font, &characters, &glyphs, characters.count) || glyphs.contains(0) {
        missingCount += 1
        if missing.count < 24 { missing.append(String(scalar)) }
      }
    }
    if missingCount > 0 {
      NSLog("ReedReaderText: %d CJK glyphs missing from %@ (sample: %@)",
        missingCount, font.fontName, missing.joined())
    }
  }
  #endif

  private var baseSize: CGFloat { fonts.baseSize }

  private func append(_ block: RichReaderBlock) {
    switch block.type {
    case "paragraph":
      let style = bodyStyle()
      if block.indent == "definition" {
        // Browser default for <dd>: margin-left 40px.
        style.firstLineHeadIndent = 40
        style.headIndent = 40
      }
      appendRuns(block.runs, size: baseSize, style: style, color: colors.ink)
    case "heading":
      let level = block.level ?? 2
      let size = baseSize * (level >= 3 ? 1.0625 : 1.1875)
      let style = headingStyle(size: size, level: level)
      appendRuns(block.runs, size: size, bold: level < 3, medium: level >= 3, style: style, color: colors.ink)
    case "quote":
      let id = nextDecorationID()
      let style = quoteStyle()
      for paragraph in block.paragraphs ?? [] {
        let start = output.length
        appendRuns(paragraph, size: baseSize, style: style, color: colors.quoteInk)
        if output.length > start {
          decorations.append(ReaderDecoration(kind: .quote, id: id,
            range: NSRange(location: start, length: output.length - start)))
        }
      }
    case "list":
      appendList(block)
    case "table":
      appendTable(block)
    case "code":
      appendCode(block)
    case "rule":
      appendRule()
    case "image":
      appendImage(block)
    default:
      break
    }
  }

  private func appendRuns(_ runs: [RichReaderRun]?, size: CGFloat, bold: Bool = false,
                          medium: Bool = false, style: NSMutableParagraphStyle, color: UIColor) {
    guard let runs, !runs.isEmpty else { return }
    for run in runs where !run.text.isEmpty {
      appendRun(run, size: size, bold: bold || (run.strong == true), medium: medium, style: style, color: color)
    }
    output.append(NSAttributedString(string: "\n", attributes: newlineAttributes(size: size, style: style, color: color)))
    unitCount += 1
  }

  private func appendRun(_ run: RichReaderRun, size: CGFloat, bold: Bool, medium: Bool,
                         style: NSParagraphStyle, color: UIColor) {
    let text = run.text.replacingOccurrences(of: "\n", with: "\u{2028}")
    let (display, sourceUnits) = breakableText(text, source: run.source)
    for group in scriptGroups(display, sourceUnits: sourceUnits) {
      let attributes = attributes(script: group.script, size: size, bold: bold, medium: medium,
        italic: run.emphasis == true, code: run.code == true, style: style, color: color, run: run)
      let start = output.length
      let length = (group.text as NSString).length
      output.append(NSAttributedString(string: group.text, attributes: attributes))
      if group.script == .cjk, run.emphasis == true {
        output.addAttribute(.obliqueness, value: 0.16, range: NSRange(location: start, length: length))
      }
      appendMap(renderedStart: start, units: group.units)
    }
  }

  private struct ScriptGroup {
    var text = ""
    var script: ReaderFontManager.Script
    var units: [Int] = []
  }

  private func scriptGroups(_ display: String, sourceUnits: [Int]) -> [ScriptGroup] {
    var groups: [ScriptGroup] = []
    var cursor = 0
    for character in display {
      let length = String(character).utf16.count
      // An inserted break belongs to whichever script surrounds it, so it does not
      // split the run into extra font groups.
      let script = character == "\u{200B}"
        ? groups.last?.script ?? .latin
        : ReaderFontManager.script(for: character)
      let units = Array(sourceUnits[cursor..<(cursor + length)])
      cursor += length
      if var last = groups.last, last.script == script {
        last.text.append(character)
        last.units.append(contentsOf: units)
        groups[groups.count - 1] = last
      } else {
        groups.append(ScriptGroup(text: String(character), script: script, units: units))
      }
    }
    return groups
  }

  /// The web reader wraps with `overflow-wrap:anywhere`; TextKit 2 has no equivalent line
  /// break mode, so long unbreakable tokens get zero-width break opportunities. They never
  /// enter `ReaderDocument.text`; the map below keeps rendered offsets aligned with sources.
  private func breakableText(_ text: String, source: Int) -> (String, [Int]) {
    let characters = Array(text)
    let minimumToken = 40
    let unitsPerBreak = 16
    var result = ""
    var units: [Int] = []
    var nextSource = source
    func append(_ character: Character) {
      let count = String(character).utf16.count
      result.append(character)
      for offset in 0..<count { units.append(nextSource + offset) }
      nextSource += count
    }

    var index = 0
    while index < characters.count {
      let tokenStart = index
      while index < characters.count, !characters[index].isWhitespace { index += 1 }
      let token = characters[tokenStart..<index]
      let tokenLength = token.reduce(0) { $0 + String($1).utf16.count }
      let hasCJK = token.contains { ReaderFontManager.script(for: $0) == .cjk }
      if tokenLength >= minimumToken, !hasCJK {
        var sinceBreak = 0
        for character in token {
          if sinceBreak >= unitsPerBreak {
            result.append("\u{200B}")
            units.append(-1)
            sinceBreak = 0
          }
          append(character)
          sinceBreak += 1
        }
      } else {
        for character in token { append(character) }
      }
      if index < characters.count {
        append(characters[index])
        index += 1
      }
    }
    return (result, units)
  }

  private func appendMap(renderedStart: Int, units: [Int]) {
    var index = 0
    while index < units.count {
      guard units[index] >= 0 else { index += 1; continue }
      let start = index
      let source = units[index]
      while index < units.count, units[index] == source + (index - start) { index += 1 }
      map.append(renderedLocation: renderedStart + start, source: source, length: index - start)
    }
  }

  private func appendList(_ block: RichReaderBlock) {
    let ordered = block.ordered == true
    let start = max(1, block.start ?? 1)
    let items = block.items ?? []
    var styles: [Int: NSMutableParagraphStyle] = [:]
    for (index, item) in items.enumerated() {
      let level = max(0, item.level)
      let style: NSMutableParagraphStyle
      if index == items.count - 1 {
        // The list's final item carries the gap to whatever follows it.
        style = listStyle(ordered: ordered, start: start, level: level, after: config.paragraphSpacing)
      } else if let cached = styles[level] {
        style = cached
      } else {
        style = listStyle(ordered: ordered, start: start, level: level)
        styles[level] = style
      }
      appendRuns(item.runs, size: baseSize, style: style, color: colors.ink)
    }
  }

  private func appendCode(_ block: RichReaderBlock) {
    guard let text = block.text, let source = block.source, !text.isEmpty else { return }
    let size = baseSize * 0.92
    let style = codeStyle(size: size)
    let start = output.length
    let (rendered, units) = breakableText(text.replacingOccurrences(of: "\n", with: "\u{2028}"),
      source: source)
    let attributes: [NSAttributedString.Key: Any] = [
      .font: fonts.mono(size: size, bold: false, italic: false),
      .foregroundColor: colors.ink,
      .paragraphStyle: style,
      ReaderCodeAttribute: true,
      NSAttributedString.Key(kCTLanguageAttributeName as String): config.language,
    ]
    output.append(NSAttributedString(string: rendered, attributes: attributes))
    appendMap(renderedStart: start, units: units)
    output.append(NSAttributedString(string: "\n", attributes: newlineAttributes(size: size, style: style,
      color: colors.ink)))
    if output.length > start {
      decorations.append(ReaderDecoration(kind: .code, id: nextDecorationID(),
        range: NSRange(location: start, length: output.length - start)))
    }
    unitCount += 1
  }

  private func appendRule() {
    let style = ruleStyle()
    let start = output.length
    output.append(NSAttributedString(string: "\u{200B}", attributes: newlineAttributes(size: 1, style: style,
      color: .clear)))
    decorations.append(ReaderDecoration(kind: .rule, id: nextDecorationID(),
      range: NSRange(location: start, length: 1)))
    output.append(NSAttributedString(string: "\n", attributes: newlineAttributes(size: 1, style: style,
      color: .clear)))
    unitCount += 1
  }

  private func appendImage(_ block: RichReaderBlock) {
    guard let source = block.src, let width = block.width, let height = block.height, width > 0, height > 0 else {
      return
    }
    let attachment = ReaderImageAttachment(source: source, originalSource: block.originalSrc ?? source,
      displaySize: CGSize(width: width, height: height), alt: block.alt ?? "",
      placeholderColor: colors.elevated)
    images.append(attachment)
    let style = imageStyle(caption: block.caption?.isEmpty == false)
    output.append(NSAttributedString(attachment: attachment))
    output.addAttributes([
      .font: fonts.font(script: .latin, size: baseSize, bold: false, italic: false, code: false),
      .paragraphStyle: style,
    ], range: NSRange(location: output.length - 1, length: 1))
    output.append(NSAttributedString(string: "\n", attributes: newlineAttributes(size: baseSize, style: style,
      color: colors.ink)))
    unitCount += 1
    if let caption = block.caption, !caption.isEmpty {
      let size = baseSize * 13 / 16
      appendRuns(caption, size: size, style: captionStyle(size: size), color: colors.secondary)
    }
  }

  private func appendTable(_ block: RichReaderBlock) {
    let rows = (block.rows ?? []).map { row in
      row.cells.map { cell in
        ReaderTableTextCell(
          attributed: tableCellText(cell.runs, header: cell.header == true),
          header: cell.header == true,
          columnSpan: max(1, cell.colSpan ?? 1),
          rowSpan: max(1, cell.rowSpan ?? 1))
      }
    }
    guard rows.contains(where: { !$0.isEmpty }) else { return }
    if let caption = block.caption, !caption.isEmpty {
      let size = baseSize * 13 / 16
      appendRuns(caption, size: size, style: tableTitleStyle(size: size), color: colors.secondary)
    }
    let attachment = ReaderTableAttachment(rows: rows, contentWidth: config.contentWidth,
      headerColor: colors.elevated, borderColor: colors.border, fadeColor: colors.page)
    let style = tableStyle()
    output.append(NSAttributedString(attachment: attachment))
    output.addAttributes([
      .font: fonts.font(script: .latin, size: baseSize, bold: false, italic: false, code: false),
      .paragraphStyle: style,
    ], range: NSRange(location: output.length - 1, length: 1))
    output.append(NSAttributedString(string: "\n", attributes: newlineAttributes(size: baseSize,
      style: style, color: colors.ink)))
    unitCount += 1
  }

  /// Cell text keeps the browser's 13/16px caption size, inline emphasis, links and code faces.
  private func tableCellText(_ runs: [RichReaderRun]?, header: Bool) -> NSAttributedString {
    let size = baseSize * 13 / 16
    let style = tableCellStyle(size: size)
    let text = NSMutableAttributedString()
    for run in runs ?? [] where !run.text.isEmpty {
      let value = run.text.replacingOccurrences(of: "\n", with: "\u{2028}")
      let (display, units) = breakableText(value, source: run.source)
      for group in scriptGroups(display, sourceUnits: units) {
        let attributes = attributes(script: group.script, size: size,
          bold: header || (run.strong == true), medium: false, italic: run.emphasis == true,
          code: run.code == true, style: style, color: colors.ink, run: run)
        text.append(NSAttributedString(string: group.text, attributes: attributes))
      }
    }
    return text
  }

  private func attributes(script: ReaderFontManager.Script, size: CGFloat, bold: Bool, medium: Bool,
                          italic: Bool, code: Bool, style: NSParagraphStyle, color: UIColor,
                          run: RichReaderRun) -> [NSAttributedString.Key: Any] {
    // <sup>/<sub> shrink to the browser's `smaller` scale without changing the run's source length.
    let shifted = run.superscript == true || run.subscripted == true
    var scale: CGFloat = 1
    if run.small == true { scale *= 0.83 }
    if run.big == true { scale *= 1.2 }
    if shifted { scale *= 0.83 }
    let runSize = size * scale
    var attributes: [NSAttributedString.Key: Any] = [
      .font: fonts.font(script: script, size: code ? runSize * 0.92 : runSize, bold: bold, italic: italic,
        code: code, medium: medium),
      .foregroundColor: color,
      .paragraphStyle: style,
      NSAttributedString.Key(kCTLanguageAttributeName as String): config.language,
    ]
    if let link = run.link, URL(string: link) != nil {
      attributes[ReaderLinkAttribute] = link
      attributes[.underlineStyle] = NSUnderlineStyle.single.rawValue
    }
    if run.underline == true { attributes[.underlineStyle] = NSUnderlineStyle.single.rawValue }
    if run.strike == true { attributes[.strikethroughStyle] = NSUnderlineStyle.single.rawValue }
    if run.highlight == true { attributes[.backgroundColor] = colors.elevated }
    if run.code == true { attributes[ReaderCodeAttribute] = true }
    if run.superscript == true { attributes[.baselineOffset] = size * 0.33 }
    if run.subscripted == true { attributes[.baselineOffset] = -size * 0.18 }
    if let ruby = run.ruby, !ruby.isEmpty {
      // "Before" is above horizontal text (and to the right of vertical text).
      let rubyAttributes: [String: Any] = [kCTRubyAnnotationSizeFactorAttributeName as String: 0.5]
      let annotation: CTRubyAnnotation? = CTRubyAnnotationCreateWithAttributes(
        .auto, .auto, .before, ruby as CFString, rubyAttributes as CFDictionary)
      if let annotation {
        attributes[NSAttributedString.Key(kCTRubyAnnotationAttributeName as String)] = annotation
      }
    }
    return attributes
  }

  private func newlineAttributes(size: CGFloat, style: NSParagraphStyle,
                                 color: UIColor) -> [NSAttributedString.Key: Any] {
    [
      .font: fonts.font(script: .latin, size: size, bold: false, italic: false, code: false),
      .foregroundColor: color,
      .paragraphStyle: style,
      NSAttributedString.Key(kCTLanguageAttributeName as String): config.language,
    ]
  }

  private func nextDecorationID() -> Int {
    decorationID += 1
    return decorationID
  }

  private func bodyStyle() -> NSMutableParagraphStyle {
    paragraphStyle(lineHeight: config.lineHeight, before: 0, after: config.paragraphSpacing)
  }

  private func headingStyle(size: CGFloat, level: Int) -> NSMutableParagraphStyle {
    // Body paragraphs already contribute their spacing after; subtract it so the gap before
    // a heading matches the web reader instead of adding both margins together.
    let desired = level >= 3 ? baseSize * 1.22 : baseSize * 1.55
    let before = unitCount == 0 ? 0 : max(0, desired - config.paragraphSpacing)
    let after = level >= 3 ? baseSize * 0.55 : baseSize * 0.66
    return paragraphStyle(lineHeight: size * 1.4, before: before, after: after)
  }

  private func quoteStyle() -> NSMutableParagraphStyle {
    let style = paragraphStyle(lineHeight: config.lineHeight, before: 0, after: config.paragraphSpacing)
    style.firstLineHeadIndent = baseSize * 14 / 16
    style.headIndent = baseSize * 14 / 16
    return style
  }

  private func codeStyle(size: CGFloat) -> NSMutableParagraphStyle {
    let style = paragraphStyle(lineHeight: size * 1.58, before: 0, after: config.paragraphSpacing)
    style.firstLineHeadIndent = baseSize * 12 / 16
    style.headIndent = baseSize * 12 / 16
    return style
  }

  private func captionStyle(size: CGFloat) -> NSMutableParagraphStyle {
    let style = paragraphStyle(lineHeight: size * 1.5, before: 0, after: 12, alignment: .center)
    return style
  }

  private func imageStyle(caption: Bool) -> NSMutableParagraphStyle {
    let style = paragraphStyle(lineHeight: baseSize * 1.2, before: 0, after: caption ? 6 : 12,
      alignment: .center)
    style.minimumLineHeight = 0
    style.maximumLineHeight = 0
    return style
  }

  private func tableTitleStyle(size: CGFloat) -> NSMutableParagraphStyle {
    paragraphStyle(lineHeight: size * 1.5, before: 0, after: 6)
  }

  private func tableCellStyle(size: CGFloat) -> NSMutableParagraphStyle {
    paragraphStyle(lineHeight: size * 1.5, before: 0, after: 0)
  }

  private func tableStyle() -> NSMutableParagraphStyle {
    let style = paragraphStyle(lineHeight: baseSize * 1.2, before: 0, after: config.paragraphSpacing)
    style.minimumLineHeight = 0
    style.maximumLineHeight = 0
    return style
  }

  private func ruleStyle() -> NSMutableParagraphStyle {
    let style = paragraphStyle(lineHeight: 1, before: 0, after: config.paragraphSpacing)
    style.minimumLineHeight = 1
    style.maximumLineHeight = 1
    return style
  }

  private func listStyle(ordered: Bool, start: Int, level: Int,
                         after: CGFloat? = nil) -> NSMutableParagraphStyle {
    let style = paragraphStyle(lineHeight: config.lineHeight, before: 0, after: after ?? baseSize * 0.35)
    let indent = baseSize * 1.4 * CGFloat(level)
    style.firstLineHeadIndent = indent
    style.headIndent = indent + baseSize * 1.4
    if #available(iOS 16.0, *) {
      let format: NSTextList.MarkerFormat
      if ordered {
        format = .decimal
      } else {
        format = level == 0 ? .disc : (level == 1 ? .circle : .square)
      }
      let list = NSTextList(markerFormat: format, options: 0)
      if ordered { list.startingItemNumber = max(1, start) }
      style.textLists = [list]
    }
    return style
  }

  private func paragraphStyle(lineHeight: CGFloat, before: CGFloat, after: CGFloat,
                              alignment: NSTextAlignment = .natural) -> NSMutableParagraphStyle {
    let style = NSMutableParagraphStyle()
    style.minimumLineHeight = max(1, lineHeight.rounded(.down))
    style.maximumLineHeight = style.minimumLineHeight
    style.paragraphSpacingBefore = max(0, before)
    style.paragraphSpacing = max(0, after)
    style.alignment = alignment
    style.lineBreakMode = .byWordWrapping
    style.lineBreakStrategy = .standard
    style.usesDefaultHyphenation = config.language.lowercased() == "en"
      || config.language.lowercased().hasPrefix("en-")
    return style
  }

  /// Spacing between a Chinese character and a Latin word, matching the plain reader.
  private func applyScriptSpacing() {
    let string = output.string as NSString
    guard string.length > 1 else { return }
    let gap = baseSize * 0.125
    var previous: ReaderFontManager.Script?
    for index in 0..<string.length {
      let current = ReaderFontManager.script(for: string.character(at: index))
      if let previous, index > 0,
         (previous == .cjk && current == .latin) || (previous == .latin && current == .cjk) {
        output.addAttribute(.kern, value: gap, range: NSRange(location: index - 1, length: 1))
      }
      previous = current
    }
  }
}

// MARK: - Decorations

final class ReaderDecorationView: UIView {
  var decorations: [ReaderDecoration] = []
  var colors: ReaderColors?
  private let quoteLayer = CAShapeLayer()
  private let quoteBarLayer = CAShapeLayer()
  private let codeLayer = CAShapeLayer()
  private let ruleLayer = CAShapeLayer()
  private var lastWidth: CGFloat = 0
  private var lastRevision = -1

  override init(frame: CGRect) {
    super.init(frame: frame)
    isUserInteractionEnabled = false
    backgroundColor = .clear
    for layer in [quoteLayer, quoteBarLayer, codeLayer, ruleLayer] {
      self.layer.addSublayer(layer)
    }
  }

  required init?(coder: NSCoder) {
    fatalError("init(coder:) has not been implemented")
  }

  func refresh(textLayoutManager: NSTextLayoutManager?, width: CGFloat, colors: ReaderColors?,
               revision: Int) {
    guard let textLayoutManager, let colors, width > 0, !decorations.isEmpty else {
      clear()
      return
    }
    guard revision != lastRevision || lastWidth != width else { return }
    lastRevision = revision
    lastWidth = width
    self.colors = colors

    var fragments: [(start: Int, end: Int, frame: CGRect)] = []
    let content = textLayoutManager.textContentManager
    textLayoutManager.enumerateTextLayoutFragments(from: nil, options: [.ensuresLayout]) { fragment in
      guard let element = fragment.textElement, let elementRange = element.elementRange else { return true }
      let range = fragment.rangeInElement
      let documentStart = content?.documentRange.location
      let elementStart = documentStart.flatMap { content?.offset(from: $0, to: elementRange.location) } ?? 0
      let localStart = content?.offset(from: elementRange.location, to: range.location) ?? 0
      let length = content?.offset(from: range.location, to: range.endLocation) ?? 0
      fragments.append((elementStart + localStart, elementStart + localStart + length,
        fragment.layoutFragmentFrame))
      return true
    }

    let quotePath = CGMutablePath()
    let quoteBarPath = CGMutablePath()
    let codePath = CGMutablePath()
    let rulePath = CGMutablePath()
    var quoteBounds: [Int: CGRect] = [:]
    var codeBounds: [Int: CGRect] = [:]

    for decoration in decorations {
      let matches = fragments.filter { $0.end > decoration.range.location && $0.start < NSMaxRange(decoration.range) }
      guard !matches.isEmpty else { continue }
      switch decoration.kind {
      case .quote:
        for match in matches {
          quoteBounds[decoration.id] = quoteBounds[decoration.id]?.union(match.frame) ?? match.frame
        }
      case .code:
        for match in matches {
          codeBounds[decoration.id] = codeBounds[decoration.id]?.union(match.frame) ?? match.frame
        }
      case .rule:
        if let first = matches.first {
          let y = first.frame.midY
          rulePath.addRect(CGRect(x: 0, y: y, width: width, height: 1 / max(1, UIScreen.main.scale)))
        }
      }
    }

    for rect in quoteBounds.values {
      let expanded = CGRect(x: 0, y: rect.minY - 4, width: width, height: rect.height + 8)
      quotePath.addRoundedRect(in: expanded, cornerWidth: 8, cornerHeight: 8)
      quoteBarPath.addRect(CGRect(x: 0, y: rect.minY + 4, width: 2, height: max(0, rect.height - 8)))
    }
    for rect in codeBounds.values {
      codePath.addRoundedRect(in: CGRect(x: 0, y: rect.minY - 9, width: width, height: rect.height + 18),
        cornerWidth: 8, cornerHeight: 8)
    }

    CATransaction.begin()
    CATransaction.setDisableActions(true)
    quoteLayer.fillColor = colors.page.cgColor
    quoteLayer.path = quotePath.isEmpty ? nil : quotePath
    quoteBarLayer.fillColor = colors.ink.withAlphaComponent(0.2).cgColor
    quoteBarLayer.path = quoteBarPath.isEmpty ? nil : quoteBarPath
    codeLayer.fillColor = colors.elevated.cgColor
    codeLayer.path = codePath.isEmpty ? nil : codePath
    ruleLayer.fillColor = colors.border.cgColor
    ruleLayer.path = rulePath.isEmpty ? nil : rulePath
    CATransaction.commit()
  }

  private func clear() {
    lastRevision = -1
    lastWidth = 0
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    quoteLayer.path = nil
    quoteBarLayer.path = nil
    codeLayer.path = nil
    ruleLayer.path = nil
    CATransaction.commit()
  }
}
