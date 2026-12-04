import { randomUUID } from 'expo-crypto'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AppState, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text as NativeText, TextInput, View,
  useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent, type TextStyle,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Button, Icon, Page, Status, Text } from '../components/ui'
import type { LearningArticle } from '../learning/articles'
import {
  findSourceLine, locateReadingPosition, readProgress, restoreReadingPosition, sourceWordFromParams, textParts,
  type ParagraphLayout, type SourceWord,
} from '../learning/reading-position'
import type { ReadingArticleDetail, ReadingLocation, ReadingProgress, ReadingStore } from '../learning/reading-types'
import { isOfflineReadingSupported, openReadingStore } from '../learning/store'
import { useReadingCheckpoint } from '../learning/useReadingCheckpoint'
import { useI18n } from '../lib/i18n'
import { readingFontStyle, readingMetrics, readingSizes, readingTextStyle, useReadingPreferences } from '../lib/reading-preferences'
import { useAllowTextScaling, usePalette, useSession } from '../lib/state'

type ReaderParams = { id: string; paragraph?: string; character?: string; word?: string }
type ReaderLoad = {
  store: ReadingStore
  detail: ReadingArticleDetail
  progress: ReadingProgress | null
}
type Lookup = SourceWord & { operationId: string; meaning: string; collected: boolean }
type MeasuredLine = { text: string; y: number }

export function ReadingReader() {
  const params = useLocalSearchParams<ReaderParams>()
  return <ReaderRoute key={JSON.stringify([params.id, params.paragraph, params.character, params.word])} {...params} />
}

function ReaderRoute(params: ReaderParams) {
  const { id, paragraph, character, word } = params
  const { t } = useI18n()
  const [loaded, setLoaded] = useState<ReaderLoad | null>()
  const [failed, setFailed] = useState(false)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    if (!isOfflineReadingSupported) return
    let active = true
    setFailed(false)
    void openReadingStore().then((store) => {
      if (!active) return
      const detail = store.getArticle(id)
      setLoaded(detail && { store, detail, progress: store.getProgress(id) })
    }).catch(() => {
      if (active) setFailed(true)
    })
    return () => { active = false }
  }, [id, revision])

  if (!isOfflineReadingSupported) return <Page>
    <Status label={t('请在移动端使用离线阅读。', 'Open the mobile app to read offline.')} />
  </Page>
  if (failed) return <Page>
    <Status label={t('无法加载离线文章', 'Couldn’t load the offline article')}
      action={() => setRevision((count) => count + 1)} />
  </Page>
  if (loaded === undefined) return <Page><Status loading /></Page>
  if (!loaded) return <Page><Status label={t('这篇文章已不可用', 'This article is unavailable')} /></Page>

  const source = sourceWordFromParams(loaded.detail.article.paragraphs, paragraph, character, word)
  return <ReaderContent {...loaded} source={source} />
}

function ReaderContent({ store, detail, progress, source }: ReaderLoad & { source?: SourceWord }) {
  const { article, previous, next } = detail
  const p = usePalette()
  const { locale, t } = useI18n()
  const { preferences } = useReadingPreferences()
  const { fontSize } = useSession()
  const { width, height, fontScale } = useWindowDimensions()
  const allowTextScaling = useAllowTextScaling()
  const font = readingFontStyle(preferences, 'serif')
  const size = readingSizes[fontSize] + 2
  const { margin, lineHeight, paragraphSpacing } = readingMetrics(preferences, size)
  const layoutKey = [Platform.OS, width, height, allowTextScaling ? fontScale : 1, size, font,
    margin, lineHeight, paragraphSpacing, locale].join(':')
  const bodyStyle = useMemo(() => ({ ...readingTextStyle(font, 'en'), fontSize: size, lineHeight }),
    [font, lineHeight, size])
  const checkpoint = useReadingCheckpoint(article.id, store, progress)
  const sourceToRestore = useRef(source)
  const [lookup, setLookup] = useState<Lookup>()
  const [lookupFailed, setLookupFailed] = useState(false)
  const [wordSaved, setWordSaved] = useState<string>()
  const { left, right } = useSafeAreaInsets()
  const horizontalPadding = Math.max(left, right) + margin
  const { flush } = checkpoint
  useEffect(() => {
    if (!wordSaved) return
    const timeout = setTimeout(() => setWordSaved(undefined), 1800)
    return () => clearTimeout(timeout)
  }, [wordSaved])

  const vocabulary = useCallback(() => {
    flush()
    router.push({ pathname: '/my', params: { tab: 'vocabulary' } })
  }, [flush])
  const restoreSource = useCallback(() => { sourceToRestore.current = undefined }, [])
  const chooseWord = useCallback((word: SourceWord) => {
    setLookupFailed(false)
    setWordSaved(undefined)
    try {
      const collected = store.hasWord(word.word)
      const savedMeaning = collected ? store.listWords().find((entry) => entry.word === word.word)?.meaning : undefined
      const glossaryMeaning = Object.hasOwn(article.glossary, word.word) ? article.glossary[word.word] : ''
      setLookup({ ...word, operationId: randomUUID(), collected, meaning: savedMeaning ?? glossaryMeaning })
    } catch {
      setLookupFailed(true)
    }
  }, [article.glossary, store])

  function saveWord(meaning: string) {
    if (!lookup) return
    try {
      const { operationId, word, paragraph, character } = lookup
      store.saveWord(operationId, { word, paragraph, character, meaning, articleId: article.id })
      setLookup(undefined)
      setWordSaved(word)
    } catch {
      setLookupFailed(true)
    }
  }

  function switchArticle(id: string) {
    flush()
    router.replace({ pathname: '/reading/[id]', params: { id } })
  }

  return <Page footer>
    <Stack.Screen options={{ headerRight: () => <Pressable accessibilityRole="button"
      accessibilityLabel={t('生词本', 'Vocabulary')} testID="offline-reader-vocabulary" onPress={vocabulary} style={styles.headerAction}>
      <Icon name="bookmark-outline" size={21} color={p.foreground} />
    </Pressable> }} />
    <ReaderScroll key={layoutKey} article={article} layoutKey={layoutKey}
      location={checkpoint.currentLocation()} source={source} restoreSource={sourceToRestore.current}
      onRestored={restoreSource} onPosition={checkpoint.record} onWord={chooseWord}
      horizontalPadding={horizontalPadding} paragraphSpacing={paragraphSpacing} bodyStyle={bodyStyle} />
    {checkpoint.failed && <Pressable accessibilityRole="button" onPress={checkpoint.flush} style={styles.inlineMessage}>
      <Text style={{ color: p.danger }}>{t('进度保存失败，点击重试', 'Couldn’t save progress. Tap to retry.')}</Text>
    </Pressable>}
    {lookupFailed && !lookup && <Text accessibilityRole="alert" style={[styles.inlineMessage, { color: p.danger }]}>
      {t('无法打开生词，请再试一次', 'Couldn’t look up this word. Try again.')}
    </Text>}
    <View style={[styles.navigationBar, { borderColor: p.border, paddingHorizontal: horizontalPadding }]}>
      {wordSaved && <Text testID="offline-word-saved" accessibilityRole="alert" accessibilityLiveRegion="polite"
        style={[styles.saveNotice, { color: p.green, backgroundColor: p.raised }]}>
        {t(`已收藏 ${wordSaved}`, `Saved ${wordSaved}`)}
      </Text>}
      <View style={styles.navigationRow}>
        <ArticleNavigation direction="previous" article={previous} onNavigate={switchArticle} />
        <ArticleNavigation direction="next" article={next} onNavigate={switchArticle} />
      </View>
    </View>
    {lookup && <VocabularyDialog lookup={lookup} failed={lookupFailed}
      onClose={() => setLookup(undefined)} onSave={saveWord} />}
  </Page>
}

function ReaderScroll({ article, layoutKey, location, source, restoreSource, onRestored, onPosition, onWord,
  horizontalPadding, paragraphSpacing, bodyStyle }: {
  article: LearningArticle; layoutKey: string; location?: ReadingLocation; source?: SourceWord; restoreSource?: SourceWord
  onRestored: () => void; onPosition: (location: ReadingLocation, progress: number) => void; onWord: (word: SourceWord) => void
  horizontalPadding: number; paragraphSpacing: number; bodyStyle: TextStyle
}) {
  const p = usePalette()
  const { t } = useI18n()
  const scroll = useRef<ScrollView>(null)
  const [visible, setVisible] = useState(false)
  const initial = useRef({ location, restoreSource })
  const paragraphs = useRef<ParagraphLayout[]>([])
  const measured = useRef({
    viewportHeight: 0, viewportWidth: 0, contentHeight: 0, lines: [] as MeasuredLine[], count: 0,
  }).current
  const position = useRef<{ key: string; offset: number; waitingForOffset: boolean } | null>(null)
  const frame = useRef<number | null>(null)
  const sourceTimeout = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current)
    if (sourceTimeout.current !== null) clearTimeout(sourceTimeout.current)
  }, [])

  function record(y: number, viewportHeight: number, key: string) {
    if (AppState.currentState !== 'active') return
    onPosition(locateReadingPosition(y, key, paragraphs.current), readProgress(y, viewportHeight, paragraphs.current))
  }

  function prepareRestore(allowParagraphFallback = false) {
    if (position.current || !scroll.current || !measured.viewportHeight || !measured.contentHeight
      || measured.count !== article.paragraphs.length || frame.current !== null) return
    if (initial.current.restoreSource && !measured.lines.length && !allowParagraphFallback) {
      sourceTimeout.current ??= setTimeout(() => prepareRestore(true), 180)
      return
    }
    if (sourceTimeout.current !== null) {
      clearTimeout(sourceTimeout.current)
      sourceTimeout.current = null
    }
    frame.current = requestAnimationFrame(() => {
      const ready = initial.current
      const key = `${layoutKey}:${measured.viewportWidth}:${measured.viewportHeight}`
      let wanted = restoreReadingPosition(ready.location, key, paragraphs.current)
      if (ready.restoreSource) {
        const { paragraph, character } = ready.restoreSource
        const lineY = findSourceLine(article.paragraphs[paragraph], character, measured.lines)
        wanted = Math.max(0, paragraphs.current[paragraph].y + lineY - 12)
      }
      const offset = Math.max(0, Math.min(wanted, measured.contentHeight - measured.viewportHeight))
      position.current = { key, offset, waitingForOffset: offset > 1 }
      scroll.current?.scrollTo({ y: offset, animated: false })
      record(offset, measured.viewportHeight, key)
      onRestored()
      // Keep the initial zero-offset frame hidden until the native scroll view has applied the restore.
      frame.current = requestAnimationFrame(() => {
        frame.current = null
        setVisible(true)
      })
    })
  }

  function observeScroll({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) {
    const restored = position.current
    if (!restored) return
    const height = nativeEvent.layoutMeasurement.height || measured.viewportHeight
    const limit = nativeEvent.contentSize.height - height
    const offset = Math.max(0, Math.min(nativeEvent.contentOffset.y, limit))
    if (restored.waitingForOffset) {
      // A layout-time scroll notification can still describe the old position.
      if (Math.abs(offset - restored.offset) > 1) return
      restored.waitingForOffset = false
    }
    record(offset, height, restored.key)
  }

  return <ScrollView ref={scroll} testID="offline-reader-scroll"
    style={[styles.readerScroll, !visible && styles.restoring]} accessibilityElementsHidden={!visible}
    importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'} scrollEnabled={visible}
    contentContainerStyle={[styles.articleContent, { paddingHorizontal: horizontalPadding }]}
    contentInsetAdjustmentBehavior="never" automaticallyAdjustsScrollIndicatorInsets={false}
    scrollEventThrottle={64}
    onLayout={({ nativeEvent: { layout } }) => {
      measured.viewportHeight = layout.height
      measured.viewportWidth = layout.width
      prepareRestore()
    }}
    onContentSizeChange={(_, height) => {
      measured.contentHeight = height
      prepareRestore()
    }}
    onScrollBeginDrag={() => {
      if (position.current) position.current.waitingForOffset = false
    }}
    onScroll={observeScroll} onScrollEndDrag={observeScroll} onMomentumScrollEnd={observeScroll}>
    <View style={styles.articleHeading}>
      <Text testID="offline-reader-title" accessibilityRole="header"
        accessibilityLanguage="en" style={styles.articleTitle}>{article.title}</Text>
      <Text style={{ color: p.secondary }}>{t('长按单词查看释义并收藏', 'Press and hold a word to look it up and save it.')}</Text>
    </View>
    {article.paragraphs.map((paragraph, index) => <ReaderParagraph key={index} paragraph={paragraph} index={index}
      onWord={onWord} bodyStyle={bodyStyle} spacing={paragraphSpacing} source={source}
      onMeasure={(layout) => {
        if (!paragraphs.current[index]) measured.count++
        paragraphs.current[index] = layout
        prepareRestore()
      }}
      onSourceLines={restoreSource?.paragraph === index ? (lines) => {
        measured.lines = lines
        prepareRestore()
      } : undefined} />)}
  </ScrollView>
}

const ReaderParagraph = memo(function ReaderParagraph({ paragraph, index, onWord, bodyStyle, spacing, source, onMeasure, onSourceLines }: {
  paragraph: string; index: number; onWord: (word: SourceWord) => void; bodyStyle: TextStyle; spacing: number;
  source?: SourceWord; onMeasure: (layout: ParagraphLayout) => void; onSourceLines?: (lines: MeasuredLine[]) => void
}) {
  const p = usePalette()
  const parts = useMemo(() => textParts(paragraph), [paragraph])
  return <Text accessibilityLanguage="en" style={[bodyStyle, { marginTop: index ? spacing : 0 }]}
    onLayout={({ nativeEvent: { layout } }) => onMeasure(layout)}
    onTextLayout={onSourceLines && (({ nativeEvent }) => onSourceLines(nativeEvent.lines))}>
    {parts.map((part) => {
      const { character, word, text } = part
      if (!word) return text
      const highlighted = source?.paragraph === index && source.character === character
      return <NativeText key={character} testID={`offline-reader-word-${index}-${character}`}
        onLongPress={() => onWord({ word, paragraph: index, character })}
        style={highlighted ? { backgroundColor: p.green + '35' } : undefined}>{text}</NativeText>
    })}
  </Text>
})

function ArticleNavigation({ direction, article, onNavigate }: {
  direction: 'previous' | 'next'; article: ReadingArticleDetail['previous']; onNavigate: (id: string) => void
}) {
  const { t } = useI18n()
  const p = usePalette()
  const previous = direction === 'previous'
  const title = previous ? t('上一篇', 'Previous') : t('下一篇', 'Next')
  if (!article) return <View style={styles.navigationItem} />
  return <Pressable testID={`offline-reader-${direction}`} accessibilityRole="button"
    accessibilityLabel={`${title} · ${article.title}`} onPress={() => onNavigate(article.id)}
    style={({ pressed }) => [styles.navigationItem, styles.navigationButton, !previous && styles.nextButton,
      { backgroundColor: pressed ? p.raised : p.background }]}>
    <Icon name={previous ? 'chevron-back' : 'chevron-forward'} color={p.green} size={15} />
    <View style={styles.navigationLabel}>
      <Text style={[styles.navigationDirection, { color: p.green }]}>{title}</Text>
      <Text numberOfLines={2} accessibilityLanguage="en" style={styles.navigationTitle}>{article.title}</Text>
    </View>
  </Pressable>
}

function VocabularyDialog({ lookup, failed, onClose, onSave }: {
  lookup: Lookup; failed: boolean; onClose: () => void; onSave: (meaning: string) => void
}) {
  const { t } = useI18n()
  const p = usePalette()
  const { top, bottom } = useSafeAreaInsets()
  const [definition, setDefinition] = useState(lookup.meaning)
  const inputLabel = t('释义', 'Definition')

  return <Modal animationType="fade" transparent onRequestClose={onClose}>
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.modalBackdrop}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[
        styles.modalContainer, { paddingTop: top + 20, paddingBottom: bottom + 20 },
      ]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessible={false} />
        <View testID="offline-word-dialog" accessibilityViewIsModal style={[styles.dialog, { backgroundColor: p.background }]}>
          <Text accessibilityRole="header" accessibilityLanguage="en" style={styles.word}>{lookup.word}</Text>
          {!!lookup.meaning && <Text style={styles.definition}>{lookup.meaning}</Text>}
          {lookup.collected && <Text style={{ color: p.green }}>{t('已在生词本中', 'Already in Vocabulary')}</Text>}
          {!lookup.collected && !lookup.meaning && <>
            <Text style={{ color: p.secondary }}>{t('本地词表暂无释义，可手动添加。', 'Add a definition for this word.')}</Text>
            <TextInput testID="offline-word-meaning" accessibilityLabel={inputLabel} placeholder={inputLabel}
              placeholderTextColor={p.secondary} value={definition} onChangeText={setDefinition}
              maxLength={400} multiline style={[styles.definitionInput, { borderColor: p.border, color: p.foreground }]} />
          </>}
          {failed && <Text accessibilityRole="alert" style={{ color: p.danger }}>
            {t('无法保存生词，请重试', 'Couldn’t save this word. Try again.')}
          </Text>}
          <View style={styles.dialogActions}>
            <Button label={lookup.collected ? t('关闭', 'Close') : t('取消', 'Cancel')} secondary onPress={onClose} />
            {!lookup.collected && <Pressable testID="offline-word-save" accessibilityRole="button"
              accessibilityState={{ disabled: !definition.trim() }} disabled={!definition.trim()}
              onPress={() => onSave(definition.trim())}
              style={({ pressed }) => [styles.saveButton, { backgroundColor: p.green },
                (pressed || !definition.trim()) && styles.muted]}>
              <Text style={[styles.saveLabel, { color: p.background }]}>{t('收藏生词', 'Save word')}</Text>
            </Pressable>}
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  </Modal>
}

const styles = StyleSheet.create({
  headerAction: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  readerScroll: { flex: 1 },
  restoring: { opacity: 0 },
  articleContent: { width: '100%', maxWidth: 720, alignSelf: 'center', paddingTop: 18, paddingBottom: 30 },
  articleHeading: { gap: 10, marginBottom: 24 },
  articleTitle: { fontSize: 31, fontWeight: '700' },
  inlineMessage: { paddingHorizontal: 20, paddingVertical: 8 },
  saveNotice: { position: 'absolute', alignSelf: 'center', bottom: '100%', textAlign: 'center', fontSize: 13,
    maxWidth: '85%', marginBottom: 8, paddingHorizontal: 14, paddingVertical: 6, borderRadius: 12 },
  navigationBar: { borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 4 },
  navigationRow: { width: '100%', maxWidth: 680, alignSelf: 'center', flexDirection: 'row', gap: 8 },
  navigationItem: { flex: 1, minHeight: 50 },
  navigationButton: { flexDirection: 'row', gap: 6, alignItems: 'center', padding: 4, borderRadius: 6 },
  nextButton: { flexDirection: 'row-reverse' },
  navigationLabel: { minWidth: 0, flexShrink: 1 },
  navigationDirection: { fontSize: 13, fontWeight: '600' },
  navigationTitle: { fontSize: 13 },
  modalBackdrop: { flex: 1, backgroundColor: '#0007' },
  modalContainer: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
  dialog: { width: '100%', maxWidth: 420, padding: 22, borderRadius: 20, gap: 12 },
  word: { fontSize: 27, fontWeight: '700' },
  definition: { fontSize: 18, lineHeight: 26 },
  definitionInput: { minHeight: 64, borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, padding: 10,
    fontSize: 16, textAlignVertical: 'top' },
  dialogActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 10, marginTop: 6 },
  saveButton: { minHeight: 44, paddingHorizontal: 16, paddingVertical: 10,
    alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  saveLabel: { fontSize: 15, fontWeight: '600' },
  muted: { opacity: 0.55 },
})
