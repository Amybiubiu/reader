import { Image } from 'expo-image'

// Kubai Line 0.21.1, rendered at 3× from the library's outline and fill variants.
const glyphs = {
  home: require('../../modules/reed-profile-material/ios/Resources/Kubai/home.png'),
  'home-active': require('../../modules/reed-profile-material/ios/Resources/Kubai/home-fill.png'),
  'for-you': require('../../modules/reed-profile-material/ios/Resources/Kubai/compass.png'),
  'for-you-active': require('../../modules/reed-profile-material/ios/Resources/Kubai/compass-fill.png'),
  notifications: require('../../modules/reed-profile-material/ios/Resources/Kubai/bell.png'),
  'notifications-active': require('../../modules/reed-profile-material/ios/Resources/Kubai/bell-fill.png'),
  add: require('../../modules/reed-profile-material/ios/Resources/Kubai/plus.png'),
  rss: require('../../assets/reed/icons/rss.png'),
  search: require('../../modules/reed-profile-material/ios/Resources/Kubai/search.png'),
  more: require('../../modules/reed-profile-material/ios/Resources/Kubai/more-horizontal.png'),
  back: require('../../modules/reed-profile-material/ios/Resources/Kubai/chevron-left.png'),
  forward: require('../../modules/reed-profile-material/ios/Resources/Kubai/chevron-right.png'),
  bookmark: require('../../modules/reed-profile-material/ios/Resources/Kubai/bookmark.png'),
  'bookmark-active': require('../../modules/reed-profile-material/ios/Resources/Kubai/bookmark-fill.png'),
  heart: require('../../modules/reed-profile-material/ios/Resources/Kubai/heart.png'),
  'heart-active': require('../../modules/reed-profile-material/ios/Resources/Kubai/heart-fill.png'),
  photo: require('../../modules/reed-profile-material/ios/Resources/Kubai/image.png'),
  link: require('../../modules/reed-profile-material/ios/Resources/Kubai/link.png'),
  close: require('../../modules/reed-profile-material/ios/Resources/Kubai/x.png'),
  reload: require('../../modules/reed-profile-material/ios/Resources/Kubai/rotate-cw.png'),
  globe: require('../../modules/reed-profile-material/ios/Resources/Kubai/globe.png'),
  languages: require('../../modules/reed-profile-material/ios/Resources/Kubai/languages.png'),
  undo: require('../../modules/reed-profile-material/ios/Resources/Kubai/undo.png'),
  copy: require('../../modules/reed-profile-material/ios/Resources/Kubai/copy.png'),
  check: require('../../modules/reed-profile-material/ios/Resources/Kubai/check.png'),
} as const

export type ReedGlyphName = keyof typeof glyphs

export function ReedGlyph({ name, size, color }: { name: ReedGlyphName; size: number; color: string }) {
  return <Image accessible={false} source={glyphs[name]} tintColor={color} contentFit="contain"
    style={{ width: size, height: size }} />
}
