import { router, useFocusEffect } from 'expo-router'
import { useCallback, useRef, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { Icon, Page, Status, Text } from '../components/ui'
import type { Category } from '../learning/articles'
import type { ReadingCatalogItem } from '../learning/reading-types'
import { isOfflineReadingSupported, openReadingStore } from '../learning/store'
import { useI18n } from '../lib/i18n'
import { usePalette } from '../lib/state'

const categoryLabels: Record<Category, [string, string]> = {
  technology: ['科技', 'Technology'],
  business: ['商业', 'Business'],
  culture: ['文化', 'Culture'],
  daily: ['生活', 'Daily life'],
}

export function ReadingCatalog() {
  const { t } = useI18n()
  const [articles, setArticles] = useState<ReadingCatalogItem[]>()
  const [failed, setFailed] = useState(false)
  const request = useRef<AbortController | null>(null)

  const load = useCallback(() => {
    if (!isOfflineReadingSupported) return
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setFailed(false)
    void openReadingStore().then((store) => {
      if (!controller.signal.aborted) setArticles(store.listArticles())
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true)
    })
  }, [])

  useFocusEffect(useCallback(() => {
    load()
    return () => request.current?.abort()
  }, [load]))

  if (!isOfflineReadingSupported) return <Page>
    <Status label={t('请在移动端使用离线阅读。', 'Open the mobile app to read offline.')} />
  </Page>

  if (failed) return <Page>
    <Status label={t('无法加载离线文章', 'Couldn’t load offline articles')}
      action={load} />
  </Page>

  if (!articles) return <Page><Status loading /></Page>

  return <Page footer>
    <ScrollView testID="offline-reading-catalog" contentInsetAdjustmentBehavior="never"
      contentContainerStyle={styles.catalog}>
      {articles.map((article) => <CatalogRow key={article.id} article={article} />)}
    </ScrollView>
  </Page>
}

function CatalogRow({ article }: { article: ReadingCatalogItem }) {
  const p = usePalette()
  const { t, formatNumber } = useI18n()
  const { id, title, level, category, description, progress } = article
  const percent = Math.min(0.99, Math.floor((progress?.maxProgress ?? 0) * 100) / 100)
  const percentLabel = formatNumber(percent, { style: 'percent' })
  const status = progress?.finished ? t('已完成', 'Finished')
    : progress ? t(`已读 ${percentLabel}`, `${percentLabel} read`) : t('未开始', 'Unread')
  const seconds = Math.floor((progress?.durationMs ?? 0) / 1000)
  const minutes = Math.floor(seconds / 60)
  const time = seconds > 0 ? [
    minutes ? formatNumber(minutes, { style: 'unit', unit: 'minute', unitDisplay: 'narrow' }) : '',
    seconds % 60 ? formatNumber(seconds % 60, { style: 'unit', unit: 'second', unitDisplay: 'narrow' }) : '',
  ].filter(Boolean).join(' ') : null

  return <Pressable testID={`offline-article-${id}`} accessibilityRole="button"
    onPress={() => router.push({ pathname: '/reading/[id]', params: { id } })}
    style={({ pressed }) => [styles.row, { borderBottomColor: p.border }, pressed && { backgroundColor: p.raised }]}>
    <View style={styles.rowBody}>
      <Text style={[styles.metadata, { color: p.secondary }]}>{t(...categoryLabels[category])} · {level}</Text>
      <Text style={styles.title} accessibilityLanguage="en">{title}</Text>
      <Text style={[styles.description, { color: p.secondary }]} accessibilityLanguage="en">{description}</Text>
      <Text testID={`offline-article-status-${id}`}
        style={[styles.metadata, { color: progress ? p.green : p.secondary }]}>
        {status}{time ? ` · ${time}` : ''}
      </Text>
    </View>
    <Icon name="chevron-forward" size={16} color={p.tertiary} />
  </Pressable>
}

const styles = StyleSheet.create({
  catalog: { width: '100%', maxWidth: 680, alignSelf: 'center', paddingBottom: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 20, paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth },
  rowBody: { flex: 1, gap: 5, minWidth: 0 },
  title: { fontSize: 20, fontWeight: '600' },
  description: { fontSize: 14, lineHeight: 20 },
  metadata: { fontSize: 12 },
})
