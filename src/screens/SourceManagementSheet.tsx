import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Alert, Linking, Modal, Pressable, ScrollView, StyleSheet, Switch, TextInput, View } from 'react-native'
import { api, message } from '../lib/api'
import { useI18n } from '../lib/i18n'
import { usePalette } from '../lib/state'
import { Button, Text } from '../components/ui'

export type SourceManagementAction = 'blogroll' | 'tempo' | 'quota' | 'personalRule' | 'globalRule'
type Tempo = 'stream' | 'news' | 'analysis' | 'blog' | 'evergreen' | 'noise' | 'default'
type BlogrollLink = { title?: string; url?: string; description?: string }

export function SourceManagementSheet({ action, userId, initialBlogroll, onClose, onNotice }: {
  action?: SourceManagementAction; userId: number; initialBlogroll?: BlogrollLink[]
  onClose: () => void; onNotice: (text: string) => void
}) {
  const { locale, t } = useI18n()
  const p = usePalette()
  const [busy, setBusy] = useState(false)
  const [blogroll, setBlogroll] = useState<BlogrollLink[]>(initialBlogroll || [])
  const [blogrollStatus, setBlogrollStatus] = useState('')
  const [tempo, setTempo] = useState<Tempo>('default')
  const [selectedTempo, setSelectedTempo] = useState<Tempo>('default')
  const [quota, setQuota] = useState<number | null>(null)
  const [selectedQuota, setSelectedQuota] = useState('')
  const [customQuota, setCustomQuota] = useState(false)
  const [ruleText, setRuleText] = useState('')
  const [ruleEnabled, setRuleEnabled] = useState(true)
  const [ruleLoading, setRuleLoading] = useState(false)
  const polling = useRef(true)

  useEffect(() => {
    polling.current = true
    if (!action || action === 'blogroll') {
      if (action === 'blogroll' && !initialBlogroll?.length) void discoverBlogroll()
      return () => { polling.current = false }
    }
    if (action === 'quota') void loadQuota()
    if (action === 'personalRule' || action === 'globalRule') void loadRule(action === 'personalRule' ? 'personal' : 'global')
    if (action === 'tempo') void loadTempo()
    return () => { polling.current = false }
  // These handlers intentionally use the current sheet state and are only re-run when the selected action or source changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [action, userId])

  async function discoverBlogroll() {
    setBusy(true)
    setBlogrollStatus(t('正在发现友链…', 'Discovering links…'))
    try {
      const result = await api<{ result?: { submitted?: boolean } }>('/profile/blogroll/discover', { method: 'POST', params: { userId } })
      if (result?.result?.submitted === false) {
        setBlogrollStatus(t('暂无友链', 'No links found'))
        return
      }
      for (let attempt = 0; attempt < 20 && polling.current; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 1500))
        const profile = await api<{ blogroll?: BlogrollLink[] }>('/profile', { params: { userId } })
        if (profile.blogroll?.length) {
          setBlogroll(profile.blogroll)
          setBlogrollStatus('')
          return
        }
      }
      setBlogrollStatus(t('暂无友链', 'No links found'))
    } catch (error) {
      setBlogrollStatus(message(error, locale))
    } finally { setBusy(false) }
  }

  async function loadTempo() {
    try {
      const result = await api<{ tempo?: Tempo; result?: { tempo?: Tempo } }>('/profile', { params: { userId } })
      const value = result.result?.tempo || result.tempo || 'default'
      setTempo(value)
      setSelectedTempo(value)
    } catch { /* keep default */ }
  }

  async function saveTempo() {
    if (busy || selectedTempo === tempo) return
    setBusy(true)
    try {
      await api('/profile/tempo', { method: 'POST', body: { userId, tempo: selectedTempo } })
      setTempo(selectedTempo)
      onNotice(t('节奏已保存', 'Tempo saved'))
      onClose()
    } catch (error) { Alert.alert(message(error, locale)) }
    finally { setBusy(false) }
  }

  async function loadQuota() {
    setBusy(true)
    try {
      const result = await api<{ result?: { dailyQuota?: number | null }; dailyQuota?: number | null }>('/profile/rec-quota', { params: { userId } })
      const value = result.result?.dailyQuota ?? result.dailyQuota ?? null
      setQuota(value)
      setCustomQuota(value !== null)
      setSelectedQuota(value == null ? '' : String(value))
    } catch (error) { Alert.alert(message(error, locale)) }
    finally { setBusy(false) }
  }

  async function saveQuota() {
    const value = customQuota ? Number(selectedQuota) : null
    const invalid = customQuota && (value === null || !Number.isInteger(value) || value < 0 || value > 100)
    if (busy || invalid || value === quota) return
    setBusy(true)
    try {
      await api('/profile/rec-quota', { method: 'POST', body: { userId, dailyQuota: value } })
      onNotice(t('推荐配额已保存', 'Recommendation quota saved'))
      onClose()
    } catch (error) { Alert.alert(message(error, locale)) }
    finally { setBusy(false) }
  }

  async function loadRule(scope: 'personal' | 'global') {
    setRuleLoading(true)
    try {
      const result = await api<{ rule?: { ruleText?: string; enabled?: boolean } }>(`/source-rules/${userId}/${scope}`)
      setRuleText(result.rule?.ruleText || '')
      setRuleEnabled(result.rule?.enabled ?? true)
    } catch (error) { Alert.alert(message(error, locale)) }
    finally { setRuleLoading(false) }
  }

  async function saveRule(scope: 'personal' | 'global') {
    if (busy || ruleLoading || !ruleText.trim()) return
    setBusy(true)
    try {
      await api(`/source-rules/${userId}/${scope}`, { method: 'PUT', body: { ruleText: ruleText.trim(), enabled: ruleEnabled } })
      onNotice(t('内容规则已保存', 'Content rule saved'))
      onClose()
    } catch (error) { Alert.alert(message(error, locale)) }
    finally { setBusy(false) }
  }

  const title = action === 'blogroll' ? t('发现友链', 'Discover Links') : action === 'tempo' ? t('推荐节奏', 'Recommendation Tempo')
    : action === 'quota' ? t('推荐配额', 'Recommendation Quota') : t(action === 'personalRule' ? '个人内容规则' : '全局内容规则', action === 'personalRule' ? 'Personal Content Rule' : 'Global Content Rule')
  const tempoOptions: { value: Tempo; label: string }[] = [
    ['stream', t('即时', 'Stream')], ['news', t('新闻', 'News')], ['analysis', t('分析', 'Analysis')],
    ['blog', t('博客', 'Blog')], ['evergreen', t('常青', 'Evergreen')], ['noise', t('低噪', 'Low noise')], ['default', t('默认', 'Default')],
  ].map(([value, label]) => ({ value: value as Tempo, label }))

  return <Modal visible={!!action} transparent animationType="slide" onRequestClose={onClose}>
    <View style={styles.backdrop}>
      <View style={[styles.sheet, { backgroundColor: p.background }]}>
        <View style={styles.sheetHeader}><Text accessibilityRole="header" style={styles.title}>{title}</Text>
          <Pressable accessibilityRole="button" onPress={onClose}><Text style={{ color: p.link }}>{t('关闭', 'Close')}</Text></Pressable></View>
        {action === 'blogroll' && <ScrollView contentContainerStyle={styles.body}>
          {busy && <ActivityIndicator color={p.green} />}
          {!!blogrollStatus && <Text style={{ color: p.secondary }}>{blogrollStatus}</Text>}
          {blogroll.map((item, index) => <Pressable key={item.url || String(index)} onPress={() => item.url && void Linking.openURL(item.url).catch(() => {})} style={[styles.linkRow, { borderColor: p.border }]}>
            <Text style={styles.linkTitle}>{item.title || item.url || t('未命名链接', 'Untitled link')}</Text>
            {!!item.description && <Text style={{ color: p.secondary, fontSize: 13 }}>{item.description}</Text>}
          </Pressable>)}
          {!busy && !blogroll.length && !blogrollStatus && <Text style={{ color: p.secondary }}>{t('暂无友链', 'No links found')}</Text>}
        </ScrollView>}
        {action === 'tempo' && <ScrollView contentContainerStyle={styles.body}>{tempoOptions.map((item) => <Pressable key={item.value} onPress={() => setSelectedTempo(item.value)} style={[styles.option, selectedTempo === item.value && { backgroundColor: p.raised }]}><Text>{item.label}</Text><Text style={{ color: p.secondary }}>{item.value === tempo ? t('当前', 'Current') : ''}</Text></Pressable>)}<Button label={busy ? t('保存中…', 'Saving…') : t('保存', 'Save')} disabled={busy || selectedTempo === tempo} onPress={() => void saveTempo()} /></ScrollView>}
        {action === 'quota' && <View style={styles.body}><Pressable onPress={() => setCustomQuota(false)} style={styles.option}><Text>{t('动态配额', 'Dynamic quota')}</Text><Text>{!customQuota ? '✓' : ''}</Text></Pressable><Pressable onPress={() => setCustomQuota(true)} style={styles.option}><Text>{t('固定每日配额', 'Fixed daily quota')}</Text><Text>{customQuota ? '✓' : ''}</Text></Pressable><TextInput value={selectedQuota} onChangeText={setSelectedQuota} keyboardType="number-pad" editable={customQuota && !busy} placeholder={t('0–100', '0–100')} placeholderTextColor={p.tertiary} style={[styles.textInput, { borderColor: p.border, color: p.foreground }]} /><Button label={busy ? t('保存中…', 'Saving…') : t('保存', 'Save')} disabled={busy || (customQuota && !/^(?:[0-9]|[1-9][0-9]|100)$/.test(selectedQuota))} onPress={() => void saveQuota()} /></View>}
        {(action === 'personalRule' || action === 'globalRule') && <View style={styles.body}>{ruleLoading ? <ActivityIndicator color={p.green} /> : <><TextInput multiline value={ruleText} onChangeText={setRuleText} maxLength={2000} placeholder={t('请输入内容规则', 'Enter a content rule')} placeholderTextColor={p.tertiary} style={[styles.ruleInput, { borderColor: p.border, color: p.foreground }]} /><View style={styles.switchRow}><Text>{t('启用规则', 'Enable rule')}</Text><Switch value={ruleEnabled} onValueChange={setRuleEnabled} /></View><Button label={busy ? t('保存中…', 'Saving…') : t('保存', 'Save')} disabled={busy || !ruleText.trim()} onPress={() => void saveRule(action === 'personalRule' ? 'personal' : 'global')} /></>}</View>}
      </View>
    </View>
  </Modal>
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#0008' },
  sheet: { maxHeight: '88%', borderTopLeftRadius: 18, borderTopRightRadius: 18, paddingBottom: 24 },
  sheetHeader: { minHeight: 58, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 18, fontWeight: '700' },
  body: { paddingHorizontal: 18, paddingBottom: 16, gap: 10 },
  option: { minHeight: 46, paddingHorizontal: 12, borderRadius: 9, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  textInput: { minHeight: 44, borderWidth: StyleSheet.hairlineWidth, borderRadius: 9, paddingHorizontal: 12, fontSize: 16 },
  ruleInput: { minHeight: 140, borderWidth: StyleSheet.hairlineWidth, borderRadius: 9, padding: 12, fontSize: 15, textAlignVertical: 'top' },
  switchRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  linkRow: { gap: 4, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  linkTitle: { fontSize: 15, fontWeight: '600' },
})
