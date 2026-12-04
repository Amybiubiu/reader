import { BackButton, backButtonInset, backButtonSize } from '../../components/BackButton'
import { GlassPressable } from '../../components/GlassControl'
import * as Clipboard from 'expo-clipboard'
import { useFocusEffect, useLocalSearchParams } from 'expo-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, FlatList, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { AnchoredMenu, type MenuAction } from '../../components/AnchoredMenu'
import { NativeMenuButton, hasNativeMenu } from '../../components/NativeMenuButton'
import { normalizeSources, SubscriptionRow, type SourceListResponse } from '../../components/SubscriptionList'
import { Avatar, MenuGlyph, Page, Text } from '../../components/ui'
import { api, assertSuccess, message, origin } from '../../lib/api'
import { useResource } from '../../lib/resource'
import { usePalette, useSession } from '../../lib/state'
import { AccountEmpty, AccountLoading, AccountRetry } from '../../screens/AccountListStates'
import { useI18n } from '../../lib/i18n'

type Collection = {
  userId?: number; username?: string; avatar?: string; users?: Extract<SourceListResponse, unknown[]>
  shareDescription?: string; adminCreated?: boolean; opml?: string
}

export default function CollectionScreen() {
  const { locale, t, formatNumber } = useI18n()
  const { id } = useLocalSearchParams<{ id: string }>()
  const p = usePalette()
  const { top, bottom, left, right } = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  const { requireUser, user } = useSession()
  const [busy, setBusy] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [notice, setNotice] = useState<string>()
  const writing = useRef(false)
  const copying = useRef(false)
  const collection = useResource<Collection>(id ? '/follow/opml/share/' + encodeURIComponent(id) : null)
  const detail = collection.value
  const data = normalizeSources(detail?.users)
  const own = !!user && user.userId === detail?.userId
  const available = data.filter((item) => !item.hasFollow && item.userId !== user?.userId)
  const shareTitle = detail?.username
    ? t(`${detail.username} 分享的订阅列表`, `Subscriptions shared by ${detail.username}`)
    : t('分享的订阅列表', 'Shared subscriptions')
  const title = detail?.adminCreated && detail.username ? detail.username : shareTitle
  const reload = collection.reload
  const lastId = useRef<string | undefined>(undefined)

  useFocusEffect(useCallback(() => {
    if (lastId.current === id) void reload()
    lastId.current = id
    return () => setMenuOpen(false)
  }, [id, reload]))

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(undefined), 2000)
    return () => clearTimeout(timer)
  }, [notice])

  function updateFollow(ids: ReadonlySet<number>, hasFollow: boolean) {
    collection.setValue((value) => value && ({ ...value, users: normalizeSources(value.users).map((item) => (
      ids.has(item.userId) ? { ...item, hasFollow } : item
    )) }))
  }

  async function subscribeAll() {
    if (writing.current || !available.length || !requireUser()) return
    const ids = available.map((item) => item.userId)
    writing.current = true
    setBusy(true)
    try {
      assertSuccess(await api('/batchFollow', { method: 'POST', body: { followUserIds: ids } }))
      updateFollow(new Set(ids), true)
      setNotice(t('已关注全部用户', 'Now following all accounts'))
    } catch (error) { Alert.alert(message(error, locale)) }
    finally { writing.current = false; setBusy(false) }
  }

  async function copy(value: string, confirmation: string) {
    if (!value || copying.current) return
    copying.current = true
    try {
      if (!await Clipboard.setStringAsync(value)) throw new Error(t('复制失败，请稍后再试', 'Couldn’t copy. Please try again later.'))
      setNotice(confirmation)
    } catch (error) { Alert.alert(message(error, locale)) }
    finally { copying.current = false }
  }

  const share = () => void copy(shareTitle + '\n' + origin + '/reed/follow/subscription/' + encodeURIComponent(id), t('分享链接已复制', 'Share link copied'))
  const actions: MenuAction[] = []
  if (!own) actions.push({ label: t('分享', 'Share'), symbol: 'square.and.arrow.up', run: share })
  const opml = detail?.opml
  if (opml) {
    actions.push({ label: own ? t('导出 OPML', 'Export OPML') : t('复制 OPML', 'Copy OPML'), symbol: 'doc.on.doc', run: () => void copy(opml, t('OPML 订阅列表已复制', 'OPML subscriptions copied')) })
    actions.push({ label: t('关于 OPML', 'About OPML'), symbol: 'info.circle', run: () => Alert.alert('OPML', t('OPML 是订阅列表文件格式，可用于导入或导出信息源。', 'OPML is a file format for importing or exporting lists of sources.')) })
  }
  const complete = !own && !available.length
  const primaryDisabled = !own && (complete || busy || collection.loading)
  const menuIcon = <MenuGlyph />

  return <Page footer>
    <View style={[styles.toolbar, { marginTop: top, paddingLeft: left + backButtonInset, paddingRight: right + 16 }]}>
      <BackButton />
      <View style={styles.spacer} />
      {detail && <GlassPressable accessibilityRole="button" accessibilityState={{ disabled: primaryDisabled, busy }} disabled={primaryDisabled}
        style={({ pressed }) => [styles.primary, { backgroundColor: complete ? p.raised : p.green }, (pressed || busy) && styles.pressed]}
        onPress={own ? share : () => void subscribeAll()}>
        <Text style={[styles.primaryText, { color: complete ? p.green : '#fff' }]}>{own ? t('分享', 'Share') : complete ? t('已全部关注', 'Following all') : t('关注全部', 'Follow all')}</Text>
      </GlassPressable>}
      {actions.length > 0 && detail && <NativeMenuButton label={t('更多', 'More')} testID="native-collection-menu" actions={actions} style={styles.toolbarIcon}
        fallback={<Pressable accessibilityRole="button" accessibilityLabel={t('更多', 'More')} accessibilityState={{ expanded: menuOpen }}
          onPress={() => setMenuOpen(true)} style={({ pressed }) => [styles.toolbarIcon, pressed && styles.pressed]}>
          {menuIcon}
        </Pressable>}>
        {menuIcon}
      </NativeMenuButton>}
    </View>
    <FlatList data={data} keyExtractor={(item) => String(item.userId)}
      renderItem={({ item }) => <SubscriptionRow item={item} hideFollowAction={own} disabled={busy || collection.loading} account
        onFollowChange={(userId, hasFollow) => updateFollow(new Set([userId]), hasFollow)} />}
      ListHeaderComponent={detail ? <View>
        <View style={[styles.summary, !!detail.shareDescription && styles.summaryWithDescription]}>
          <Avatar uri={detail.avatar} name={detail.username} userId={detail.userId} size={44} />
          <View style={styles.summaryCopy}>
            <Text accessibilityRole="header" style={styles.title}>{title}</Text>
            <Text style={[styles.count, { color: p.tertiary }]}>
              {t(`共 ${data.length} 位用户`, `${formatNumber(data.length)} ${data.length === 1 ? 'account' : 'accounts'}`)}
            </Text>
          </View>
        </View>
        {!!detail.shareDescription && <Text style={[styles.description, { color: p.dark ? p.secondary : '#5d6258' }]}>{detail.shareDescription}</Text>}
        <View style={[styles.divider, { backgroundColor: p.border }]} />
      </View> : null}
      ListEmptyComponent={collection.loading ? <AccountLoading size={24} style={{ minHeight: detail ? undefined : Math.max(0, height - top - bottom - backButtonSize) }} />
        : collection.error || !detail ? <AccountRetry compact title={t('订阅列表加载失败', 'Couldn’t load subscriptions')} retry={reload} style={styles.error} />
          : <AccountEmpty variant="plain">{t('暂无订阅', 'No subscriptions yet')}</AccountEmpty>} />
    {!hasNativeMenu && <AnchoredMenu variant="profile" width={136} anchor={menuOpen ? { top: top + 37, right: 15 } : undefined}
      onClose={() => setMenuOpen(false)} actions={actions} />}
    {!!notice && <View pointerEvents="none" style={styles.noticeWrap}>
      <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.notice}>{notice}</Text>
    </View>}
  </Page>
}

const styles = StyleSheet.create({
  toolbar: { height: backButtonSize, flexDirection: 'row', alignItems: 'center', gap: 4 },
  toolbarIcon: { minWidth: 40, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  spacer: { flex: 1 },
  primary: { minHeight: 30, borderRadius: 15, paddingHorizontal: 12, paddingVertical: 4, justifyContent: 'center' },
  primaryText: { fontSize: 14, lineHeight: 22, fontWeight: '500' },
  pressed: { opacity: 0.65 },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 15, marginTop: 10, marginBottom: 16 },
  summaryWithDescription: { marginBottom: 8 },
  summaryCopy: { flex: 1, minWidth: 0 },
  title: { fontSize: 16, fontWeight: '500', lineHeight: 22 },
  count: { fontSize: 13, lineHeight: 18, marginTop: 2 },
  description: { marginHorizontal: 15, marginBottom: 16, fontSize: 14, lineHeight: 21 },
  divider: { height: StyleSheet.hairlineWidth, marginHorizontal: 15, marginBottom: 8 },
  error: { paddingTop: 80 },
  noticeWrap: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 },
  notice: { color: 'white', backgroundColor: '#000c', borderRadius: 8, overflow: 'hidden', paddingVertical: 10, paddingHorizontal: 14,
    fontSize: 14, lineHeight: 20, textAlign: 'center' },
})
