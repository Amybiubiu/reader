import { BackButton, backButtonInset, backButtonSize } from '../components/BackButton'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useEffect, useRef, useState } from 'react'
import { Alert, FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import { RecommendationListState } from '../components/FeedStates'
import { normalizeSources, SubscriptionRow, type SourceListResponse } from '../components/SubscriptionList'
import { Icon, Text } from '../components/ui'
import { api, assertSuccess, message } from '../lib/api'
import { useResource } from '../lib/resource'
import { usePalette, useSession } from '../lib/state'
import { useI18n } from '../lib/i18n'
import { interestName } from './interestNames'

const interests = [
  ['AI', '🤖'], ['科技', '💡'], ['开发', '💻'], ['产品', '🧭'],
  ['工具', '🛠️'], ['文学', '✒️'], ['创业', '🚀'], ['投资', '💰'],
  ['商业', '📊'], ['科学', '🔬'], ['设计', '🎨'], ['人文', '📚'],
]

export function useFollowInterest(accountId?: number) {
  const key = 'interestChecked_' + (accountId || 'default')
  const [selection, setSelection] = useState<{ key: string; done: boolean }>()
  const activeKey = useRef(key)
  activeKey.current = key
  useEffect(() => {
    const controller = new AbortController()
    async function check() {
      const saved = await AsyncStorage.getItem(key).catch(() => null)
      if (controller.signal.aborted) return
      if (saved === 'true' || !accountId) {
        setSelection({ key, done: saved === 'true' })
        return
      }
      try {
        const reply = await api<boolean | { needSelectInterest?: boolean }>('/needSelectInterest', { signal: controller.signal })
        if (controller.signal.aborted) return
        const needed = typeof reply === 'boolean' ? reply : reply?.needSelectInterest
        setSelection({ key, done: needed !== true })
        if (needed === false) void AsyncStorage.setItem(key, 'true').catch(() => {})
      } catch {
        // An unavailable check should send established accounts to the feed's own retry.
        if (!controller.signal.aborted) setSelection({ key, done: true })
      }
    }
    void check()
    return () => controller.abort()
  }, [accountId, key])

  return {
    done: selection?.key === key ? selection.done : undefined,
    finish: async () => {
      if (activeKey.current === key) setSelection({ key, done: true })
      await AsyncStorage.setItem(key, 'true').catch(() => {})
    },
  }
}

export function FollowInterest({ onFinish }: { onFinish: () => Promise<void> }) {
  const { locale, t } = useI18n()
  const p = usePalette()
  const { user } = useSession()
  const [selected, setSelected] = useState<string[]>([])
  const [query, setQuery] = useState<string>()
  const [busy, setBusy] = useState(false)
  const canContinue = selected.length >= 2

  async function finish() {
    if (busy) return
    setBusy(true)
    try {
      if (user) assertSuccess(await api('/selectInterest', { method: 'POST', body: { interests: selected } }))
      await onFinish()
    } catch (error) { Alert.alert(message(error, locale)) }
    finally { setBusy(false) }
  }

  if (query) return <Recommendations key={query} query={query} busy={busy}
    onBack={() => setQuery(undefined)} onFinish={() => void finish()} />

  return <View style={{ flex: 1, paddingTop: 28 }}>
    <View style={{ alignItems: 'center', marginBottom: 36, gap: 9 }}>
      <Text accessibilityRole="header" style={[styles.title, !p.dark && { color: '#0f1419' }]}>{t('你对什么感兴趣？', 'What are you interested in?')}</Text>
      <Text style={{ fontSize: 15, color: p.dark ? p.secondary : '#536471' }}>{t('至少选择 2 个', 'Choose at least 2')}</Text>
    </View>
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: 20, gap: 16 }}>
      {Array.from({ length: interests.length / 2 }, (_, index) => <View style={{ flexDirection: 'row', gap: 24 }} key={index}>
        {interests.slice(index * 2, index * 2 + 2).map(([name, emoji]) => {
          const checked = selected.includes(name)
          const label = interestName(name, locale)
          return <Pressable key={name} accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{ checked }}
            onPress={() => setSelected((previous) => checked ? previous.filter((item) => item !== name) : [...previous, name])}
            style={[styles.option, { borderColor: checked ? (p.dark ? p.green : '#222') : p.border }]}>
            <Text style={{ fontSize: 18 }}>{emoji}</Text>
            <Text style={{ fontSize: 14, flex: 1 }}>{label}</Text>
            {checked && <Icon name="checkmark" size={20} color={p.green} />}
          </Pressable>
        })}
      </View>)}
    </ScrollView>
    <View style={{ alignItems: 'center', paddingTop: 16, paddingBottom: 28, paddingHorizontal: 20 }}>
      <Pressable accessibilityRole="button" accessibilityState={{ disabled: !canContinue }} disabled={!canContinue} onPress={() => {
        const params = new URLSearchParams({ limit: '100' })
        for (const name of selected) params.append('interests', name)
        setQuery(params.toString())
      }} style={[styles.continue, { backgroundColor: p.dark ? (canContinue ? p.green : p.raised) : (canContinue ? '#5a855a' : '#b8b8b8') }]}>
        <Text style={[styles.continueText, { color: p.dark ? (canContinue ? p.background : p.tertiary) : '#fff' }]}>{t('继续', 'Continue')}</Text>
      </Pressable>
    </View>
  </View>
}

function Recommendations({ query, busy, onBack, onFinish }: {
  query: string; busy: boolean; onBack: () => void; onFinish: () => void
}) {
  const { t } = useI18n()
  const p = usePalette()
  const recommendations = useResource<SourceListResponse>('/recommendByInterest?' + query)
  const candidates = normalizeSources(recommendations.value)
  const state = recommendations.loading ? 'loading' : recommendations.error ? 'error' : 'empty'
  return <View style={{ flex: 1 }}>
    <View style={styles.bar}>
      <BackButton label={t('返回兴趣选择', 'Back to interests')} style={styles.recommendBack} onPress={onBack} />
      <Text accessibilityRole="header" style={styles.recommendTitle}>{t('推荐关注', 'Who to follow')}</Text>
      <Pressable accessibilityRole="button" accessibilityState={{ busy, disabled: busy }} hitSlop={10}
        style={({ pressed }) => [styles.recommendDone, (pressed || busy) && styles.pressed]}
        disabled={busy} onPress={onFinish}>
        <Text style={[styles.doneLabel, { color: p.dark ? p.secondary : '#4a4a4a' }]}>{t('完成', 'Done')}</Text>
      </Pressable>
    </View>
    <FlatList data={candidates} keyExtractor={(item) => String(item.userId)}
      contentContainerStyle={styles.recommendList}
      refreshControl={candidates.length > 0 ? <RefreshControl refreshing={recommendations.loading}
        onRefresh={recommendations.reload} tintColor={p.secondary} colors={[p.green]} /> : undefined}
      renderItem={({ item }) => <SubscriptionRow item={item} recommended />}
      ListEmptyComponent={<RecommendationListState state={state} onRefresh={recommendations.reload} onChangeInterests={onBack} />} />
  </View>
}

const styles = StyleSheet.create({
  title: { fontSize: 28, fontWeight: '700', lineHeight: 36 },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', height: backButtonSize, paddingHorizontal: 16 },
  recommendTitle: { fontSize: 17, lineHeight: 36, fontWeight: '600', textAlign: 'center' },
  recommendBack: { position: 'absolute', left: backButtonInset },
  recommendDone: { position: 'absolute', right: 16, height: 36, justifyContent: 'center' },
  doneLabel: { fontSize: 16, fontWeight: '500' },
  pressed: { opacity: 0.5 },
  recommendList: { paddingBottom: 20 },
  option: { flex: 1, minHeight: 54, borderWidth: 1, borderRadius: 27, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 12 },
  continue: { width: '100%', maxWidth: 280, minHeight: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  continueText: { fontSize: 15, fontWeight: '600' },
})
