import { Stack, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { FlatList, View } from 'react-native'
import { ArticleCard } from '../components/ArticleCard'
import { Button, Page, Text } from '../components/ui'
import { type Article } from '../lib/api'
import { useResource } from '../lib/resource'
import { usePalette } from '../lib/state'
import { AccountArticleSkeleton, AccountEmpty, AccountListFooter, AccountRetry } from '../screens/AccountListStates'
import { useI18n } from '../lib/i18n'

export default function Label() {
  const { t } = useI18n()
  const { name, userId } = useLocalSearchParams<{ name: string; userId?: string }>()
  const p = usePalette()
  const [sort, setSort] = useState<'new' | 'featured'>('new')
  const [limit, setLimit] = useState(30)
  const label = useResource<{ content?: string; emoji?: string }>(name ? '/labels/content?label=' + encodeURIComponent(name) : null)
  const list = useResource<Article[]>(name ? '/article/label?' + new URLSearchParams({
    label: name, sort, pageNo: '1', pageSize: String(limit), ...(userId ? { userId } : {}),
  }).toString() : null)
  return <Page footer>
    <Stack.Screen options={{ title: [label.value?.emoji, name].filter(Boolean).join(' ') || t('标签', 'Tag') }} />
    <FlatList data={list.value || []} keyExtractor={(item) => String(item.articleId)}
      onEndReachedThreshold={0.3} onEndReached={() => { if (!list.loading && !list.error && (list.value?.length || 0) >= limit) setLimit(limit + 30) }}
      renderItem={({ item }) => <ArticleCard article={item} />}
      ListHeaderComponent={<View style={{ padding: 16, gap: 12 }}>
        {!!label.value?.content && <Text style={{ color: p.secondary, fontSize: 16, lineHeight: 24 }}>{label.value.content}</Text>}
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button label={t('最新', 'Latest')} secondary={sort !== 'new'} onPress={() => { setLimit(30); setSort('new') }} />
          <Button label={t('推荐', 'Featured')} secondary={sort !== 'featured'} onPress={() => { setLimit(30); setSort('featured') }} />
        </View>
      </View>}
      ListEmptyComponent={list.loading ? <AccountArticleSkeleton />
        : list.error ? <AccountRetry compact title={t('加载失败', 'Couldn’t load content')} retry={list.reload} />
          : <AccountEmpty variant="plain" style={{ paddingTop: 100 }}>{t('暂无内容', 'No articles yet')}</AccountEmpty>}
      ListFooterComponent={list.value?.length ? <AccountListFooter loading={list.loading}
        hasMore={list.value.length >= limit} onRetry={list.error ? list.reload : undefined} /> : undefined} />
  </Page>
}
