private final class ReedZoomSourceArtworkView: UIImageView {}

private final class ReedZoomSourceProxy {
  private weak var source: UIView?
  private var artwork: UIImage?
  private var overlay: UIImageView?
  private weak var overlayWithCompletion: UIImageView?

  func view(for card: UIView, in host: UIView, coordinator: UIViewControllerTransitionCoordinator?) -> UIView? {
    guard let cell = card.superview as? LinkZoomTransitionSource, cell.child === card,
          cell.isDescendant(of: host), !card.bounds.isEmpty else { return nil }
    if source === card, let overlay, overlay.superview === cell {
      // UIKit can ask more than once while dragging and settling the same zoom.
      removeOnCompletion(overlay, coordinator: coordinator)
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

    // Keep UIKit's artwork inside the scrolling cell, below the opaque live card.
    // Appending keeps the Expo view's React child at its original subview index.
    let proxy = ReedZoomSourceArtworkView(image: artwork)
    proxy.frame = card.convert(card.bounds, to: cell)
    proxy.layer.zPosition = card.layer.zPosition - 1
    proxy.isUserInteractionEnabled = false
    proxy.accessibilityElementsHidden = true
    overlay?.removeFromSuperview()
    cell.addSubview(proxy)
    overlay = proxy
    removeOnCompletion(proxy, coordinator: coordinator)
    return proxy
  }

  func clearAfterTransition(coordinator: UIViewControllerTransitionCoordinator?) {
    if let overlay {
      removeOnCompletion(overlay, coordinator: coordinator)
      if overlayWithCompletion === overlay { return }
    }
    clear()
  }

  private func removeOnCompletion(_ proxy: UIImageView, coordinator: UIViewControllerTransitionCoordinator?) {
    guard let coordinator, overlayWithCompletion !== proxy else { return }
    overlayWithCompletion = proxy
    let scheduled = coordinator.animate(alongsideTransition: nil) { [self, weak proxy] _ in
      if let proxy, overlay === proxy {
        proxy.removeFromSuperview()
        overlay = nil
        overlayWithCompletion = nil
      }
    }
    if !scheduled { overlayWithCompletion = nil }
  }

  private func clear() {
    overlay?.removeFromSuperview()
    overlay = nil
    overlayWithCompletion = nil
    source = nil
    artwork = nil
  }
}
