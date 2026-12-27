import { applyArticleActions, hasPendingBookmark, queueArticleAction, useArticleActions } from '../../learning/article-actions'
import { isOfflineReadingSupported } from '../../learning/store'
import { useOfflineArticleHtml } from '../../learning/offline-media'
import { useIsFocused, usePreventRemove } from '@react-navigation/native'
import * as Clipboard from 'expo-clipboard'
import { randomUUID } from 'expo-crypto'
import { Image } from 'expo-image'
import { Link, router, useFocusEffect, useLocalSearchParams, useNavigation, usePreventZoomTransitionDismissal } from 'expo-router'
import { ZoomTransitionTargetContext } from 'expo-router/build/link/zoom/zoom-transition-context'
import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import {
  Alert, Animated, BackHandler, I18nManager, Keyboard, Platform, Pressable, ScrollView,
  StyleSheet, TextInput, useWindowDimensions, View, type NativeScrollEvent, type NativeSyntheticEvent, type ViewProps,
} from 'react-native'
import RenderHTML, { defaultSystemFonts } from 'react-native-render-html'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTransitionProgress } from 'react-native-screens'
import { AnchoredMenu, useReduceMotion, type MenuAction, type MenuAnchor } from '../../components/AnchoredMenu'
import { ArticleBodySkeleton, ArticleDetailError, ArticleDetailSkeleton } from '../../components/ArticleDetailState'
import { ArticleDiscussion, formatLikeCount } from '../../components/ArticleDiscussion'
import { ArticleImageGrid } from '../../components/ArticleImageGrid'
import { ArticlePhotoStrip } from '../../components/ArticlePhotoStrip'
import { ArticlePhotoViewer, type ArticlePhotoSelection } from '../../components/ArticlePhotoViewer'
import { ArticleReaderBody, type WebVocabularySelection } from '../../components/ArticleReaderBody'
import { ArticleReadingCelebration } from '../../components/ArticleReadingCelebration'
import { ArticleReadingProgress } from '../../components/ArticleReadingProgress'
import { useVocabularySheet } from '../../components/ArticleVocabularyDialog'
import { BackButton, backButtonInset, backButtonSize } from '../../components/BackButton'
import { GlassControlSurface, GlassEdgeBlur, SystemHomeScrollEdge, hasGlassEdgeBlur, hasSoftScrollEdgeStyle } from '../../components/GlassControl'
import { NativeCommentKeyboardDock, canRenderNativeArticleText,
  isSingleVocabularyWord, supportsNativeRichText } from '../../components/NativeArticleText'
import { NativeMenuButton, hasNativeMenu } from '../../components/NativeMenuButton'
import { ImmersiveBrowserMenu, OriginalArticleBrowser, type BrowserMenuControls } from '../../components/OriginalArticleBrowser'
import { ReedGlyph } from '../../components/ReedGlyph'
import { Avatar, MenuGlyph, Page, Text, back, openUrl } from '../../components/ui'
import { articles } from '../../learning/articles'
import { chineseDefinitionForWord, isVocabularySelection, normalizeVocabularyWord, postReadingId, type PostFeed, type PostWordHit } from '../../learning/post-reading'
import { readingWordCount } from '../../learning/reading-goal'
import { getReadingResetRevision, subscribeToReadingReset } from '../../learning/reading-reset'
import type { VocabularySentence } from '../../learning/reading-types'
import { vocabularyContexts, vocabularyPassage, vocabularySentenceId, vocabularyTerm } from '../../learning/vocabulary-context'
import { usePostDetail } from '../../learning/usePostDetail'
import { postReadingPosition, readingScrollOffset, resumePostReading, usePostReadingData } from '../../learning/usePostReading'
import { useReadingCheckpoint } from '../../learning/useReadingCheckpoint'
import { ApiError, api, assertSuccess, message, origin, streamEvents, webUrl, type Comment } from '../../lib/api'
import { looksLikeArticleHtml, prepareArticleBody } from '../../lib/article-body'
import { extractEnglishSummary, isEnglishArticle } from '../../lib/article-summary'
import { nextArticleReaction, sendArticleReaction } from '../../lib/articleReactions'
import { setUserFollow } from '../../lib/follow'
import { preloadableArticleUrl } from '../../lib/article-browser'
import { isArticleSocialSource } from '../../lib/article-media'
import { readArticlePreview } from '../../lib/article-preview'
import { hideComment, useVisibleComments } from '../../lib/hidden-comments'
import { useI18n } from '../../lib/i18n'
import { readingFontStyle, readingMetrics, readingSizes, readingTextStyle, readingTitleStyle, useReadingPreferences,
  useReadingSerifFonts, type ReadingPreferences } from '../../lib/reading-preferences'
import { formatReadingHtml, formatReadingSentences } from '../../lib/reading-sentences'
import { useAllowTextScaling, usePalette, useSession } from '../../lib/state'
import { immersiveAuthorHeight, useArticleBrowserSheet } from '../../lib/useArticleBrowserSheet'
import { useViewPortion } from '../../lib/useViewPortion'
import { useArticleCommentKeyboard } from '../../lib/useArticleCommentKeyboard'
import { useNativeGlass } from '../../lib/useNativeGlass'
import { useOptimisticDiscussion, type CommentTarget } from '../../lib/useOptimisticDiscussion'
import { NativeBrowserTranslationView } from '../../lib/useBrowserTranslation'

type PostParams = {
  id: string; recommId?: string; commentId?: string; comments?: string; feed?: PostFeed
  word?: string; character?: string; paragraph?: string; sourceOffsetY?: string; edition?: 'original' | 'translated'
  articleFade?: string
}
type ArticleNotice = string | { text: string; bookmarkViewerId?: number }
type DetailMutation =
  | ['/article/delete', { articleId: number }]
  | ['/comment/delete', { commentId: number }]
  | ['/report/appeal/article', { articleId: number; reason: string }]
  | ['/report/appeal/comment', { commentId: number; reason: string }]
  | ['/follow', { followUserId: number; recommId?: string }]
type TranslationMode = 'auto' | 'original' | 'requested' | 'translated'
type TranslationReply = { articleId: number; viewerId?: number; attempt: number; title?: string; content?: string }
type SavedSummary = { articleId: number; viewerId?: number; text?: string }
type ReadingPosition = { typography: string; edition: string; progress: number; belowBody: number; reflowed: boolean }
type BodyFrame = { y: number; height: number }
const autoTranslationWaitMs = 180
const emptyBody = { html: '', images: [] as string[] }
const minimumEditorHeight = 44
const maximumEditorHeight = 152
const composerVerticalInset = 6
const composerGap = 8
const composerRadius = 26
const minimumComposerHeight = minimumEditorHeight + composerVerticalInset * 2
const actionHeight = 48
const actionGlassHeight = 40
const actionRadius = actionGlassHeight / 2
const actionSurfaceInset = (actionHeight - actionGlassHeight) / 2
const actionClearance = 8
const actionFeather = 12
const articleLikeRed = '#ff1852'
const headerBottomSpacing = 4
const headerRowHeight = backButtonSize + headerBottomSpacing
const headerRightInset = 16
const headerActionGap = 6
const headerControlSize = 36
const headerControlInset = (backButtonSize - headerControlSize) / 2
const zoomTargetHeight = 220
const resumeScrollTimeout = 450
// The saved position is restored once the body reports its height. If the restore
// itself stalls, the placeholder is released shortly after the body is measured;
// if the body never reports a height, it is released anyway after the hard limit.
const resumeRevealGrace = 450
const resumeHardTimeout = 5000

function isChineseLanguage(language?: string) {
  return language === 'chinese' || /^(zh|yue)(-|$)/i.test(language ?? '')
}

function readingTextVersion(text: string) {
  let hash = 0
  for (let index = 0; index < text.length; index++) hash = (Math.imul(31, hash) + text.charCodeAt(index)) | 0
  return hash.toString(36)
}

function ArticleZoomFade({ enabled, ...props }: ViewProps & { enabled: boolean }) {
  if (!enabled) return <View {...props} />
  return <ArticleNativeZoomFade {...props} />
}

function ArticleNativeZoomFade({ style, ...props }: ViewProps) {
  const { closing, goingForward, progress } = useTransitionProgress()
  const opacity = useMemo(() => {
    const goingBack = Animated.multiply(closing, Animated.subtract(1, goingForward))
    // Subscribe belongs to the detail, so it leaves before the shared title lands.
    return Animated.multiply(goingBack, progress).interpolate({
      inputRange: [0, 0.25], outputRange: [1, 0], extrapolate: 'clamp',
    })
  }, [closing, goingForward, progress])
  return <Animated.View {...props} style={[style, { opacity }]} />
}

export default function Post() {
  const params = useLocalSearchParams<PostParams>()
  const { preferences } = useReadingPreferences()
  const readingResetRevision = useSyncExternalStore(subscribeToReadingReset, getReadingResetRevision, getReadingResetRevision)
  return <ArticleScreen key={JSON.stringify([params.id, params.word, params.character, readingResetRevision])}
    {...params} preferences={preferences} />
}

function ArticleScreen({ id, recommId, commentId, comments: jumpToComments, feed, articleFade,
  word, character, paragraph, sourceOffsetY, edition: sourceEdition, preferences }: PostParams & {
  preferences: ReadingPreferences
}) {
  const p = usePalette()
  const glass = useNativeGlass()
  const useEdgeBlur = glass && hasGlassEdgeBlur
  const placeholderInk = p.dark ? p.tertiary : p.secondary
  const { locale, t, formatDate } = useI18n()
  const englishUI = locale === 'en'
  const navigation = useNavigation()
  const { user, ready: sessionReady, requireUser, fontSize } = useSession()
  const { top, bottom, left, right } = useSafeAreaInsets()
  const headerInset = top + headerRowHeight
  const { height, width, fontScale } = useWindowDimensions()
  const reducedMotion = useReduceMotion()
  const zoomTarget = useContext(ZoomTransitionTargetContext)
  const allowFontScaling = useAllowTextScaling()
  const readerScale = allowFontScaling ? fontScale : 1
  const scroll = useRef<ScrollView>(null)
  const [scrollHostTag, setScrollHostTag] = useState<number | null>(null)
  const bindScroll = useCallback((instance: ScrollView | null) => {
    scroll.current = instance
    if (SystemHomeScrollEdge) {
      const tag = instance?.getScrollableNode()
      setScrollHostTag(typeof tag === 'number' ? tag : null)
    }
  }, [])
  const scrollContent = useRef<View>(null)
  const commentAnchor = useRef<View>(null)
  const postMenuButton = useRef<View>(null)
  const commentY = useRef(0)
  const discussionLaidOut = useRef(false)
  const jumpedTo = useRef('')
  const draftScope = useRef<{ viewerId?: number; values: Record<number, string> }>({ viewerId: user?.userId, values: {} })
  if (draftScope.current.viewerId !== user?.userId) draftScope.current = { viewerId: user?.userId, values: {} }
  const drafts = draftScope.current.values
  const [reply, setReply] = useState<CommentTarget>()
  const [draft, setDraft] = useState('')
  const [composer, setComposer] = useState(false)
  const commentInput = useRef<TextInput>(null)
  const replyRow = useRef<View | null>(null)
  const editorKey = useRef(0)
  const editorViewer = useRef<number | undefined>(undefined)
  const composerSession = useRef(0)
  const [composerHeight, setComposerHeight] = useState(minimumComposerHeight)
  const [scrollHeight, setScrollHeight] = useState(0)
  const contentHeight = useRef(0)
  const [readingContentHeight, setReadingContentHeight] = useState(0)
  const [posted, setPosted] = useState<{ localId: number; entryAnchor: string; viewerId: number }>()
  const entryAnchor = commentId ?? jumpToComments ?? ''
  const revealedPost = useRef(0)
  const footerBottom = Math.max(bottom, 12)
  const footerHeight = actionHeight + footerBottom
  const composerBottom = Platform.OS === 'ios' ? bottom : 0
  const keyboard = useArticleCommentKeyboard({ height, width, bottom: composerBottom, nativeDock: !!NativeCommentKeyboardDock, reduced: reducedMotion,
    focusEditor: () => commentInput.current?.focus(),
    blurEditor: () => commentInput.current?.blur(),
    isEditorFocused: () => commentInput.current?.isFocused() === true,
    onClose: () => { replyRow.current = null; setComposer(false) } })
  const { close: closeCommentEditor, leave: leaveCommentEditor } = keyboard
  useFocusEffect(useCallback(() => leaveCommentEditor, [leaveCommentEditor]))
  useEffect(() => navigation.addListener('beforeRemove', leaveCommentEditor), [leaveCommentEditor, navigation])
  const { overlap: keyboardOverlap, positioned: keyboardPositioned, dismissing: keyboardDismissing } = keyboard.placement
  const replyPadding = composer && reply && keyboardPositioned
    ? Math.max(0, composerHeight + composerGap + Math.max(composerBottom, keyboardOverlap) - footerHeight) : 0
  const [browserTarget, setBrowserTarget] = useState<{ articleId: string; url: string; translate?: number }>()
  const [browserMenu, setBrowserMenu] = useState<BrowserMenuControls>()
  const browserTranslationSequence = useRef(0)
  const scrollOffset = useRef(0)
  const readingSection = useRef({ y: 0, height: 0 })
  const [sectionFrame, setSectionFrame] = useState<BodyFrame>()
  const [bodyFrame, setBodyFrame] = useState<BodyFrame & { key: string }>()
  const [sourceY, setSourceY] = useState<number>()
  const initialReadingPosition = useRef(false)
  const [initialPositionReady, setInitialPositionReady] = useState(false)
  const [resumeReleased, setResumeReleased] = useState(false)
  const readerDragged = useRef(false)
  const expectedOffset = useRef<number | undefined>(undefined)
  const readingPosition = useRef<ReadingPosition | undefined>(undefined)
  const authorBlockEnd = useRef(Infinity)
  const [scrolledPastAuthor, setScrolledPastAuthor] = useState(false)
  const [postMenu, setPostMenu] = useState<MenuAnchor>()
  const [commentMenu, setCommentMenu] = useState<MenuAnchor & { comment: Comment }>()
  const [notice, setNotice] = useState<ArticleNotice>('')
  const [gallery, setGallery] = useState<ArticlePhotoSelection>()
  const [translationMode, setTranslationMode] = useState<TranslationMode>(sourceEdition === 'translated'
    ? 'translated' : word ? 'original' : 'auto')
  const [translationAttempt, setTranslationAttempt] = useState(0)
  const [translationReply, setTranslationReply] = useState<TranslationReply>()
  const [busy, setBusy] = useState(false)
  const reactionPending = useRef<AbortController | null>(null)
  const bookmarkPending = useRef<AbortController | null>(null)
  const currentArticleId = useRef(id)
  currentArticleId.current = id
  const [summary, setSummary] = useState('')
  const [extractiveSummary, setExtractiveSummary] = useState(false)
  const [savedSummary, setSavedSummary] = useState<SavedSummary>()
  const [summaryHidden, setSummaryHidden] = useState(false)
  const [summarizing, setSummarizing] = useState(false)
  const summaryRequest = useRef<AbortController | null>(null)
  const measuredBody = useRef('')
  const [laidOutBody, setLaidOutBody] = useState('')
  const [preloadedUrl, setPreloadedUrl] = useState<string>()
  const [webSelection, setWebSelection] = useState<WebVocabularySelection>()
  const [vocabulary, setVocabulary] = useState<VocabularySentence[]>([])
  const [, setVocabularySheet] = useVocabularySheet()
  const verifyBookmark = useRef(false)
  const verifyEdit = useRef(false)
  const numericId = Number(id)
  const viewerId = user?.userId
  const detail = usePostDetail(numericId, viewerId, sessionReady, recommId)
  const { fromCache, localOnly } = detail
  const preview = useMemo(() => readArticlePreview(numericId, user?.userId), [numericId, user?.userId])
  const status = detail.error instanceof ApiError ? detail.error.status : undefined
  const missing = status === 404 || status === 410
  const inaccessible = status === 401 || status === 403 || status === 451
  const resolved = !missing && !inaccessible && Number(detail.value?.article?.articleId) === numericId ? detail.value : undefined
  const pending = detail.loading && !resolved && !missing && !inaccessible
  const actionState = useArticleActions(viewerId)
  const available = resolved?.article && applyArticleActions(resolved.article, actionState)
  const rejected = available?.mod === 'rejected'
  const article = rejected ? undefined : available
  const footerInset = !localOnly && (article || pending) ? footerHeight : 0
  const browserUrl = article && browserTarget?.articleId === id ? browserTarget?.url : undefined
  const headline = article ?? (pending ? preview : undefined)
  const author = resolved?.siteUser || resolved?.user
  const theme = article ? resolved?.theme : undefined
  const source = headline?.source
  const sourceUrl = webUrl(article?.url)
  const articleId = article?.articleId
  const activeViewer = useRef(viewerId)
  activeViewer.current = viewerId
  useEffect(() => () => {
    reactionPending.current?.abort()
    bookmarkPending.current?.abort()
  }, [viewerId])
  useEffect(() => {
    if (composer && (!articleId || editorViewer.current !== viewerId)) closeCommentEditor()
    if (!articleId) setGallery(undefined)
  }, [articleId, closeCommentEditor, composer, viewerId])
  const language = article?.contentLang?.trim().toLowerCase()
  const chinese = isChineseLanguage(language)
  const englishArticle = isEnglishArticle(language)
  const social = !!article && isArticleSocialSource(article)
  const useGrid = social || article?.userType === 'NORMAL'
  const inlineImages = !social && article?.contentImageMode === 'inline_article'
  const originalHtml = looksLikeArticleHtml(article?.htmlContent) ? article?.htmlContent : undefined
  const originalText = originalHtml ? undefined : article?.content?.trim()
  const originalBody = useMemo(() => originalHtml ? prepareArticleBody(originalHtml, sourceUrl || origin, inlineImages) : emptyBody,
    [originalHtml, sourceUrl, inlineImages])
  const hasSourceTitle = !!article?.title?.trim()
  const hasSourceBody = !!(originalText || originalBody.html)
  const embeddedSummary = article?.summaryZh?.trim()
  const resolvedSummary = savedSummary?.articleId === articleId && savedSummary?.viewerId === viewerId ? savedSummary : undefined
  const lookupSummary = !fromCache && !localOnly && !englishUI && !!articleId && !hasSourceBody && !embeddedSummary && !(chinese && !sourceUrl)
  const waitingSummary = lookupSummary && !resolvedSummary
  const summaryText = summary || embeddedSummary || resolvedSummary?.text
  const summaryOnly = !!summaryText && !hasSourceBody
  const canTranslate = (!englishUI || sourceEdition === 'translated') && !!language && !chinese && !waitingSummary && !summaryOnly
  const canTranslateExternalToEnglish = englishUI && !!NativeBrowserTranslationView && !!sourceUrl
    && new URL(sourceUrl).origin !== origin && !!language && !englishArticle
  const preparedTranslation = translationReply?.articleId === articleId && translationReply?.viewerId === viewerId
    ? translationReply : undefined
  const translationTitle = article?.translatedTitleZh?.trim() || preparedTranslation?.title
  const translationContent = hasSourceBody ? article?.translatedContentZh?.trim() || preparedTranslation?.content : undefined
  const hasCompleteTranslation = !!(translationTitle || translationContent)
    && (!hasSourceTitle || !!translationTitle) && (!hasSourceBody || !!translationContent)
  const needsTranslation = canTranslate && !hasCompleteTranslation && (hasSourceTitle || hasSourceBody)
  const translationPending = !localOnly && (!fromCache || translationMode === 'requested')
    && needsTranslation && preparedTranslation?.attempt !== translationAttempt
  const waitingForAutoTranslation = translationMode === 'auto' && translationPending
  const awaitingEdition = waitingForAutoTranslation && hasSourceBody
  const useTranslation = canTranslate && translationMode !== 'original' && hasCompleteTranslation
  const showingSummary = !summaryHidden && (!!summary || (!englishUI && summaryOnly))
  const chineseSummary = showingSummary && !extractiveSummary && /\p{Script=Han}/u.test(summaryText ?? '')
  const showTranslatedTitle = useTranslation && !!translationTitle
  const previewTitle = pending || (waitingForAutoTranslation && !englishUI) ? preview?.title : undefined
  const title = showTranslatedTitle ? translationTitle : previewTitle || headline?.title
  const showingTranslation = useTranslation && !!translationContent && !showingSummary
  const displayingTranslation = showingTranslation || showTranslatedTitle
  const edition = showingSummary ? summaryText : showingTranslation ? translationContent : undefined
  const editionHtml = looksLikeArticleHtml(edition) ? edition : undefined
  const sourceContent = edition ? (editionHtml ? undefined : edition) : originalText
  const content = useMemo(() => sourceContent && preferences.sentences === 'sentence' ? formatReadingSentences(sourceContent) : sourceContent,
    [preferences.sentences, sourceContent])
  const isPlainText = !!content
  const body = useMemo(() => {
    if (!edition) return originalBody
    return editionHtml ? prepareArticleBody(editionHtml, sourceUrl || origin, inlineImages && showingTranslation) : emptyBody
  }, [edition, editionHtml, sourceUrl, inlineImages, originalBody, showingTranslation])
  const formattedBodyHtml = useMemo(() => preferences.sentences === 'sentence' ? formatReadingHtml(body.html) : body.html, [body.html, preferences.sentences])
  const resolvedBodyHtml = useOfflineArticleHtml(formattedBodyHtml, body.images)
  const bodyHtml = resolvedBodyHtml ?? ''
  const awaitingBodyMedia = !isPlainText && !!formattedBodyHtml && resolvedBodyHtml === undefined
  const summaryLoading = englishUI && summarizing && !showingSummary
  const hasBody = !awaitingEdition && !summaryLoading && (isPlainText || !!bodyHtml)
  const usesReaderView = Platform.OS === 'ios' || Platform.OS === 'android'
  const preloadUrl = usesReaderView ? preloadableArticleUrl(sourceUrl) : null
  const mountedBrowserUrl = article ? browserUrl || (preloadedUrl === preloadUrl ? preloadedUrl : undefined) : undefined
  const bodyKey = hasBody && usesReaderView ? id + ':' + (showingSummary ? 'summary' : showingTranslation ? 'translated' : 'original') : ''
  const size = readingSizes[fontSize]
  const readingEdition = showingSummary ? 'summary' : showingTranslation ? 'translated' : 'original'
  const defaultFont = englishArticle || theme?.fontFamily === 'serif' ? 'serif' : 'system'
  const readerFontStyle = readingFontStyle(preferences, defaultFont)
  const articleLanguage = language === 'chinese' ? 'zh-CN' : language === 'english' ? 'en' : language
  const readerLanguage = showingSummary ? extractiveSummary ? 'en' : chineseSummary || !englishUI ? 'zh-CN' : articleLanguage
    : showingTranslation ? 'zh-CN' : articleLanguage
  const containsHan = useMemo(() => /\p{Script=Han}/u.test(content ?? formattedBodyHtml), [content, formattedBodyHtml])
  const titleHasHan = useMemo(() => /\p{Script=Han}/u.test(title ?? ''), [title])
  const serifFonts = useReadingSerifFonts(hasBody && readerFontStyle === 'serif', containsHan || titleHasHan)
  const fallbackTypeface = readingTextStyle(readerFontStyle, readerLanguage, serifFonts)
  const titleTypeface = readingTitleStyle(readerFontStyle, readerLanguage, titleHasHan, serifFonts)
  const { lineHeight, paragraphSpacing, margin } = readingMetrics(preferences, size, theme)
  const readingTypography = `${size}:${readerFontStyle}:${lineHeight}:${paragraphSpacing}`
  const readerWidth = Math.min(width, 768)
  const centeredInset = (width - readerWidth) / 2
  const marginLeft = Math.max(margin, left - centeredInset + 8)
  const marginRight = Math.max(margin, right - centeredInset + 8)
  const contentWidth = Math.max(1, readerWidth - marginLeft - marginRight)
  const articleInsets = { paddingLeft: marginLeft, paddingRight: marginRight }
  const titleSize = size + 2
  const imageUrls = article?.imageUrls
  const images = useMemo(() => [...new Set((imageUrls || [])
    .filter((value) => typeof value === 'string' && value.trim())
    .map((value) => webUrl(value.trim())).filter((value): value is string => value !== null))], [imageUrls])
  const showGallery = !inlineImages && images.length > 0 && (!englishUI || (!showingSummary && !summaryLoading))
  const customColors = p.dark || preferences.appearance === 'paper' ? undefined : theme
  const titleColor = customColors?.textColor || p.foreground
  const surface = customColors?.backgroundColor || p.background
  const discussion = useOptimisticDiscussion({ base: resolved?.comments, articleId, user, recommId })
  const comments = useVisibleComments(discussion.comments, viewerId)
  const postedLocal = posted?.entryAnchor === entryAnchor && posted?.viewerId === viewerId ? posted?.localId : undefined
  const postedComment = postedLocal == null ? 0 : discussion.ids.get(postedLocal) ?? 0
  const awaitingFirstBodyLayout = !discussionLaidOut.current && (awaitingEdition || awaitingBodyMedia || (!!bodyKey && !laidOutBody))
  const browserSheet = useArticleBrowserSheet(id, height, top, bottom, !!browserUrl && !composer, headerInset, scrollOffset)
  const { visible: browserVisible, close: closeBrowser } = browserSheet
  const immersive = browserVisible && browserSheet.stop === 'minimized'
  const focused = useIsFocused()
  const readingArticleId = sessionReady && Number.isSafeInteger(numericId) && numericId !== 0 ? numericId : undefined
  const reading = usePostReadingData(readingArticleId, article ? article.title ?? '' : undefined, viewerId, feed, fromCache)
  const store = reading.data?.store
  useFocusEffect(useCallback(() => {
    if (store) {
      try { setVocabulary(store.listVocabularySentences()) } catch {}
    }
  }, [store]))
  const readingId = postReadingId(numericId)
  const vocabularyEdition: VocabularySentence['edition'] = showingTranslation ? 'translated' : 'original'
  const savedWords = useMemo(() => vocabulary.flatMap(({ terms, articleId, edition, text }) => {
    const atSource = articleId === readingId && edition === vocabularyEdition
    if (!terms.length && atSource) return [normalizeVocabularyWord(text)]
    return terms.flatMap((term) => term.kind !== 'passage' || atSource ? [normalizeVocabularyWord(term.text)] : [])
  }), [readingId, vocabulary, vocabularyEdition])
  const savedEdition = reading.data?.progress?.location.layoutKey.match(/^post:(original|translated):/)?.[1]
  const resumeEdition = !word && hasSourceBody && (savedEdition === 'original'
    || (savedEdition === 'translated' && canTranslate && hasCompleteTranslation)) ? savedEdition : undefined
  useEffect(() => {
    if (!initialReadingPosition.current && !readerDragged.current && resumeEdition) {
      setTranslationMode(resumeEdition === 'translated' ? 'translated' : 'original')
    }
  }, [resumeEdition])
  useEffect(() => {
    if (!store || !resolved || !preparedTranslation?.content || resolved.article.translatedContentZh) return
    if (resolved.article.mod === 'pending' || resolved.article.mod === 'rejected') return
    try {
      store.savePost({ ...resolved, article: {
        ...resolved.article, translatedContentZh: preparedTranslation.content, translatedTitleZh: preparedTranslation.title,
      } }, viewerId)
    } catch {
      // Cached translated text is optional for reading the original article.
    }
  }, [preparedTranslation, resolved, store, viewerId])
  const canRead = !browserVisible && !composer && !gallery && focused
  const wordCount = useMemo(() => readingWordCount(originalText, originalBody.html), [originalText, originalBody.html])
  const bodyVersion = useMemo(() => readingTextVersion(content ?? formattedBodyHtml), [content, formattedBodyHtml])
  const commentEntry = (Number(commentId) > 0 || jumpToComments === '1') && !word
  const wordRoute = useMemo(() => {
    const position = character == null ? NaN : Number(character)
    if (!word || word.length > 200 || !Number.isSafeInteger(position) || position < 0) return undefined
    const legacy = articles[-numericId - 1]?.paragraphs
    const legacyParagraph = paragraph == null ? 0 : Number(paragraph)
    const legacyPrefix = legacy && Number.isSafeInteger(legacyParagraph) && legacy[legacyParagraph]
      ? legacy.slice(0, legacyParagraph).reduce((length, text) => length + text.length + (canRenderNativeArticleText(readerFontStyle) ? 1 : 0), 0)
      : 0
    const fallbackOffset = sourceOffsetY === undefined ? NaN : Number(sourceOffsetY)
    return {
      anchor: { word, character: position + legacyPrefix },
      offset: Number.isFinite(fallbackOffset) && fallbackOffset >= 0 ? fallbackOffset : undefined,
      legacyFraction: legacy && Number.isSafeInteger(legacyParagraph) && legacyParagraph >= 0
        ? Math.min(1, legacyParagraph / legacy.length) : 0,
    }
  }, [character, numericId, paragraph, readerFontStyle, sourceOffsetY, word])
  const matchingBody = hasBody && bodyFrame?.key === bodyKey && laidOutBody === bodyKey ? bodyFrame : undefined
  const bodyRenderer = useMemo(() => {
    if (!hasBody) return 'none'
    if (isPlainText) return canRenderNativeArticleText(readerFontStyle) ? 'native-text-v2' : 'fallback'
    return supportsNativeRichText && canRenderNativeArticleText(readerFontStyle) ? 'native-rich-v1' : 'web'
  }, [hasBody, isPlainText, readerFontStyle])
  const readingLayout = useMemo(() => {
    if (!sectionFrame || awaitingEdition || awaitingBodyMedia || summaryLoading || (hasBody && !matchingBody)
      || scrollHeight <= 0 || readingContentHeight <= 0) return undefined
    const bodyTop = sectionFrame.y + headerInset + (matchingBody?.y ?? 0)
    const bodyHeight = matchingBody?.height ?? sectionFrame.height
    if (bodyHeight <= 0 || (matchingBody && readingContentHeight < bodyTop + bodyHeight - 1)) return undefined
    const key = ['post', readingEdition, bodyVersion, bodyRenderer, readingTypography, contentWidth, readerScale, lineHeight,
      paragraphSpacing, bodyTop, bodyHeight, scrollHeight, footerInset].join(':')
    return { bodyTop, bodyHeight, viewportHeight: scrollHeight, headerInset, footerInset, contentHeight: readingContentHeight, key }
  }, [awaitingBodyMedia, awaitingEdition, bodyRenderer, bodyVersion, contentWidth, footerInset, hasBody, headerInset, lineHeight,
    matchingBody, paragraphSpacing, readerScale, readingContentHeight, readingEdition, readingTypography, scrollHeight, sectionFrame,
    summaryLoading])
  // Only the text below the first viewport counts. Comments can scroll even when the whole article fits.
  const tracksReadingProgress = !!(hasBody && readingLayout && readingLayout.bodyTop + readingLayout.bodyHeight
    > readingLayout.viewportHeight - readingLayout.footerInset + 1)
  const savedReadingLocation = reading.data?.progress?.location
  const readingDataReady = !!reading.data || reading.failed
  const awaitingResume = usesReaderView && isOfflineReadingSupported && !!article && !initialPositionReady
    && !commentEntry && !wordRoute && (!readingDataReady || ((savedReadingLocation?.offsetY ?? 0) > 0
      && (hasBody || awaitingEdition || awaitingBodyMedia)))
  const bodyLaidOut = !!bodyKey && laidOutBody === bodyKey
  useEffect(() => {
    if (!awaitingResume || resumeReleased) return
    const timer = setTimeout(() => {
      // Reveal only after the body has really laid out, so the page never swaps from
      // the placeholder to a half-measured article. Give a ready layout a moment to
      // restore the saved position before giving up on it; stop waiting afterwards so
      // the article cannot jump under the reader seconds later.
      initialReadingPosition.current = true
      setInitialPositionReady(true)
      setResumeReleased(true)
    }, bodyLaidOut ? resumeRevealGrace : resumeHardTimeout)
    return () => clearTimeout(timer)
  }, [awaitingResume, bodyLaidOut, readingDataReady, readingLayout, resumeReleased])
  const resumeHeld = awaitingResume && !resumeReleased
  const pageReady = usesReaderView ? !!readingLayout && !resumeHeld : !awaitingEdition && !awaitingBodyMedia && !summaryLoading
  const viewPortion = useViewPortion({
    itemId: sessionReady && !localOnly && !fromCache ? articleId : undefined,
    recommId: recommId || article?.recommId, focused,
    section: pageReady && !waitingSummary ? sectionFrame : undefined,
    viewport: scrollHeight - headerInset - footerInset, offset: scrollOffset, title, content, html: body.html,
  })
  const [placeholderMounted, setPlaceholderMounted] = useState(false)
  const contentReveal = useRef(new Animated.Value(1)).current
  useLayoutEffect(() => {
    if (resumeHeld) {
      contentReveal.setValue(0)
      if (!placeholderMounted) setPlaceholderMounted(true)
      return
    }
    if (!placeholderMounted) return
    // Crossfade the restored article over the placeholder instead of swapping layouts.
    Animated.timing(contentReveal, { toValue: 1, duration: 180, useNativeDriver: true }).start(({ finished }) => {
      if (finished) setPlaceholderMounted(false)
    })
  }, [contentReveal, placeholderMounted, resumeHeld])
  const showReadingProgress = !!article && !!store && tracksReadingProgress && !resumeHeld
  const checkpoint = useReadingCheckpoint(readingId, tracksReadingProgress ? store : undefined, reading.data?.progress ?? null,
    canRead && tracksReadingProgress, showingSummary ? undefined : wordCount)
  const { record, flush, dismissCompletion } = checkpoint
  useEffect(() => {
    if (!focused || !tracksReadingProgress) dismissCompletion()
  }, [dismissCompletion, focused, tracksReadingProgress])
  useEffect(() => {
    if (checkpoint.failed) setNotice(t('阅读进度保存失败', 'Couldn’t save reading progress'))
  }, [checkpoint.failed, t])
  const saveReadingOffset = useCallback((offset: number) => {
    if (!canRead || !tracksReadingProgress || !readingLayout || !store) return
    if (commentEntry && offset + headerInset >= readingLayout.bodyTop + readingLayout.bodyHeight) return
    const { position, progress } = postReadingPosition(offset, readingLayout)
    record(position, progress)
  }, [canRead, commentEntry, headerInset, readingLayout, record, store, tracksReadingProgress])
  useLayoutEffect(() => {
    if (!readingLayout || !canRead || (!readingDataReady && !wordRoute) || initialReadingPosition.current
      || (commentEntry && !readerDragged.current)
      || (resumeEdition && readingEdition !== resumeEdition && !readerDragged.current)) return
    let timeout: ReturnType<typeof setTimeout> | undefined
    const restore = () => {
      if (initialReadingPosition.current || !scroll.current) return
      const offset = readerDragged.current ? scrollOffset.current : wordRoute
        ? readingScrollOffset(readingLayout.bodyTop + (sourceY ?? wordRoute.offset ?? readingLayout.bodyHeight * wordRoute.legacyFraction)
          - headerInset - 12, readingLayout)
        : tracksReadingProgress ? resumePostReading(savedReadingLocation, readingLayout, numericId) : 0
      if (Math.abs(offset - scrollOffset.current) > 0.5) {
        expectedOffset.current = offset
        scroll.current.scrollTo({ y: offset, animated: false })
        if (awaitingResume) {
          // Native scroll events reveal the already-positioned page. If an event is
          // lost, release the layout without writing an unconfirmed checkpoint.
          timeout = setTimeout(() => {
            initialReadingPosition.current = true
            setInitialPositionReady(true)
          }, resumeScrollTimeout)
          return
        }
      } else {
        expectedOffset.current = undefined
      }
      initialReadingPosition.current = true
      setInitialPositionReady(true)
      saveReadingOffset(offset)
    }
    // A source lookup can arrive after native text or the rich body has reported its height.
    const timer = wordRoute && sourceY === undefined ? setTimeout(restore, 320) : undefined
    if (!timer) restore()
    return () => {
      clearTimeout(timer)
      clearTimeout(timeout)
    }
  }, [awaitingResume, canRead, commentEntry, headerInset, numericId, readingDataReady, readingEdition, readingLayout, resumeEdition,
    savedReadingLocation, saveReadingOffset, sourceY, tracksReadingProgress, wordRoute])
  useEffect(() => {
    if (initialReadingPosition.current && expectedOffset.current === undefined) saveReadingOffset(scrollOffset.current)
  }, [saveReadingOffset])
  const observeReadingScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const offset = event.nativeEvent.contentOffset.y
    if ((scrollOffset.current >= authorBlockEnd.current) !== (offset >= authorBlockEnd.current)) {
      setScrolledPastAuthor(offset >= authorBlockEnd.current)
    }
    scrollOffset.current = offset
    viewPortion?.scroll(offset)
    if (expectedOffset.current !== undefined) {
      if (Math.abs(expectedOffset.current - offset) > 1) return
      expectedOffset.current = undefined
      if (!initialReadingPosition.current) {
        initialReadingPosition.current = true
        setInitialPositionReady(true)
      }
    }
    if (!initialReadingPosition.current && (!commentEntry || !readerDragged.current)) return
    saveReadingOffset(offset)
  }
  const swipeBackBlocked = browserVisible || composer || !!gallery
  // The native zoom patch uses the bounded side to pick the horizontal back direction.
  const swipeBounds = I18nManager.isRTL
    ? { minX: 0, horizontalOnly: true }
    : { maxX: width, horizontalOnly: true }
  useLayoutEffect(() => {
    if (Platform.OS === 'ios') navigation.setOptions({ gestureEnabled: !swipeBackBlocked })
  }, [navigation, swipeBackBlocked])
  usePreventZoomTransitionDismissal({ unstable_dismissalBoundsRect: swipeBackBlocked
    ? { maxX: 0, maxY: 0 } : swipeBounds })
  usePreventRemove(browserVisible, closeBrowser)
  useEffect(() => {
    if (fromCache || !focused || !preloadUrl || browserUrl || preloadedUrl === preloadUrl || waitingForAutoTranslation
      || (bodyKey && laidOutBody !== bodyKey)) return
    // The hidden browser can create a WebKit process. Let the reading surface finish its first layout first.
    const timer = setTimeout(() => setPreloadedUrl(preloadUrl), 200)
    return () => clearTimeout(timer)
  }, [bodyKey, browserUrl, focused, fromCache, laidOutBody, preloadUrl, preloadedUrl, waitingForAutoTranslation])
  useFocusEffect(useCallback(() => {
    if (!browserVisible) return
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      closeBrowser()
      return true
    })
    return () => subscription.remove()
  }, [browserVisible, closeBrowser]))
  const activeCommentId = Number(commentId) || 0
  const hasTarget = activeCommentId > 0 && comments.some((comment) =>
    (comment.replyToArticle !== false && comment.commentId === activeCommentId)
    || comment.replyList?.some((reply) => reply.commentId === activeCommentId))
  const authorId = author?.userId || available?.userId
  const authorName = author?.username || available?.username || available?.userName || headline?.username || headline?.userName
  const authorDisplayName = authorName || source || (authorId ? t('作者', 'Author') : undefined)
  const authorAvatar = author?.avatar || headline?.userAvatar
  const hasPinnedAuthor = !!article && !!authorDisplayName
  const showPinnedAuthor = hasPinnedAuthor && scrolledPastAuthor && !browserVisible
  const pinnedAuthorOpacity = useRef(new Animated.Value(0)).current
  const pinnedAuthorInset = Math.max(
    left + backButtonInset + backButtonSize,
    right + headerRightInset + backButtonSize + 2,
  ) + 8
  useEffect(() => {
    const opacity = showPinnedAuthor ? 1 : 0
    if (reducedMotion) {
      pinnedAuthorOpacity.setValue(opacity)
      return
    }
    const transition = Animated.timing(pinnedAuthorOpacity, {
      toValue: opacity, duration: 130, useNativeDriver: true, isInteraction: false,
    })
    transition.start()
    return () => transition.stop()
  }, [pinnedAuthorOpacity, reducedMotion, showPinnedAuthor])
  const authorType = author?.userType || available?.userType
  const siteAuthor = authorType === 'SITE' || authorType === 'COLLECTION'
  const ownPost = !!user?.userId && user.userId === authorId
  const showFollow = !!author?.userId && sessionReady && !!user?.userId && !author.hasFollow && !ownPost
  const openAuthor = () => {
    if (authorId) router.push({ pathname: '/user/[id]', params: { id: String(authorId) } })
  }
  const time = headline?.gmtCreate
  const date = time ? new Date(typeof time === 'number' && time < 1e12 ? time * 1000 : time) : null
  const publishDate = date && Number.isFinite(date.getTime())
    ? englishUI ? formatDate(date, { year: 'numeric', month: 'short', day: 'numeric' })
      : `${date.getFullYear()}年${String(date.getMonth() + 1).padStart(2, '0')}月${String(date.getDate()).padStart(2, '0')}日`
    : ''

  useEffect(() => {
    if (Platform.OS === 'web' || fromCache || !showGallery) return
    void Image.prefetch(images.slice(0, 4), { cachePolicy: 'memory-disk' }).catch(() => {})
  }, [fromCache, images, showGallery])

  useEffect(() => {
    setSummary('')
    setSummaryHidden(false)
    setExtractiveSummary(false)
    setSummarizing(false)
    setTranslationMode(sourceEdition === 'translated' ? 'translated' : word ? 'original' : 'auto')
    return () => {
      summaryRequest.current?.abort()
      summaryRequest.current = null
    }
  }, [locale, sourceEdition, viewerId, word])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), typeof notice === 'string' ? 2000 : 4000)
    return () => clearTimeout(timer)
  }, [notice])
  useEffect(() => {
    if (!articleId || !lookupSummary || resolvedSummary) return
    const controller = new AbortController()
    const identity = { articleId, viewerId }
    void api<{ summary?: string }>(`/article/${articleId}/summary`, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setSavedSummary({ ...identity, text: result?.summary?.trim() })
      }).catch(() => {
        if (!controller.signal.aborted) setSavedSummary(identity)
      })
    return () => controller.abort()
  }, [articleId, lookupSummary, resolvedSummary, viewerId])
  useEffect(() => {
    if (!articleId || !translationPending) return
    const controller = new AbortController()
    const reply = { articleId, viewerId, attempt: translationAttempt }
    void api<{ status?: string; translatedTitle?: string; translatedContent?: string }>(`/article/${articleId}/translation`,
      { signal: controller.signal }).then((response) => {
      if (controller.signal.aborted) return
      setTranslationReply(response?.status === 'READY'
        ? { ...reply, title: response.translatedTitle?.trim(), content: response.translatedContent?.trim() } : reply)
    }).catch(() => { if (!controller.signal.aborted) setTranslationReply(reply) })
    return () => controller.abort()
  }, [articleId, translationAttempt, translationPending, viewerId])
  useEffect(() => {
    if (!articleId || waitingSummary || (englishUI && translationMode === 'auto')) return
    if (waitingForAutoTranslation) {
      // Choose the original after a short wait. A late reply stays available for the menu.
      const timer = setTimeout(() => setTranslationMode((current) => current === 'auto' ? 'original' : current), autoTranslationWaitMs)
      return () => clearTimeout(timer)
    }
    if (translationMode === 'auto' || (translationMode === 'requested' && !translationPending)) {
      setTranslationMode(useTranslation ? 'translated' : 'original')
      if (translationMode === 'requested' && !useTranslation) setNotice(t('暂时无法翻译', 'Translation is currently unavailable'))
    }
  }, [articleId, englishUI, t, translationMode, translationPending, useTranslation, waitingForAutoTranslation, waitingSummary])
  const reloadDetail = detail.reload
  useEffect(() => navigation.addListener('focus', () => {
    if (verifyBookmark.current || verifyEdit.current || status === 401) {
      verifyBookmark.current = false
      verifyEdit.current = false
      void reloadDetail()
    }
  }), [navigation, reloadDetail, status])

  async function summarize() {
    if (summaryRequest.current) return
    const controller = new AbortController()
    summaryRequest.current = controller
    setSummary('')
    setExtractiveSummary(false)
    setSummaryHidden(false)
    setSummarizing(true)
    let generated = ''
    try {
      await streamEvents<{ summary?: string; text?: string }>(`/article/${id}/summary/stream`, { signal: controller.signal }, (event, data) => {
        if (controller.signal.aborted) return true
        if (event === 'delta' && data?.text) {
          generated += data.text
          setSummary(generated)
        }
        if (event === 'done' && data?.summary) {
          generated = data.summary
          setSummary(generated)
        }
      })
      if (englishUI && !controller.signal.aborted && !generated.trim()) {
        setNotice(t('暂无摘要', 'No summary available'))
      }
    } catch (error) { if (!controller.signal.aborted) Alert.alert(message(error, locale)) }
    finally {
      if (summaryRequest.current === controller) {
        summaryRequest.current = null
        setSummarizing(false)
      }
    }
  }

  const jump = useCallback(() => {
    const key = id + ':' + (activeCommentId || jumpToComments)
    if (!commentEntry || !discussionLaidOut.current || jumpedTo.current === key
      || (bodyKey && measuredBody.current !== bodyKey)) return
    const scrollTo = (y: number) => {
      if (jumpedTo.current === key) return
      jumpedTo.current = key
      scroll.current?.scrollTo({ y: Math.max(0, y - 8), animated: false })
    }
    if (!hasTarget) scrollTo(commentY.current)
    else if (commentAnchor.current && scrollContent.current) {
      commentAnchor.current.measureLayout(scrollContent.current, (_, y) => scrollTo(y), () => scrollTo(commentY.current))
    }
  }, [id, activeCommentId, jumpToComments, hasTarget, bodyKey, commentEntry])

  const revealComment = useCallback((row: View, visibleHeight: number, stillCurrent: () => boolean) => {
    if (!scrollContent.current || visibleHeight < 72) return
    row.measureLayout(scrollContent.current, (_x, y, _width, rowHeight) => {
      if (!stillCurrent()) return
      const relativeTop = y - scrollOffset.current
      const readableHeight = Math.min(rowHeight, visibleHeight * 0.65)
      if (relativeTop >= 8 && relativeTop + readableHeight <= visibleHeight - 10) return
      const offset = y - Math.max(12, Math.min(visibleHeight * 0.25, visibleHeight - readableHeight - 10))
      scroll.current?.scrollTo({ y: Math.max(0, offset), animated: !reducedMotion })
    }, () => {})
  }, [reducedMotion])
  const replyPosition = useRef('')
  const positionReply = useCallback(() => {
    const row = replyRow.current
    const visibleHeight = scrollHeight - headerInset - footerInset - replyPadding
    if (!row || !keyboardPositioned || keyboardDismissing || visibleHeight < 72 || !replyPadding) return
    const session = composerSession.current
    const position = session + ':' + visibleHeight
    if (replyPosition.current === position) return
    revealComment(row, visibleHeight, () => {
      if (replyRow.current !== row || composerSession.current !== session || replyPosition.current === position) return false
      replyPosition.current = position
      return true
    })
  }, [footerInset, headerInset, keyboardDismissing, keyboardPositioned, replyPadding, revealComment, scrollHeight])
  useEffect(() => {
    const frame = requestAnimationFrame(positionReply)
    return () => cancelAnimationFrame(frame)
  }, [positionReply])
  useEffect(() => {
    if (!keyboardDismissing || !replyPadding) return
    const lastOffset = Math.max(0, contentHeight.current - replyPadding - scrollHeight)
    if (scrollOffset.current > lastOffset + 1) {
      scroll.current?.scrollTo({ y: lastOffset, animated: !reducedMotion })
    }
  }, [keyboardDismissing, reducedMotion, replyPadding, scrollHeight])
  const hasPostedComment = postedComment !== 0 && comments.some((comment) =>
    comment.commentId === postedComment || comment.replyList?.some((reply) => reply.commentId === postedComment))
  const positionPostedComment = useCallback(() => {
    const row = commentAnchor.current
    if (composer || !hasPostedComment || !row || postedLocal == null || revealedPost.current === postedLocal) return
    revealComment(row, scrollHeight - headerInset - footerInset, () => {
      if (commentAnchor.current !== row || revealedPost.current === postedLocal) return false
      revealedPost.current = postedLocal
      return true
    })
  }, [composer, footerInset, hasPostedComment, headerInset, postedLocal, revealComment, scrollHeight])
  useEffect(() => {
    const frame = requestAnimationFrame(positionPostedComment)
    return () => cancelAnimationFrame(frame)
  }, [positionPostedComment])

  async function mutate(...[path, body]: DetailMutation) {
    if (localOnly || !requireUser() || !viewerId || busy) return
    const appeal = path === '/report/appeal/comment' || path === '/report/appeal/article'
    const deleting = path === '/article/delete' || path === '/comment/delete'
    const current = () => activeViewer.current === viewerId && currentArticleId.current === id
    setBusy(true)
    try {
      if (path === '/follow') {
        await setUserFollow(body.followUserId, true, body.recommId)
        if (current()) await detail.reload()
        return
      }
      const response = await api<boolean | { success?: boolean } | null>(path, { body, method: 'POST' })
      if (!current()) return
      assertSuccess(response)
      const success = typeof response === 'boolean' ? response : response?.success
      if (success === false || (deleting && success !== true)) throw new Error(t('操作失败，请重试', 'Action failed. Try again.'))
      if (appeal) {
        setNotice(t('申诉已提交，预计一周内处理', 'Appeal submitted. Review usually takes up to one week.'))
      } else if (path === '/article/delete') {
        await detail.invalidate()
        if (current() && navigation.isFocused()) back()
      } else if (path === '/comment/delete') {
        await hideComment(viewerId, body.commentId)
        setNotice(t('删除成功', 'Comment deleted'))
      }
    } catch (error) {
      if (!current()) return
      if (appeal) {
        setNotice(error instanceof ApiError && error.status === 409 && error.code === 10002
          ? t('已有待处理申诉，请勿重复提交', 'An appeal is already pending.')
          : t('申诉失败，请稍后重试', 'Appeal failed. Try again later.'))
      } else if (deleting) setNotice(t('删除失败', 'Could not delete. Try again.'))
      else Alert.alert(message(error, locale))
    } finally {
      setBusy(false)
    }
  }

  function reactLike(liked: boolean) {
    if (localOnly || !resolved || !article || !!article.liked === liked || busy || reactionPending.current || !requireUser()) return false
    if (isOfflineReadingSupported && viewerId) {
      void queueArticleAction(viewerId, article, { kind: 'vote', value: liked ? 'like' : 'none' }, recommId)
        .catch((error) => { if (activeViewer.current === viewerId) Alert.alert(message(error, locale)) })
      return true
    }
    const reaction = new AbortController()
    reactionPending.current = reaction
    setBusy(true)
    const { articleId, disliked, likeCnt } = article
    const { path, value } = nextArticleReaction(article, 'like')
    detail.setValue((current) => current?.article.articleId === articleId
      ? { ...current, article: { ...current.article, ...value } }
      : current)
    void (async () => {
      try {
        await sendArticleReaction(path, articleId, recommId, reaction.signal)
        if (!reaction.signal.aborted && currentArticleId.current === id && activeViewer.current === viewerId) await detail.reload()
      } catch (error) {
        if (reaction.signal.aborted || currentArticleId.current !== id || activeViewer.current !== viewerId) return
        detail.setValue((current) => current?.article.articleId === articleId
          ? { ...current, article: { ...current.article, liked: article.liked, disliked, likeCnt } }
          : current)
        Alert.alert(message(error, locale))
      } finally {
        reactionPending.current = null
        setBusy(false)
      }
    })()
    return true
  }

  async function copyLink() {
    try {
      const label = title && title.length > 40 ? title.slice(0, 40) + '...' : title
      await Clipboard.setStringAsync(`${label ? label + '\n' : ''}${origin}/reed/post/${id}`)
      setNotice(t('链接已复制', 'Link copied'))
      if (user) void api(`/article/${id}/share`, { method: 'POST', body: recommId ? { recommId } : {} }).catch(() => {})
    } catch (error) { Alert.alert(message(error, locale)) }
  }

  function toggleSummary() {
    if (summarizing) return
    if (showingSummary) { setSummaryHidden(true); return }
    if (englishUI && englishArticle && hasSourceBody) {
      const excerpt = extractEnglishSummary(originalText, originalBody.html)
      if (excerpt) {
        setSummary(excerpt)
        setExtractiveSummary(true)
        setSummaryHidden(false)
        return
      }
    }
    if (summaryText) {
      setSummary(summaryText)
      setExtractiveSummary(false)
      setSummaryHidden(false)
      return
    }
    if (!localOnly) void summarize()
  }

  function toggleTranslation() {
    if (translationMode === 'requested') return
    setSummaryHidden(true)
    if (displayingTranslation) setTranslationMode('original')
    else if (hasCompleteTranslation) setTranslationMode('translated')
    else {
      setTranslationMode('requested')
      if (preparedTranslation?.attempt === translationAttempt) setTranslationAttempt((attempt) => attempt + 1)
    }
  }

  async function bookmark() {
    if (localOnly || !article || busy || bookmarkPending.current || !requireUser()) return
    if (isOfflineReadingSupported && viewerId) {
      const bookmarked = !article.bookmarked
      try {
        await queueArticleAction(viewerId, article, { kind: 'bookmark', value: bookmarked }, recommId)
        if (activeViewer.current === viewerId) setNotice(bookmarked
          ? { text: t('已收藏', 'Bookmarked'), bookmarkViewerId: viewerId } : '')
      } catch (error) {
        if (activeViewer.current === viewerId) Alert.alert(message(error, locale))
      }
      return
    }
    const controller = new AbortController()
    bookmarkPending.current = controller
    setBusy(true)
    setNotice('')
    const { articleId, bookmarked: previous } = article
    const bookmarked = !previous
    const setBookmarked = (value?: boolean) => detail.setValue((current) => current?.article.articleId === articleId
      ? { ...current, article: { ...current.article, bookmarked: value } } : current)
    setBookmarked(bookmarked)
    try {
      assertSuccess(await api(`/bookmarks/${articleId}`, {
        method: bookmarked ? 'PUT' : 'DELETE', body: bookmarked ? { folderIds: [], recommId } : undefined,
        signal: controller.signal,
      }))
      if (!controller.signal.aborted && activeViewer.current === viewerId) {
        if (bookmarked) setNotice({ text: t('已收藏', 'Bookmarked'), bookmarkViewerId: viewerId })
        await detail.reload()
      }
    } catch (error) {
      if (controller.signal.aborted || activeViewer.current !== viewerId) return
      setBookmarked(previous)
      Alert.alert(message(error, locale))
    } finally {
      bookmarkPending.current = null
      setBusy(false)
    }
  }

  function chooseBookmarkFolder() {
    setNotice('')
    verifyBookmark.current = true
    router.push({ pathname: '/bookmark-folder', params: { articleId: id, recommId } })
  }

  function openOriginal() {
    if (!sourceUrl) return
    void api(`/article/${id}/link-click`, { method: 'POST', body: recommId ? { recommId } : {} }).catch(() => {})
    openInArticleBrowser(sourceUrl)
  }

  function openInArticleBrowser(value: string, translate?: number) {
    const url = webUrl(value)
    if (!url) return
    if (Platform.OS === 'web') { openUrl(url, locale); return }
    Keyboard.dismiss()
    setBrowserTarget({ articleId: id, url, translate })
    browserSheet.open()
  }

  function openComposer(target?: CommentTarget, row?: View | null) {
    if (localOnly || !browserSheet.full || composer || (target && target.comment.commentId <= 0)) return
    if (!requireUser() || !keyboard.begin()) return
    composerSession.current++
    replyRow.current = row ?? null
    editorViewer.current = viewerId
    editorKey.current = target?.comment.commentId ?? 0
    setReply(target)
    setDraft(drafts[editorKey.current] || '')
    setComposerHeight(minimumComposerHeight)
    setComposer(true)
  }

  function submitComment() {
    const content = draft.trim()
    if (!content || !article || !user || editorViewer.current !== viewerId) return
    const key = reply?.comment.commentId ?? 0
    const session = composerSession.current
    const send = discussion.post(content, article.userId, reply)
    if (!send) return
    delete drafts[key]
    setPosted({ localId: send.localId, entryAnchor, viewerId: user.userId })
    closeCommentEditor()
    void send.status.then((result) => {
      if (!result) return
      if (result.accepted) { void reloadDetail(); return }
      const restored = !(key in drafts)
      if (restored) {
        drafts[key] = draft
        if (composerSession.current !== session && editorKey.current === key && editorViewer.current === viewerId) setDraft(draft)
      }
      setPosted((current) => current?.localId === send.localId ? undefined : current)
      setNotice(restored ? t('评论发送失败，草稿已保留', 'Comment could not be sent. Your draft was kept.')
        : t('评论发送失败', 'Comment could not be sent'))
    })
  }

  function commentActions(comment: Comment) {
    const payload = { commentId: comment.commentId }
    const actions: MenuAction[] = [{
      label: t('复制', 'Copy'), symbol: 'doc.on.doc',
      run: () => void Clipboard.setStringAsync(comment.mod === 'rejected' ? t('该评论因违规已被隐藏', 'This comment was hidden for violating the rules') : comment.content)
        .then(() => setNotice(t('评论已复制', 'Comment copied')))
        .catch((error) => Alert.alert(message(error, locale))),
    }]
    if (comment.userId === user?.userId) {
      actions.push({ label: t('删除', 'Delete'), symbol: 'trash', destructive: true, run: () => void mutate('/comment/delete', payload) })
      if (comment.mod === 'rejected') actions.push({
        label: t('申诉', 'Appeal'), symbol: 'exclamationmark.bubble', run: () => void mutate('/report/appeal/comment', { ...payload, reason: '申诉' }),
      })
    } else {
      actions.push({ label: t('举报', 'Report'), symbol: 'flag', run: () => {
        if (requireUser()) router.push({ pathname: '/report', params: { commentId: String(comment.commentId) } })
      } })
    }
    return actions
  }

  function deleteArticle() {
    if (!ownPost || !available) return
    const { articleId } = available
    Alert.alert(t('确认删除', 'Delete article?'), t('删除后内容将无法恢复，是否确认删除？', 'You can’t undo this action.'), [
      { text: t('取消', 'Cancel'), style: 'cancel' },
      { text: t('确认删除', 'Delete'), style: 'destructive', onPress: () => void mutate('/article/delete', { articleId }) },
    ])
  }

  function openReadingAppearance() {
    if (!focused || browserVisible || composer || gallery) return
    const { y, height } = readingSection.current
    const offsetInBody = scrollOffset.current - y
    // Keep the visible region through a text reflow, or keep the same offset into the comments.
    readingPosition.current = height > 0 && offsetInBody > 0 ? {
      edition: readingEdition,
      typography: readingTypography,
      progress: Math.min(1, offsetInBody / height),
      belowBody: Math.max(0, offsetInBody - height),
      reflowed: false,
    } : undefined
    router.push({ pathname: '/reader-appearance', params: { defaultFont } })
  }

  function lookUpVocabulary(hit: PostWordHit) {
    if (!store || !canRead || showingSummary || !isVocabularySelection(hit.word)) return
    const contexts = vocabularyContexts(hit)
    if (!contexts.length) return
    try {
      const candidate = contexts.length === 1 ? vocabularyTerm(hit, contexts[0]) : undefined
      const word = candidate && isSingleVocabularyWord(candidate.text) ? candidate : undefined
      const key = word && normalizeVocabularyWord(word.text)
      const entries = contexts.flatMap((context) => {
        const term = word ? { ...word, meaning: '' } : vocabularyPassage(hit, context)
        return term ? [{ ...context, id: vocabularySentenceId(readingId, vocabularyEdition, context),
          articleId: readingId, edition: vocabularyEdition, offsetY: hit.offsetY, term }] : []
      })
      if (!entries.length) return

      function savedSelection(sentences: VocabularySentence[]) {
        // Word highlighting follows the word across articles. Passage highlighting follows its source.
        if (key) return sentences.flatMap(({ id, terms }) => terms.flatMap((term) =>
          term.kind !== 'passage' && normalizeVocabularyWord(term.text) === key ? [{ id, term }] : []))
        const byId = new Map(sentences.map((entry) => [entry.id, entry]))
        return entries.flatMap(({ id, term }) => {
          const entry = byId.get(id)
          if (!entry) return []
          const saved = entry.terms.find((value) => value.kind === term.kind && value.start === term.start && value.text === term.text)
          if (saved) return [{ id, term: saved }]
          return !entry.terms.length && term.start === 0 && term.text === entry.text ? [{ id, term }] : []
        })
      }

      const previous = store.listVocabularySentences()
      const saved = savedSelection(previous)
      const savedMeaning = saved.find(({ term }) => term.meaning)?.term.meaning
      const meaning = key ? savedMeaning || chineseDefinitionForWord(numericId, key) || '' : ''
      const translation = !word && entries.length === 1 ? savedMeaning : undefined
      const savedIds = new Set(saved.map(({ id }) => id))
      let displayedOffset = 0
      setVocabularySheet({
        word: word?.text,
        sentence: entries.map(({ text }) => text).join('\n\n'),
        terms: entries.map(({ text, term }) => {
          const display = { ...term, start: term.start + displayedOffset }
          displayedOffset += text.length + 2
          return display
        }),
        savedContexts: key ? previous.filter(({ id }) => savedIds.has(id) && id !== entries[0].id) : [],
        meaning,
        translation,
        translationText: word || translation ? undefined : hit.word.trim(),
        collected: key ? saved.length > 0 : saved.length === entries.length,
        onSetCollected(collected, resolvedMeaning) {
          if (collected) {
            store.saveVocabularySentences(randomUUID(), entries.map(({ term, ...entry }) => ({
              ...entry, term: { ...term, meaning: entries.length === 1 ? resolvedMeaning : '' },
            })))
          } else {
            store.deleteVocabularyTerms(randomUUID(), savedSelection(store.listVocabularySentences()))
          }
          setVocabulary(store.listVocabularySentences())
        },
      })
      router.push('/word-lookup')
    } catch {
      setNotice(t('查询失败，请重试', 'Couldn’t look up this selection. Try again.'))
    }
  }

  function switchArticle(nextId: number) {
    flush()
    router.replace({ pathname: '/post/[id]', params: {
      id: String(nextId), recommId, feed: reading.data?.feed ?? feed, articleFade: '1',
    } })
  }

  const postActions: MenuAction[] = available ? [
    ...(article ? [{ id: 'reader-appearance', label: t('阅读外观', 'Reading Appearance'), symbol: 'textformat.size', run: openReadingAppearance }] : []),
    ...(reading.failed ? [{ label: t('重试读取本地阅读进度', 'Retry reading history'), symbol: 'arrow.clockwise', run: reading.reload }] : []),
    ...(!localOnly ? [{ label: t('复制链接', 'Copy link'), symbol: 'link',
      icon: require('../../../assets/reed/icons/detail-menu-share.png'), run: () => void copyLink() }] : []),
    ...(sourceUrl ? [{
      label: t('引用', 'Quote'), symbol: 'quote.bubble', icon: require('../../../assets/reed/icons/detail-menu-discover-link.png'),
      run: () => { if (requireUser()) router.push({ pathname: '/record', params: { quoteUrl: sourceUrl } }) },
    }] : []),
    ...(article && (!localOnly || summaryText || (englishUI && englishArticle && hasSourceBody))
      ? [{ label: showingSummary ? t('隐藏总结', 'Hide Summary') : t('总结', 'Show Summary'), symbol: 'text.alignleft',
      icon: require('../../../assets/reed/icons/detail-menu-summary.png'), run: toggleSummary }] : []),
    ...(canTranslate && (!localOnly || hasCompleteTranslation) && (hasSourceTitle || hasSourceBody) ? [{
      label: displayingTranslation ? t('显示原文', 'Show Original') : translationMode === 'requested'
        ? t('正在翻译…', 'Translating…') : t('翻译', 'Translate to Simplified Chinese'),
      disabled: translationMode === 'requested',
      symbol: 'globe', icon: require('../../../assets/reed/icons/detail-menu-translate.png'), iconSize: 18,
      run: toggleTranslation,
    }] : []),
    ...(canTranslateExternalToEnglish && sourceUrl ? [{
      label: t('将网页翻译为英语', 'Translate webpage to English'), symbol: 'globe',
      run: () => openInArticleBrowser(sourceUrl, ++browserTranslationSequence.current),
    }] : []),
    ...(!localOnly && resolved && (ownPost || user?.isAdmin) ? [{ label: t('编辑', 'Edit'), symbol: 'pencil', run: () => {
      if (!requireUser()) return
      verifyEdit.current = true
      router.push({ pathname: '/record', params: { editId: String(available.articleId) } })
    } }] : []),
    ...(!localOnly && resolved && ownPost ? [{ label: t('删除', 'Delete'), symbol: 'trash', destructive: true, run: deleteArticle }] : []),
    ...(!localOnly && !ownPost ? [{ label: t('举报', 'Report'), symbol: 'flag', icon: require('../../../assets/reed/icons/detail-report.png'),
      run: () => { if (requireUser()) router.push({ pathname: '/report', params: { articleId: id } }) } }] : []),
    ...(rejected && resolved && (ownPost || user?.isAdmin) ? [{ label: t('申诉', 'Appeal'), symbol: 'exclamationmark.bubble',
      run: () => void mutate('/report/appeal/article', { articleId: available.articleId, reason: '申诉' }) }] : []),
  ] : []
  const menuIcon = <MenuGlyph />
  const immersiveAuthorControl = <Pressable accessibilityRole="button" disabled={!authorId}
    testID="article-browser-immersive-author"
    accessibilityActions={[{ name: 'expand', label: t('恢复网页工具栏', 'Show webpage toolbar') }]}
    onAccessibilityAction={({ nativeEvent }) => { if (nativeEvent.actionName === 'expand') browserSheet.open() }}
    onPress={openAuthor} style={({ pressed }) => [styles.immersiveAuthor, pressed && styles.fadePressed]}>
    {authorDisplayName ? <>
      <Avatar uri={authorAvatar} name={authorDisplayName} size={32} testID="article-browser-immersive-avatar" />
      <Text numberOfLines={1} style={[styles.authorName, { color: titleColor }]}>{authorDisplayName}</Text>
    </> : pending && <View style={[styles.pendingAuthor, { backgroundColor: p.border }]} />}
  </Pressable>
  const fadesOnZoomReturn = !!zoomTarget && articleFade !== '1' && !reducedMotion
  const followControl = showFollow && <Pressable accessibilityRole="button" testID="article-follow"
    disabled={busy} accessibilityState={{ disabled: busy, busy }}
    onPress={() => void mutate('/follow', { followUserId: author.userId, recommId })}
    hitSlop={{ top: 11, bottom: 11, left: 4, right: 4 }}
    style={({ pressed }) => pressed && styles.fadePressed}>
    <ArticleZoomFade enabled={fadesOnZoomReturn} style={[styles.follow, { backgroundColor: p.raised, borderColor: p.border }]}>
      <Text numberOfLines={1} maxFontSizeMultiplier={1.6} dynamicTypeRamp="caption1" style={[styles.followLabel, { color: p.secondary }]}>
        {siteAuthor ? t('订阅', 'Subscribe') : t('关注', 'Follow')}
      </Text>
    </ArticleZoomFade>
  </Pressable>
  const hasAuthorMetadata = !!publishDate || !!sourceUrl
  const authorBlock = (authorDisplayName || hasAuthorMetadata || pending) && <View
    style={[styles.authorRow, articleInsets]}
    onLayout={({ nativeEvent: { layout } }) => {
      authorBlockEnd.current = layout.y + layout.height
      setScrolledPastAuthor(scrollOffset.current >= authorBlockEnd.current)
    }}>
    {(authorDisplayName || pending) && <Pressable testID="article-author-avatar-target" accessibilityRole="button"
      accessibilityLabel={authorDisplayName} disabled={!authorId} onPress={openAuthor}
      style={({ pressed }) => [styles.authorAvatar, pressed && styles.fadePressed]}>
      {authorDisplayName ? <Avatar uri={authorAvatar} name={authorDisplayName} size={44} testID="article-author-avatar" />
        : <View style={[styles.pendingAvatar, { backgroundColor: p.raised }]} />}
    </Pressable>}
    <View style={styles.authorDetails}>
      {(authorDisplayName || pending) && <View style={styles.authorPrimaryLine}>
        {authorDisplayName ? <Pressable accessibilityRole="button" disabled={!authorId} testID="article-author"
          onPress={openAuthor} style={({ pressed }) => [styles.authorNameTarget, pressed && styles.fadePressed]}>
          <Text numberOfLines={1} style={[styles.authorName, { color: titleColor }]}>{authorDisplayName}</Text>
        </Pressable> : <View style={[styles.pendingAuthor, { backgroundColor: p.border }]} />}
        {followControl}
      </View>}
      {hasAuthorMetadata && <View testID="article-author-metadata" style={styles.authorMetadataLine}>
        {!!publishDate && <Text numberOfLines={1} testID="article-publish-date"
          style={[styles.date, { color: p.secondary }]}>{publishDate}</Text>}
        {!!sourceUrl && <Pressable testID="article-source" accessibilityRole="link" accessibilityHint={source}
          onPress={openOriginal} hitSlop={{ left: 4, right: 4, bottom: 8 }}
          style={({ pressed }) => [pressed && styles.fadePressed]}>
          <Text maxFontSizeMultiplier={1.6} numberOfLines={1} style={[styles.source, { color: p.link }]}>
            {t('阅读原文', 'Read original')}
          </Text>
        </Pressable>}
      </View>}
    </View>
  </View>
  const menuControl = postActions.length > 0 && <NativeMenuButton label={t('更多', 'More')}
    testID="native-article-menu" actions={postActions} style={styles.moreButton} hitSlop={6}
    fallback={<Pressable ref={postMenuButton} accessibilityRole="button"
      testID="native-article-menu" accessibilityLabel={t('更多', 'More')} hitSlop={6}
      style={({ pressed }) => [styles.moreButton, pressed && styles.fadePressed]}
      onPress={() => postMenuButton.current?.measureInWindow((x, y, w, h) => setPostMenu({ right: width - x - w, top: y + h }))}>
      {menuIcon}
    </Pressable>}>
    {menuIcon}
  </NativeMenuButton>
  const renderTitle = (visible: boolean) => title ? <View collapsable={false} testID={visible ? 'article-zoom-detail-title' : undefined}>
    <Text accessibilityRole="header" dynamicTypeRamp="headline" lineBreakStrategyIOS="standard" selectable={!!article && !resumeHeld}
      style={[styles.title, titleTypeface, { color: titleColor, fontSize: titleSize, lineHeight: titleSize * 1.4 }]}>{title}</Text>
  </View> : undefined
  const titleContent = renderTitle(!resumeHeld)
  const openingExcerpt = preview?.excerpt ? <Text testID="article-opening-excerpt" dynamicTypeRamp="body" numberOfLines={4}
    lineBreakStrategyIOS="standard" style={[fallbackTypeface, { color: p.secondary, fontSize: size, lineHeight }]}>
    {preview.excerpt}
  </Text> : undefined
  const actionSurface = (pressed: boolean, round = false) => glass
    ? <GlassControlSurface radius={actionRadius} style={[styles.footerSurface, round && styles.roundFooterSurface]} pressed={pressed} />
    : <View pointerEvents="none" style={[styles.footerSurface, round && styles.roundFooterSurface, {
      backgroundColor: p.raised, borderColor: p.border, borderWidth: StyleSheet.hairlineWidth,
    }]} />
  const readingActions = reading.data?.feed ? [
    { item: reading.data.previous, direction: 'previous', icon: 'back', label: t('上一篇', 'Previous article') },
    { item: reading.data.next, direction: 'next', icon: 'forward', label: t('下一篇', 'Next article') },
  ] as const : []
  const likeCount = article?.likeCnt ? formatLikeCount(article.likeCnt, locale) : undefined
  const likeCountWidth = Math.ceil(28 * Math.max(1, Math.min(readerScale, 1.3)))
  const likeColor = article?.liked ? articleLikeRed : p.foreground
  const activeDraft = editorViewer.current === viewerId ? draft : ''
  const sendDisabled = !activeDraft.trim() || discussion.posting
  const replyCaption = reply ? t('回复 ', 'Reply to ') + reply.comment.username : undefined
  const editingTint = Platform.OS === 'android' ? { cursorColor: p.green, selectionHandleColor: p.green } : { selectionColor: p.green }
  // Keep the native glass at full opacity and let the editor emerge together with the keyboard.
  const editorReveal = useMemo(() => {
    const offset = keyboard.visibility.interpolate({
      inputRange: [0, 1], outputRange: [composerHeight + composerBottom + composerGap, 0],
    })
    return NativeCommentKeyboardDock ? offset : Animated.add(offset, keyboard.translateY)
  }, [composerBottom, composerHeight, keyboard.translateY, keyboard.visibility])
  const editorPanel = composer && article ? <Animated.View pointerEvents="box-none"
    style={[styles.composerDock, {
      bottom: NativeCommentKeyboardDock ? composerGap : composerBottom + composerGap,
      paddingLeft: 12 + left, paddingRight: 12 + right,
      transform: [{ translateY: editorReveal }],
    }]}>
    <View testID="article-comment-composer"
      onLayout={({ nativeEvent }) => {
        setComposerHeight(nativeEvent.layout.height)
        keyboard.onEditorLayout()
      }}
      style={[styles.composer, !glass && { backgroundColor: p.background, borderColor: p.border,
        borderWidth: StyleSheet.hairlineWidth }]}>
      {glass && <GlassControlSurface radius={composerRadius} interactive={false} />}
      {replyCaption && <Text numberOfLines={1} style={[styles.replyCaption, { color: p.secondary }]}>{replyCaption}</Text>}
      <View style={styles.composerRow}>
        <TextInput ref={commentInput} testID="article-comment-editor" {...editingTint} value={activeDraft} onChangeText={(value) => {
          if (editorViewer.current !== viewerId) return
          drafts[reply?.comment.commentId ?? 0] = value
          setDraft(value)
        }} multiline scrollEnabled allowFontScaling={allowFontScaling}
          onFocus={keyboard.onEditorFocus} onBlur={keyboard.onEditorBlur}
          submitBehavior="newline" accessibilityLabel={t('评论内容', 'Comment text')} accessibilityHint={replyCaption}
          placeholder={reply ? t('写回复', 'Write a reply') : t('写评论', 'Write a comment')} placeholderTextColor={p.tertiary}
          style={[styles.input, { color: p.foreground }]} />
        <Pressable testID="article-comment-send" accessibilityRole="button" accessibilityLabel={t('发送', 'Send')}
          accessibilityState={{ disabled: sendDisabled, busy: discussion.posting }} disabled={sendDisabled} onPress={submitComment}
          style={({ pressed }) => [styles.send, pressed && styles.pushPressed]}>
          <View pointerEvents="none" style={[styles.sendSurface, { backgroundColor: sendDisabled ? p.raised : p.green }]}>
            <Text maxFontSizeMultiplier={1.6} style={[styles.sendLabel, { color: sendDisabled ? placeholderInk : p.background }]}>
              {t('发送', 'Send')}
            </Text>
          </View>
        </Pressable>
      </View>
    </View>
  </Animated.View> : null

  const ArticleEdge = glass ? SystemHomeScrollEdge : null
  const canChooseBookmarkFolder = typeof notice !== 'string' && notice.bookmarkViewerId === viewerId && !!article?.bookmarked
    && !hasPendingBookmark(article.articleId, actionState)
  const noticeText = typeof notice === 'string' ? notice : canChooseBookmarkFolder ? notice.text : ''
  const headerStyle = [styles.top, { paddingTop: top }]
  const header = <View pointerEvents="box-none" style={[styles.headerRow, { paddingLeft: backButtonInset + left, paddingRight: headerRightInset + right }]}>
    <BackButton onPress={browserVisible ? closeBrowser : composer ? closeCommentEditor : back} />
    {hasPinnedAuthor && <Animated.View pointerEvents={showPinnedAuthor ? 'box-none' : 'none'}
      accessibilityElementsHidden={!showPinnedAuthor}
      importantForAccessibility={showPinnedAuthor ? 'auto' : 'no-hide-descendants'}
      style={[styles.pinnedAuthorSlot, { left: pinnedAuthorInset, right: pinnedAuthorInset + (showReadingProgress ? backButtonSize + headerActionGap : 0), opacity: pinnedAuthorOpacity }]}>
      <Pressable testID="article-pinned-author" accessibilityRole={authorId ? 'button' : undefined}
        accessibilityLabel={authorDisplayName} disabled={!authorId} onPress={openAuthor}
        style={({ pressed }) => [styles.pinnedAuthor, pressed && styles.fadePressed]}>
        <Avatar uri={authorAvatar} name={authorDisplayName} size={24} testID="article-pinned-author-avatar" />
        <Text numberOfLines={1} style={[styles.pinnedAuthorName, { color: titleColor }]}>{authorDisplayName}</Text>
      </Pressable>
    </Animated.View>}
    <View pointerEvents="box-none" style={styles.headerActions}>
      {showReadingProgress && <ArticleReadingProgress daily={checkpoint.daily} articlePercent={checkpoint.percent}
        durationMs={checkpoint.durationMs} style={styles.headerProgressButton}
        surface={(pressed) => glass
          ? <GlassControlSurface radius={headerControlSize / 2} style={styles.headerProgressSurface} pressed={pressed} />
          : <View pointerEvents="none" style={[styles.headerProgressSurface, {
            backgroundColor: p.background, borderColor: p.border, borderWidth: StyleSheet.hairlineWidth,
          }]} />} />}
      {menuControl}
    </View>
  </View>

  return <Page>
    {articleFade !== '1' && <Link.AppleZoomTarget>
      {/* Keep a visible alignment area when restoring a reading position below the title. */}
      <View collapsable={false} pointerEvents="none" style={[styles.zoomTarget, {
        top: headerInset, height: Math.max(1, Math.min(zoomTargetHeight, height - headerInset - bottom)),
      }]} />
    </Link.AppleZoomTarget>}
    {mountedBrowserUrl && <OriginalArticleBrowser key={`${id}:${mountedBrowserUrl}`} url={mountedBrowserUrl}
      onViewPortion={viewPortion?.external}
      sheetTop={browserSheet.y} sheetTranslation={browserSheet.position} collapsedTop={browserSheet.collapsedTop}
      minimizedTop={browserSheet.minimizedTop} visible={!!browserUrl && browserVisible}
      interactive={focused && browserSheet.interactive} pageDragging={focused && browserSheet.pageDragging}
      focusAllowed={focused && !!browserUrl && browserSheet.stop !== 'full'}
      minimized={browserSheet.stop === 'minimized'}
      obscuredHeight={Math.max(0, browserSheet.obscuredHeight)} onMenuChange={setBrowserMenu}
      translateToEnglish={browserUrl ? browserTarget?.translate : undefined}
      onClose={closeBrowser} onPageDrag={browserSheet.pageDrag} />}
    <Animated.View pointerEvents={browserSheet.animating ? 'none' : 'auto'}
      style={[styles.sheet, { backgroundColor: surface, transform: [{ translateY: browserSheet.position }] },
        browserVisible && { overflow: 'hidden', borderTopLeftRadius: browserSheet.cornerRadius, borderTopRightRadius: browserSheet.cornerRadius }]}>
    <View {...browserSheet.pan.panHandlers} style={styles.sheet}>
    <Animated.View pointerEvents={immersive ? 'none' : 'auto'} accessibilityElementsHidden={immersive}
      importantForAccessibility={immersive ? 'no-hide-descendants' : 'auto'}
      style={[styles.sheetContent, { opacity: browserSheet.detailOpacity, transform: [{ translateY: browserSheet.headerTranslation }] }]}>
    {ArticleEdge
      ? <ArticleEdge pointerEvents="box-none" style={headerStyle}
        {...(hasSoftScrollEdgeStyle ? { softStyle: true } : {})}
        scrollHostTag={article && !browserVisible ? scrollHostTag : null} fallbackColor={surface}>{header}</ArticleEdge>
      : <View pointerEvents="box-none" style={[headerStyle, { backgroundColor: surface }]}>{header}</View>}
    <ScrollView ref={bindScroll} testID="article-reading-scroll" contentInsetAdjustmentBehavior="never" showsVerticalScrollIndicator={false}
      pointerEvents={browserSheet.full && !resumeHeld ? 'auto' : 'none'} accessibilityElementsHidden={!browserSheet.full || resumeHeld}
      importantForAccessibility={browserSheet.full && !resumeHeld ? 'auto' : 'no-hide-descendants'}
      onLayout={({ nativeEvent }) => setScrollHeight(nativeEvent.layout.height)}
      contentContainerStyle={{ paddingTop: headerInset, paddingBottom: footerInset ? footerInset + actionClearance + replyPadding : 0 }}
      keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" style={{ backgroundColor: surface }}
      onScrollBeginDrag={() => {
        readingPosition.current = undefined
        readerDragged.current = true
        expectedOffset.current = undefined
      }}
      scrollEnabled={browserSheet.full} scrollEventThrottle={32}
      onScroll={observeReadingScroll} onScrollEndDrag={observeReadingScroll} onMomentumScrollEnd={observeReadingScroll}
      onContentSizeChange={(_, layoutHeight) => {
        contentHeight.current = layoutHeight
        setReadingContentHeight(layoutHeight)
        jump()
        positionReply()
      }}>
      <View ref={scrollContent} collapsable={false} style={styles.scrollContent}>
      <Animated.View style={{ opacity: contentReveal }}>
      {(article || pending) && authorBlock}
      {!article ? (pending ? <View style={[styles.article, articleInsets]}>
        {openingExcerpt ? <>{titleContent}{openingExcerpt}</> : <ArticleDetailSkeleton title={titleContent} />}
      </View>
        : <ArticleDetailError label={rejected ? t('当前内容未通过安全审核，\n暂时无法查看', 'This article was hidden for violating the rules')
          : status === 401 ? t('请登录后查看此内容', 'Sign in to view this article')
          : inaccessible ? t('当前内容暂时无法查看', 'This article is unavailable')
            : missing || !detail.error ? t('内容已删除或不存在', 'This article was deleted or does not exist')
              : t('文章加载失败，请稍后重试', 'Could not load the article. Try again later.')}
          action={status === 401 ? { label: t('去登录', 'Sign in'), onPress: () => router.push('/login') }
            : !rejected && !missing && !inaccessible && detail.error ? { label: t('重新加载', 'Try again'), onPress: detail.reload } : undefined} />)
        : <>
          <View style={[styles.article, articleInsets]} onLayout={({ nativeEvent: { layout: { y, height } } }) => {
            readingSection.current = { y, height }
            setSectionFrame((current) => current?.y === y && current.height === height ? current : { y, height })
            const position = readingPosition.current
            if (!position) return
            if (position.edition !== readingEdition) {
              readingPosition.current = undefined
              return
            }
            if (!position.reflowed && position.typography === readingTypography) return
            position.reflowed = true
            const offset = y + height * position.progress + position.belowBody
            if (Math.abs(offset - scrollOffset.current) >= 1) scroll.current?.scrollTo({ y: offset, animated: false })
          }}>
          {article.mod === 'pending' && <Text style={[styles.pending, { color: p.dark ? '#e2c782' : '#765817' }]}>
            {t('审核中，仅自己可见', 'Under review. Only you can see this.')}
          </Text>}
          {titleContent}
          {(awaitingEdition || awaitingBodyMedia) && <ArticleBodySkeleton />}
          {summarizing && <Text style={{ fontSize: 14, lineHeight: 20, color: p.secondary, marginBottom: 8 }}>{t('正在生成摘要…', 'Generating summary…')}</Text>}
          {!awaitingEdition && showGallery && !useGrid && <ArticlePhotoStrip images={images} firstImage={article.firstContentImage} width={contentWidth}
            onOpen={(index, sourceFrame) => setGallery({ images, index, sourceFrame })} />}
          {hasBody && (() => {
            const fallback = isPlainText ? null : <View style={{ marginBottom: /<\/p>\s*$/i.test(bodyHtml) ? -paragraphSpacing : 0 }}>
            <RenderHTML source={{ html: bodyHtml, baseUrl: sourceUrl || origin }} contentWidth={contentWidth}
            baseStyle={{ ...fallbackTypeface, fontSize: size, lineHeight, color: titleColor }}
            systemFonts={fallbackTypeface.fontFamily ? [...defaultSystemFonts, fallbackTypeface.fontFamily] : defaultSystemFonts}
            tagsStyles={{
              a: { color: titleColor, textDecorationLine: 'underline' },
              p: { marginTop: 0, marginBottom: paragraphSpacing },
              strong: { fontWeight: '600' },
              b: { fontWeight: '600' },
              h2: { marginTop: 28, marginBottom: 12, fontSize: size + 3, lineHeight: (size + 3) * 1.4, fontWeight: '600' },
              h3: { marginTop: 22, marginBottom: 10, fontSize: size + 1, lineHeight: (size + 1) * 1.45, fontWeight: '500' },
              blockquote: { borderLeftWidth: 2, borderColor: p.border, paddingLeft: 12, color: p.secondary },
              figcaption: { marginTop: 6, fontSize: 13, lineHeight: 19.5, color: p.secondary, textAlign: 'center' },
            }}
            defaultTextProps={{ allowFontScaling, dynamicTypeRamp: 'body', lineBreakStrategyIOS: 'standard', selectable: true }}
            renderersProps={{ a: { onPress: (_, href) => openInArticleBrowser(href) } }} />
            </View>
            return usesReaderView ? <View key={bodyKey || id} testID="article-body-content" onLayout={({ nativeEvent: { layout: { y, height } } }) => {
              setBodyFrame((current) => current?.key === bodyKey && current.y === y && current.height === height
                ? current : { key: bodyKey, y, height })
            }}>
              <ArticleReaderBody text={isPlainText ? content : undefined}
              richHtml={isPlainText ? undefined : bodyHtml} fallback={fallback}
              language={readerLanguage} containsHan={containsHan} serifFonts={serifFonts}
              color={titleColor} background={surface} pageColor={p.background} elevatedColor={p.raised}
              borderColor={p.border} secondaryColor={p.secondary} contentWidth={contentWidth}
              maxImageHeight={height * 0.8} readerFontStyle={readerFontStyle}
              size={size * readerScale} lineHeight={lineHeight * readerScale} paragraphSpacing={paragraphSpacing * readerScale}
              onHeight={() => {
                if (measuredBody.current !== bodyKey) setLaidOutBody(bodyKey)
                measuredBody.current = bodyKey
                requestAnimationFrame(jump)
              }}
              onVocabularyAction={isOfflineReadingSupported && !showingSummary ? lookUpVocabulary : undefined}
              onWebSelectionChange={setWebSelection}
              savedWords={showingSummary ? undefined : savedWords}
              wordAnchor={wordRoute?.anchor}
              onWordAnchorOffset={wordRoute ? setSourceY : undefined}
              onLink={openInArticleBrowser} onDoubleTap={() => reactLike(true)} onImage={(url, sourceFrame) => {
                const index = body.images.indexOf(url)
                if (index >= 0) setGallery({ images: body.images, index, sourceFrame })
              }} /></View> : fallback ?? content?.replace(/\r\n?/g, '\n').split(/\n{2,}/).map((paragraph, index) =>
              <Text key={index} selectable style={{ ...fallbackTypeface, color: titleColor, fontSize: size, lineHeight, marginTop: index ? paragraphSpacing : 0 }}>
                {paragraph}
              </Text>)
          })()}
          {!awaitingEdition && showGallery && useGrid && <View style={styles.imageGrid}>
            <ArticleImageGrid images={images} firstImage={article.firstContentImage}
              onImagePress={(_, index, sourceFrame) => setGallery({ images, index, sourceFrame })} />
          </View>}
          {!awaitingEdition && !!article.labels?.length && <View style={styles.labels}>
            {article.labels.map((label) => <Pressable key={label} accessibilityRole="button"
              onPress={() => router.push({ pathname: '/label', params: { name: label } })}
              style={[styles.label, { backgroundColor: p.green + '1a' }]}>
              <Text style={{ color: p.green, lineHeight: 18, fontSize: 12, fontWeight: p.dark ? '500' : '400' }}>{label}</Text>
            </Pressable>)}
          </View>}
          {(showingSummary || showingTranslation || showTranslatedTitle) &&
            <View style={styles.attribution}>
              {!extractiveSummary && <Image style={styles.attributionIcon} source={showingSummary
                ? require('../../../assets/reed/icons/deepseek.png')
                : require('../../../assets/reed/icons/qwen.png')} />}
              <Text style={{ color: p.secondary, fontSize: 12, lineHeight: 18 }}>
                {showingSummary
                  ? extractiveSummary ? t('从原文摘录', 'Excerpted from the original')
                    : englishUI && chineseSummary ? 'Chinese summary generated by DeepSeek Flash'
                      : t('由 DeepSeek Flash 生成总结', 'Summary generated by DeepSeek Flash')
                  : t('翻译由千问 MT Plus 提供', 'Translation by Qwen MT Plus')}
              </Text>
            </View>}
          </View>
          {!localOnly && !awaitingFirstBodyLayout && <ArticleDiscussion comments={comments} user={user} articleAuthorId={article.userId ?? authorId}
            activeCommentId={hasPostedComment ? postedComment : activeCommentId} anchor={commentAnchor}
            onAnchorLayout={hasPostedComment ? positionPostedComment : jump}
            localKeys={discussion.keys}
            hasLabels={!!article.labels?.length} onReply={openComposer}
            onLike={(comment) => {
              if (requireUser()) void discussion.toggleLike(comment).then((result) => { if (result) setNotice(message(result.error, locale)) })
            }}
            onMenu={(comment, anchor) => setCommentMenu({ comment, ...anchor })} menuActions={commentActions}
            onLayout={(event) => {
              commentY.current = event.nativeEvent.layout.y
              discussionLaidOut.current = true
              jump()
            }} />}
        </>}
      </Animated.View>
      </View>
    </ScrollView>
    {(resumeHeld || placeholderMounted) && <View pointerEvents="none" testID="article-resume-placeholder"
      style={[styles.resumePlaceholder, articleInsets, { top: headerInset + 20, width: readerWidth }]}>
      {renderTitle(true)}
      <ArticleBodySkeleton />
    </View>}
    {!!article && !localOnly && useEdgeBlur && <GlassEdgeBlur edge="bottom" featherHeight={footerHeight + actionFeather}
      style={[styles.footerBlur, { height: footerHeight + actionFeather }]} />}
    {!!article && !localOnly && <View pointerEvents={composer || !browserSheet.full ? 'none' : 'box-none'}
      accessibilityElementsHidden={composer || !browserSheet.full} importantForAccessibility={composer || !browserSheet.full ? 'no-hide-descendants' : 'auto'}
      style={[styles.bottom, { bottom: footerBottom, marginLeft: left, marginRight: right }]}>
      <View pointerEvents="box-none" style={styles.footerRow}>
        <View testID="article-reaction-actions" style={styles.footerActions}>
          {actionSurface(false)}
          <Pressable testID="article-like" accessibilityRole="button" accessibilityLabel={article.liked ? t('取消赞', 'Unlike') : t('赞', 'Like')}
            accessibilityState={{ selected: !!article.liked }} accessibilityValue={likeCount ? { text: likeCount } : undefined}
            onPress={() => { reactLike(!article.liked) }} style={styles.footerLikeButton}>
            {({ pressed }) => <View pointerEvents="none" style={[styles.footerLike, pressed && styles.pushPressed]}>
              <ReedGlyph name={article.liked ? 'heart-active' : 'heart'} size={24} color={likeColor} />
              <View style={{ width: likeCountWidth }}>
                {!!likeCount && <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={1.3}
                  style={[styles.likeCount, { color: likeColor }]}>{likeCount}</Text>}
              </View>
            </View>}
          </Pressable>
          <Pressable testID="article-bookmark" accessibilityRole="button"
            accessibilityLabel={article.bookmarked ? t('取消收藏', 'Remove bookmark') : t('收藏', 'Bookmark')}
            accessibilityState={{ selected: !!article.bookmarked, disabled: busy }} disabled={busy}
            onPress={() => void bookmark()} style={[styles.footerIconButton, styles.footerBookmarkButton]}>
            {({ pressed }) => <View pointerEvents="none" style={pressed && styles.pushPressed}>
              <ReedGlyph name={article.bookmarked ? 'bookmark-active' : 'bookmark'} size={22} color={p.foreground} />
            </View>}
          </Pressable>
        </View>
        {readingActions.map(({ item, direction, icon, label }) => <Pressable key={direction}
          testID={`article-reading-${direction}`} accessibilityRole="button"
          accessibilityLabel={item?.title ? `${label} · ${item.title}` : label}
          accessibilityState={{ disabled: !item }} disabled={!item}
          onPress={item ? () => switchArticle(item.articleId) : undefined} style={styles.footerIconButton}>
          {({ pressed }) => <>
            {actionSurface(pressed, true)}
            <View pointerEvents="none" style={pressed && styles.pushPressed}>
              <ReedGlyph name={icon} size={20} color={item ? p.foreground : p.tertiary} />
            </View>
          </>}
        </Pressable>)}
      </View>
    </View>}
    {article && webSelection && focused && !browserVisible && !composer && !gallery && !showingSummary &&
      <View pointerEvents="box-none" style={[styles.vocabularySelection, { bottom: footerHeight + 12 }]}>
        <Pressable testID="article-vocabulary-selection" accessibilityRole="button"
          onPress={() => {
            const { hit, clear } = webSelection
            clear()
            setWebSelection(undefined)
            lookUpVocabulary(hit)
          }} style={({ pressed }) => [styles.vocabularyAction, { backgroundColor: p.raised, borderColor: p.border }, pressed && styles.fadePressed]}>
          <ReedGlyph name="search" size={17} color={p.foreground} />
          <Text style={{ color: p.foreground, fontWeight: '600' }}>{t('查询', 'Look Up')}</Text>
        </Pressable>
      </View>}
    {!!noticeText && <View pointerEvents={canChooseBookmarkFolder ? 'box-none' : 'none'}
      style={canChooseBookmarkFolder ? [styles.bottomNoticeContainer, { bottom: footerHeight + 12 }] : styles.noticeContainer}>
      <View style={[styles.notice, canChooseBookmarkFolder && styles.bookmarkNotice]}>
        <Text accessibilityRole="alert" style={styles.noticeText}>{noticeText}</Text>
        {canChooseBookmarkFolder && <Pressable accessibilityRole="button" onPress={chooseBookmarkFolder} hitSlop={8}>
          <Text style={[styles.noticeText, styles.noticeAction]}>{t('添加到收藏夹', 'Add to folder')}</Text>
        </Pressable>}
      </View>
    </View>}
    {article && gallery && <ArticlePhotoViewer selection={gallery} onClose={() => setGallery(undefined)} />}
    </Animated.View>
    {browserVisible && <Animated.View pointerEvents={immersive ? 'auto' : 'none'} accessibilityElementsHidden={!immersive}
      importantForAccessibility={immersive ? 'auto' : 'no-hide-descendants'}
      style={[styles.immersiveStrip, { backgroundColor: surface, paddingBottom: bottom, opacity: browserSheet.authorStripOpacity }]}>
      <View testID="article-browser-author-strip" style={[styles.immersiveRow, {
        paddingLeft: Math.max(14, left + 8), paddingRight: Math.max(14, right + 8),
      }]}>
        {immersiveAuthorControl}
        {followControl}
        {browserMenu?.url === mountedBrowserUrl && browserMenu && <ImmersiveBrowserMenu controls={browserMenu} />}
      </View>
      <View pointerEvents="none" style={[styles.immersiveDivider, { backgroundColor: p.border }]} />
      {immersive && <Pressable testID="article-browser-restore-handle" accessibilityRole="button" accessibilityLabel={t('恢复网页工具栏', 'Show webpage toolbar')}
        onPress={browserSheet.open} style={styles.immersiveRestoreTarget} />}
    </Animated.View>}
    {browserVisible && (!immersive || browserSheet.animating || browserSheet.dragging) &&
      <Animated.View pointerEvents={immersive ? 'none' : 'auto'} accessibilityElementsHidden={immersive}
        importantForAccessibility={immersive ? 'no-hide-descendants' : 'auto'} style={[styles.grabberPosition, { opacity: browserSheet.detailOpacity }]}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('展开文章详情', 'Expand article details')}
          onPress={closeBrowser} style={styles.grabberTarget}><View style={[styles.grabber, { backgroundColor: p.dark ? '#555555' : '#d9d9d9' }]} /></Pressable>
      </Animated.View>}
    </View>
    </Animated.View>
    {editorPanel && <View pointerEvents="box-none" accessibilityViewIsModal style={styles.sheet}>
      <Animated.View style={[styles.composerBackdrop, { opacity: keyboard.visibility }]}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('关闭评论编辑', 'Close comment editor')} style={styles.sheet} onPress={keyboard.close} />
      </Animated.View>
      {NativeCommentKeyboardDock
        ? <NativeCommentKeyboardDock style={styles.sheet}>{editorPanel}</NativeCommentKeyboardDock>
        : editorPanel}
    </View>}
  {!hasNativeMenu && <>
    <AnchoredMenu anchor={postMenu} actions={postActions} onClose={() => setPostMenu(undefined)} />
    <AnchoredMenu anchor={commentMenu} actions={commentMenu ? commentActions(commentMenu.comment) : []}
      onClose={() => setCommentMenu(undefined)} variant="comment" />
  </>}
  {showReadingProgress && focused && checkpoint.celebration && <ArticleReadingCelebration celebration={checkpoint.celebration}
    onDone={dismissCompletion} />}
  </Page>
}

const styles = StyleSheet.create({
  sheet: { ...StyleSheet.absoluteFillObject },
  zoomTarget: { position: 'absolute', left: 0, right: 0 },
  sheetContent: { flex: 1 },
  grabberPosition: { position: 'absolute', top: 0, left: 0, right: 0 },
  grabberTarget: { height: 18, paddingTop: 10, alignItems: 'center' },
  grabber: { width: 44, height: 5, borderRadius: 2.5 },
  immersiveStrip: { position: 'absolute', top: 0, left: 0, right: 0 },
  immersiveRow: { height: immersiveAuthorHeight, flexDirection: 'row', alignItems: 'center', gap: 6 },
  immersiveDivider: { position: 'absolute', top: 0, left: 0, right: 0, height: StyleSheet.hairlineWidth },
  immersiveRestoreTarget: { position: 'absolute', top: 0, left: 48, right: 48, height: 10 },
  top: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 1 },
  headerRow: { height: headerRowHeight, paddingBottom: headerBottomSpacing, flexDirection: 'row',
    alignItems: 'center', justifyContent: 'space-between' },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: headerActionGap },
  pinnedAuthorSlot: { position: 'absolute', top: 0, height: backButtonSize, alignItems: 'center' },
  pinnedAuthor: { minWidth: backButtonSize, height: backButtonSize, maxWidth: '100%',
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  pinnedAuthorName: { flexShrink: 1, fontSize: 15, fontWeight: '600' },
  headerProgressButton: { width: backButtonSize, height: backButtonSize, alignItems: 'center', justifyContent: 'center' },
  headerProgressSurface: { position: 'absolute', top: headerControlInset, bottom: headerControlInset,
    left: headerControlInset, right: headerControlInset, borderRadius: headerControlSize / 2 },
  authorRow: { minHeight: 48, marginTop: 5, marginBottom: 5, flexDirection: 'row', alignItems: 'center', gap: 10 },
  authorAvatar: { width: 44, height: 44 },
  pendingAvatar: { width: 44, height: 44, borderRadius: 22 },
  authorDetails: { flex: 1, minWidth: 0, gap: 2 },
  authorPrimaryLine: { flexDirection: 'row', alignItems: 'center', minHeight: 26, gap: 8 },
  authorNameTarget: { flexShrink: 1, minWidth: 0 },
  authorMetadataLine: { flexDirection: 'row', alignItems: 'baseline', minHeight: 18, gap: 10 },
  immersiveAuthor: { flex: 1, minWidth: 0, minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 10 },
  authorName: { fontSize: 16, fontWeight: '500', flexShrink: 1 },
  pendingAuthor: { width: 90, height: 12, borderRadius: 4 },
  scrollContent: { alignSelf: 'center', width: '100%', maxWidth: 768 },
  resumePlaceholder: { position: 'absolute', alignSelf: 'center' },
  article: { paddingTop: 9, paddingBottom: 10 },
  pending: { paddingHorizontal: 12, paddingVertical: 9, marginBottom: 5, borderRadius: 8, overflow: 'hidden',
    backgroundColor: '#f5a62314', fontSize: 13, lineHeight: 18, textAlign: 'center' },
  title: { fontWeight: '600', marginBottom: 6 },
  source: { fontSize: 13, fontWeight: '500' },
  date: { flexShrink: 1, fontSize: 13 },
  footerBlur: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  bottom: { position: 'absolute', left: 0, right: 0, alignItems: 'center', paddingHorizontal: 16 },
  footerRow: { width: '100%', maxWidth: 520, flexDirection: 'row', alignItems: 'center', gap: 10 },
  footerSurface: { position: 'absolute', top: actionSurfaceInset, bottom: actionSurfaceInset, left: 0, right: 0, borderRadius: actionRadius },
  roundFooterSurface: { left: actionSurfaceInset, right: actionSurfaceInset },
  footerActions: { flexDirection: 'row', alignItems: 'center', marginRight: 'auto' },
  footerLikeButton: { height: actionHeight, paddingLeft: 12, justifyContent: 'center' },
  footerIconButton: { width: actionHeight, height: actionHeight, alignItems: 'center', justifyContent: 'center' },
  footerBookmarkButton: { width: backButtonSize },
  footerLike: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  likeCount: { fontSize: 14, fontWeight: '600', fontVariant: ['tabular-nums'], textAlign: 'center' },
  follow: { minHeight: 22, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  followLabel: { fontSize: 11, fontWeight: '600' },
  moreButton: { marginLeft: 2 },
  fadePressed: { opacity: 0.72 },
  pushPressed: { opacity: 0.9, transform: [{ scale: 0.96 }] },
  imageGrid: { marginTop: 12 },
  labels: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 10, marginTop: 10 },
  label: { paddingVertical: 3, paddingHorizontal: 8, minWidth: 35, alignItems: 'center', borderRadius: 32 },
  attribution: { marginTop: 10, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 5 },
  attributionIcon: { width: 16, height: 16 },
  composerBackdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: '#0002' },
  composerDock: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  composer: { width: '100%', maxWidth: 520, paddingHorizontal: 8, paddingVertical: composerVerticalInset,
    borderRadius: composerRadius, borderCurve: 'continuous' },
  composerRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 4 },
  replyCaption: { marginLeft: 12, marginTop: 3, fontSize: 13 },
  input: { flex: 1, minWidth: 0, minHeight: minimumEditorHeight, maxHeight: maximumEditorHeight,
    paddingHorizontal: 12, paddingVertical: 11, fontSize: 16, lineHeight: 22, textAlignVertical: 'top' },
  send: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  sendSurface: { minHeight: 34, minWidth: 54, paddingHorizontal: 12, paddingVertical: 5, borderRadius: 17,
    borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center' },
  sendLabel: { fontSize: 15, fontWeight: '600' },
  noticeContainer: { ...StyleSheet.absoluteFillObject, justifyContent: 'center', alignItems: 'center' },
  vocabularySelection: { position: 'absolute', left: 16, right: 16, alignItems: 'center' },
  vocabularyAction: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, justifyContent: 'center',
    borderRadius: 22, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 16, paddingVertical: 10 },
  bottomNoticeContainer: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  notice: { backgroundColor: '#000b', borderRadius: 8, overflow: 'hidden', paddingVertical: 8, paddingHorizontal: 12 },
  bookmarkNotice: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'center', maxWidth: '90%' },
  noticeText: { color: '#fff', fontSize: 14, lineHeight: 20 },
  noticeAction: { fontWeight: '600', textDecorationLine: 'underline' },
})
