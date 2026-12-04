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
const nativeScreen = join(screens, 'ios', 'RNSScreen.mm')
const nativeStack = join(screens, 'ios', 'RNSScreenStack.mm')
const interactionKey = 'sel_getUid("reedArticleZoomInteraction")'
patch(nativeScreen, '#import <UIKit/UIKit.h>', '#import <UIKit/UIKit.h>\n#import <objc/runtime.h>')
patch(nativeStack, '#import "RNSDefines.h"', '#import <objc/runtime.h>\n\n#import "RNSDefines.h"')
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
const interactiveZoomAwareShield = zoomAwareShield.replace(
  '      hasPreferredTransition = controller.preferredTransition != nil ||',
  `      hasPreferredTransition = objc_getAssociatedObject(controller, ${interactionKey}) != nil ||
          objc_getAssociatedObject(controller.navigationController, ${interactionKey}) != nil ||
          controller.preferredTransition != nil ||`,
)
patch(nativeScreen, stackShield, interactiveZoomAwareShield, [zoomAwareShield, previousZoomAwareShield])

const chooseStackAnimator = `  if (screen != nil &&
      // when preventing the native dismiss with back button, we have to return the animator.`
patch(nativeStack, chooseStackAnimator, `  if (operation == UINavigationControllerOperationPop) {
    id<UIViewControllerAnimatedTransitioning> reedAnimator = objc_getAssociatedObject(fromVC, ${interactionKey});
    if (reedAnimator != nil && !shouldCancelDismiss) {
      return reedAnimator;
    }
  }
${chooseStackAnimator}`)

const chooseInteraction = `  RNSScreenView *fromView = [_controller.transitionCoordinator viewForKey:UITransitionContextFromViewKey];`
patch(nativeStack, chooseInteraction, `  id<UIViewControllerInteractiveTransitioning> reedDriver =
      objc_getAssociatedObject(animationController, ${interactionKey});
  if (reedDriver != nil) {
    return reedDriver;
  }
${chooseInteraction}`)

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
const looseDirectionCheck = `            if rect.horizontalOnly == true {
              let velocity = context.velocity
              let inward = rect.minX == nil ? velocity.dx : -velocity.dx
              let directionIsUndecided = !context.willBegin && velocity.dx == 0 && velocity.dy == 0
              guard directionIsUndecided || (inward > 0 && inward >= abs(velocity.dy) * 0.7) else { return false }
            }
${checkLocation}`
const transition = join(linkPreview, 'LinkZoomTransition.swift')
const preferArticlePan = `            if rect.horizontalOnly == true { return false }
${checkLocation}`
const strictDirectionCheck = `            if rect.horizontalOnly == true {
              let velocity = context.velocity
              // The JS bounds identify the leading edge. Keep UIKit's own recognition and cancellation rules.
              let inward = rect.minX == nil ? velocity.dx : -velocity.dx
              guard inward > abs(velocity.dy) else { return false }
            }
${checkLocation}`
patch(transition, checkLocation, preferArticlePan, [looseDirectionCheck, strictDirectionCheck,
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

// Insert the Swift animator into Expo Router's existing native target.
const contentSwipe = readFileSync(join(__dirname, 'ios', 'ReedZoomContentSwipe.swift'), 'utf8').trimEnd()
const swipeMember = `  private let reedContentSwipe = ReedZoomContentSwipe()
  private let reedZoomSourceProxy = ReedZoomSourceProxy()`
const installedSwipe = readFileSync(transition, 'utf8').match(
  /^private (?:let reedArticleZoomInteraction|final class ReedZoomContent(?:Pan|Swipe))[^]*?^  private let reedContentSwipe = ReedZoomContentSwipe\(\)(?:\n  private let reedZoomSourceProxy = ReedZoomSourceProxy\(\))?/m,
)?.[0]
patch(transition, zoomEnabler, `${contentSwipe}\n\n${zoomEnabler}\n${swipeMember}`, installedSwipe ?? zoomEnabler)

const configureZoom = `      if #available(iOS 18.0, *) {
        let options = UIViewController.Transition.ZoomOptions()`
const previousConfigureZoom = `      if #available(iOS 18.0, *) {
        reedContentSwipe.configure(controller: controller, bounds: dismissalBoundsRect)
        let options = UIViewController.Transition.ZoomOptions()`
const configureRealSource = `      if #available(iOS 18.0, *) {
        reedContentSwipe.configure(controller: controller, bounds: dismissalBoundsRect) { [weak self] in
          self?.resolveZoomSource()
        }
        let options = UIViewController.Transition.ZoomOptions()`
patch(transition, configureZoom, `      if #available(iOS 18.0, *) {
        reedContentSwipe.configure(controller: controller, bounds: dismissalBoundsRect) { [weak self] in
          self?.reedZoomSourceProxy.clear()
          return self?.resolveZoomSource()
        }
        let options = UIViewController.Transition.ZoomOptions()`, [configureRealSource, previousConfigureZoom])

const previousZoomSource = `        controller.preferredTransition = .zoom(options: options) { _ in
          let sourceInfo = self.sourceRepository?.getSource(
            identifier: self.zoomTransitionSourceIdentifier)
          var view: UIView? = sourceInfo?.view
          if let linkPreviewView = view as? NativeLinkPreviewView {
            view = linkPreviewView.directChild
          }
          guard let view else {
            self.logger?.warn(
              "[expo-router] No source view found for identifier \\(self.zoomTransitionSourceIdentifier) to enable zoom transition. This is most likely a bug in expo-router."
            )
            return nil
          }
          return view
        }`
const currentZoomSource = `        controller.preferredTransition = .zoom(options: options) { [weak self] _ in
          self?.resolveZoomSource()
        }`
patch(transition, previousZoomSource, `        controller.preferredTransition = .zoom(options: options) { [weak self] context in
          self?.resolveUIKitZoomSource(context)
        }`, currentZoomSource)

const adjustedRect = `  private func calculateAdjustedRect(`
patch(transition, adjustedRect, `  private func resolveZoomSource() -> UIView? {
    let view = sourceRepository?.getSource(identifier: zoomTransitionSourceIdentifier)?.view
    if let preview = view as? NativeLinkPreviewView { return preview.directChild }
    return view
  }

${adjustedRect}`)

const zoomSourceResolver = `  private func resolveZoomSource() -> UIView? {`
patch(transition, zoomSourceResolver, `  @available(iOS 18.0, *)
  private func resolveUIKitZoomSource(_ context: UIViewController.Transition.ZoomSourceViewProviderContext) -> UIView? {
    guard let view = resolveZoomSource() else { return nil }
    let source = sourceRepository?.getSource(identifier: zoomTransitionSourceIdentifier)
    guard source?.animateAspectRatioChange == true else { return view }
    return reedZoomSourceProxy.view(for: view, in: context.sourceViewController.view,
                                   coordinator: context.zoomedViewController.transitionCoordinator)
  }

${zoomSourceResolver}`)

const enablerDidMove = `        self.setupZoomTransition()
      }
    }
  }

  private func setupZoomTransition()`
const previousEnablerDidMove = `        self.setupZoomTransition()
      }
    } else {
      reedContentSwipe.configure(controller: nil, bounds: nil)
    }
  }

  private func setupZoomTransition()`
patch(transition, enablerDidMove, `        self.setupZoomTransition()
      }
    } else {
      reedZoomSourceProxy.clear()
      reedContentSwipe.configure(controller: nil, bounds: nil)
    }
  }

  private func setupZoomTransition()`, previousEnablerDidMove)
