import { Image } from 'expo-image'
import { Stack, router } from 'expo-router'
import { useState } from 'react'
import { Alert, Linking, Modal, Pressable, StyleSheet, View } from 'react-native'
import { MenuRow, Page, Text, openUrl } from '../components/ui'
import { api, origin } from '../lib/api'
import { useI18n } from '../lib/i18n'
import { usePalette } from '../lib/state'

const appStoreUrl = 'https://apps.apple.com/app/id6756805406'
const icpFiling = '浙ICP备2025150892号-1A'
const currentVersion = '1.0.0'

export default function AppInfo() {
  const p = usePalette()
  const { t, locale } = useI18n()
  const [contactOpen, setContactOpen] = useState(false)

  function openExternal(value: string) {
    void Linking.openURL(value).catch(() => {})
  }

  async function checkForUpdate() {
    try {
      const result = await api<{ version?: string; description?: string; downloadUrl?: string }>('/jina/app/version')
      if (!result.version || compareVersions(result.version, currentVersion) <= 0) {
        Alert.alert(t('已是最新版本', 'You are up to date'), t(`当前版本 ${currentVersion}`, `Current version ${currentVersion}`))
        return
      }
      Alert.alert(t(`发现新版本 v${result.version}`, `Version ${result.version} is available`), result.description || t('建议更新到最新版本', 'Update to the latest version for the newest improvements'), [
        { text: t('稍后再说', 'Later'), style: 'cancel' },
        { text: t('立即更新', 'Update now'), onPress: () => openExternal(result.downloadUrl || appStoreUrl) },
      ])
    } catch (error) {
      Alert.alert(t('检查更新失败', 'Update check failed'), error instanceof Error ? error.message : t('请稍后重试', 'Please try again later'))
    }
  }

  return <Page footer>
    <Stack.Screen options={{ title: t('关于芦苇', 'About Reed') }} />
    <View style={styles.header}>
      <Image source={require('../../assets/reed/icon.png')} style={styles.icon} />
      <Text accessibilityRole="header" dynamicTypeRamp="title2" style={styles.name}>{t('芦苇', 'Reed')}</Text>
      <Text dynamicTypeRamp="footnote" style={{ color: p.secondary }}>1.0.0</Text>
    </View>
    <MenuRow title={t('官网', 'Website')} onPress={() => openUrl(origin, locale)} />
    <MenuRow title={t('检查更新', 'Check for Updates')} onPress={() => void checkForUpdate()} />
    <MenuRow title={t('在 App Store 给我们好评', 'Rate Reed on the App Store')} onPress={() => openExternal(appStoreUrl + '?action=write-review')} />
    <MenuRow title={t('联系我们', 'Contact Us')} onPress={() => setContactOpen(true)} />
    <MenuRow title={t('用户协议', 'Terms of Use')} onPress={() => router.push('/protocol/user')} />
    <MenuRow title={t('隐私政策', 'Privacy Policy')} onPress={() => router.push('/protocol/privacy')} />
    <MenuRow title={t('备案信息', 'ICP Filing')} detail={icpFiling} onPress={() => openExternal('https://beian.miit.gov.cn/')} />
    <Modal visible={contactOpen} transparent animationType="fade" onRequestClose={() => setContactOpen(false)}>
      <Pressable style={styles.overlay} onPress={() => setContactOpen(false)}>
        <Pressable style={[styles.contactCard, { backgroundColor: p.background }]} onPress={() => {}}>
          <Text accessibilityRole="header" style={styles.contactTitle}>{t('联系我们', 'Contact Us')}</Text>
          <Text style={[styles.contactLabel, { color: p.secondary }]}>{t('邮箱地址', 'Email')}</Text>
          <Text accessibilityRole="link" onPress={() => openExternal('mailto:support@reeddaily.com')} style={[styles.email, { color: p.link }]}>support@reeddaily.com</Text>
          <Text style={[styles.contactLabel, { color: p.secondary }]}>{t('扫码添加微信（备注：芦苇）', 'Scan to add Reed on WeChat')}</Text>
          <Image source={require('../../assets/reed/contact-wechat.jpg')} style={styles.qr} contentFit="contain" />
          <Pressable accessibilityRole="button" onPress={() => setContactOpen(false)} style={[styles.close, { backgroundColor: p.raised }]}>
            <Text>{t('知道了', 'Done')}</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  </Page>
}

const styles = StyleSheet.create({
  header: { alignItems: 'center', paddingVertical: 26, gap: 9 },
  icon: { width: 76, height: 76, borderRadius: 17 },
  name: { fontSize: 24, fontWeight: '700' },
  overlay: { flex: 1, backgroundColor: '#0008', justifyContent: 'center', padding: 24 },
  contactCard: { borderRadius: 16, padding: 22, alignItems: 'center', gap: 10 },
  contactTitle: { fontSize: 20, fontWeight: '700', marginBottom: 4 },
  contactLabel: { alignSelf: 'stretch', fontSize: 13, lineHeight: 18, marginTop: 8 },
  email: { alignSelf: 'stretch', fontSize: 15, lineHeight: 22 },
  qr: { width: 190, height: 190, marginVertical: 4 },
  close: { minHeight: 42, minWidth: 120, paddingHorizontal: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginTop: 6 },
})

function compareVersions(left: string, right: string) {
  const a = left.split('.').map((part) => Number(part) || 0)
  const b = right.split('.').map((part) => Number(part) || 0)
  const length = Math.max(a.length, b.length)
  for (let index = 0; index < length; index += 1) {
    if ((a[index] || 0) !== (b[index] || 0)) return (a[index] || 0) > (b[index] || 0) ? 1 : -1
  }
  return 0
}
