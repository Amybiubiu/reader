import { requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core'
import { useMemo, useState } from 'react'
import { Platform, processColor, type NativeSyntheticEvent, type ViewProps } from 'react-native'
import type { PostWordHit } from '../learning/post-reading'
import type { ReadingFontStyle } from '../lib/reading-preferences'

type ArticlePoint = { x: number; y: number }
type NativeTextDocument = {
  paragraphs: string[]
  color?: number
  size: number
  lineHeight: number
  paragraphSpacing: number
  language: string
  serif: boolean
  fontStyle: ReadingFontStyle
  chineseSerifLoaded: boolean
  selectable: boolean
}
interface NativeViewProps extends ViewProps {
  document: NativeTextDocument
  lookupEnabled?: boolean
  savedWords?: readonly string[]
  wordAnchor?: Pick<PostWordHit, 'word' | 'character'>
  selectedWord?: Pick<PostWordHit, 'word' | 'character'> | null
  onContentHeightChange: (event: NativeSyntheticEvent<{ height: number }>) => void
  onArticleDoubleTap: (event: NativeSyntheticEvent<ArticlePoint>) => void
  onLookupWord?: (event: NativeSyntheticEvent<PostWordHit>) => void
  onWordAnchorOffset?: (event: NativeSyntheticEvent<{ offsetY: number }>) => void
}

const readerModule = Platform.OS === 'ios'
  ? requireOptionalNativeModule<{
    available: boolean
    keyboardDockAvailable?: boolean
    supportsReadingFontStyles?: boolean
    supportsDirectWordLookup?: boolean
    supportsWordSelection?: boolean
  }>('ReedReaderText') : null
const NativeView = readerModule?.available === true ? requireNativeViewManager<NativeViewProps>('ReedReaderText') : null
export function canRenderNativeArticleText(fontStyle: ReadingFontStyle, needsWordLookup = false) {
  if (needsWordLookup && readerModule?.supportsWordSelection !== true) return false
  return NativeView != null && (fontStyle === 'sans' || readerModule?.supportsReadingFontStyles === true)
}
export const NativeCommentKeyboardDock = readerModule?.keyboardDockAvailable === true
  ? requireNativeViewManager<ViewProps>('ReedReaderText', 'KeyboardDock') : null

export function NativeArticleText({ text, color, background, size, lineHeight, paragraphSpacing, language, fontStyle,
  chineseSerifLoaded, selectable = true, onHeight, onDoubleTap, savedWords, wordAnchor, selectedWord, onLookupWord, onWordAnchorOffset }: {
  text: string
  color: string
  background?: string
  size: number
  lineHeight: number
  paragraphSpacing: number
  language?: string
  fontStyle: ReadingFontStyle
  chineseSerifLoaded: boolean
  selectable?: boolean
  onHeight?: (height: number) => void
  onDoubleTap?: (point: ArticlePoint) => void
  savedWords?: readonly string[]
  wordAnchor?: Pick<PostWordHit, 'word' | 'character'>
  selectedWord?: Pick<PostWordHit, 'word' | 'character'>
  onLookupWord?: (hit: PostWordHit) => void
  onWordAnchorOffset?: (offsetY: number) => void
}) {
  const [height, setHeight] = useState<number>()
  const document = useMemo<NativeTextDocument>(() => {
    const nativeColor = processColor(color)
    return {
      paragraphs: text.replace(/\r\n?/g, '\n').trim().split(/\n{2,}/),
      color: typeof nativeColor === 'number' ? nativeColor >>> 0 : undefined,
      size, lineHeight, paragraphSpacing,
      language: language || 'zh-CN',
      fontStyle,
      serif: fontStyle === 'serif',
      chineseSerifLoaded,
      selectable,
    }
  }, [chineseSerifLoaded, color, fontStyle, language, lineHeight, paragraphSpacing, selectable, size, text])
  if (!NativeView) return null

  return <NativeView document={document} testID="native-article-text"
    style={{ width: '100%', height: height ?? 1, backgroundColor: background, opacity: height == null ? 0 : 1 }}
    accessibilityElementsHidden={height == null} importantForAccessibility={height == null ? 'no-hide-descendants' : 'auto'}
    onContentHeightChange={({ nativeEvent }) => {
      const next = nativeEvent.height
      if (Number.isFinite(next) && next > 0) setHeight(next)
    }}
    onLayout={height == null || !onHeight ? undefined : ({ nativeEvent }) => onHeight(nativeEvent.layout.height)}
    onArticleDoubleTap={({ nativeEvent }) => onDoubleTap?.({ x: nativeEvent.x, y: nativeEvent.y })}
    wordAnchor={wordAnchor}
    {...(readerModule?.supportsWordSelection && { selectedWord: selectedWord ?? null })}
    {...(readerModule?.supportsDirectWordLookup && { lookupEnabled: !!onLookupWord, savedWords })}
    onLookupWord={onLookupWord && (({ nativeEvent }) => onLookupWord(nativeEvent))}
    onWordAnchorOffset={onWordAnchorOffset && (({ nativeEvent }) => onWordAnchorOffset(nativeEvent.offsetY))} />
}
