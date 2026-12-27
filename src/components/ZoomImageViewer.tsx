import { useOfflineImage } from '../learning/offline-media'
import { Image } from 'expo-image'
import { StatusBar } from 'expo-status-bar'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Animated, Easing, FlatList, Modal, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View, type PressableProps } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useI18n } from '../lib/i18n'
import { Icon, Text, type IconName } from './ui'

export type ZoomImageFrame = { x: number; y: number; width: number; height: number }
export type ZoomImageSelection = { images: string[]; index: number; sourceFrame?: ZoomImageFrame }

/**
 * A press target that reports its window frame so a preview can expand from the
 * exact image position. It is intentionally generic so feed, detail and editor
 * galleries can share the same transition.
 */
export function ZoomImageTrigger({ onZoomPress, children, ...props }: Omit<PressableProps, 'onPress'> & {
  onZoomPress: (frame: ZoomImageFrame) => void
  children: ReactNode
}) {
  const target = useRef<View>(null)
  const handlePress = () => {
    target.current?.measureInWindow((x, y, width, height) => {
      onZoomPress({ x, y, width, height })
    })
  }
  return <Pressable ref={target} {...props} onPress={handlePress}>{children}</Pressable>
}

export function ZoomImageViewer({ selection, onClose }: {
  selection: ZoomImageSelection
  onClose: () => void
}) {
  const { t } = useI18n()
  const { width, height } = useWindowDimensions()
  const { top, bottom } = useSafeAreaInsets()
  const pager = useRef<FlatList<string>>(null)
  const progress = useRef(new Animated.Value(selection.sourceFrame ? 0 : 1)).current
  const closing = useRef(false)
  const [transitioning, setTransitioning] = useState(!!selection.sourceFrame)
  const [index, setIndex] = useState(selection.index)
  const [zoomedPage, setZoomedPage] = useState<number>()
  const canPage = zoomedPage !== index
  const source = selection.sourceFrame
  const sourceCenterX = source ? source.x + source.width / 2 : width / 2
  const sourceCenterY = source ? source.y + source.height / 2 : height / 2
  const sourceWidth = source?.width ?? width
  const sourceHeight = source?.height ?? height
  const move = (next: number) => {
    pager.current?.scrollToIndex({ index: next, animated: true })
    setIndex(next)
    setZoomedPage(undefined)
  }

  useEffect(() => {
    if (!source) return
    Animated.timing(progress, {
      toValue: 1,
      duration: 320,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start(() => setTransitioning(false))
  }, [progress, source])

  const close = () => {
    if (closing.current) return
    closing.current = true
    if (!source) {
      onClose()
      return
    }
    setTransitioning(true)
    Animated.timing(progress, {
      toValue: 0,
      duration: 240,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: false,
    }).start(({ finished }) => {
      if (finished) onClose()
    })
  }

  const expandedLeft = progress.interpolate({ inputRange: [0, 1], outputRange: [sourceCenterX - sourceWidth / 2, 0] })
  const expandedTop = progress.interpolate({ inputRange: [0, 1], outputRange: [sourceCenterY - sourceHeight / 2, 0] })
  const expandedWidth = progress.interpolate({ inputRange: [0, 1], outputRange: [sourceWidth, width] })
  const expandedHeight = progress.interpolate({ inputRange: [0, 1], outputRange: [sourceHeight, height] })
  const backdropOpacity = progress.interpolate({ inputRange: [0, 0.7, 1], outputRange: [0, 0.86, 1] })
  const chromeOpacity = progress.interpolate({ inputRange: [0.55, 1], outputRange: [0, 1] })

  return <Modal visible animationType="none" transparent={!!source} presentationStyle={source ? 'overFullScreen' : 'fullScreen'} onRequestClose={close}>
    <View style={[styles.surface, source && styles.transparentSurface]} accessibilityViewIsModal>
      <StatusBar style="light" />
      <Animated.View pointerEvents="none" style={[styles.backdrop, { opacity: backdropOpacity }]} />
      {source
        ? <Animated.View style={[styles.animatedPage, {
          left: expandedLeft, top: expandedTop, width: expandedWidth, height: expandedHeight,
        }]}>
          <PhotoPage uri={selection.images[index]} width={width} height={height} active onZoom={() => {}} transitionFrame={transitioning} />
        </Animated.View>
        : <FlatList ref={pager} style={styles.pager} horizontal pagingEnabled scrollEnabled={canPage && selection.images.length > 1}
          data={selection.images} keyExtractor={(uri) => uri}
          getItemLayout={(_, page) => ({ index: page, length: width, offset: width * page })}
          initialScrollIndex={selection.index} initialNumToRender={1} windowSize={3}
          directionalLockEnabled showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={(event) => {
            const next = Math.round(event.nativeEvent.contentOffset.x / width)
            if (next >= 0 && next < selection.images.length) setIndex(next)
          }}
          renderItem={({ item, index: page }) => <PhotoPage uri={item} width={width} height={height} active={index === page}
            onZoom={(zoomed) => setZoomedPage((previous) => zoomed ? page : previous === page ? undefined : previous)} />}
        />}
      {source && selection.images.length > 1 && <FlatList ref={pager} style={styles.pager} pointerEvents="box-none" horizontal pagingEnabled
        scrollEnabled={canPage} data={selection.images} keyExtractor={(uri) => 'page-' + uri}
        getItemLayout={(_, page) => ({ index: page, length: width, offset: width * page })}
        initialScrollIndex={selection.index} showsHorizontalScrollIndicator={false} onMomentumScrollEnd={(event) => {
          const next = Math.round(event.nativeEvent.contentOffset.x / width)
          if (next >= 0 && next < selection.images.length) setIndex(next)
        }} renderItem={({ item, index: page }) => page === selection.index ? <View style={{ width }} />
          : <PhotoPage uri={item} width={width} height={height} active={index === page}
            onZoom={(zoomed) => setZoomedPage((previous) => zoomed ? page : previous === page ? undefined : previous)} />} />}
      <Animated.View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { opacity: chromeOpacity }]}>
        <View style={[styles.close, { top: top + 10 }]}>
          <PhotoControl icon="close" label={t('关闭图片', 'Close photo')} onPress={close} />
        </View>
        {selection.images.length > 1 && <View pointerEvents="box-none" style={[styles.controls, { bottom: bottom + 16 }]}>
          <PhotoControl icon="chevron-back" label={t('上一张图片', 'Previous photo')} disabled={index === 0} onPress={() => move(index - 1)} />
          <PhotoControl icon="chevron-forward" label={t('下一张图片', 'Next photo')} disabled={index === selection.images.length - 1}
            onPress={() => move(index + 1)} />
        </View>}
      </Animated.View>
    </View>
  </Modal>
}

function PhotoPage({ uri, width, height, active, onZoom, transitionFrame = false }: {
  uri: string
  width: number
  height: number
  active: boolean
  onZoom: (zoomed: boolean) => void
  transitionFrame?: boolean
}) {
  const { t } = useI18n()
  const [failed, setFailed] = useState(false)
  const zoomed = useRef(false)
  useEffect(() => { zoomed.current = false }, [active])
  const localImage = useOfflineImage(uri)
  const image = <Image source={localImage} accessible={active} accessibilityRole="image" accessibilityLabel={t('原尺寸图片', 'Full-size image')}
    contentFit={transitionFrame ? 'cover' : 'contain'} allowDownscaling={!active} cachePolicy="disk" style={StyleSheet.absoluteFill} onError={() => setFailed(true)} />

  if (failed) return <View style={styles.error}><Text style={styles.errorText}>{t('图片暂不可用', 'Image unavailable')}</Text></View>
  if (transitionFrame) return <View style={styles.transitionImage}>{image}</View>
  return <View style={{ width, height }} accessibilityElementsHidden={!active}
    importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}>
    {Platform.OS === 'ios'
      ? <ScrollView minimumZoomScale={1} maximumZoomScale={12} contentContainerStyle={{ width, height }}
        pinchGestureEnabled centerContent contentInsetAdjustmentBehavior="never"
        showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} scrollEventThrottle={32}
        onScroll={({ nativeEvent }) => {
          if (!active) return
          const next = nativeEvent.zoomScale > 1.02
          if (next === zoomed.current) return
          zoomed.current = next
          onZoom(next)
        }}>
        {image}
      </ScrollView>
      : image}
  </View>
}

function PhotoControl({ icon, label, disabled, onPress }: {
  icon: IconName
  label: string
  disabled?: boolean
  onPress: () => void
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }}
    disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.button, (pressed || disabled) && styles.dimmed]}>
    <Icon name={icon} size={24} color="#fff" />
  </Pressable>
}

const styles = StyleSheet.create({
  surface: { flex: 1, backgroundColor: '#000' },
  transparentSurface: { backgroundColor: 'transparent' },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: '#000' },
  pager: { ...StyleSheet.absoluteFillObject },
  animatedPage: { position: 'absolute', overflow: 'hidden', backgroundColor: '#000' },
  transitionImage: { flex: 1 },
  close: { position: 'absolute', right: 12 },
  controls: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 24 },
  button: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(48,48,48,0.75)' },
  dimmed: { opacity: 0.44 },
  error: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  errorText: { color: '#bfbfbf', fontSize: 14 },
})
