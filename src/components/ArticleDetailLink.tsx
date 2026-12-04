import { requireNativeView } from 'expo'
import { Link, type LinkProps } from 'expo-router'
import { ZoomTransitionSourceContext } from 'expo-router/build/link/zoom/zoom-transition-context'
import { cloneElement, createContext, useContext, useEffect, useRef, type ComponentPropsWithRef, type PropsWithChildren, type ReactElement } from 'react'
import { Platform, type Pressable, type ViewProps } from 'react-native'
import type { PostFeed } from '../learning/post-reading'
import { useReduceMotion } from './AnchoredMenu'

const ArticleZoom = createContext(false)
const supportsZoom = Platform.OS === 'ios' && !Platform.isTV && Number.parseInt(String(Platform.Version), 10) >= 18
// SDK 55's AppleZoom wrapper has no layout box. A sized native source keeps the card's nested controls reachable.
const NativeCardSource = supportsZoom
  ? requireNativeView<ViewProps & { identifier: string; animateAspectRatioChange?: boolean }>(
    'ExpoRouterNativeLinkPreview', 'LinkZoomTransitionSource',
  ) : null
type ArticlePressable = ComponentPropsWithRef<typeof Pressable>
type ArticleCardLayout = (trigger: ReactElement<ArticlePressable>) => ReactElement<ViewProps>

export function ArticleZoomProvider({ children }: PropsWithChildren) {
  const reduceMotion = useReduceMotion()
  return <ArticleZoom.Provider value={supportsZoom && !reduceMotion}>{children}</ArticleZoom.Provider>
}

export function ArticleDetailLink({ articleId, feed, recommId, commentId, showComments, onOpen, renderCard, children }: {
  articleId: number
  feed?: PostFeed
  recommId?: string
  commentId?: number
  showComments?: boolean
  onOpen?: () => void
  renderCard?: ArticleCardLayout
  children: ReactElement<ArticlePressable>
}) {
  const zoom = useContext(ArticleZoom)
  const lastPress = useRef(0)

  const open: NonNullable<LinkProps['onPress']> = (event) => {
    const now = Date.now()
    if (now - lastPress.current < 300) {
      event.preventDefault()
      return
    }
    lastPress.current = now
    onOpen?.()
  }

  return <Link push asChild onPress={open} href={{ pathname: '/post/[id]', params: {
    id: String(articleId), feed, recommId, commentId: commentId ? String(commentId) : undefined, comments: showComments ? '1' : undefined,
  } }}>
    <ArticleLinkTrigger element={children} zoom={zoom} renderCard={renderCard} />
  </Link>
}

function ArticleLinkTrigger({ element, zoom, renderCard, ...linkProps }: ArticlePressable & {
  element: ReactElement<ArticlePressable>
  zoom: boolean
  renderCard?: ArticleCardLayout
}) {
  const contents = element.props.children
  const children = zoom && !renderCard && typeof contents !== 'function' ? <Link.AppleZoom>{contents}</Link.AppleZoom> : contents
  const trigger = cloneElement(element, { ...linkProps, style: element.props.style, children })
  if (!renderCard) return trigger
  const card = renderCard(trigger)
  return zoom ? <WholeCardZoomSource>{card}</WholeCardZoomSource> : card
}

function WholeCardZoomSource({ children }: { children: ReactElement<ViewProps> }) {
  const source = useContext(ZoomTransitionSourceContext)
  const addSource = source?.addSource
  const removeSource = source?.removeSource
  useEffect(() => {
    if (!NativeCardSource || !addSource || !removeSource) return
    addSource()
    return removeSource
  }, [addSource, removeSource])
  if (!NativeCardSource || !source) return children
  return <NativeCardSource identifier={source.identifier} animateAspectRatioChange collapsable={false}>
    {children}
  </NativeCardSource>
}
