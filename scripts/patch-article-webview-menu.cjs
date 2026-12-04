const { readFileSync, writeFileSync } = require('node:fs')

// The article replaces Look Up in WebKit's selection menu. Other WebViews keep
// react-native-webview's existing menuItems behavior.
const file = require.resolve('react-native-webview/apple/RNCWebViewImpl.m')
const originalSource = readFileSync(file, 'utf8')
let source = originalSource
const marker = 'ReedArticleSelectionMenuItem'
const previousMenuInsertion = `      if (vocabularyItem && builder.system == UIMenuSystem.contextSystem) {
        __weak RNCWKWebView *webView = self;`
const menuIdentifierRemoval = `      if (vocabularyItem && builder.system == UIMenuSystem.contextSystem) {
        [builder removeMenuForIdentifier:UIMenuLookup];
        __weak RNCWKWebView *webView = self;`
const removeDictionaryCommand = `        [builder replaceChildrenOfMenuForIdentifier:UIMenuRoot fromChildrenBlock:^NSArray<UIMenuElement *> *(NSArray<UIMenuElement *> *children) {
          return ReedMenuChildrenWithoutLookup(children);
        }];`
const previousLookupReplacement = `      if (vocabularyItem && builder.system == UIMenuSystem.contextSystem) {
${removeDictionaryCommand}
        __weak RNCWKWebView *webView = self;`
const previousCommandRemoval = menuIdentifierRemoval.replace('        __weak', `${removeDictionaryCommand}\n        __weak`)
const lookupReplacement = previousLookupReplacement.replace(removeDictionaryCommand, `        NSString *lookupTitle = ReedDictionaryLookupTitle([builder menuForIdentifier:UIMenuRoot].children)
            ?: vocabularyItem[@"label"];
${removeDictionaryCommand}`)
const previousActionTitle = 'UIAction *lookup = [UIAction actionWithTitle:vocabularyItem[@"label"]'
const actionTitle = 'UIAction *lookup = [UIAction actionWithTitle:lookupTitle'
const lookupImage = '[UIImage systemImageNamed:@"magnifyingglass"]'
const responderAction = `- (BOOL)canPerformAction:(SEL)action
              withSender:(id)sender{`
const lookupActionGuard = `${responderAction}
  if (ReedArticleSelectionMenuItem(self.menuItems) && ReedIsDictionaryLookup(action)) {
      return NO;
  }`
const dictionaryTitleHelper = `static NSString *ReedDictionaryLookupTitle(NSArray<UIMenuElement *> *children) API_AVAILABLE(ios(13.0)) {
  for (UIMenuElement *element in children) {
    if ([element isKindOfClass:UICommand.class] && ReedIsDictionaryLookup(((UICommand *)element).action) && element.title.length) {
      return element.title;
    }
    if ([element isKindOfClass:UIMenu.class]) {
      NSString *title = ReedDictionaryLookupTitle(((UIMenu *)element).children);
      if (title) return title;
    }
  }
  return nil;
}`
const dictionaryFilterStart = 'static NSArray<UIMenuElement *> *ReedMenuChildrenWithoutLookup'
const menuHelpers = `static BOOL ReedIsDictionaryLookup(SEL action) {
  NSString *selector = NSStringFromSelector(action);
  return [selector isEqualToString:@"lookup:"] || [selector isEqualToString:@"_lookup:"]
      || [selector isEqualToString:@"define:"] || [selector isEqualToString:@"_define:"];
}

${dictionaryTitleHelper}

${dictionaryFilterStart}(NSArray<UIMenuElement *> *children) API_AVAILABLE(ios(13.0)) {
  NSMutableArray<UIMenuElement *> *remaining = [NSMutableArray array];
  for (UIMenuElement *element in children) {
    if ([element isKindOfClass:UICommand.class] && ReedIsDictionaryLookup(((UICommand *)element).action)) {
      continue;
    }
    if ([element isKindOfClass:UIMenu.class]) {
      UIMenu *menu = (UIMenu *)element;
      NSArray<UIMenuElement *> *filtered = ReedMenuChildrenWithoutLookup(menu.children);
      if (filtered.count != menu.children.count || ![filtered isEqualToArray:menu.children]) {
        if (filtered.count != 0) [remaining addObject:[menu menuByReplacingChildren:filtered]];
        continue;
      }
    }
    [remaining addObject:element];
  }
  return remaining;
}`

function replace(original, patched) {
  if (source.split(original).length !== 2) {
    throw new Error('Review the Reed article selection menu patch for this react-native-webview version.')
  }
  source = source.replace(original, patched)
}

if (source.includes(marker)) {
  if (!source.includes(lookupReplacement)) {
    const oldInsertion = [previousCommandRemoval, previousLookupReplacement, menuIdentifierRemoval, previousMenuInsertion]
      .find((candidate) => source.includes(candidate))
    if (!oldInsertion) throw new Error('Review the Reed article selection menu patch for this react-native-webview version.')
    replace(oldInsertion, lookupReplacement)
    if (source.includes(dictionaryFilterStart)) {
      replace(dictionaryFilterStart, `${dictionaryTitleHelper}\n\n${dictionaryFilterStart}`)
    } else {
      replace('- (NSString *)stringFromAction', `${menuHelpers}\n\n- (NSString *)stringFromAction`)
      replace(responderAction, lookupActionGuard)
    }
    replace(previousActionTitle, actionTitle)
  }
  const lookupIdentifier = '\n                                        identifier:@"com.reeddaily.vocabulary-lookup"'
  if (!source.includes(`image:${lookupImage}${lookupIdentifier}`)) {
    replace(`image:nil${lookupIdentifier}`, `image:${lookupImage}${lookupIdentifier}`)
  }
  if (source !== originalSource) writeFileSync(file, source)
  process.exit(0)
}

replace('#if !TARGET_OS_OSX\n- (NSString *)stringFromAction', `#if !TARGET_OS_OSX
static NSDictionary *ReedArticleSelectionMenuItem(NSArray<NSDictionary *> *items) {
  for (NSDictionary *item in items) {
    if ([item[@"key"] isEqualToString:@"reed-vocabulary-lookup"]) {
      return item;
    }
  }
  return nil;
}

${menuHelpers}

- (NSString *)stringFromAction`)

replace(responderAction, lookupActionGuard)
replace('if (!self.menuItems) {', 'if (!self.menuItems || ReedArticleSelectionMenuItem(self.menuItems)) {')

replace(`    if (@available(iOS 16.0, *)) {
      if(self.menuItems){
        [builder removeMenuForIdentifier:UIMenuLookup];
      }
    }
    [super buildMenuWithBuilder:builder];`, `    NSDictionary *vocabularyItem = ReedArticleSelectionMenuItem(self.menuItems);
    if (@available(iOS 16.0, *)) {
      if (self.menuItems && !vocabularyItem) {
        [builder removeMenuForIdentifier:UIMenuLookup];
      }
    }
    [super buildMenuWithBuilder:builder];
    if (@available(iOS 16.0, *)) {
${lookupReplacement}
        ${actionTitle}
                                             image:${lookupImage}
                                        identifier:@"com.reeddaily.vocabulary-lookup"
                                           handler:^(__unused UIAction *action) {
          [webView evaluateJavaScript:@"window.reedLookUpSelection?.()" completionHandler:nil];
        }];
        UIMenu *menu = [UIMenu menuWithTitle:@"" image:nil identifier:nil
                                    options:UIMenuOptionsDisplayInline children:@[lookup]];
        [builder insertChildMenu:menu atStartOfMenuForIdentifier:UIMenuRoot];
      }
    }`)

replace(`  // Allow this object to recognize gestures
  if (self.menuItems != nil) {`, `  // Allow this object to recognize gestures
  if (self.menuItems != nil && !ReedArticleSelectionMenuItem(self.menuItems)) {`)

writeFileSync(file, source)
