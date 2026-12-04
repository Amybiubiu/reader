const { readFileSync, writeFileSync } = require('node:fs')

// The article replaces Look Up in WebKit's selection menu. Other WebViews keep
// react-native-webview's existing menuItems behavior.
const file = require.resolve('react-native-webview/apple/RNCWebViewImpl.m')
let source = readFileSync(file, 'utf8')
const marker = 'ReedArticleSelectionMenuItem'
const previousMenuInsertion = `      if (vocabularyItem && builder.system == UIMenuSystem.contextSystem) {
        __weak RNCWKWebView *webView = self;`
const menuIdentifierRemoval = `      if (vocabularyItem && builder.system == UIMenuSystem.contextSystem) {
        [builder removeMenuForIdentifier:UIMenuLookup];
        __weak RNCWKWebView *webView = self;`
const removeDictionaryCommand = `        [builder replaceChildrenOfMenuForIdentifier:UIMenuRoot fromChildrenBlock:^NSArray<UIMenuElement *> *(NSArray<UIMenuElement *> *children) {
          return ReedMenuChildrenWithoutLookup(children);
        }];`
const lookupReplacement = `      if (vocabularyItem && builder.system == UIMenuSystem.contextSystem) {
${removeDictionaryCommand}
        __weak RNCWKWebView *webView = self;`
const previousCommandRemoval = menuIdentifierRemoval.replace('        __weak', `${removeDictionaryCommand}\n        __weak`)
const responderAction = `- (BOOL)canPerformAction:(SEL)action
              withSender:(id)sender{`
const lookupActionGuard = `${responderAction}
  if (ReedArticleSelectionMenuItem(self.menuItems) && ReedIsDictionaryLookup(action)) {
      return NO;
  }`
const menuHelpers = `static BOOL ReedIsDictionaryLookup(SEL action) {
  NSString *selector = NSStringFromSelector(action);
  return [selector isEqualToString:@"lookup:"] || [selector isEqualToString:@"_lookup:"]
      || [selector isEqualToString:@"define:"] || [selector isEqualToString:@"_define:"];
}

static NSArray<UIMenuElement *> *ReedMenuChildrenWithoutLookup(NSArray<UIMenuElement *> *children) API_AVAILABLE(ios(13.0)) {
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
  if (source.includes(previousCommandRemoval)) {
    replace(previousCommandRemoval, lookupReplacement)
    writeFileSync(file, source)
  } else if (!source.includes(lookupReplacement)) {
    replace(source.includes(menuIdentifierRemoval) ? menuIdentifierRemoval : previousMenuInsertion, lookupReplacement)
    replace('- (NSString *)stringFromAction', `${menuHelpers}\n\n- (NSString *)stringFromAction`)
    replace(responderAction, lookupActionGuard)
    writeFileSync(file, source)
  }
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
        UIAction *lookup = [UIAction actionWithTitle:vocabularyItem[@"label"]
                                             image:nil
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
