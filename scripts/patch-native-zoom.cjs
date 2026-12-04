const { readFileSync, writeFileSync } = require('node:fs')
const { dirname, join } = require('node:path')

function patch(file, original, replacement, previous = original) {
  const source = readFileSync(file, 'utf8')
  if (source.includes(replacement)) return
  const target = [previous].flat().find((candidate) => source.includes(candidate)) ?? original
  if (!source.includes(target)) throw new Error(`Review the Reed zoom patch for ${file}.`)
  writeFileSync(file, source.replace(target, replacement))
}

const screens = dirname(require.resolve('react-native-screens/package.json'))
const stackShield = `    if (![self isPresentedAsNativeModal]) {
      [RNSScreenView.viewInteractionManagerInstance disableInteractionsForSubtreeWith:self.reactSuperview];
    }`
const previousZoomAwareShield = `    // Preserve UIKit's interactive preferred transitions without holding the feed behind a stack-wide touch shield.
    UIViewController *controller = self.reactViewController;
    id<UIViewControllerTransitionCoordinator> coordinator = controller.transitionCoordinator;
    BOOL hasPreferredTransition = controller.preferredTransition != nil ||
        [coordinator viewControllerForKey:UITransitionContextFromViewControllerKey].preferredTransition != nil ||
        [coordinator viewControllerForKey:UITransitionContextToViewControllerKey].preferredTransition != nil;
    if (![self isPresentedAsNativeModal] && !hasPreferredTransition) {
      [RNSScreenView.viewInteractionManagerInstance disableInteractionsForSubtreeWith:self.reactSuperview];
    }`
const zoomAwareShield = `    // Keep the first Feed pan available during the native zoom handoff.
    BOOL hasPreferredTransition = NO;
    if (@available(iOS 18.0, *)) {
      UIViewController *controller = self.reactViewController;
      id<UIViewControllerTransitionCoordinator> coordinator = controller.transitionCoordinator;
      hasPreferredTransition = controller.preferredTransition != nil ||
          [coordinator viewControllerForKey:UITransitionContextFromViewControllerKey].preferredTransition != nil ||
          [coordinator viewControllerForKey:UITransitionContextToViewControllerKey].preferredTransition != nil;
    }
    if (![self isPresentedAsNativeModal] && !hasPreferredTransition) {
      [RNSScreenView.viewInteractionManagerInstance disableInteractionsForSubtreeWith:self.reactSuperview];
    }`
patch(join(screens, 'ios', 'RNSScreen.mm'), stackShield, zoomAwareShield, previousZoomAwareShield)

const router = dirname(require.resolve('expo-router/package.json'))
const linkPreview = join(router, 'ios', 'LinkPreview')
const boundsHookDependencies = `        context.setDismissalBoundsRect,
        gestureEnabled,`
// The enabler registers in its layout effect, after the article's first render.
patch(join(router, 'build', 'link', 'zoom', 'usePreventZoomTransitionDismissal.ios.js'), boundsHookDependencies,
  `        context.hasEnabler,
${boundsHookDependencies}`)

const boundsRecord = `struct DismissalBoundsRect: Record {
  @Field var minX: Double?
  @Field var maxX: Double?
  @Field var minY: Double?
  @Field var maxY: Double?`
patch(join(linkPreview, 'LinkPreviewNativeModule.swift'), boundsRecord, `${boundsRecord}
  @Field var horizontalOnly: Bool?`)

const checkLocation = `            let location = context.location
            // Check each optional bound independently`
const directionCheck = `            if rect.horizontalOnly == true {
              let velocity = context.velocity
              // The JS bounds identify the leading edge. Keep UIKit's own recognition and cancellation rules.
              let inward = rect.minX == nil ? velocity.dx : -velocity.dx
              guard inward > abs(velocity.dy) else { return false }
            }
${checkLocation}`
const transition = join(linkPreview, 'LinkZoomTransition.swift')
const oldDirectionCheck = directionCheck.replace('guard inward', 'guard context.willBegin, inward')
patch(transition, checkLocation, directionCheck, oldDirectionCheck)

const enabler = 'class LinkZoomTransitionEnabler: LinkZoomExpoView {'
const returnEnabler = `private final class ReedZoomReturnAnchor: UIView {}

${enabler}
  private var returnTransitionStarted = false`
const stableEnabler = `private final class ReedZoomAnchor: UIView {}

${enabler}`
patch(transition, enabler, `private final class ReedZoomAnchor: UIView {
  private weak var cardCover: UIView?
  private weak var movingPreview: UIImageView?

  func prepareMovingPreview(_ image: UIImage, in controller: UIViewController, alignment: CGRect) {
    guard movingPreview == nil, !alignment.isEmpty, let detailView = controller.viewIfLoaded
    else { return }

    let preview = UIImageView(frame: alignment)
    preview.image = image
    detailView.addSubview(preview)
    movingPreview = preview
  }

  func reserveCardSlot(duringDismissalOf controller: UIViewController) {
    guard cardCover == nil, movingPreview != nil, let card = superview, let background = card.backgroundColor,
      let coordinator = controller.transitionCoordinator, coordinator.initiallyInteractive,
      !coordinator.isCancelled, coordinator.viewController(forKey: .from) === controller
    else { return }

    let cover = UIView(frame: card.bounds)
    cover.backgroundColor = background
    cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    cover.isUserInteractionEnabled = false
    guard coordinator.animate(alongsideTransition: nil, completion: { [weak self, weak cover] _ in
      self?.movingPreview?.removeFromSuperview()
      cover?.removeFromSuperview()
    }) else { return }
    cardCover = cover
    card.insertSubview(cover, belowSubview: self)
    coordinator.notifyWhenInteractionChanges { [weak cover] context in
      guard let cover, !context.isCancelled else { return }
      // Blend the live row in as the moving preview reaches its slot.
      UIView.animate(withDuration: 0.10, delay: context.transitionDuration * 0.4,
        options: [.curveEaseInOut, .allowUserInteraction]) {
        cover.alpha = 0
      }
    }
  }

  func discardUnusedPreview() {
    if cardCover == nil { movingPreview?.removeFromSuperview() }
  }
}

${enabler}
  private var cardPreview: UIImage?`, [returnEnabler, stableEnabler])

patch(transition,
  '        controller.preferredTransition = .zoom(options: options) { _ in',
  '        controller.preferredTransition = .zoom(options: options) { context in',
  '        controller.preferredTransition = .zoom(options: options) { [weak navigation = controller.navigationController] context in')
const sourceReturn = `          return view
        }
        return`
const alignmentProvider = `        options.alignmentRectProvider = { context in
          guard
            let sourceInfo = self.sourceRepository?.getSource(
              identifier: self.zoomTransitionSourceIdentifier)
          else {
            return nil
          }
          guard
            let alignmentView = self.alignmentViewRepository?.get(
              identifier: self.zoomTransitionSourceIdentifier)
          else {
            return sourceInfo.alignment
          }

          let rect = alignmentView.convert(
            alignmentView.bounds,
            to: context.zoomedViewController.view
          )
          if sourceInfo.animateAspectRatioChange,
            let sourceView = sourceInfo.view {
            return self.calculateAdjustedRect(rect, toMatch: sourceView.bounds.size)
          }
          return rect
        }`
patch(transition, alignmentProvider, `        options.alignmentRectProvider = { context in
          self.zoomAlignmentRect(in: context.zoomedViewController)
        }`)
patch(transition,
  '          options.interactiveDismissShouldBegin = { context in',
  '          options.interactiveDismissShouldBegin = { [weak self, weak controller] context in')
const dismissalBoundsEnd = `            if let maxY = rect.maxY, location.y > maxY { return false }
            return true`
patch(transition, dismissalBoundsEnd, `            if let maxY = rect.maxY, location.y > maxY { return false }
            if context.willBegin, let controller {
              self?.prepareCardSlot(in: controller)
            }
            return true`)
const adjustAlignment = '  private func calculateAdjustedRect('
patch(transition, adjustAlignment, `  private func zoomAlignmentRect(in controller: UIViewController) -> CGRect? {
    guard let source = sourceRepository?.getSource(identifier: zoomTransitionSourceIdentifier) else { return nil }
    guard let target = alignmentViewRepository?.get(identifier: zoomTransitionSourceIdentifier) else {
      return source.alignment
    }
    let rect = target.convert(target.bounds, to: controller.view)
    if source.animateAspectRatioChange, let view = source.view {
      return calculateAdjustedRect(rect, toMatch: view.bounds.size)
    }
    return rect
  }

${adjustAlignment}`)
const resolveAlignment = '  private func zoomAlignmentRect(in controller: UIViewController) -> CGRect? {'
patch(transition, resolveAlignment, `  private func prepareCardSlot(in controller: UIViewController) {
    guard let cardPreview, let source = sourceRepository?.getSource(identifier: zoomTransitionSourceIdentifier),
      source.animateAspectRatioChange,
      let anchor = source.view?.subviews.first(where: { $0 is ReedZoomAnchor }) as? ReedZoomAnchor,
      let alignment = zoomAlignmentRect(in: controller)
    else { return }
    // Put the artwork into the outgoing page before UIKit captures it for the zoom.
    anchor.prepareMovingPreview(cardPreview, in: controller, alignment: alignment)
    DispatchQueue.main.async { [weak anchor, weak controller] in
      if let controller { anchor?.reserveCardSlot(duringDismissalOf: controller) }
      anchor?.discardUnusedPreview()
    }
  }

  private func captureCardPreview(from card: UIView) {
    guard cardPreview == nil, card.window != nil, !card.bounds.isEmpty else { return }
    let format = UIGraphicsImageRendererFormat()
    format.scale = 2
    format.opaque = true
    var captured = false
    let image = UIGraphicsImageRenderer(bounds: card.bounds, format: format).image { _ in
      captured = card.drawHierarchy(in: card.bounds, afterScreenUpdates: false)
    }
    if captured { cardPreview = image }
  }

${resolveAlignment}`)
const returnWithHandoff = `          let zoomed = context.zoomedViewController
          let coordinator = zoomed.transitionCoordinator
          if !self.returnTransitionStarted, zoomed.isMovingFromParent || coordinator?.viewController(forKey: .from) === zoomed {
            self.returnTransitionStarted = true
            coordinator?.animate(alongsideTransition: nil) { [weak self] result in
              if result.isCancelled { self?.returnTransitionStarted = false }
            }
          }
          let isReturning = self.returnTransitionStarted
            || (navigation?.topViewController === context.sourceViewController && zoomed.viewIfLoaded?.window != nil)
          // UIKit can ask again after the controller detaches. Keep the same full-card
          // geometry, and let the live Feed draw the moving row while Zoom settles.
          if isReturning {
            if let anchor = view.subviews.first(where: { $0 is ReedZoomReturnAnchor }) { return anchor }
            let anchor = ReedZoomReturnAnchor(frame: view.bounds)
            anchor.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            anchor.isUserInteractionEnabled = false
            anchor.backgroundColor = .clear
            view.addSubview(anchor)
            return anchor
          }
${sourceReturn}`
const sourceWithAnchor = `          // Give UIKit the card geometry without letting it hide the live card.
          if let anchor = view.subviews.first(where: { $0 is ReedZoomAnchor }) { return anchor }
          let anchor = ReedZoomAnchor(frame: view.bounds)
          anchor.autoresizingMask = [.flexibleWidth, .flexibleHeight]
          anchor.isUserInteractionEnabled = false
          view.addSubview(anchor)
          return anchor
        }
        return`
patch(transition, sourceReturn, `          let anchor: ReedZoomAnchor
          if let existing = view.subviews.first(where: { $0 is ReedZoomAnchor }) as? ReedZoomAnchor {
            anchor = existing
          } else {
            anchor = ReedZoomAnchor(frame: view.bounds)
            anchor.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            anchor.isUserInteractionEnabled = false
            view.addSubview(anchor)
          }
          if sourceInfo?.animateAspectRatioChange == true {
            let zoomed = context.zoomedViewController
            if zoomed.isMovingFromParent || zoomed.transitionCoordinator?.viewController(forKey: .from) === zoomed {
              anchor.reserveCardSlot(duringDismissalOf: zoomed)
            } else {
              self.captureCardPreview(from: view)
            }
          }
          return anchor
        }
        return`, [returnWithHandoff, sourceWithAnchor])
