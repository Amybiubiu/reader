import { offlineImageUri, useOfflineMediaRevision } from '../learning/offline-media'
import { Image } from 'expo-image'
import { useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { webUrl } from '../lib/api'
import { useI18n } from '../lib/i18n'
import { usePalette } from '../lib/state'
import { ZoomImageTrigger, type ZoomImageFrame } from './ZoomImageViewer'
import { Text } from './ui'

export function ArticlePhotoStrip({ images, firstImage, width, onOpen }: {
  images: string[]
  firstImage?: { url: string; aspectRatio?: number }
  width: number
  onOpen: (index: number, frame: ZoomImageFrame) => void
}) {
  useOfflineMediaRevision()
  const p = usePalette()
  const { t, formatNumber } = useI18n()
  const [ratios, setRatios] = useState<Record<string, number>>({})
  const [failed, setFailed] = useState<string[]>([])
  const items = images.map((uri, index) => ({ uri, index })).filter(({ uri }) => !failed.includes(uri))
  if (items.length === 0) return null
  const firstUrl = firstImage ? webUrl(firstImage.url) : undefined
  const firstKnownRatio = firstImage?.aspectRatio && Number.isFinite(firstImage.aspectRatio) && firstImage.aspectRatio > 0
    ? firstImage.aspectRatio : undefined
  const ratio = (uri: string) => (uri === firstUrl ? firstKnownRatio : undefined) ?? ratios[uri] ?? 1
  const firstRatio = ratio(items[0].uri)
  const stripHeight = firstRatio >= 0.85 && firstRatio <= 1.15 ? width / firstRatio : firstRatio < 1 ? 520 : 240

  return <View style={styles.layout}>
    {width > 0 && <ScrollView horizontal directionalLockEnabled showsHorizontalScrollIndicator={false}
      scrollEnabled={items.length > 1} contentInsetAdjustmentBehavior="never" contentContainerStyle={styles.track}>
      {items.map(({ uri, index }, position) => {
        const aspect = ratio(uri)
        const tall = aspect < 0.45
        const single = items.length === 1
        const cap = Math.min(620, Math.max(420, Math.round(420 * width / 343)))
        const wideLongWidth = Math.min(400, Math.round(width * 0.6))
        const mobileLongWidth = Math.round(width * 0.87)
        const wideProgress = Math.min(1, Math.max(0, (width - 430) / (600 - 430)))
        const longWidth = Math.round(mobileLongWidth + (wideLongWidth - mobileLongWidth) * wideProgress)
        const idealWidth = stripHeight * aspect
        const minimum = position === 0 && idealWidth < 180 ? 280 : 180
        const tileWidth = single
          ? tall ? longWidth : aspect < 1 ? Math.min(width, Math.max(180, cap * aspect)) : width
          : Math.min(width, Math.max(minimum, idealWidth))
        const heightLimit = Math.min(620, Math.max(420, Math.round(420 * tileWidth / 343)))
        const tileHeight = single ? Math.min(heightLimit, tileWidth / aspect) : stripHeight
        const clipped = tileHeight + 1 < tileWidth / aspect
        return <ZoomImageTrigger key={uri} accessibilityRole="imagebutton" accessibilityLabel={t('查看图片', 'View photo') + ' ' + formatNumber(index + 1)}
          onZoomPress={(frame) => onOpen(index, frame)} style={[styles.tile, { width: tileWidth, height: tileHeight, backgroundColor: p.raised }]}>
          <Image source={offlineImageUri(uri)} contentFit="cover" contentPosition={clipped ? 'top' : 'center'} transition={180}
            style={StyleSheet.absoluteFill} cachePolicy="memory-disk"
            onError={() => setFailed((previous) => [...previous, uri])}
            onLoad={({ source }) => {
              if ((uri !== firstUrl || !firstKnownRatio) && source.width > 0 && source.height > 0) {
                const nextRatio = source.width / source.height
                setRatios((previous) => previous[uri] === nextRatio ? previous : { ...previous, [uri]: nextRatio })
              }
            }} />
          {tall && clipped && <Text style={styles.long}>{t('长图', 'Tall image')}</Text>}
        </ZoomImageTrigger>
      })}
    </ScrollView>}
  </View>
}

const styles = StyleSheet.create({
  layout: { marginBottom: 16 },
  track: { gap: 4 },
  tile: { borderRadius: 8, overflow: 'hidden' },
  long: { position: 'absolute', right: 4, bottom: 4, color: '#fff', backgroundColor: '#30303094',
    borderRadius: 3, paddingHorizontal: 4, paddingVertical: 2, fontSize: 10, lineHeight: 14 },
})
