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
  latinSerifLoaded: boolean
  chineseSerifLoaded: boolean
  selectable: boolean
}
interface NativeViewProps extends ViewProps {
  document: NativeTextDocument
  addVocabularyTitle?: string
  savedWords?: readonly string[]
  wordAnchor?: Pick<PostWordHit, 'word' | 'character'>
  onContentHeightChange: (event: NativeSyntheticEvent<{ height: number }>) => void
  onArticleDoubleTap: (event: NativeSyntheticEvent<ArticlePoint>) => void
  onVocabularyAction?: (event: NativeSyntheticEvent<PostWordHit>) => void
  onWordAnchorOffset?: (event: NativeSyntheticEvent<{ offsetY: number }>) => void
}

const readerModule = Platform.OS === 'ios'
  ? requireOptionalNativeModule<{
    available: boolean
    keyboardDockAvailable?: boolean
    supportsReadingFontStyles?: boolean
    supportsVocabularySelection?: boolean
    supportsSelectionMenuTap?: boolean
    supportsArticleWebSelectionMenu?: boolean
    supportsSentenceTranslation?: boolean
    isVocabularyWord?: (text: string) => boolean
    supportsSourceSerif?: boolean
  }>('ReedReaderText') : null
const NativeView = readerModule?.available === true ? requireNativeViewManager<NativeViewProps>('ReedReaderText') : null
export const supportsArticleWebSelectionMenu = readerModule?.supportsArticleWebSelectionMenu === true
export const NativeArticleSelectionMenu = readerModule?.supportsSelectionMenuTap === true
  ? requireNativeViewManager<ViewProps>('ReedReaderText', 'SelectionMenu') : null

export function isSingleVocabularyWord(text: string) {
  if (!/\p{Script=Han}/u.test(text)) return true
  const nativeResult = readerModule?.isVocabularyWord?.(text)
  if (nativeResult !== undefined) return nativeResult
  if (typeof Intl.Segmenter === 'function') {
    const segments = new Intl.Segmenter('zh', { granularity: 'word' }).segment(text)
    return Array.from(segments).filter(({ isWordLike }) => isWordLike).length === 1
  }
  return Array.from(text).length <= 4
}

interface SentenceTranslationProps extends ViewProps {
  request: { text: string }
  onTranslationResult: (event: NativeSyntheticEvent<{ translation?: string }>) => void
}
export const NativeSentenceTranslation = readerModule?.supportsSentenceTranslation === true
  ? requireNativeViewManager<SentenceTranslationProps>('ReedReaderText', 'SentenceTranslation') : null
export function canRenderNativeArticleText(fontStyle: ReadingFontStyle, needsVocabularySelection = false) {
  if (!NativeView || (needsVocabularySelection && readerModule?.supportsVocabularySelection !== true)) return false
  if (fontStyle === 'serif') return readerModule?.supportsSourceSerif === true
  return fontStyle === 'sans' || readerModule?.supportsReadingFontStyles === true
}
export const NativeCommentKeyboardDock = readerModule?.keyboardDockAvailable === true
  ? requireNativeViewManager<ViewProps>('ReedReaderText', 'KeyboardDock') : null

export function NativeArticleText({ text, color, background, size, lineHeight, paragraphSpacing, language, fontStyle,
  latinSerifLoaded = false, chineseSerifLoaded, selectable = true, onHeight, onDoubleTap, savedWords, wordAnchor, addVocabularyTitle, onVocabularyAction, onWordAnchorOffset }: {
  text: string
  color: string
  background?: string
  size: number
  lineHeight: number
  paragraphSpacing: number
  language?: string
  fontStyle: ReadingFontStyle
  latinSerifLoaded?: boolean
  chineseSerifLoaded: boolean
  selectable?: boolean
  onHeight?: (height: number) => void
  onDoubleTap?: (point: ArticlePoint) => void
  savedWords?: readonly string[]
  wordAnchor?: Pick<PostWordHit, 'word' | 'character'>
  addVocabularyTitle?: string
  onVocabularyAction?: (hit: PostWordHit) => void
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
      latinSerifLoaded,
      chineseSerifLoaded,
      selectable,
    }
  }, [chineseSerifLoaded, color, fontStyle, language, latinSerifLoaded, lineHeight, paragraphSpacing, selectable, size, text])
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
    {...(readerModule?.supportsVocabularySelection && { addVocabularyTitle, savedWords })}
    onVocabularyAction={onVocabularyAction && (({ nativeEvent }) => onVocabularyAction(nativeEvent))}
    onWordAnchorOffset={onWordAnchorOffset && (({ nativeEvent }) => onWordAnchorOffset(nativeEvent.offsetY))} />
}
