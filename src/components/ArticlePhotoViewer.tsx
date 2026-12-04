import { useOfflineImage } from '../learning/offline-media'
import { Image } from 'expo-image'
import { StatusBar } from 'expo-status-bar'
import { useEffect, useRef, useState } from 'react'
import { FlatList, Modal, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useI18n } from '../lib/i18n'
import { Icon, Text, type IconName } from './ui'

export type ArticlePhotoSelection = { images: string[]; index: number }

export function ArticlePhotoViewer({ selection, onClose }: {
  selection: ArticlePhotoSelection
  onClose: () => void
}) {
  const { t } = useI18n()
  const { width } = useWindowDimensions()
  const { top, bottom } = useSafeAreaInsets()
  const pager = useRef<FlatList<string>>(null)
  const [index, setIndex] = useState(selection.index)
  const [zoomedPage, setZoomedPage] = useState<number>()
  const canPage = zoomedPage !== index
  const move = (next: number) => {
    pager.current?.scrollToIndex({ index: next, animated: true })
    setIndex(next)
    setZoomedPage(undefined)
  }

  return <Modal visible animationType="fade" presentationStyle="fullScreen" onRequestClose={onClose}>
    <View style={styles.surface} accessibilityViewIsModal>
      <StatusBar style="light" />
      <FlatList ref={pager} horizontal pagingEnabled scrollEnabled={canPage && selection.images.length > 1}
        data={selection.images} keyExtractor={(uri) => uri}
        getItemLayout={(_, page) => ({ index: page, length: width, offset: width * page })}
        initialScrollIndex={selection.index} initialNumToRender={1} windowSize={3}
        directionalLockEnabled showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={(event) => {
          const next = Math.round(event.nativeEvent.contentOffset.x / width)
          if (next >= 0 && next < selection.images.length) setIndex(next)
        }}
        renderItem={({ item, index: page }) => <PhotoPage uri={item} width={width} active={index === page}
          onZoom={(zoomed) => setZoomedPage((previous) => zoomed ? page : previous === page ? undefined : previous)} />}
      />
      <View style={[styles.close, { top: top + 10 }]}>
        <PhotoControl icon="close" label={t('关闭图片', 'Close photo')} onPress={onClose} />
      </View>
      {selection.images.length > 1 && <View pointerEvents="box-none" style={[styles.controls, { bottom: bottom + 16 }]}>
        <PhotoControl icon="chevron-back" label={t('上一张图片', 'Previous photo')} disabled={index === 0} onPress={() => move(index - 1)} />
        <PhotoControl icon="chevron-forward" label={t('下一张图片', 'Next photo')} disabled={index === selection.images.length - 1}
          onPress={() => move(index + 1)} />
      </View>}
    </View>
  </Modal>
}

function PhotoPage({ uri, width, active, onZoom }: {
  uri: string
  width: number
  active: boolean
  onZoom: (zoomed: boolean) => void
}) {
  const { t } = useI18n()
  const [height, setHeight] = useState(0)
  const [failed, setFailed] = useState(false)
  const zoomed = useRef(false)
  useEffect(() => { zoomed.current = false }, [active])
  const localImage = useOfflineImage(uri)
  const image = <Image source={localImage} accessible={active} accessibilityRole="image" accessibilityLabel={t('原尺寸图片', 'Full-size image')}
    contentFit="contain" allowDownscaling={!active} cachePolicy="disk" style={{ width, height }} onError={() => setFailed(true)} />

  return <View style={{ width }} accessibilityElementsHidden={!active}
    importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
    onLayout={(event) => setHeight(event.nativeEvent.layout.height)}>
    {failed ? <View style={styles.error}><Text style={styles.errorText}>{t('图片暂不可用', 'Image unavailable')}</Text></View>
      : Platform.OS === 'ios'
        ? <ScrollView key={active ? 'active' : 'adjacent'} minimumZoomScale={1} maximumZoomScale={12}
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
  close: { position: 'absolute', right: 12 },
  controls: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 24 },
  button: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(48,48,48,0.75)' },
  dimmed: { opacity: 0.44 },
  error: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  errorText: { color: '#bfbfbf', fontSize: 14 },
})
