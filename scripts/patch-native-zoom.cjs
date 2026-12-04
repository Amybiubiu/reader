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
              let inward = rect.minX == nil ? velocity.dx : -velocity.dx
              let directionIsUndecided = !context.willBegin && velocity.dx == 0 && velocity.dy == 0
              guard directionIsUndecided || (inward > 0 && inward >= abs(velocity.dy) * 0.7) else { return false }
            }
${checkLocation}`
const transition = join(linkPreview, 'LinkZoomTransition.swift')
const strictDirectionCheck = `            if rect.horizontalOnly == true {
              let velocity = context.velocity
              // The JS bounds identify the leading edge. Keep UIKit's own recognition and cancellation rules.
              let inward = rect.minX == nil ? velocity.dx : -velocity.dx
              guard inward > abs(velocity.dy) else { return false }
            }
${checkLocation}`
patch(transition, checkLocation, directionCheck, [strictDirectionCheck,
  strictDirectionCheck.replace('guard inward', 'guard context.willBegin, inward')])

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

// Older installations drew a card bitmap in the outgoing detail. Restore the SDK's
// live source provider so UIKit owns both the artwork and its cancellation lifecycle.
const patchedSource = readFileSync(transition, 'utf8')
const legacyHandoff = /ReedZoom(?:Return)?Anchor|returnTransitionStarted|cardPreview|movingPreview|prepareCardSlot|zoomAlignmentRect/
if (legacyHandoff.test(patchedSource)) {
  const nativeSource = patchedSource
    .replace(/^private final class ReedZoom(?:Return)?Anchor: UIView \{(?:\}|\n[\s\S]*?^\})\n\n/m, '')
    .replace(/^  private var (?:returnTransitionStarted = false|cardPreview: UIImage\?)\n/m, '')
    .replace(/^        options\.alignmentRectProvider = \{ context in\n          self\.zoomAlignmentRect\(in: context\.zoomedViewController\)\n        \}/m, alignmentProvider)
    .replace(/^  private func prepareCardSlot\([\s\S]*?(?=^  private func calculateAdjustedRect\()/m, '')
    .replace('options.interactiveDismissShouldBegin = { [weak self, weak controller] context in',
      'options.interactiveDismissShouldBegin = { context in')
    .replace(/^            if context\.willBegin, let controller \{\n              self\?\.prepareCardSlot\(in: controller\)\n            \}\n/m, '')
    .replace(/^        controller\.preferredTransition = \.zoom\(options: options\) \{ .* in$/m,
      '        controller.preferredTransition = .zoom(options: options) { _ in')
    .replace(/^          (?:let zoomed = context\.zoomedViewController|let anchor: ReedZoomAnchor|\/\/ Give UIKit the card geometry)[\s\S]*?^        \}\n        return$/m,
      '          return view\n        }\n        return')
  if (legacyHandoff.test(nativeSource)) throw new Error(`Review the previous Reed zoom patch for ${transition}.`)
  writeFileSync(transition, nativeSource)
}

const zoomEnabler = 'class LinkZoomTransitionEnabler: LinkZoomExpoView {'
const gatedSource = `          if sourceInfo?.animateAspectRatioChange == true {
            reedHoldZoomSourceScrolls(view, from: context.zoomedViewController)
          }
`

// Migrate dependencies that were already patched to hold the scroll recognizers.
const installedTransition = readFileSync(transition, 'utf8')
if (installedTransition.includes('private final class ReedZoomSourceScrollGate:')) {
  const withoutGate = installedTransition
    .replace(/^private final class ReedZoomSourceScrollGate:[\s\S]*?(?=^class LinkZoomTransitionEnabler:)/m, '')
    .replace(gatedSource, '')
  writeFileSync(transition, withoutGate)
}

// Restore the actual source card on installs that used a transparent landing view.
const previousLanding = readFileSync(transition, 'utf8')
if (previousLanding.includes('ReedZoomLandingView')) {
  const restored = previousLanding
    .replace('private final class ReedZoomLandingView: UIView {}\n\n', '')
    .replace(/        var returningToSource = false\n        controller\.preferredTransition = \.zoom\(options: options\) \{[^\n]*\n/,
      '        controller.preferredTransition = .zoom(options: options) { _ in\n')
    .replace(/^          if sourceInfo\?\.animateAspectRatioChange == true \{\n            let zoomed = context\.zoomedViewController\n[\s\S]*?(?=^          return view$)/m, '')
  if (/ReedZoomLandingView|returningToSource/.test(restored)) {
    throw new Error(`Review the previous Reed zoom landing patch for ${transition}.`)
  }
  writeFileSync(transition, restored)
}

// UIKit's zoom keeps its leading-edge interaction. Add an interior pan that
// uses the same zoom when the reader completes a horizontal return gesture.
const contentPan = `private final class ReedZoomContentPan: UIPanGestureRecognizer {
  // UIKit can claim an interior touch before its zoom gesture can dismiss the screen.
  override func canBePrevented(by preventingGestureRecognizer: UIGestureRecognizer) -> Bool {
    return false
  }
}`
const contentSwipe = `private final class ReedZoomContentSwipe: NSObject, UIGestureRecognizerDelegate {
  private lazy var pan = ReedZoomContentPan(target: self, action: #selector(finishSwipe(_:)))
  private weak var controller: UIViewController?
  private var direction: CGFloat = 1

  func configure(controller: UIViewController?, bounds: DismissalBoundsRect?) {
    let active = bounds?.horizontalOnly == true ? controller : nil
    direction = bounds?.minX == nil ? 1 : -1
    guard self.controller !== active else { return }
    pan.view?.removeGestureRecognizer(pan)
    self.controller = active
    guard let active else { return }
    pan.delegate = self
    pan.maximumNumberOfTouches = 1
    active.view.addGestureRecognizer(pan)
  }

  func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
    guard let controller, let view = pan.view,
          controller.navigationController?.topViewController === controller,
          controller.presentedViewController == nil else { return false }
    let x = touch.location(in: view).x
    let distanceFromLeadingEdge = direction > 0 ? x : view.bounds.width - x
    guard distanceFromLeadingEdge >= 30 else { return false }
    var ancestor = touch.view
    while let current = ancestor, current !== view {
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

  @objc private func finishSwipe(_ pan: UIPanGestureRecognizer) {
    guard pan.state == .ended, let controller, let navigation = controller.navigationController,
          navigation.topViewController === controller, navigation.viewControllers.count > 1,
          controller.transitionCoordinator == nil, navigation.transitionCoordinator == nil,
          controller.presentedViewController == nil else { return }
    let travel = pan.translation(in: pan.view)
    let inward = travel.x * direction
    let speed = pan.velocity(in: pan.view).x * direction
    guard inward >= 20, inward >= abs(travel.y) * 0.8,
          inward + speed * 0.12 >= 48 else { return }
    navigation.popViewController(animated: true)
  }
}

${zoomEnabler}
  private let reedContentSwipe = ReedZoomContentSwipe()`
const previousContentSwipe = contentSwipe.replace('ReedZoomContentPan(target:', 'UIPanGestureRecognizer(target:')
patch(transition, zoomEnabler, `${contentPan}\n\n${contentSwipe}`, previousContentSwipe)

const configureZoom = `      if #available(iOS 18.0, *) {
        let options = UIViewController.Transition.ZoomOptions()`
patch(transition, configureZoom, `      if #available(iOS 18.0, *) {
        reedContentSwipe.configure(controller: controller, bounds: dismissalBoundsRect)
        let options = UIViewController.Transition.ZoomOptions()`)

const enablerDidMove = `        self.setupZoomTransition()
      }
    }
  }

  private func setupZoomTransition()`
patch(transition, enablerDidMove, `        self.setupZoomTransition()
      }
    } else {
      reedContentSwipe.configure(controller: nil, bounds: nil)
    }
  }

  private func setupZoomTransition()`)
