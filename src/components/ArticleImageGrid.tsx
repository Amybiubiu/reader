import { offlineImageUri, useOfflineMediaRevision } from '../learning/offline-media'
import { Image } from 'expo-image'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { webUrl } from '../lib/api'
import { useI18n } from '../lib/i18n'
import { usePalette } from '../lib/state'
import { ZoomImageTrigger, type ZoomImageFrame } from './ZoomImageViewer'
import { Text } from './ui'

type ArticleImageGridProps = {
  images: string[]
  firstImage?: { url?: string; aspectRatio?: number } | null
  onImagePress?: (url: string, index: number, frame: ZoomImageFrame) => void
  variant?: 'feed' | 'detail'
}

const columnCount = 3

export function ArticleImageGrid({ images, firstImage, onImagePress, variant = 'detail' }: ArticleImageGridProps) {
  useOfflineMediaRevision()
  const p = usePalette()
  const { t, formatNumber } = useI18n()
  const [dimensions, setDimensions] = useState<Record<string, number>>({})
  const [failed, setFailed] = useState<string[]>([])
  const urls = [...new Set(images
    .map((value) => typeof value === 'string' && value.trim() ? webUrl(value.trim()) : null)
    .filter((url): url is string => !!url))]
  const tiles = urls.map((url, index) => ({ url, index })).filter(({ url }) => !failed.includes(url))
  if (!tiles.length) return null

  const isSingle = tiles.length === 1
  const rowSize = tiles.length === 4 ? 2 : columnCount
  const rowCount = Math.ceil(tiles.length / rowSize)
  const firstUrl = firstImage?.url ? webUrl(firstImage.url) : urls[0]
  const firstRatio = firstImage?.aspectRatio
  const fill = p.raised

  return <View style={[styles.grid, variant === 'feed' && styles.feed]}>
    {Array.from({ length: rowCount }, (_, row) => {
      const items = tiles.slice(row * rowSize, (row + 1) * rowSize)
      return <View key={row} style={styles.row}>
        {items.map(({ url, index }, column) => {
          const storedRatio = url === firstUrl && firstRatio && Number.isFinite(firstRatio) && firstRatio > 0 ? firstRatio : 1
          const aspectRatio = dimensions[url] || storedRatio
          const firstRow = row === 0
          const lastRow = row === rowCount - 1
          const firstColumn = column === 0
          const lastColumn = column === items.length - 1
          const radius = isSingle ? styles.singleRadius : {
            borderTopLeftRadius: firstRow && firstColumn ? 4 : 0,
            borderTopRightRadius: firstRow && lastColumn ? 4 : 0,
            borderBottomLeftRadius: lastRow && firstColumn ? 4 : 0,
            borderBottomRightRadius: lastRow && lastColumn ? 4 : 0,
          }
          const tile = [
            styles.tile,
            isSingle ? (variant === 'feed' ? styles.feedSingle : styles.detailSingle) : styles.cell,
            radius,
            { backgroundColor: fill, aspectRatio: isSingle ? Math.max(aspectRatio, 1) : 1 },
          ]
          const artwork = <>
            <Image
              accessible={false}
              source={offlineImageUri(url)}
              recyclingKey={url}
              cachePolicy="memory-disk"
              contentFit="cover"
              contentPosition={isSingle && aspectRatio < 1 ? 'top' : 'center'}
              transition={200}
              style={StyleSheet.absoluteFill}
              onError={() => setFailed((previous) => previous.includes(url) ? previous : [...previous, url])}
              onLoad={({ source: { width, height } }) => {
                if (width > 0 && height > 0) setDimensions((previous) => {
                  const ratio = width / height
                  return previous[url] === ratio ? previous : { ...previous, [url]: ratio }
                })
              }}
            />
            {aspectRatio < 0.45 && <View pointerEvents="none" style={styles.longImageLabel}>
              <Text style={styles.longImageText}>{t('长图', 'Tall image')}</Text>
            </View>}
          </>
          return onImagePress
            ? <ZoomImageTrigger key={url} accessibilityRole="imagebutton" accessibilityLabel={t('查看图片', 'View photo') + ' ' + formatNumber(index + 1)}
              onZoomPress={(frame) => onImagePress(url, index, frame)} style={tile}>{artwork}</ZoomImageTrigger>
            : <View key={url} style={tile}>{artwork}</View>
        })}
        {!isSingle && Array.from({ length: columnCount - items.length }, (_, position) => <View
          key={position} style={styles.cell} />)}
      </View>
    })}
  </View>
}

const styles = StyleSheet.create({
  grid: { width: '100%', gap: 4 },
  feed: { marginVertical: 8 },
  row: { flexDirection: 'row', gap: 4 },
  tile: { overflow: 'hidden' },
  cell: { flex: 1, minWidth: 0 },
  singleRadius: { borderRadius: 4 },
  feedSingle: { width: 150, maxWidth: '100%' },
  detailSingle: { width: '100%' },
  longImageLabel: { position: 'absolute', right: 4, bottom: 4, paddingHorizontal: 4,
    paddingVertical: 2, borderRadius: 3, backgroundColor: 'rgba(48, 48, 48, 0.58)' },
  longImageText: { color: '#fff', fontSize: 10, lineHeight: 14 },
})
