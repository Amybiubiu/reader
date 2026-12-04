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
      Prop("showTitles") { (view: ReedSwiftUITabBarView, show: Bool) in view.showTitles = show }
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

// Match the separate publish circle to the untransformed compact UIKit platter.
private let tabDockControlSize: CGFloat = 62

@MainActor
private final class ReedTabBarState: ObservableObject {
  @Published var publishTitle = ""
  @Published var ink = UIColor.label
}

final class ReedSwiftUITabBarView: ExpoView {
  let onTabSelected = EventDispatcher()
  let onPublish = EventDispatcher()

  private let state = ReedTabBarState()
  private let actionSpace: CGFloat = 75
  private let buttonSize = tabDockControlSize
  private let compactPlatterWidth: CGFloat = 274
  private var tabsHost: UIViewController?
  private var publishHost: UIViewController?
  private var dockCenterY: CGFloat {
    bounds.height - max(48, safeAreaInsets.bottom + 18)
  }
  var items: [ReedTabItem] = [] { didSet { updateTabs() } }
  var selectedRoute = "index" { didSet { updateTabs() } }
  var showTitles = false { didSet { updateTabs() } }
  var publishTitle = "" { didSet { state.publishTitle = publishTitle } }
  var dark = false { didSet {
    tabsHost?.overrideUserInterfaceStyle = dark ? .dark : .light
    publishHost?.overrideUserInterfaceStyle = dark ? .dark : .light
  } }
  var ink = UIColor.label { didSet {
    state.ink = ink
    updateTabs()
  } }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window == nil {
      detachHosts()
      return
    }
    attachHosts()
    setNeedsLayout()
  }

  private func attachHosts() {
    guard #available(iOS 26, *), window != nil, let parent = reactViewController() else { return }
    if tabsHost?.parent === parent && publishHost?.parent === parent { return }

    detachHosts()
    let tabs = ReedSystemTabController { [weak self] route in
      self?.onTabSelected(["route": route])
    }
    tabs.traitOverrides.horizontalSizeClass = .compact
    tabs.additionalSafeAreaInsets.right = actionSpace
    tabsHost = tabs
    updateTabs()

    let publish = UIHostingController(rootView: ReedSystemPublishButton(state: state) { [weak self] in
      self?.onPublish([:])
    })
    publish.safeAreaRegions = []
    publishHost = publish

    for host: UIViewController in [tabs, publish] {
      host.overrideUserInterfaceStyle = dark ? .dark : .light
      host.view.backgroundColor = .clear
      parent.addChild(host)
      addSubview(host.view)
      host.didMove(toParent: parent)
    }
  }

  private func updateTabs() {
    guard #available(iOS 26, *), let controller = tabsHost as? ReedSystemTabController else { return }
    controller.update(items: items, selectedRoute: selectedRoute, showTitles: showTitles, ink: ink)
  }

  private func detachHosts() {
    for host in [tabsHost, publishHost].compactMap({ $0 }) {
      host.willMove(toParent: nil)
      host.view.removeFromSuperview()
      host.removeFromParent()
    }
    tabsHost = nil
    publishHost = nil
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    attachHosts()
    // Let UIKit lay out the platter and selection indicator at their natural height.
    tabsHost?.view.frame = CGRect(x: -actionSpace, y: 0, width: bounds.width + actionSpace, height: bounds.height)
    let trailingInset = max(12, (bounds.width - actionSpace - compactPlatterWidth) / 2)
    publishHost?.view.frame = CGRect(x: bounds.width - buttonSize - trailingInset,
      y: dockCenterY - buttonSize / 2, width: buttonSize, height: buttonSize)
  }

  override func point(inside point: CGPoint, with event: UIEvent?) -> Bool {
    return bounds.contains(point) && abs(point.y - dockCenterY) <= buttonSize / 2 + 4
  }
}

@available(iOS 26, *)
private final class ReedSystemTabController: UITabBarController, UITabBarControllerDelegate {
  private static let routes = [
    (id: "index", title: "Home", symbol: "house"),
    (id: "for-you", title: "Topics", symbol: "safari"),
    (id: "messages", title: "Messages", symbol: "bell"),
  ]
  private let select: (String) -> Void

  init(select: @escaping (String) -> Void) {
    self.select = select
    super.init(nibName: nil, bundle: nil)
    mode = .tabBar
    tabBarMinimizeBehavior = .never
    delegate = self
    // The React Native screens remain the content. These controllers own only the system tab bar.
    setViewControllers(Self.routes.map { route in
      let screen = UIViewController()
      screen.view.backgroundColor = .clear
      screen.tabBarItem.accessibilityIdentifier = "reader-tab-\(route.id)"
      return screen
    }, animated: false)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError() }

  func update(items: [ReedTabItem], selectedRoute: String, showTitles: Bool, ink: UIColor) {
    for (route, screen) in zip(Self.routes, viewControllers ?? []) {
      let item = screen.tabBarItem!
      let label = items.first { $0.id == route.id }?.title ?? route.title
      item.accessibilityLabel = label
      item.title = showTitles ? label : nil
      item.image = ReedNavigationGlyph.tab(route.id, selected: false, compact: !showTitles)
        ?? UIImage(systemName: route.symbol)
      item.selectedImage = ReedNavigationGlyph.tab(route.id, selected: true, compact: !showTitles)
        ?? UIImage(systemName: route.symbol + ".fill")
    }
    tabBar.tintColor = ink
    tabBar.unselectedItemTintColor = ink
    if let index = Self.routes.firstIndex(where: { $0.id == selectedRoute }), index != selectedIndex {
      selectedIndex = index
    }
  }

  override func viewDidAppear(_ animated: Bool) {
    super.viewDidAppear(animated)
    if isTabBarHidden { setTabBarHidden(false, animated: false) }
  }

  func tabBarController(_ tabBarController: UITabBarController, didSelect viewController: UIViewController) {
    if Self.routes.indices.contains(selectedIndex) { select(Self.routes[selectedIndex].id) }
  }
}

@available(iOS 26, *)
private struct ReedSystemPublishButton: View {
  @ObservedObject var state: ReedTabBarState
  let publish: () -> Void

  var body: some View {
    Button(action: publish) {
      Group {
        if let glyph = ReedNavigationGlyph.add {
          Image(uiImage: glyph)
        } else {
          Image(systemName: "plus")
        }
      }
      .foregroundStyle(Color(uiColor: state.ink))
      .frame(width: tabDockControlSize, height: tabDockControlSize)
      .contentShape(Circle())
    }
    .buttonStyle(.plain)
    .glassEffect(.regular.interactive(), in: Circle())
    .accessibilityLabel(state.publishTitle)
    .accessibilityIdentifier("reader-publish")
  }
}

@MainActor
private enum ReedNavigationGlyph {
  static func tab(_ route: String, selected: Bool, compact: Bool) -> UIImage? {
    let name: String
    switch route {
    case "for-you": name = "compass"
    case "messages": name = "bell"
    default: name = "home"
    }
    let artwork = compact ? compactTabImages : images
    return (selected ? artwork[name + "-fill"] : nil) ?? artwork[name]
  }

  static var add: UIImage? { images["plus"] }

  // Visible height of the 3× artwork in its 72-pixel canvas. Each tab uses the plus as the size reference.
  private static let publishGlyphInkHeight: CGFloat = 54
  private static let tabGlyphInkHeights: [String: CGFloat] = [
    "home": 55, "home-fill": 55, "compass": 60, "compass-fill": 60,
    "bell": 54, "bell-fill": 54,
  ]
  private static let compactTabImages: [String: UIImage] = {
    Dictionary(uniqueKeysWithValues: images.compactMap { name, image -> (String, UIImage)? in
      guard let inkHeight = tabGlyphInkHeights[name] else { return nil }
      let opticalScale = publishGlyphInkHeight / inkHeight
      let canvas = image.size
      let width = canvas.width * opticalScale
      let height = canvas.height * opticalScale
      let rect = CGRect(x: (canvas.width - width) / 2, y: (canvas.height - height) / 2, width: width, height: height)
      let format = UIGraphicsImageRendererFormat()
      format.scale = image.scale
      let scaled = UIGraphicsImageRenderer(size: canvas, format: format).image { _ in
        image.draw(in: rect)
      }.withRenderingMode(.alwaysTemplate)
      return (name, scaled)
    })
  }()

  private static let images: [String: UIImage] = {
    guard let bundleURL = Bundle.main.url(forResource: "ReedKubaiIcons", withExtension: "bundle"),
      let bundle = Bundle(url: bundleURL) else { return [:] }
    let names = ["home", "home-fill", "compass", "compass-fill", "bell", "bell-fill", "plus"]
    return Dictionary(uniqueKeysWithValues: names.compactMap { name in
      guard let url = bundle.url(forResource: name, withExtension: "png"),
        let data = try? Data(contentsOf: url),
        let image = UIImage(data: data, scale: 3) else { return nil }
      return (name, image.withRenderingMode(.alwaysTemplate))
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
