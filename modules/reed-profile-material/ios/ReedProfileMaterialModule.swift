import ExpoModulesCore
import SwiftUI
import UIKit

public final class ReedProfileMaterialModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ReedProfileMaterial")
    Constant("available") { true }
    Constant("supportsBrowserChrome") { true }
    Constant("supportsHomeHeaderBackdrop") { true }
    Constant("supportsToolbarFeather") { true }
    Constant("supportsSystemHomeScrollEdge") {
      if #available(iOS 26, *) { return true }
      return false
    }
    Constant("supportsSoftScrollEdgeStyle") { true }
    Constant("supportsProfileEdgeTail") { true }
    Constant("supportsHomeScrollEdgeLabels") { true }
    Constant("supportsSwiftUITabs") {
      if #available(iOS 26, *) { return true }
      return false
    }
    Constant("supportsCompactSwiftUITabs") { true }
    Constant("floatingTabBarHeight") { Double(tabDockControlSize) }
    Constant("supportsProfileGradient") { true }
    AsyncFunction("sampleSiteArtwork") { (image: SharedRef<UIImage>) -> [Int]? in
      siteArtworkPixels(image.ref)
    }
    View(ReedProfileMaterialView.self) {
      Prop("variant") { (view: ReedProfileMaterialView, value: String?) in
        view.setVariant(value)
      }
      Prop("featherHeight") { (view: ReedProfileMaterialView, value: Double?) in
        view.setHomeFeatherHeight(value)
      }
    }
    View(ReedProfileGradientView.self) {
      Prop("stops") { (view: ReedProfileGradientView, stops: [ReedProfileGradientStop]) in
        view.setStops(stops)
      }
    }
    View(ReedHomeScrollEdgeView.self) {
      Prop("scrollHostTag") { (view: ReedHomeScrollEdgeView, tag: Int?) in
        view.setScrollHostTag(tag)
      }
      Prop("fallbackColor") { (view: ReedHomeScrollEdgeView, color: UIColor) in
        view.fallbackColor = color
      }
      Prop("automaticStyle") { (view: ReedHomeScrollEdgeView, automatic: Bool?) in
        view.setAutomaticStyle(automatic ?? false)
      }
      Prop("softStyle") { (view: ReedHomeScrollEdgeView, soft: Bool?) in
        view.setSoftStyle(soft ?? false)
      }
    }
    View(ReedHomeChannelLabelView.self) {
      Prop("title") { (view: ReedHomeChannelLabelView, title: String) in
        view.label.text = title
      }
      Prop("ink") { (view: ReedHomeChannelLabelView, color: UIColor) in
        view.label.textColor = color
      }
      Prop("scalesText") { (view: ReedHomeChannelLabelView, scales: Bool) in
        view.scalesText = scales
      }
      Prop("pointSize") { (view: ReedHomeChannelLabelView, size: Double?) in
        view.pointSize = CGFloat(size ?? 16)
      }
      Prop("medium") { (view: ReedHomeChannelLabelView, medium: Bool?) in
        view.medium = medium ?? true
      }
      Prop("edgeTail") { (view: ReedHomeChannelLabelView, tail: Double?) in
        view.edgeTail = CGFloat(tail ?? 0)
      }
    }
    View(ReedSwiftUITabBarView.self) {
      Events("onTabSelected", "onPublish")
      Prop("items") { (view: ReedSwiftUITabBarView, items: [ReedTabItem]) in view.items = items }
      Prop("selectedRoute") { (view: ReedSwiftUITabBarView, route: String) in view.selectedRoute = route }
      Prop("publishTitle") { (view: ReedSwiftUITabBarView, title: String) in view.publishTitle = title }
      Prop("dark") { (view: ReedSwiftUITabBarView, dark: Bool) in view.dark = dark }
      Prop("ink") { (view: ReedSwiftUITabBarView, ink: UIColor) in view.ink = ink }
    }
  }
}

private func siteArtworkPixels(_ artwork: UIImage) -> [Int]? {
  guard let image = artwork.cgImage, image.width > 0, image.height > 0,
        let colorSpace = CGColorSpace(name: CGColorSpace.sRGB) else { return nil }
  let side = 32
  var pixels = [UInt8](repeating: 0, count: side * side * 4)
  let drawn = pixels.withUnsafeMutableBytes { buffer -> Bool in
    let layout = CGBitmapInfo.byteOrder32Big.rawValue | CGImageAlphaInfo.premultipliedLast.rawValue
    guard let context = CGContext(data: buffer.baseAddress, width: side, height: side, bitsPerComponent: 8,
                                  bytesPerRow: side * 4, space: colorSpace, bitmapInfo: layout) else { return false }
    let scale = CGFloat(side) / CGFloat(max(image.width, image.height))
    let width = CGFloat(image.width) * scale
    let height = CGFloat(image.height) * scale
    context.interpolationQuality = .high
    context.draw(image, in: CGRect(x: (CGFloat(side) - width) / 2, y: (CGFloat(side) - height) / 2,
                                   width: width, height: height))
    return true
  }
  return drawn ? pixels.map(Int.init) : nil
}

struct ReedProfileGradientStop: Record {
  @Field var location: Double = 0
  @Field var color: UIColor? = nil
}

final class ReedProfileGradientView: ExpoView {
  override class var layerClass: AnyClass { CAGradientLayer.self }

  func setStops(_ stops: [ReedProfileGradientStop]) {
    guard let gradient = layer as? CAGradientLayer else { return }
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    gradient.colors = stops.map { ($0.color ?? .clear).cgColor }
    gradient.locations = stops.map { NSNumber(value: $0.location) }
    CATransaction.commit()
  }
}

final class ReedScrollEdgeLabel: UILabel {
  var edgeTail: CGFloat = 0 {
    didSet { setNeedsDisplay() }
  }

  override func drawText(in rect: CGRect) {
    super.drawText(in: rect.inset(by: UIEdgeInsets(top: 0, left: 0, bottom: edgeTail, right: 0)))
  }
}

final class ReedHomeChannelLabelView: ExpoView {
  let label = ReedScrollEdgeLabel()
  var edgeTail: CGFloat = 0 {
    didSet { setNeedsLayout() }
  }
  var scalesText = true {
    didSet { updateFont() }
  }
  var pointSize: CGFloat = 16 {
    didSet { updateFont() }
  }
  var medium = true {
    didSet { updateFont() }
  }

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    label.textAlignment = .center
    label.isAccessibilityElement = false
    label.isUserInteractionEnabled = false
    addSubview(label)
    updateFont()
    if #available(iOS 17, *) {
      registerForTraitChanges([UITraitPreferredContentSizeCategory.self]) {
        (view: ReedHomeChannelLabelView, _: UITraitCollection) in view.updateFont()
      }
    }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    // Give the edge effect the label's surrounding line space while keeping the glyphs centered.
    let lineSpace = max(0, min(7, (36 - bounds.height) / 2))
    var frame = bounds.insetBy(dx: 0, dy: -lineSpace)
    // The native edge effect follows this protected area; the label still draws in the original frame.
    frame.size.height += edgeTail
    label.edgeTail = edgeTail
    label.frame = frame
  }

  private func updateFont() {
    let base = UIFont.systemFont(ofSize: pointSize, weight: medium ? .medium : .regular)
    label.font = scalesText
      ? UIFontMetrics(forTextStyle: .headline).scaledFont(for: base, maximumPointSize: pointSize * 1.4, compatibleWith: traitCollection)
      : base
  }
}

final class ReedHomeScrollEdgeView: ExpoView {
  private var scrollHostTag: Int?
  private var automaticStyle = false
  private var softStyle = false
  private var edgeBinding: AnyObject?
  private let fallback = CALayer()
  var fallbackColor = UIColor.systemBackground {
    didSet { fallback.backgroundColor = fallbackColor.cgColor }
  }

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    fallback.backgroundColor = fallbackColor.cgColor
    // Fabric inserts mounted views at child indices independently of this background layer.
    fallback.zPosition = -1
    layer.insertSublayer(fallback, at: 0)
  }

  func setScrollHostTag(_ tag: Int?) {
    guard scrollHostTag != tag else { return }
    scrollHostTag = tag
    updateBinding()
    // A sibling page and the header can arrive in the same Fabric mount batch.
    if tag != nil && edgeBinding == nil {
      DispatchQueue.main.async { [weak self] in self?.updateBinding() }
    }
  }

  func setAutomaticStyle(_ automatic: Bool) {
    guard automaticStyle != automatic else { return }
    automaticStyle = automatic
    updateBinding()
  }

  func setSoftStyle(_ soft: Bool) {
    guard softStyle != soft else { return }
    softStyle = soft
    updateBinding()
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    updateBinding()
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    fallback.frame = bounds
    if edgeBinding == nil { updateBinding() }
  }

  private func updateBinding() {
    guard #available(iOS 26, *) else { return }
    let activeScroll = scrollHostTag.flatMap { appContext?.findView(withTag: $0, ofType: UIView.self) }
      .flatMap(findScrollView)
    let current = edgeBinding as? ReedHomeScrollEdgeBinding
    if window != nil, let activeScroll, activeScroll.window === window {
      let style: UIScrollEdgeEffect.Style
      if softStyle {
        style = .soft
      } else {
        style = automaticStyle ? .automatic : .hard
      }
      if let current, current.scrollView === activeScroll {
        current.setStyle(style)
      } else {
        current?.detach(from: self)
        edgeBinding = ReedHomeScrollEdgeBinding(scrollView: activeScroll, container: self, style: style)
      }
      fallback.isHidden = true
    } else {
      current?.detach(from: self)
      edgeBinding = nil
      fallback.isHidden = false
    }
  }

  private func findScrollView(in view: UIView) -> UIScrollView? {
    if let scrollView = view as? UIScrollView { return scrollView }
    for child in view.subviews {
      if let scrollView = findScrollView(in: child) { return scrollView }
    }
    return nil
  }
}

@available(iOS 26, *)
@MainActor
private final class ReedHomeScrollEdgeBinding {
  private let interaction = UIScrollEdgeElementContainerInteraction()
  weak var scrollView: UIScrollView?
  private let previousStyle: UIScrollEdgeEffect.Style
  private let previousHidden: Bool

  init(scrollView: UIScrollView, container: UIView, style: UIScrollEdgeEffect.Style) {
    self.scrollView = scrollView
    let edge = scrollView.topEdgeEffect
    previousStyle = edge.style
    previousHidden = edge.isHidden
    edge.style = style
    edge.isHidden = false
    interaction.scrollView = scrollView
    interaction.edge = .top
    container.addInteraction(interaction)
  }

  func setStyle(_ style: UIScrollEdgeEffect.Style) {
    scrollView?.topEdgeEffect.style = style
  }

  func detach(from container: UIView) {
    container.removeInteraction(interaction)
    scrollView?.topEdgeEffect.style = previousStyle
    scrollView?.topEdgeEffect.isHidden = previousHidden
  }
}

struct ReedTabItem: Record, Identifiable {
  @Field var id = ""
  @Field var title = ""
  @Field var symbol = ""
}

private let tabDockControlSize: CGFloat = 52

@MainActor
private final class ReedTabBarState: ObservableObject {
  @Published var items: [ReedTabItem] = []
  @Published var selectedRoute = "index"
  @Published var publishTitle = ""
  @Published var ink = UIColor.label
}

final class ReedSwiftUITabBarView: ExpoView {
  let onTabSelected = EventDispatcher()
  let onPublish = EventDispatcher()

  private let state = ReedTabBarState()
  private var host: UIViewController?
  var items: [ReedTabItem] = [] { didSet { state.items = items } }
  var selectedRoute = "index" { didSet { state.selectedRoute = selectedRoute } }
  var publishTitle = "" { didSet { state.publishTitle = publishTitle } }
  var dark = false { didSet { host?.overrideUserInterfaceStyle = dark ? .dark : .light } }
  var ink = UIColor.label { didSet { state.ink = ink } }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    guard window != nil else {
      host?.willMove(toParent: nil)
      host?.view.removeFromSuperview()
      host?.removeFromParent()
      host = nil
      return
    }
    guard #available(iOS 26, *), host == nil, let parent = reactViewController() else { return }

    let controller = UIHostingController(rootView: ReedCompactTabBar(state: state, select: { [weak self] route in
      self?.onTabSelected(["route": route])
    }, publish: { [weak self] in
      self?.onPublish([:])
    }))
    controller.safeAreaRegions = []
    controller.overrideUserInterfaceStyle = dark ? .dark : .light
    parent.addChild(controller)
    controller.view.backgroundColor = .clear
    controller.view.frame = bounds
    controller.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    addSubview(controller.view)
    controller.didMove(toParent: parent)
    host = controller
  }
}

@available(iOS 26, *)
private struct ReedCompactTabBar: View {
  @ObservedObject var state: ReedTabBarState
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Namespace private var selection
  let select: (String) -> Void
  let publish: () -> Void

  var body: some View {
    let ink = Color(uiColor: state.ink)
    GlassEffectContainer(spacing: 4) {
      HStack(spacing: 10) {
        HStack(spacing: 0) {
          ForEach(state.items) { item in
            let selected = item.id == state.selectedRoute
            Button {
              select(item.id)
            } label: {
              glyph(ReedNavigationGlyph.tab(item.id, selected: selected), symbol: item.symbol)
                .frame(maxWidth: .infinity)
                .frame(height: 44)
                .background {
                  if selected {
                    Capsule().fill(ink.opacity(0.12)).matchedGeometryEffect(id: "selection", in: selection)
                  }
                }
                .contentShape(Capsule())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(item.title)
            .accessibilityIdentifier("reader-tab-\(item.id)")
            .accessibilityAddTraits(selected ? .isSelected : [])
          }
        }
        .padding(4)
        .frame(maxWidth: 272)
        .glassEffect(.regular.interactive(), in: Capsule())
        .animation(reduceMotion ? nil : .easeInOut(duration: 0.18), value: state.selectedRoute)

        Button(action: publish) {
          glyph(ReedNavigationGlyph.add, symbol: "plus")
            .frame(width: tabDockControlSize, height: tabDockControlSize)
            .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .glassEffect(.regular.interactive(), in: Circle())
        .accessibilityLabel(state.publishTitle)
        .accessibilityIdentifier("reader-publish")
      }
      .foregroundStyle(ink)
      .padding(.horizontal, 16)
    }
  }

  @ViewBuilder
  private func glyph(_ artwork: UIImage?, symbol: String) -> some View {
    if let artwork {
      Image(uiImage: artwork)
    } else {
      Image(systemName: symbol).font(.system(size: 22, weight: .medium))
    }
  }
}

@MainActor
private enum ReedNavigationGlyph {
  static func tab(_ route: String, selected: Bool) -> UIImage? {
    let name: String
    switch route {
    case "for-you": name = "compass"
    case "messages": name = "bell"
    default: name = "home"
    }
    return (selected ? images[name + "-fill"] : nil) ?? images[name]
  }

  static var add: UIImage? { images["plus"] }

  // The supplied canvases have different amounts of transparent padding.
  private static let inkHeights: [String: CGFloat] = [
    "home": 55, "home-fill": 55, "compass": 60, "compass-fill": 60,
    "bell": 54, "bell-fill": 54, "plus": 54,
  ]
  private static let images: [String: UIImage] = {
    guard let bundleURL = Bundle.main.url(forResource: "ReedKubaiIcons", withExtension: "bundle"),
          let bundle = Bundle(url: bundleURL) else { return [:] }
    let canvas = CGSize(width: 30, height: 30)
    return Dictionary(uniqueKeysWithValues: inkHeights.compactMap { name, inkHeight in
      guard let url = bundle.url(forResource: name, withExtension: "png"),
            let image = UIImage(contentsOfFile: url.path) else { return nil }
      let side = canvas.width * 54 / inkHeight
      let inset = (canvas.width - side) / 2
      let format = UIGraphicsImageRendererFormat()
      format.scale = 3
      let artwork = UIGraphicsImageRenderer(size: canvas, format: format).image { _ in
        image.draw(in: CGRect(x: inset, y: inset, width: side, height: side))
      }
      return (name, artwork.withRenderingMode(.alwaysTemplate))
    })
  }()
}

final class ReedProfileMaterialView: ExpoView {
  private let material = UIVisualEffectView(effect: UIBlurEffect(style: .systemThinMaterialDark))
  private let backdrop = CAGradientLayer()
  private var variant: String?
  private let homeMask = UIImageView()
  private var homeFeatherHeight: CGFloat = 22
  private var homeMaskSize: CGSize = .zero

  private var usesToolbarMask: Bool {
    variant == "toolbarLight" || variant == "toolbarDark"
  }

  private var usesFeatherMask: Bool {
    variant == "homeLight" || variant == "homeDark" || usesToolbarMask
  }

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    isUserInteractionEnabled = false
    accessibilityElementsHidden = true
    material.frame = bounds
    material.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    addSubview(material)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    if usesFeatherMask {
      updateHomeMask()
    } else if backdrop.superlayer != nil {
      backdrop.frame = bounds
    } else if layer.shadowOpacity > 0 {
      layer.shadowPath = UIBezierPath(roundedRect: bounds, cornerRadius: 19).cgPath
    }
  }

  func setVariant(_ value: String?) {
    guard variant != value else { return }
    variant = value
    if usesFeatherMask {
      let dark = value == "homeDark" || value == "toolbarDark"
      let toolbar = usesToolbarMask
      let blur: UIBlurEffect.Style = toolbar
        ? (dark ? .systemUltraThinMaterialDark : .systemUltraThinMaterialLight)
        : (dark ? .systemMaterialDark : .systemMaterialLight)
      backdrop.removeFromSuperlayer()
      material.isHidden = false
      material.effect = UIBlurEffect(style: blur)
      material.layer.cornerRadius = 0
      material.clipsToBounds = false
      // Match the feed surface at the opaque edge while keeping the wash inside the feather.
      let feedSurface = dark ? UIColor(red: 21 / 255, green: 23 / 255, blue: 21 / 255, alpha: 1) : .white
      material.contentView.backgroundColor = toolbar ? feedSurface.withAlphaComponent(0.48)
        : (dark ? UIColor.black.withAlphaComponent(0.10) : UIColor.white.withAlphaComponent(0.13))
      layer.cornerRadius = 0
      layer.borderWidth = 0
      layer.shadowOpacity = 0
      homeMaskSize = .zero
      setNeedsLayout()
      return
    }
    if material.mask != nil {
      material.mask = nil
      homeMaskSize = .zero
    }
    let isBackdrop = value == "lightBackdrop" || value == "darkBackdrop"
    let isControl = value == "lightControl" || value == "darkControl"
    let isDark = value == "darkControl" || value == "darkBackdrop"
    material.isHidden = isBackdrop
    layer.cornerRadius = isControl ? 19 : 0
    layer.cornerCurve = .continuous
    layer.borderWidth = isControl ? 0.5 : 0
    layer.borderColor = UIColor.white.withAlphaComponent(isDark ? 0.18 : 0.26).cgColor
    layer.shadowColor = UIColor.black.cgColor
    layer.shadowOpacity = isControl ? (isDark ? 0.38 : 0.22) : 0
    layer.shadowRadius = 28
    layer.shadowOffset = CGSize(width: 0, height: 12)

    if isBackdrop {
      backdrop.colors = [0.0, isDark ? 0.12 : 0.05, isDark ? 0.28 : 0.14].map {
        UIColor.black.withAlphaComponent($0).cgColor
      }
      backdrop.locations = [0, 0.55, 1]
      if backdrop.superlayer == nil { layer.insertSublayer(backdrop, at: 0) }
    } else {
      backdrop.removeFromSuperlayer()
      material.effect = UIBlurEffect(style: value == "lightControl" ? .systemThinMaterialLight : .systemThinMaterialDark)
      material.layer.cornerRadius = isControl ? 19 : 0
      material.layer.cornerCurve = .continuous
      material.clipsToBounds = isControl
      material.contentView.backgroundColor = isControl
        ? (isDark ? UIColor.black.withAlphaComponent(0.10) : UIColor.white.withAlphaComponent(0.12)) : .clear
    }
    setNeedsLayout()
  }

  func setHomeFeatherHeight(_ value: Double?) {
    let height = max(0, CGFloat(value ?? 22))
    guard homeFeatherHeight != height else { return }
    homeFeatherHeight = height
    homeMaskSize = .zero
    if usesFeatherMask { setNeedsLayout() }
  }

  private func updateHomeMask() {
    let size = material.bounds.size
    guard size != homeMaskSize, size.width > 0, size.height > 0 else { return }
    homeMaskSize = size
    guard homeFeatherHeight > 0 else {
      material.mask = nil
      return
    }

    homeMask.frame = material.bounds
    let format = UIGraphicsImageRendererFormat()
    format.scale = 2
    let renderer = UIGraphicsImageRenderer(size: CGSize(width: 1, height: size.height), format: format)
    // Release the material quickly below Home's tabs so the moving feed regains definition.
    let stops: [CGFloat] = usesToolbarMask ? [0, 0.24, 0.60, 1] : [0, 0.36, 0.72, 1]
    let alpha: [CGFloat] = usesToolbarMask ? [1, 0.40, 0.08, 0] : [1, 0.79, 0.27, 0]
    homeMask.image = renderer.image { rendererContext in
      let colors = alpha.map { UIColor.white.withAlphaComponent($0).cgColor } as CFArray
      guard let gradient = CGGradient(colorsSpace: nil, colors: colors, locations: stops) else { return }
      rendererContext.cgContext.drawLinearGradient(gradient,
        start: CGPoint(x: 0, y: max(0, size.height - homeFeatherHeight)),
        end: CGPoint(x: 0, y: size.height), options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])
    }
    // UIKit copies effect masks. Assign the resized mask again so its internal backdrop uses the current geometry.
    material.mask = nil
    material.mask = homeMask
  }
}
