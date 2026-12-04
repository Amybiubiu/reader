const { readFileSync, writeFileSync } = require('node:fs')

// The article adds one action to WebKit's selection menu. Other WebViews keep
// react-native-webview's existing menuItems behavior.
const file = require.resolve('react-native-webview/apple/RNCWebViewImpl.m')
let source = readFileSync(file, 'utf8')
const marker = 'ReedArticleSelectionMenuItem'
if (source.includes(marker)) process.exit(0)

function replace(original, patched) {
  if (source.split(original).length !== 2) {
    throw new Error('Review the Reed article selection menu patch for this react-native-webview version.')
  }
  source = source.replace(original, patched)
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

- (NSString *)stringFromAction`)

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
      if (vocabularyItem && builder.system == UIMenuSystem.contextSystem) {
        __weak RNCWKWebView *webView = self;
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
