import { router } from 'expo-router'
import { useEffect, useState } from 'react'
import { Animated, Easing, Platform, Pressable, StyleSheet, View } from 'react-native'
import { useReduceMotion } from '../components/AnchoredMenu'
import { Icon, Text } from '../components/ui'
import { usePalette } from '../lib/state'
import { useI18n } from '../lib/i18n'

export type ProfileBookmarkFolder = { id: number; name: string; description?: string | null; articleCount: number }
export type BookmarkMode = 'articles' | 'folders'
const modes = [{ id: 'articles', zh: '文章', en: 'Articles' }, { id: 'folders', zh: '收藏夹', en: 'Folders' }] as const

export function ProfileBookmarkToolbar({ mode, count, select }: { mode: BookmarkMode; count: number; select: (mode: BookmarkMode) => void }) {
  const { t, formatNumber } = useI18n()
  const p = usePalette()
  const reduced = useReduceMotion()
  const [slide] = useState(() => new Animated.Value(mode === 'articles' ? 0 : 1))
  const [sizes, setSizes] = useState({ articles: 0, folders: 0 })

  useEffect(() => {
    const toValue = mode === 'articles' ? 0 : 1
    if (reduced) { slide.setValue(toValue); return }
    const animation = Animated.timing(slide, { toValue, duration: 180, easing: Easing.out(Easing.cubic), useNativeDriver: Platform.OS !== 'web' })
    animation.start()
    return () => animation.stop()
  }, [mode, reduced, slide])

  const countLabel = mode === 'articles'
    ? t(`${count} 篇收藏`, `${formatNumber(count)} saved ${count === 1 ? 'article' : 'articles'}`)
    : t(`${count} 个收藏夹`, `${formatNumber(count)} ${count === 1 ? 'folder' : 'folders'}`)
  return <View style={styles.toolbar}>
    <Text style={[styles.count, { color: p.tertiary }]}>{countLabel}</Text>
    <View style={[styles.segments, { backgroundColor: p.raised }]}>
      {sizes.articles > 0 && sizes.folders > 0 && <Animated.View pointerEvents="none" style={[styles.highlight, {
        width: sizes.articles, backgroundColor: p.background,
        transform: [{ translateX: Animated.multiply(slide, sizes.articles) },
          { scaleX: slide.interpolate({ inputRange: [0, 1], outputRange: [1, sizes.folders / sizes.articles] }) }],
      }]} />}
      {modes.map((item) => <Pressable accessibilityRole="tab" accessibilityState={{ selected: mode === item.id }} key={item.id}
        onLayout={({ nativeEvent }) => {
          const width = nativeEvent.layout.width
          setSizes((previous) => previous[item.id] === width ? previous : { ...previous, [item.id]: width })
        }} onPress={() => select(item.id)} hitSlop={{ top: 8, bottom: 8 }}
        style={({ pressed }) => [styles.segment, pressed && styles.pressed]}>
        <Text style={[styles.segmentTitle, { color: mode === item.id ? p.foreground : p.secondary }]}>{t(item.zh, item.en)}</Text>
      </Pressable>)}
    </View>
  </View>
}

export function ProfileBookmarkFolderRow({ folder, userId }: { folder: ProfileBookmarkFolder; userId: number }) {
  const { t, formatNumber } = useI18n()
  const p = usePalette()
  const name = folder.name || t('我的收藏', 'Saved articles')
  const count = folder.articleCount
  const countLabel = t(`${count} 个内容`, `${formatNumber(count)} ${count === 1 ? 'item' : 'items'}`)
  return <Pressable accessibilityRole="button" accessibilityLabel={name + t('，', ', ') + countLabel}
    onPress={() => router.push({ pathname: '/bookmark-folder', params: {
      userId: String(userId), folderId: String(folder.id), name: folder.name, description: folder.description || '',
    } })} style={({ pressed }) => [styles.folder, { borderColor: p.border }, pressed && styles.pressed]}>
    <View style={styles.label}>
      <Text numberOfLines={1} style={styles.folderName}>{name}</Text>
      <Text style={[styles.folderCount, { color: p.tertiary }]}>{countLabel}</Text>
    </View>
    <Icon name="chevron-forward" size={18} color={p.tertiary} />
  </Pressable>
}

const styles = StyleSheet.create({
  toolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 15, paddingVertical: 8 },
  count: { fontSize: 13, lineHeight: 22, flexShrink: 1 },
  segments: { flexDirection: 'row', alignItems: 'stretch', padding: 1, borderRadius: 8 },
  segment: { minHeight: 26, justifyContent: 'center', paddingHorizontal: 12 },
  segmentTitle: { fontSize: 14, lineHeight: 23, fontWeight: '500' },
  highlight: { position: 'absolute', left: 1, top: 1, bottom: 1, borderRadius: 7, transformOrigin: 'left center',
    boxShadow: '0 0 0 0.5px #0000001f, 0 1px 2px #0000000f' },
  folder: { minHeight: 68, borderBottomWidth: StyleSheet.hairlineWidth, marginHorizontal: 15,
    flexDirection: 'row', alignItems: 'center', gap: 16 },
  label: { flex: 1, minWidth: 0 },
  folderName: { fontSize: 15, lineHeight: 22 },
  folderCount: { marginTop: 3, fontSize: 13, lineHeight: 18 },
  pressed: { opacity: 0.68 },
})
