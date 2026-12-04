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
patch(nativeScreen, stackShield, zoomAwareShield, [interactiveZoomAwareShield, previousZoomAwareShield])

// Remove the old custom navigation animator from previously patched installs.
const previousStack = readFileSync(nativeStack, 'utf8')
if (previousStack.includes('reedArticleZoomInteraction')) {
  const stockStack = previousStack
    .replace('#import <objc/runtime.h>\n\n#import "RNSDefines.h"', '#import "RNSDefines.h"')
    .replace(`  if (operation == UINavigationControllerOperationPop) {
    id<UIViewControllerAnimatedTransitioning> reedAnimator = objc_getAssociatedObject(fromVC, ${interactionKey});
    if (reedAnimator != nil && !shouldCancelDismiss) {
      return reedAnimator;
    }
  }
`, '')
    .replace(`  id<UIViewControllerInteractiveTransitioning> reedDriver =
      objc_getAssociatedObject(animationController, ${interactionKey});
  if (reedDriver != nil) {
    return reedDriver;
  }
`, '')
  if (stockStack.includes('reedArticleZoomInteraction')) throw new Error(`Review the Reed zoom patch for ${nativeStack}.`)
  writeFileSync(nativeStack, stockStack)
}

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
const allowNativeContentSwipe = `            if rect.horizontalOnly == true {
              // UIKit's content backswipe decides the initial direction. Preserve
              // its undecided probe and avoid its separate vertical zoom dismissal.
              let velocity = context.velocity
              let inward = rect.minX == nil ? velocity.dx : -velocity.dx
              if velocity.dx != 0 || velocity.dy != 0 {
                guard inward > 0 && inward >= abs(velocity.dy) * 0.7 else { return false }
              }
            }
${checkLocation}`
patch(transition, checkLocation, allowNativeContentSwipe, [preferArticlePan, looseDirectionCheck, strictDirectionCheck,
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
const cardZoomSource = `class LinkZoomTransitionSource: LinkZoomExpoView, LinkPreviewIndirectTriggerProtocol {
  var child: UIView?`
const previousCardLanding = `${cardZoomSource}
  private var reedLandingView: UIView?

  fileprivate func reedZoomLandingView(for card: UIView) -> UIView {
    if let reedLandingView, reedLandingView.superview === self { return reedLandingView }

    // UIKit only needs the landing geometry. The visible card stays in the scrolling list.
    let landing = UIView(frame: card.convert(card.bounds, to: self))
    landing.isOpaque = false
    landing.isUserInteractionEnabled = false
    landing.accessibilityElementsHidden = true
    landing.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    landing.layer.zPosition = card.layer.zPosition - 1
    addSubview(landing)
    reedLandingView = landing
    return landing
  }`
patch(transition, cardZoomSource, `${cardZoomSource}
  private var reedLandingView: UIView?

  fileprivate func reedZoomLandingView(for card: UIView) -> UIView {
    let frame = card.convert(card.bounds, to: self)
    if let reedLandingView, let parent = reedLandingView.superview {
      if parent === self { reedLandingView.frame = frame }
      return reedLandingView
    }

    // UIKit may move its zoom source out of the scroll view. Lend it geometry only.
    let landing = UIView(frame: frame)
    landing.isOpaque = false
    landing.isUserInteractionEnabled = false
    landing.accessibilityElementsHidden = true
    landing.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    landing.layer.zPosition = card.layer.zPosition - 1
    addSubview(landing)
    reedLandingView = landing
    return landing
  }`, [previousCardLanding, cardZoomSource])

const sourceInfoHeader = `  weak var view: UIView?

  init(view: UIView, alignment: CGRect?, animateAspectRatioChange: Bool) {
    self.view = view`
patch(transition, sourceInfoHeader, `  weak var view: UIView?
  weak var reedCardContainer: LinkZoomTransitionSource?

  init(view: UIView, alignment: CGRect?, animateAspectRatioChange: Bool,
       reedCardContainer: LinkZoomTransitionSource? = nil) {
    self.view = view
    self.reedCardContainer = reedCardContainer`)
for (const child of ['child', 'childComponentView']) {
  const indentation = child === 'child' ? '              ' : '        '
  const registration = `view: ${child}, alignment: alignment,\n${indentation}animateAspectRatioChange: animateAspectRatioChange)`
  patch(transition, registration, registration.replace(/\)$/, ', reedCardContainer: self)'))
}

const sourceAlignment = `        let sourceIdentifier = self.zoomTransitionSourceIdentifier
        let sourceRepository = self.sourceRepository
        let alignmentRepository = self.alignmentViewRepository
        options.alignmentRectProvider = { context in
          guard let sourceInfo = sourceRepository?.getSource(identifier: sourceIdentifier) else { return nil }
          guard let alignmentView = alignmentRepository?.get(identifier: sourceIdentifier) else {
            return sourceInfo.alignment
          }

          guard let detail = context.zoomedViewController.viewIfLoaded else { return sourceInfo.alignment }
          let rect = alignmentView.convert(alignmentView.bounds, to: detail)
          if sourceInfo.animateAspectRatioChange, let card = sourceInfo.view {
            if #available(iOS 26.0, *),
               let matched = Self.reedArticleTitleRect(card: card, detail: detail, fallback: rect) {
              return matched
            }
            return self.calculateAdjustedRect(rect, toMatch: card.bounds.size)
          }
          return rect
        }`
patch(transition, alignmentProvider, sourceAlignment)

const titleAlignment = `  private static func reedArticleTitleRect(card: UIView, detail: UIView, fallback: CGRect) -> CGRect? {
    guard let source = reedTitle(in: card, id: "article-zoom-card-title"),
          let title = reedTitle(in: detail, id: "article-zoom-detail-title"),
          !card.bounds.isEmpty, !fallback.isEmpty, !title.bounds.isEmpty else { return nil }

    let sourceRect = source.convert(source.bounds, to: card)
    let titleRect = title.convert(title.bounds, to: detail)
    let visibleBottom = detail.bounds.maxY - detail.safeAreaInsets.bottom
    let visibleHeight = visibleBottom - fallback.minY
    guard titleRect.minY >= fallback.minY, titleRect.maxY <= visibleBottom,
          visibleHeight > 0, !sourceRect.isEmpty else { return nil }

    // Match the card's aspect ratio while keeping the title at the same point in both views.
    let scale = min(fallback.width / card.bounds.width, visibleHeight / card.bounds.height)
    let size = CGSize(width: card.bounds.width * scale, height: card.bounds.height * scale)
    let x = titleRect.minX - (sourceRect.minX - card.bounds.minX) * scale
    let y = titleRect.minY - (sourceRect.minY - card.bounds.minY) * scale
    return CGRect(
      x: min(max(x, detail.bounds.minX), detail.bounds.maxX - size.width),
      y: min(max(y, fallback.minY), visibleBottom - size.height),
      width: size.width,
      height: size.height
    )
  }

  private static func reedTitle(in view: UIView, id: String) -> UIView? {
    if view.accessibilityIdentifier == id { return view }
    for child in view.subviews {
      if !child.isHidden, let title = reedTitle(in: child, id: id) { return title }
    }
    return nil
  }`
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

const configuredZoomMembers = `  private weak var configuredZoomController: UIViewController?
  private var configuredZoomIdentifier: String?`
const installedZoomHelpers = readFileSync(transition, 'utf8').match(
  /^private (?:let reedArticleZoomInteraction|final class ReedZoom(?:ContentPan|ContentSwipe|SourceArtworkView|SourceProxy))[\s\S]*?^  private let reed(?:ContentSwipe = ReedZoomContentSwipe\(\)(?:\n  private let reedZoomSourceProxy = ReedZoomSourceProxy\(\))?|ZoomSourceProxy = ReedZoomSourceProxy\(\)(?:\n  private weak var configuredZoomController: UIViewController\?\n  private var configuredZoomIdentifier: String\?)?)/m,
)?.[0]
patch(transition, zoomEnabler, `${zoomEnabler}\n${configuredZoomMembers}`, installedZoomHelpers ?? zoomEnabler)

const configureZoom = `      if #available(iOS 18.0, *) {
        let options = UIViewController.Transition.ZoomOptions()`
const customSwipeConfiguration = readFileSync(transition, 'utf8').match(
  /^      if #available\(iOS 18.0, \*\) \{\n        reedContentSwipe\.configure[^\n]*\n(?:[ \t]*(?:self\?|return|\})[^\n]*\n)*        let options = UIViewController\.Transition\.ZoomOptions\(\)/m,
)?.[0]
if (customSwipeConfiguration) patch(transition, customSwipeConfiguration, configureZoom)

// Dismissal bounds can change as JS navigation focus changes during a pop.
// Keep the same UIKit transition object until the source or controller changes.
patch(transition, configureZoom, `      if #available(iOS 18.0, *) {
        guard configuredZoomController !== controller || configuredZoomIdentifier != zoomTransitionSourceIdentifier else { return }
        configuredZoomController = controller
        configuredZoomIdentifier = zoomTransitionSourceIdentifier
        let options = UIViewController.Transition.ZoomOptions()`)

const staticDismissalOptions = `        // Only set up interactiveDismissShouldBegin when dismissalBoundsRect is set
        // If dismissalBoundsRect is nil, don't set the callback - iOS uses default behavior
        if let rect = self.dismissalBoundsRect {
          options.interactiveDismissShouldBegin = { context in`
const dynamicDismissalOptions = `        options.interactiveDismissShouldBegin = { [weak self] context in
            guard let rect = self?.dismissalBoundsRect else { return true }`
const dismissalEnd = `            return true
          }
        }
        controller.preferredTransition = .zoom`
const dynamicDismissalEnd = `            return true
        }
        controller.preferredTransition = .zoom`
patch(transition, staticDismissalOptions, dynamicDismissalOptions)
patch(transition, dismissalEnd, dynamicDismissalEnd)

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
const installedLiveZoomSource = `        controller.preferredTransition = .zoom(options: options) { [weak self] _ in
          self?.resolveZoomSource()
        }`
const installedProxyZoomSource = `        controller.preferredTransition = .zoom(options: options) { [weak self] context in
          self?.resolveUIKitZoomSource(context)
        }`
const installedIdentifierZoomSource = `        controller.preferredTransition = .zoom(options: options) { [weak self, sourceIdentifier = self.zoomTransitionSourceIdentifier] _ in
          self?.resolveZoomSource(identifier: sourceIdentifier)
        }`
const installedReturnZoomSource = `        controller.preferredTransition = .zoom(options: options) { [weak self, sourceIdentifier = self.zoomTransitionSourceIdentifier] context in
          self?.resolveZoomSource(identifier: sourceIdentifier, in: context)
        }`
// UIKit calls the provider in both directions. Look up the registered card every time.
patch(transition, previousZoomSource, `        controller.preferredTransition = .zoom(options: options) { _ in
          guard let source = sourceRepository?.getSource(identifier: sourceIdentifier),
                let view = source.view else { return nil }
          if let preview = view as? NativeLinkPreviewView { return preview.directChild }
          if #available(iOS 26.0, *), source.animateAspectRatioChange {
            // Never give UIKit the live article row, even before its pop coordinator exists.
            guard let container = source.reedCardContainer, !view.bounds.isEmpty else { return nil }
            return container.reedZoomLandingView(for: view)
          }
          return view
        }`, [installedReturnZoomSource, installedIdentifierZoomSource, installedProxyZoomSource, installedLiveZoomSource])

const adjustedRect = `  private func calculateAdjustedRect(`
const installedSourceLookup = `  private func resolveZoomSource() -> UIView? {
    let view = sourceRepository?.getSource(identifier: zoomTransitionSourceIdentifier)?.view
    if let preview = view as? NativeLinkPreviewView { return preview.directChild }
    return view
  }

${adjustedRect}`
const installedIdentifierLookup = installedSourceLookup
  .replace('resolveZoomSource()', 'resolveZoomSource(identifier: String)')
  .replace('getSource(identifier: zoomTransitionSourceIdentifier)', 'getSource(identifier: identifier)')
const previousProxyResolver = readFileSync(transition, 'utf8').match(
  /^  @available\(iOS 18\.0, \*\)\n  private func resolveUIKitZoomSource\([^\n]*\n[\s\S]*?^  }\n\n/m,
)?.[0]
const installedReturnLookup = `  @available(iOS 18.0, *)
  private func resolveZoomSource(
    identifier: String,
    in context: UIViewController.Transition.ZoomSourceViewProviderContext
  ) -> UIView? {
    let view = sourceRepository?.getSource(identifier: identifier)?.view
    if let preview = view as? NativeLinkPreviewView { return preview.directChild }
    if #available(iOS 26.0, *), let card = view,
       let cell = card.superview as? LinkZoomTransitionSource,
       cell.animateAspectRatioChange, cell.child === card, !card.bounds.isEmpty {
      let zoomed = context.zoomedViewController
      let coordinator = zoomed.transitionCoordinator ?? zoomed.navigationController?.transitionCoordinator
        ?? context.sourceViewController.transitionCoordinator
      if coordinator?.viewController(forKey: .from) === zoomed || zoomed.isMovingFromParent {
        return cell.reedZoomLandingView(for: card)
      }
    }
    return view
  }

${adjustedRect}`
patch(transition, adjustedRect, `${titleAlignment}\n\n${adjustedRect}`, [installedReturnLookup,
  installedIdentifierLookup, previousProxyResolver ? `${previousProxyResolver}${installedSourceLookup}` : installedSourceLookup])

const unmountCard = `    self.child = nil
    sourceRepository?.unregisterSource(
      identifier: identifier
    )`
const installedProxyUnmount = `    for case let artwork as ReedZoomSourceArtworkView in subviews {
      artwork.removeFromSuperview()
    }
${unmountCard}`
const installedUnmount = readFileSync(transition, 'utf8')
if (installedUnmount.includes(installedProxyUnmount)) {
  writeFileSync(transition, installedUnmount.replace(installedProxyUnmount, unmountCard))
}
patch(transition, unmountCard, `    reedLandingView?.removeFromSuperview()
    reedLandingView = nil
${unmountCard}`)

const enablerDidMove = `        self.setupZoomTransition()
      }
    }
  }

  private func setupZoomTransition()`
const previousEnablerDidMove = [
  `    } else {
      reedContentSwipe.configure(controller: nil, bounds: nil)
    }`,
  `    } else {
      reedZoomSourceProxy.clear()
      reedContentSwipe.configure(controller: nil, bounds: nil)
    }`,
  `    } else {
      reedZoomSourceProxy.clear()
    }`,
  `    } else {
      reedZoomSourceProxy.clearAfterTransition(coordinator: configuredZoomController?.transitionCoordinator)
    }`,
].map((cleanup) => enablerDidMove.replace('    }\n  }', `${cleanup}\n  }`))
patch(transition, enablerDidMove, enablerDidMove, previousEnablerDidMove)

if (/reedContentSwipe|ReedZoomSourceProxy|ReedZoomSourceArtworkView|resolveUIKitZoomSource/.test(readFileSync(transition, 'utf8'))) {
  throw new Error(`Review the Reed zoom migration for ${transition}.`)
}
