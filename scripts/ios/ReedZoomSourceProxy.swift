private final class ReedZoomSourceProxy {
  private weak var source: UIView?
  private var artwork: UIImage?
  private var overlay: UIImageView?

  func view(for card: UIView, in host: UIView, coordinator: UIViewControllerTransitionCoordinator?) -> UIView? {
    guard card.isDescendant(of: host), !card.bounds.isEmpty else { return nil }
    let frame = card.convert(card.bounds, to: host)
    if source === card, let overlay, overlay.superview === host {
      overlay.frame = frame
      return overlay
    }

    if source !== card { clear() }
    if artwork == nil, card.window != nil {
      let bounds = CGRect(origin: .zero, size: card.bounds.size)
      let format = UIGraphicsImageRendererFormat(for: card.traitCollection)
      var rendered = false
      let image = UIGraphicsImageRenderer(size: bounds.size, format: format).image { _ in
        rendered = card.drawHierarchy(in: bounds, afterScreenUpdates: false)
      }
      if rendered {
        source = card
        artwork = image
      }
    }
    guard let artwork else { return nil }

    // UIKit may conceal its zoom source during the animation. Give it the artwork
    // while the actual list card stays visible underneath.
    let proxy = UIImageView(image: artwork)
    proxy.frame = frame
    proxy.isUserInteractionEnabled = false
    proxy.accessibilityElementsHidden = true
    overlay?.removeFromSuperview()
    host.addSubview(proxy)
    overlay = proxy
    coordinator?.animate(alongsideTransition: nil) { [weak self, weak proxy] _ in
      if self?.overlay === proxy {
        proxy?.removeFromSuperview()
        self?.overlay = nil
      }
    }
    return proxy
  }

  func clear() {
    overlay?.removeFromSuperview()
    overlay = nil
    source = nil
    artwork = nil
  }
}
