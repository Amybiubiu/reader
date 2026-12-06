import ExpoModulesCore
import UIKit

struct ReedMenuItem: Record {
  @Field var id: String = ""
  @Field var label: String = ""
  @Field var symbol: String?
  @Field var destructive = false
  @Field var disabled = false
  @Field var selected = false
  @Field var children: [ReedMenuItem] = []
}

public final class ReedNativeMenuModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ReedNativeMenu")
    Constant("available") { true }
    Constant("supportsGlassButtons") {
      if #available(iOS 26, *) { return true }
      return false
    }
    Constant("supportsClearGlassButtons") {
      if #available(iOS 26, *) { return true }
      return false
    }
    Constant("supportsVocabularyGlassButton") {
      if #available(iOS 26, *) { return true }
      return false
    }

    View(ReedNativeMenuView.self) {
      Events("onMenuAction")
      Prop("items") { (view: ReedNativeMenuView, items: [ReedMenuItem]) in
        view.setItems(items)
      }
      Prop("buttonLabel") { (view: ReedNativeMenuView, label: String) in
        view.button.accessibilityLabel = label
      }
      Prop("buttonTestID") { (view: ReedNativeMenuView, identifier: String?) in
        view.button.accessibilityIdentifier = identifier
      }
      Prop("glassDark") { (view: ReedNativeMenuView, dark: Bool?) in
        view.glassDark = dark
      }
      Prop("clearGlass") { (view: ReedNativeMenuView, clear: Bool?) in
        view.clearGlass = clear == true
      }
    }

    View(ReedGlassActionView.self) {
      ViewName("ReedGlassActionView")
      // React Native 0.83 base views already bubble `topPress` as `onPress`.
      // Declaring a native direct `onPress` here makes Fabric throw
      // "Event cannot be both direct and bubbling: topPress", so this view
      // reports its action under a distinct, non-conflicting name.
      Events("onGlassPress")
      Prop("icon") { (view: ReedGlassActionView, icon: String?) in
        view.icon = icon
      }
      Prop("title") { (view: ReedGlassActionView, title: String?) in
        view.title = title
      }
      Prop("buttonLabel") { (view: ReedGlassActionView, label: String) in
        view.button.accessibilityLabel = label
      }
      Prop("buttonTestID") { (view: ReedGlassActionView, identifier: String?) in
        view.button.accessibilityIdentifier = identifier
      }
      Prop("dark") { (view: ReedGlassActionView, dark: Bool) in
        view.button.overrideUserInterfaceStyle = dark ? .dark : .light
      }
      Prop("clearGlass") { (view: ReedGlassActionView, clear: Bool?) in
        view.clearGlass = clear == true
      }
      Prop("disabled") { (view: ReedGlassActionView, disabled: Bool?) in
        view.button.isEnabled = disabled != true
      }
      Prop("alignLeading") { (view: ReedGlassActionView, leading: Bool?) in
        view.button.contentHorizontalAlignment = leading == true ? .leading : .center
      }
      Prop("ink") { (view: ReedGlassActionView, ink: UIColor?) in
        view.ink = ink
      }
    }
  }
}

final class ReedGlassActionView: ExpoView {
  let onGlassPress = EventDispatcher()
  let button = UIButton(type: .system)
  var icon: String? { didSet { updateConfiguration() } }
  var title: String? { didSet { updateConfiguration() } }
  var clearGlass = false { didSet { updateConfiguration() } }
  var ink: UIColor? { didSet { updateConfiguration() } }

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    isAccessibilityElement = false
    button.frame = bounds
    button.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    button.isAccessibilityElement = true
    button.titleLabel?.adjustsFontForContentSizeCategory = true
    button.addAction(UIAction { [weak self] _ in self?.onGlassPress() }, for: .primaryActionTriggered)
    addSubview(button)
  }

  private func updateConfiguration() {
    var configuration = ReedGlassButtonStyle.configuration(icon: icon, title: title, clearGlass: clearGlass)
    if let ink { configuration?.baseForegroundColor = ink }
    button.configuration = configuration
  }
}

@MainActor
private enum ReedGlassButtonStyle {
  static func configuration(icon: String?, title: String?, clearGlass: Bool) -> UIButton.Configuration? {
    guard #available(iOS 26, *) else { return nil }
    var style = clearGlass ? UIButton.Configuration.clearGlass() : UIButton.Configuration.glass()
    style.cornerStyle = .capsule
    style.image = icon == "vocabulary" ? vocabularyGlyph : icon.flatMap { icons[$0] }
    style.title = title
    style.contentInsets = title == nil ? .zero : NSDirectionalEdgeInsets(top: 8, leading: 12, bottom: 8, trailing: 12)
    style.background.backgroundInsets = NSDirectionalEdgeInsets(top: 4, leading: 4, bottom: 4, trailing: 4)
    style.indicator = .none
    style.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { incoming in
      var attributes = incoming
      attributes.font = UIFontMetrics(forTextStyle: .subheadline).scaledFont(for: .systemFont(ofSize: 14, weight: .semibold))
      return attributes
    }
    return style
  }

  private static let vocabularyGlyph: UIImage = {
    let base = UIFont.systemFont(ofSize: 17, weight: .semibold)
    let font = base.fontDescriptor.withDesign(.serif).map { UIFont(descriptor: $0, size: base.pointSize) } ?? base
    let glyph = NSAttributedString(string: "V", attributes: [.font: font])
    let size = CGSize(width: 22, height: 22)
    return UIGraphicsImageRenderer(size: size).image { _ in
      let x = (size.width - glyph.size().width) / 2
      let y = (size.height + font.capHeight) / 2 - font.ascender
      glyph.draw(at: CGPoint(x: x, y: y))
    }.withRenderingMode(.alwaysTemplate)
  }()

  private static let icons: [String: UIImage] = {
    guard let url = Bundle.main.url(forResource: "ReedKubaiIcons", withExtension: "bundle"),
      let bundle = Bundle(url: url) else { return [:] }
    return ["back": "chevron-left", "more": "more-horizontal", "close": "x"].compactMapValues { name in
      guard let asset = bundle.url(forResource: name, withExtension: "png"),
        let data = try? Data(contentsOf: asset), let image = UIImage(data: data, scale: 3) else { return nil }
      let size = CGSize(width: 22, height: 22)
      return UIGraphicsImageRenderer(size: size).image { _ in image.draw(in: CGRect(origin: .zero, size: size)) }
        .withRenderingMode(.alwaysTemplate)
    }
  }()
}

final class ReedNativeMenuView: ExpoView {
  let onMenuAction = EventDispatcher()
  let button = UIButton(type: .system)
  var glassDark: Bool? {
    didSet {
      button.overrideUserInterfaceStyle = glassDark.map { $0 ? .dark : .light } ?? .unspecified
      updateConfiguration()
    }
  }
  var clearGlass = false { didSet { updateConfiguration() } }

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    isAccessibilityElement = false
    button.frame = bounds
    button.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    button.isAccessibilityElement = true
    button.showsMenuAsPrimaryAction = true
    if #available(iOS 16.0, *) {
      button.preferredMenuElementOrder = .fixed
    }
    addSubview(button)
  }

  func setItems(_ items: [ReedMenuItem]) {
    button.menu = UIMenu(children: items.map(menuElement))
  }

  private func updateConfiguration() {
    button.configuration = glassDark == nil ? nil : ReedGlassButtonStyle.configuration(icon: "more", title: nil, clearGlass: clearGlass)
  }

  private func menuElement(_ item: ReedMenuItem) -> UIMenuElement {
    let image = item.symbol.flatMap { ReedMenuGlyph.images[$0] ?? UIImage(systemName: $0) }
    if !item.children.isEmpty {
      return UIMenu(title: item.label, image: image, identifier: UIMenu.Identifier(item.id), children: item.children.map(menuElement))
    }
    var attributes: UIMenuElement.Attributes = []
    if item.destructive { attributes.insert(.destructive) }
    if item.disabled { attributes.insert(.disabled) }
    return UIAction(
      title: item.label,
      image: image,
      identifier: UIAction.Identifier(item.id),
      attributes: attributes,
      state: item.selected ? .on : .off
    ) { [weak self] _ in
      self?.onMenuAction(["id": item.id])
    }
  }
}

@MainActor
private enum ReedMenuGlyph {
  static let images: [String: UIImage] = {
    guard let bundleURL = Bundle.main.url(forResource: "ReedKubaiIcons", withExtension: "bundle"),
      let bundle = Bundle(url: bundleURL) else { return [:] }
    let names = [
      "doc.on.doc": "copy",
      "trash": "trash",
      "exclamationmark.bubble": "message-square-warning",
      "flag": "flag",
      "link": "link",
      "quote.bubble": "message-square-quote",
      "text.alignleft": "align-left",
      "globe": "globe",
      "pencil": "pencil",
      "square.and.arrow.up": "share",
      "info.circle": "info",
      "hand.raised": "hand",
      "star": "star",
      "gearshape": "settings",
      "person.2": "users",
      "rectangle.portrait.and.arrow.right": "log-out",
      "exclamationmark.triangle": "triangle-alert",
      "character.bubble": "languages",
      "arrow.uturn.backward": "undo",
      "chevron.left": "chevron-left",
      "chevron.right": "chevron-right",
      "safari": "compass",
    ]
    return names.compactMapValues { name in
      guard let url = bundle.url(forResource: name, withExtension: "png"),
        let data = try? Data(contentsOf: url),
        let image = UIImage(data: data, scale: 3) else { return nil }
      return image.withRenderingMode(.alwaysTemplate)
    }
  }()
}
