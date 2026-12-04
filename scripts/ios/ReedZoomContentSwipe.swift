private let reedArticleZoomInteraction = unsafeBitCast(
  NSSelectorFromString("reedArticleZoomInteraction"), to: UnsafeRawPointer.self
)

private final class ReedZoomSourceProxy {
  private weak var source: UIView?
  private var snapshot: UIImageView?

  func view(for card: UIView, in host: UIView, coordinator: UIViewControllerTransitionCoordinator?) -> UIView? {
    guard card.isDescendant(of: host), card.window != nil, !card.bounds.isEmpty else { return nil }
    let frame = card.convert(card.bounds, to: host)
    if source === card, let snapshot, snapshot.superview === host {
      snapshot.frame = frame
      return snapshot
    }

    clear()
    let bounds = CGRect(origin: .zero, size: card.bounds.size)
    let format = UIGraphicsImageRendererFormat(for: card.traitCollection)
    var rendered = false
    let image = UIGraphicsImageRenderer(size: bounds.size, format: format).image { _ in
      rendered = card.drawHierarchy(in: bounds, afterScreenUpdates: false)
    }
    guard rendered else { return nil }

    // UIKit owns the opacity of its zoom source. Give it the captured artwork.
    let proxy = UIImageView(image: image)
    proxy.frame = frame
    proxy.isUserInteractionEnabled = false
    proxy.accessibilityElementsHidden = true
    host.addSubview(proxy)
    source = card
    snapshot = proxy
    coordinator?.animate(alongsideTransition: nil) { [weak self, weak proxy] _ in
      if self?.snapshot === proxy { self?.clear() }
    }
    return proxy
  }

  func clear() {
    snapshot?.removeFromSuperview()
    snapshot = nil
    source = nil
  }
}

private final class ReedZoomContentPan: UIPanGestureRecognizer {
  override func canBePrevented(by preventingGestureRecognizer: UIGestureRecognizer) -> Bool {
    // UIKit can claim the touch for its own content-pop recognizer before the direction is known.
    return false
  }
}

private final class ReedZoomReturnAnimator: NSObject, UIViewControllerAnimatedTransitioning {
  let driver = UIPercentDrivenInteractiveTransition()
  var onCompletion: (() -> Void)?
  private let source: () -> UIView?
  private let direction: CGFloat

  init(source: @escaping () -> UIView?, direction: CGFloat) {
    self.source = source
    self.direction = direction
    super.init()
    driver.completionCurve = .easeOut
    driver.completionSpeed = 0.9
  }

  func transitionDuration(using transitionContext: UIViewControllerContextTransitioning?) -> TimeInterval {
    0.38
  }

  func animateTransition(using context: UIViewControllerContextTransitioning) {
    guard let outgoing = context.view(forKey: .from), let destination = context.view(forKey: .to),
          let destinationController = context.viewController(forKey: .to) else {
      context.completeTransition(false)
      onCompletion?()
      return
    }

    let container = context.containerView
    destination.frame = context.finalFrame(for: destinationController)
    if outgoing.superview !== container { container.addSubview(outgoing) }
    container.insertSubview(destination, belowSubview: outgoing)
    destination.layoutIfNeeded()

    // Keep the real list and its source card visible underneath the outgoing page.
    let bounds = outgoing.bounds
    let center = outgoing.center
    let transform = outgoing.transform
    let opacity = outgoing.alpha
    let cornerRadius = outgoing.layer.cornerRadius
    let cornerCurve = outgoing.layer.cornerCurve
    let clipsToBounds = outgoing.clipsToBounds
    let card = source().flatMap { view -> CGRect? in
      guard view.isDescendant(of: destination) else { return nil }
      return view.convert(view.bounds, to: container)
    }
    let target = card.flatMap { rect in
      !rect.isEmpty && rect.intersects(container.bounds) ? rect : nil
    } ?? CGRect(x: center.x - 28, y: center.y - 52, width: 56, height: 104)
    let scale = min(target.width / max(bounds.width, 1), target.height / max(bounds.height, 1), 0.60)
    outgoing.clipsToBounds = true
    outgoing.layer.cornerCurve = .continuous

    UIView.animateKeyframes(withDuration: transitionDuration(using: context), delay: 0,
                            options: .calculationModeLinear) {
      let interval = 1.0 / 8
      for step in 1...8 {
        let progress = Double(step) * interval
        let approach = progress * progress
        let sweep = sin(progress * .pi) * self.direction * bounds.width * 0.18
        let factor = 1 + (scale - 1) * approach
        UIView.addKeyframe(withRelativeStartTime: progress - interval, relativeDuration: interval) {
          outgoing.center = CGPoint(x: center.x + (target.midX - center.x) * approach + sweep,
                                    y: center.y + (target.midY - center.y) * approach)
          outgoing.transform = transform.scaledBy(x: factor, y: factor)
          outgoing.layer.cornerRadius = min(progress * 3, 1) * 30
        }
      }
      UIView.addKeyframe(withRelativeStartTime: 0.9, relativeDuration: 0.1) {
        outgoing.alpha = 0
      }
    } completion: { _ in
      let cancelled = context.transitionWasCancelled
      if cancelled { destination.removeFromSuperview() } else { outgoing.removeFromSuperview() }
      outgoing.center = center
      outgoing.transform = transform
      outgoing.alpha = opacity
      outgoing.layer.cornerRadius = cornerRadius
      outgoing.layer.cornerCurve = cornerCurve
      outgoing.clipsToBounds = clipsToBounds
      context.completeTransition(!cancelled)
      self.onCompletion?()
    }
  }
}

private final class ReedZoomContentSwipe: NSObject, UIGestureRecognizerDelegate {
  private lazy var pan = ReedZoomContentPan(target: self, action: #selector(handleSwipe(_:)))
  private weak var controller: UIViewController?
  private var animation: ReedZoomReturnAnimator?
  private var source: () -> UIView? = { nil }
  private var direction: CGFloat = 1
  private var lastInward: CGFloat = 0
  private var lastMovement: CFTimeInterval = 0

  func configure(controller: UIViewController?, bounds: DismissalBoundsRect?, source: @escaping () -> UIView? = { nil }) {
    guard animation == nil else { return }
    let active = bounds?.horizontalOnly == true ? controller : nil
    let host = active?.navigationController?.view ?? active?.view
    direction = bounds?.minX == nil ? 1 : -1
    self.source = source
    self.controller = active
    guard pan.view !== host else { return }
    pan.view?.removeGestureRecognizer(pan)
    if let host {
      pan.delegate = self
      pan.maximumNumberOfTouches = 1
      host.addGestureRecognizer(pan)
    }
  }

  func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
    guard animation == nil, let controller, let touchView = touch.view,
          controller.navigationController?.topViewController === controller,
          controller.transitionCoordinator == nil, controller.presentedViewController == nil,
          touchView.isDescendant(of: controller.view) else { return false }
    var ancestor: UIView? = touchView
    while let current = ancestor, current !== controller.view {
      if let scroll = current as? UIScrollView, scroll.isScrollEnabled, scrollsHorizontally(scroll) { return false }
      if let input = current as? UITextInput, let selection = input.selectedTextRange, !selection.isEmpty { return false }
      ancestor = current.superview
    }
    return true
  }

  func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
    let travel = pan.translation(in: pan.view)
    let inward = travel.x * direction
    return inward > 0 && inward >= abs(travel.y) * 0.8
  }

  func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer,
                         shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer) -> Bool {
    guard let scroll = otherGestureRecognizer.view as? UIScrollView else { return false }
    return otherGestureRecognizer === scroll.panGestureRecognizer && !scrollsHorizontally(scroll)
  }

  private func scrollsHorizontally(_ scroll: UIScrollView) -> Bool {
    let inset = scroll.adjustedContentInset
    return scroll.contentSize.width + inset.left + inset.right > scroll.bounds.width + 1
  }

  @available(iOS 18.0, *)
  private func beginReturn() {
    guard let controller, let navigation = controller.navigationController,
          navigation.topViewController === controller, navigation.viewControllers.count > 1,
          navigation.transitionCoordinator == nil, controller.presentedViewController == nil else { return }

    let zoom = ReedZoomReturnAnimator(source: source, direction: direction)
    let preferred = controller.preferredTransition
    animation = zoom
    objc_setAssociatedObject(zoom, reedArticleZoomInteraction, zoom.driver, .OBJC_ASSOCIATION_RETAIN_NONATOMIC)
    objc_setAssociatedObject(controller, reedArticleZoomInteraction, zoom, .OBJC_ASSOCIATION_RETAIN_NONATOMIC)
    objc_setAssociatedObject(navigation, reedArticleZoomInteraction, zoom, .OBJC_ASSOCIATION_RETAIN_NONATOMIC)
    controller.preferredTransition = nil

    var didReset = false
    let reset = { [weak self, weak controller, weak navigation] in
      guard !didReset else { return }
      didReset = true
      if let controller {
        controller.preferredTransition = preferred
        objc_setAssociatedObject(controller, reedArticleZoomInteraction, nil, .OBJC_ASSOCIATION_RETAIN_NONATOMIC)
      }
      if let navigation {
        objc_setAssociatedObject(navigation, reedArticleZoomInteraction, nil, .OBJC_ASSOCIATION_RETAIN_NONATOMIC)
      }
      self?.animation = nil
      if navigation?.topViewController !== controller {
        self?.configure(controller: nil, bounds: nil)
      }
    }
    zoom.onCompletion = reset
    if navigation.popViewController(animated: true) == nil {
      reset()
    } else {
      navigation.transitionCoordinator?.animate(alongsideTransition: nil, completion: { _ in reset() })
    }
  }

  @objc private func handleSwipe(_ pan: UIPanGestureRecognizer) {
    let travel = pan.translation(in: pan.view)
    let inward = travel.x * direction
    switch pan.state {
    case .began:
      lastInward = inward
      lastMovement = CACurrentMediaTime()
      if #available(iOS 18.0, *) { beginReturn() }
    case .changed:
      if abs(inward - lastInward) >= 0.75 {
        lastInward = inward
        lastMovement = CACurrentMediaTime()
      }
      let width = pan.view?.bounds.width ?? 390
      let progress = max(0, min(0.86, inward / max(160, width * 0.64)))
      animation?.driver.update(progress)
    case .ended:
      let speed = CACurrentMediaTime() - lastMovement < 0.10 ? pan.velocity(in: pan.view).x * direction : 0
      if inward >= 20, inward >= abs(travel.y) * 0.8, inward + speed * 0.12 >= 48 {
        animation?.driver.finish()
      } else {
        animation?.driver.cancel()
      }
    case .cancelled, .failed:
      animation?.driver.cancel()
    default:
      break
    }
  }
}
