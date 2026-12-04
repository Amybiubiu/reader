import { Stack, router, useLocalSearchParams } from 'expo-router'
import { useEffect } from 'react'
import { Alert, FlatList, StyleSheet, View } from 'react-native'
import { ArticleCard } from '../../components/ArticleCard'
import { FeedMessage, FeedSkeleton } from '../../components/FeedStates'
import { Button, Page, Text } from '../../components/ui'
import { api, assertSuccess, message } from '../../lib/api'
import { useResource } from '../../lib/resource'
import { usePalette } from '../../lib/state'
import type { Topic } from '../../screens/ForYou'
import { useI18n } from '../../lib/i18n'

export default function TopicScreen() {
  const { locale, t } = useI18n()
  const { id } = useLocalSearchParams<{ id: string }>()
  const p = usePalette()
  const path = '/agent/subscriptions/' + encodeURIComponent(id)
  const topic = useResource<Topic>(path)
  useEffect(() => {
    if (topic.value?.unread) void api(path + '/read', { method: 'POST' }).catch(() => {})
  }, [path, topic.value])
  return <Page footer>
    <Stack.Screen options={{ title: topic.value?.title || t('为你', 'For you'), headerRight: topic.value ? () => <Button secondary label={t('退订', 'Unsubscribe')} onPress={() => {
      Alert.alert(t('退订主题', 'Unsubscribe from topic'), topic.value?.title, [{ text: t('取消', 'Cancel'), style: 'cancel' }, { text: t('退订', 'Unsubscribe'), style: 'destructive', onPress: async () => {
        try { assertSuccess(await api(path, { method: 'DELETE' })); router.back() }
        catch (error) { Alert.alert(message(error, locale)) }
      } }])
    }} /> : undefined }} />
    <FlatList data={topic.value?.articles || []} keyExtractor={(item) => String(item.articleId)}
      renderItem={({ item }) => <ArticleCard article={item} showUser={false} />}
      ListHeaderComponent={<>
        {!!topic.value?.summary && <Text style={styles.summary}>{topic.value.summary}</Text>}
        <View style={styles.listHeader}><Text style={{ color: p.tertiary, fontSize: 14 }}>{t('内容列表', 'Articles')}</Text></View>
      </>}
      ListEmptyComponent={topic.loading ? <View style={styles.skeleton}><FeedSkeleton count={6} /></View>
        : topic.error ? <FeedMessage title={t('加载失败', 'Couldn’t load content')} description={t('网络故障，请检查网络后重试', 'Check your connection and try again.')} label={t('重新加载', 'Reload')} onPress={topic.reload} />
          : <Text style={styles.empty}>{t('暂无内容', 'No articles yet')}</Text>} />
  </Page>
}

const styles = StyleSheet.create({
  summary: { padding: 16, fontSize: 16, lineHeight: 25 },
  listHeader: { height: 48, justifyContent: 'center', paddingHorizontal: 16 },
  skeleton: { marginTop: 6 },
  empty: { marginTop: 100, textAlign: 'center', fontSize: 14 },
})
