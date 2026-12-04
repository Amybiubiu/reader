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
patch(transition, zoomEnabler, `private final class ReedZoomSourceScrollGate: UIGestureRecognizer {
  private var holdToken: UUID?
  private var hasTouch = false
  private var holding: Bool { holdToken != nil }

  func hold(during coordinator: UIViewControllerTransitionCoordinator) {
    guard !holding else { return }
    let token = UUID()
    holdToken = token
    if !coordinator.animate(alongsideTransition: nil, completion: { [weak self] _ in self?.release(token) }) {
      release(token)
    }
  }

  private func release(_ token: UUID) {
    guard holdToken == token else { return }
    holdToken = nil
    if hasTouch && state == .possible { state = .failed }
  }

  override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
    hasTouch = true
    if !holding { state = .failed }
  }

  override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) {
    state = holding ? .recognized : .failed
  }

  override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) {
    state = .failed
  }

  override func reset() {
    super.reset()
    hasTouch = false
  }

  override func canPrevent(_ preventedGestureRecognizer: UIGestureRecognizer) -> Bool { false }
  override func canBePrevented(by preventingGestureRecognizer: UIGestureRecognizer) -> Bool {
    !holding && super.canBePrevented(by: preventingGestureRecognizer)
  }
}

private func reedHoldZoomSourceScrolls(_ source: UIView, from zoomed: UIViewController) {
  func hold(_ source: UIView, from zoomed: UIViewController, during coordinator: UIViewControllerTransitionCoordinator) {
    // During a push the zoomed controller is the destination. Only a return holds the list.
    guard coordinator.isAnimated, coordinator.viewController(forKey: .from) === zoomed else { return }
    var ancestor = source.superview
    while let view = ancestor {
      ancestor = view.superview
      guard let scroll = view as? UIScrollView else { continue }
      let gate: ReedZoomSourceScrollGate
      if let existing = scroll.gestureRecognizers?.compactMap({ $0 as? ReedZoomSourceScrollGate }).first {
        gate = existing
      } else {
        gate = ReedZoomSourceScrollGate(target: nil, action: nil)
        gate.cancelsTouchesInView = false
        scroll.addGestureRecognizer(gate)
        scroll.panGestureRecognizer.require(toFail: gate)
      }
      // A drag already in progress can begin when UIKit releases its zoom artwork.
      gate.hold(during: coordinator)
    }
  }

  if let coordinator = zoomed.transitionCoordinator {
    hold(source, from: zoomed, during: coordinator)
  } else {
    DispatchQueue.main.async { [weak source, weak zoomed] in
      guard let source, let zoomed, let coordinator = zoomed.transitionCoordinator else { return }
      hold(source, from: zoomed, during: coordinator)
    }
  }
}

${zoomEnabler}`)

const zoomSourceProvider = '        controller.preferredTransition = .zoom(options: options) { _ in'
patch(transition, zoomSourceProvider, '        controller.preferredTransition = .zoom(options: options) { context in')
const zoomSourceReturn = `          return view
        }
        return`
patch(transition, zoomSourceReturn, `          if sourceInfo?.animateAspectRatioChange == true {
            reedHoldZoomSourceScrolls(view, from: context.zoomedViewController)
          }
${zoomSourceReturn}`)
