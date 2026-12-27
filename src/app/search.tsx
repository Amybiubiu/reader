import { Stack, router } from 'expo-router'
import { useMemo, useState } from 'react'
import { FlatList, Pressable, StyleSheet, TextInput, View } from 'react-native'
import { normalizeSources, SubscriptionRow, type SourceListResponse } from '../components/SubscriptionList'
import { Button, Icon, Page, Text } from '../components/ui'
import { useI18n } from '../lib/i18n'
import { usePalette, useAllowTextScaling } from '../lib/state'
import { useResource } from '../lib/resource'
import { AccountEmpty, AccountLoading, AccountRetry } from '../screens/AccountListStates'

export default function Search() {
  const { t } = useI18n()
  const p = usePalette()
  const allowFontScaling = useAllowTextScaling()
  const [keyword, setKeyword] = useState('')
  const [submitted, setSubmitted] = useState('')
  const path = submitted ? '/follow/search?limit=20&keyword=' + encodeURIComponent(submitted) : null
  const results = useResource<SourceListResponse>(path)
  const rows = useMemo(() => normalizeSources(results.value), [results.value])

  function submit() {
    const value = keyword.trim()
    if (value) setSubmitted(value)
  }

  return <Page footer>
    <Stack.Screen options={{ title: t('搜索信息源', 'Search Sources') }} />
    <View style={styles.header}>
      <View style={[styles.inputWrap, { backgroundColor: p.raised }]}>
        <Icon name="search-outline" size={19} color={p.tertiary} />
        <TextInput value={keyword} onChangeText={setKeyword} allowFontScaling={allowFontScaling}
          placeholder={t('搜索信息源', 'Search sources')} placeholderTextColor={p.tertiary}
          returnKeyType="search" onSubmitEditing={submit} style={[styles.input, { color: p.foreground }]} />
        {!!keyword && <Pressable accessibilityRole="button" accessibilityLabel={t('清除搜索', 'Clear search')} onPress={() => setKeyword('')}>
          <Icon name="close-circle" size={18} color={p.tertiary} />
        </Pressable>}
      </View>
      <Button label={t('搜索', 'Search')} onPress={submit} />
    </View>
    {!submitted ? <View style={styles.emptyStart}>
      <Text style={[styles.hint, { color: p.secondary }]}>{t('搜索博客、Newsletter、RSS 或 Atom 信息源', 'Search blogs, newsletters, RSS, or Atom sources')}</Text>
      <Button secondary label={t('添加 RSS 或导入 OPML', 'Add RSS or import OPML')} onPress={() => router.push('/add-subscription')} />
    </View> : <FlatList data={rows} keyExtractor={(item) => String(item.userId)}
      renderItem={({ item }) => <SubscriptionRow item={item} account onFollowChange={(userId, hasFollow) => results.setValue((previous) => {
        return normalizeSources(previous).map((row) => row.userId === userId ? { ...row, hasFollow } : row)
      })} />}
      ListHeaderComponent={<View style={styles.resultHeader}><Text style={{ color: p.secondary }}>{t(`“${submitted}”的搜索结果`, `Results for “${submitted}”`)}</Text></View>}
      ListEmptyComponent={results.loading ? <AccountLoading /> : results.error ? <AccountRetry compact title={t('搜索失败', 'Search failed')} retry={results.reload} />
        : <AccountEmpty variant="plain">{t('没有找到信息源', 'No sources found')}</AccountEmpty>} />}
  </Page>
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 12 },
  inputWrap: { flex: 1, minHeight: 42, borderRadius: 21, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 7 },
  input: { flex: 1, minWidth: 0, fontSize: 15, paddingVertical: 0 },
  emptyStart: { alignItems: 'center', gap: 16, paddingHorizontal: 24, paddingTop: 80 },
  hint: { fontSize: 15, lineHeight: 23, textAlign: 'center' },
  resultHeader: { paddingHorizontal: 16, paddingBottom: 8 },
})
