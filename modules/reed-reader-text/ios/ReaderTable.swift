import UIKit

// Tables are drawn by a native attachment view so the body keeps TextKit 2. `NSTextTable`
// would hand the whole text view back to TextKit 1, which the reader must avoid, so the table
// model is laid out here while all line breaking and text drawing stays with UIKit.

struct ReaderTableTextCell {
  let attributed: NSAttributedString
  let header: Bool
  let columnSpan: Int
  let rowSpan: Int
}

struct ReaderTableCellFrame {
  let attributed: NSAttributedString
  let header: Bool
  let frame: CGRect
  let textRect: CGRect
}

struct ReaderTableLayout {
  let size: CGSize
  let cells: [ReaderTableCellFrame]

  static let horizontalPadding: CGFloat = 12
  static let verticalPadding: CGFloat = 8
  static let border: CGFloat = 1
  private static let minimumColumnWidth: CGFloat = 44

  static func make(rows: [[ReaderTableTextCell]], containerWidth: CGFloat) -> ReaderTableLayout {
    let rowCount = rows.count
    guard rowCount > 0, containerWidth > 1 else {
      return ReaderTableLayout(size: .zero, cells: [])
    }

    struct Placement {
      let row: Int
      let column: Int
      let cell: ReaderTableTextCell
    }

    // Place cells on a grid so row spans and column spans stay aligned with the browser.
    let maximumColumns = 32
    var placements: [Placement] = []
    var occupied = Set<Int>()
    var columnCount = 0
    for rowIndex in 0..<rowCount {
      var column = 0
      for cell in rows[rowIndex] {
        while column < maximumColumns, occupied.contains(rowIndex * maximumColumns + column) {
          column += 1
        }
        guard column < maximumColumns else { break }
        let columnSpan = min(max(1, cell.columnSpan), maximumColumns - column)
        let rowSpan = min(max(1, cell.rowSpan), rowCount - rowIndex)
        for occupiedRow in rowIndex..<(rowIndex + rowSpan) {
          for occupiedColumn in column..<(column + columnSpan) {
            occupied.insert(occupiedRow * maximumColumns + occupiedColumn)
          }
        }
        placements.append(Placement(row: rowIndex, column: column, cell: cell))
        column += columnSpan
        columnCount = max(columnCount, column)
      }
    }
    guard columnCount > 0, !placements.isEmpty else {
      return ReaderTableLayout(size: .zero, cells: [])
    }

    // The web table is `width:max-content; min-width:100%` with cells capped at 60vw, so start
    // from the widest single-line cell, let spanned cells grow their columns, then fill the
    // reader width when the table is narrower than the page.
    let maximumCellText = max(minimumColumnWidth, containerWidth * 0.6)
    var widths = [CGFloat](repeating: minimumColumnWidth, count: columnCount)
    for placement in placements {
      let span = min(placement.cell.columnSpan, columnCount - placement.column)
      guard span == 1 else { continue }
      let natural = min(singleLineWidth(placement.cell.attributed), maximumCellText)
      widths[placement.column] = max(widths[placement.column], natural + horizontalPadding * 2)
    }
    for placement in placements {
      let span = min(placement.cell.columnSpan, columnCount - placement.column)
      guard span > 1 else { continue }
      let natural = min(singleLineWidth(placement.cell.attributed), maximumCellText)
        + horizontalPadding * 2
      let current = (0..<span).reduce(CGFloat(0)) { $0 + widths[placement.column + $1] }
      if natural > current {
        let extra = (natural - current) / CGFloat(span)
        for offset in 0..<span { widths[placement.column + offset] += extra }
      }
    }
    let naturalWidth = widths.reduce(0, +) + CGFloat(columnCount - 1) * border
    if naturalWidth < containerWidth {
      let extra = (containerWidth - naturalWidth) / CGFloat(columnCount)
      for index in 0..<columnCount { widths[index] += extra }
    }
    widths = widths.map { max(minimumColumnWidth, ceil($0)) }

    let columnEdges = edges(widths)
    let tableWidth = columnEdges[columnCount]

    var rowHeights = [CGFloat](repeating: verticalPadding * 2, count: rowCount)
    for placement in placements {
      let span = min(placement.cell.columnSpan, columnCount - placement.column)
      let rowSpan = min(max(1, placement.cell.rowSpan), rowCount - placement.row)
      let cellWidth = columnEdges[placement.column + span] - columnEdges[placement.column]
      let height = measuredHeight(placement.cell.attributed,
        width: max(1, cellWidth - horizontalPadding * 2)) + verticalPadding * 2
      if rowSpan == 1 {
        rowHeights[placement.row] = max(rowHeights[placement.row], height)
      }
    }
    // A row-spanning cell distributes its missing height into the last row it covers.
    for placement in placements {
      let span = min(placement.cell.columnSpan, columnCount - placement.column)
      let rowSpan = min(max(1, placement.cell.rowSpan), rowCount - placement.row)
      guard rowSpan > 1 else { continue }
      let cellWidth = columnEdges[placement.column + span] - columnEdges[placement.column]
      let needed = measuredHeight(placement.cell.attributed,
        width: max(1, cellWidth - horizontalPadding * 2)) + verticalPadding * 2
      let current = (0..<rowSpan).reduce(CGFloat(0)) { $0 + rowHeights[placement.row + $1] }
        + CGFloat(rowSpan - 1) * border
      if needed > current {
        rowHeights[placement.row + rowSpan - 1] += needed - current
      }
    }

    let rowEdges = edges(rowHeights)
    let tableHeight = rowEdges[rowCount]
    let cells = placements.map { placement -> ReaderTableCellFrame in
      let span = min(placement.cell.columnSpan, columnCount - placement.column)
      let rowSpan = min(max(1, placement.cell.rowSpan), rowCount - placement.row)
      let frame = CGRect(x: columnEdges[placement.column], y: rowEdges[placement.row],
        width: columnEdges[placement.column + span] - columnEdges[placement.column],
        height: rowEdges[placement.row + rowSpan] - rowEdges[placement.row])
      let textRect = CGRect(x: frame.minX + horizontalPadding, y: frame.minY + verticalPadding,
        width: max(0, frame.width - horizontalPadding * 2),
        height: max(0, frame.height - verticalPadding * 2))
      return ReaderTableCellFrame(attributed: placement.cell.attributed,
        header: placement.cell.header, frame: frame, textRect: textRect)
    }
    return ReaderTableLayout(size: CGSize(width: tableWidth, height: tableHeight), cells: cells)
  }

  private static func edges(_ lengths: [CGFloat]) -> [CGFloat] {
    var edges: [CGFloat] = [0]
    edges.reserveCapacity(lengths.count + 1)
    for (index, length) in lengths.enumerated() {
      edges.append(edges[index] + length + (index < lengths.count - 1 ? border : 0))
    }
    return edges
  }

  private static func singleLineWidth(_ text: NSAttributedString) -> CGFloat {
    guard text.length > 0 else { return 0 }
    let bounds = text.boundingRect(with: CGSize(width: 100_000, height: 10_000),
      options: [.usesLineFragmentOrigin, .usesFontLeading], context: nil)
    return ceil(bounds.width) + 0.5
  }

  private static func measuredHeight(_ text: NSAttributedString, width: CGFloat) -> CGFloat {
    guard text.length > 0, width > 0 else { return 0 }
    let bounds = text.boundingRect(with: CGSize(width: width, height: 10_000),
      options: [.usesLineFragmentOrigin, .usesFontLeading], context: nil)
    return ceil(bounds.height) + 0.5
  }
}

final class ReaderTableAttachment: NSTextAttachment {
  let rows: [[ReaderTableTextCell]]
  let contentWidth: CGFloat
  let headerColor: UIColor
  let borderColor: UIColor
  let fadeColor: UIColor
  private var layouts: [Int: ReaderTableLayout] = [:]

  init(rows: [[ReaderTableTextCell]], contentWidth: CGFloat, headerColor: UIColor,
       borderColor: UIColor, fadeColor: UIColor) {
    self.rows = rows
    self.contentWidth = contentWidth
    self.headerColor = headerColor
    self.borderColor = borderColor
    self.fadeColor = fadeColor
    super.init(data: nil, ofType: nil)
    allowsTextAttachmentView = true
  }

  required init?(coder: NSCoder) {
    fatalError("init(coder:) has not been implemented")
  }

  override var usesTextAttachmentView: Bool { true }

  func layout(width: CGFloat) -> ReaderTableLayout {
    let resolved = max(1, width)
    let key = Int((resolved * 2).rounded())
    if let cached = layouts[key] { return cached }
    let layout = ReaderTableLayout.make(rows: rows, containerWidth: resolved)
    layouts[key] = layout
    return layout
  }

  override func viewProvider(for parentView: UIView?, location: any NSTextLocation,
                             textContainer: NSTextContainer?) -> NSTextAttachmentViewProvider? {
    ReaderTableAttachmentViewProvider(textAttachment: self, parentView: parentView,
      textLayoutManager: textContainer?.textLayoutManager, location: location)
  }
}

final class ReaderTableAttachmentViewProvider: NSTextAttachmentViewProvider {
  override init(textAttachment: NSTextAttachment, parentView: UIView?, textLayoutManager: NSTextLayoutManager?,
                location: any NSTextLocation) {
    super.init(textAttachment: textAttachment, parentView: parentView,
      textLayoutManager: textLayoutManager, location: location)
    tracksTextAttachmentViewBounds = true
  }

  override func loadView() {
    guard let attachment = textAttachment as? ReaderTableAttachment else { return }
    let table = ReaderTableView(attachment: attachment)
    let width = attachment.contentWidth > 1 ? attachment.contentWidth : 320
    table.frame = CGRect(origin: .zero, size: CGSize(width: width,
      height: attachment.layout(width: width).size.height))
    view = table
  }

  override func attachmentBounds(for attributes: [NSAttributedString.Key: Any], location: any NSTextLocation,
                                 textContainer: NSTextContainer?, proposedLineFragment: CGRect,
                                 position: CGPoint) -> CGRect {
    guard let attachment = textAttachment as? ReaderTableAttachment else { return .zero }
    let width = attachment.contentWidth > 1 ? attachment.contentWidth : proposedLineFragment.width
    // The attachment always fills the reader column; a table wider than that scrolls inside it.
    return CGRect(origin: .zero, size: CGSize(width: width,
      height: attachment.layout(width: width).size.height))
  }
}

final class ReaderTableView: UIView, UIScrollViewDelegate {
  private let attachment: ReaderTableAttachment
  private let scrollView = UIScrollView()
  private let contentView = ReaderTableContentView()
  private let leftFade = CAGradientLayer()
  private let rightFade = CAGradientLayer()
  private static let fadeWidth: CGFloat = 14

  init(attachment: ReaderTableAttachment) {
    self.attachment = attachment
    super.init(frame: CGRect(origin: .zero, size: attachment.bounds.size))
    backgroundColor = .clear
    clipsToBounds = true

    scrollView.backgroundColor = .clear
    scrollView.showsHorizontalScrollIndicator = false
    scrollView.showsVerticalScrollIndicator = false
    scrollView.alwaysBounceVertical = false
    scrollView.delaysContentTouches = false
    scrollView.delegate = self
    addSubview(scrollView)
    scrollView.addSubview(contentView)
    for fade in [leftFade, rightFade] {
      fade.startPoint = CGPoint(x: 0, y: 0.5)
      fade.endPoint = CGPoint(x: 1, y: 0.5)
      layer.addSublayer(fade)
    }
  }

  required init?(coder: NSCoder) {
    fatalError("init(coder:) has not been implemented")
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    scrollView.frame = bounds
    let width = bounds.width > 1 ? bounds.width : attachment.contentWidth
    let layout = attachment.layout(width: width)
    contentView.frame = CGRect(origin: .zero, size: layout.size)
    contentView.apply(layout, headerColor: attachment.headerColor, borderColor: attachment.borderColor)
    scrollView.contentSize = layout.size
    scrollView.isScrollEnabled = layout.size.width > bounds.width + 0.5
    updateFades()
  }

  func scrollViewDidScroll(_ scrollView: UIScrollView) {
    updateFades()
  }

  /// Mirrors the web reader's edge fade, which tells the reader a table continues sideways.
  private func updateFades() {
    let resolved = attachment.fadeColor.resolvedColor(with: traitCollection)
    leftFade.colors = [resolved.cgColor, resolved.withAlphaComponent(0).cgColor]
    rightFade.colors = [resolved.withAlphaComponent(0).cgColor, resolved.cgColor]
    let width = Self.fadeWidth
    leftFade.frame = CGRect(x: 0, y: 0, width: width, height: bounds.height)
    rightFade.frame = CGRect(x: max(0, bounds.width - width), y: 0, width: width, height: bounds.height)
    leftFade.isHidden = scrollView.contentOffset.x <= 1
    rightFade.isHidden = scrollView.contentOffset.x + bounds.width >= scrollView.contentSize.width - 1
  }
}

final class ReaderTableContentView: UIView {
  private var layout: ReaderTableLayout?
  private var headerColor: UIColor = .secondarySystemBackground
  private var borderColor: UIColor = .separator

  override init(frame: CGRect) {
    super.init(frame: frame)
    backgroundColor = .clear
    isOpaque = false
    isAccessibilityElement = false
  }

  required init?(coder: NSCoder) {
    fatalError("init(coder:) has not been implemented")
  }

  func apply(_ layout: ReaderTableLayout, headerColor: UIColor, borderColor: UIColor) {
    guard layout.size != self.layout?.size || headerColor != self.headerColor
      || borderColor != self.borderColor || self.layout == nil else { return }
    self.layout = layout
    self.headerColor = headerColor
    self.borderColor = borderColor
    // VoiceOver gets one element per cell instead of a single undifferentiated table label.
    accessibilityElements = layout.cells.map { cell in
      let element = UIAccessibilityElement(accessibilityContainer: self)
      element.accessibilityLabel = cell.attributed.string
      element.accessibilityFrameInContainerSpace = cell.frame
      return element
    }
    setNeedsDisplay()
  }

  override func draw(_ rect: CGRect) {
    guard let layout, let context = UIGraphicsGetCurrentContext() else { return }
    for cell in layout.cells where cell.header {
      context.setFillColor(headerColor.cgColor)
      context.fill(cell.frame)
    }
    for cell in layout.cells where cell.attributed.length > 0 {
      cell.attributed.draw(with: cell.textRect, options: [.usesLineFragmentOrigin, .usesFontLeading],
        context: nil)
    }
    context.setStrokeColor(borderColor.cgColor)
    context.setLineWidth(ReaderTableLayout.border)
    for cell in layout.cells {
      context.stroke(cell.frame)
    }
  }
}
