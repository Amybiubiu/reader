const { readFileSync, writeFileSync } = require('node:fs')
const { dirname, join } = require('node:path')

function patch(file, original, replacement, previous = original) {
  const source = readFileSync(file, 'utf8')
  if (source.includes(replacement)) return
  const target = source.includes(previous) ? previous : original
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
patch(transition, enabler, `private final class ReedZoomAnchor: UIView {}

${enabler}`, returnEnabler)

patch(transition,
  '        controller.preferredTransition = .zoom(options: options) { [weak navigation = controller.navigationController] context in',
  '        controller.preferredTransition = .zoom(options: options) { _ in')
const sourceReturn = `          return view
        }
        return`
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
patch(transition, sourceReturn, `          // Give UIKit the card geometry without letting it hide the live card.
          if let anchor = view.subviews.first(where: { $0 is ReedZoomAnchor }) { return anchor }
          let anchor = ReedZoomAnchor(frame: view.bounds)
          anchor.autoresizingMask = [.flexibleWidth, .flexibleHeight]
          anchor.isUserInteractionEnabled = false
          view.addSubview(anchor)
          return anchor
        }
        return`, returnWithHandoff)
