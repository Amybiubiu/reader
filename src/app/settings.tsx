import { router } from 'expo-router'
import { useRef, useState } from 'react'
import { Alert, StyleSheet, View } from 'react-native'
import { SettingsChoice, SettingsForm, SettingsLink, SettingsSection, settingsBackground } from '../components/SettingsForm'
import { openUrl } from '../components/ui'
import { isOfflineReadingSupported, openReadingStore } from '../learning/store'
import { api, assertSuccess, message, origin } from '../lib/api'
import { useI18n } from '../lib/i18n'
import { appearancePalette, useReadingPreferences } from '../lib/reading-preferences'
import { usePalette, useSession } from '../lib/state'
import { AccountLoading } from '../screens/AccountListStates'

export default function Settings() {
  const { user, signOut } = useSession()
  const { preferences, setPreference } = useReadingPreferences()
  const { locale, preference, t } = useI18n()
  const p = usePalette()
  const operation = useRef(false)
  const [pending, setPending] = useState<'delete-account' | 'clear-progress'>()

  async function removeAccount() {
    if (operation.current) return
    operation.current = true
    setPending('delete-account')
    try {
      assertSuccess(await api('/auth/deleteAccount', { method: 'POST' }))
      await signOut(true)
      router.back()
    } catch (error) { Alert.alert(message(error, locale)) }
    finally { operation.current = false; setPending(undefined) }
  }

  function confirmDeletion() {
    Alert.alert(t('注销账号', 'Delete Account'), t('注销后无法恢复，请确认是否继续。', 'Deleting your account is permanent. Do you want to continue?'),
      [
        { text: t('取消', 'Cancel'), style: 'cancel' },
        { text: t('继续注销', 'Continue'), style: 'destructive', onPress: () => Alert.alert(t('确认注销账号？', 'Delete your account?'), undefined, [
          { text: t('取消', 'Cancel'), style: 'cancel' },
          { text: t('注销', 'Delete Account'), style: 'destructive', onPress: () => void removeAccount() },
        ]) },
      ],
    )
  }

  async function clearProgress() {
    if (operation.current) return
    operation.current = true
    setPending('clear-progress')
    try {
      const store = await openReadingStore()
      store.clearReadingProgress()
      Alert.alert(t('已清除阅读进度', 'Reading Progress Cleared'))
    } catch (error) {
      Alert.alert(t('清除阅读进度失败', 'Couldn’t Clear Reading Progress'), message(error, locale))
    } finally {
      operation.current = false
      setPending(undefined)
    }
  }

  function confirmClearProgress() {
    Alert.alert(t('清除阅读进度？', 'Clear Reading Progress?'),
      t('这会永久清除本机所有文章的阅读位置、完成状态、累计时长和阅读打卡记录。',
        'This permanently clears reading positions, completion status, reading time, and reading check-ins on this device.'), [
        { text: t('取消', 'Cancel'), style: 'cancel' },
        { text: t('清除', 'Clear'), style: 'destructive', onPress: () => void clearProgress() },
      ])
  }

  const language = preference === 'system' ? t('跟随系统', 'Follow System') : preference === 'en' ? 'English' : '简体中文'
  const yellow = appearancePalette('paper', p)

  return <View style={[styles.screen, { backgroundColor: settingsBackground(p) }]}>
    <SettingsForm disabled={!!pending} testID="settings-form">
      <SettingsSection title={t('偏好设置', 'Preferences')}>
        <SettingsChoice label={t('应用背景', 'App Background')} identifier="app-appearance" value={preferences.appearance}
          onChange={(value) => setPreference('appearance', value)} options={[
            { value: 'system', label: t('跟随系统', 'System') },
            { value: 'paper', label: t('淡黄色', 'Pale Yellow'), swatch: yellow.background },
          ]} />
        <SettingsLink testID="settings-language" label={t('语言', 'Language')} detail={language} icon="globe-outline"
          onPress={() => router.push('/language-setting')} />
        <SettingsLink testID="settings-reading" label={t('阅读外观与排版', 'Reading & Appearance')} icon="book-outline"
          onPress={() => router.push('/font-size-setting')} />
      </SettingsSection>
      {isOfflineReadingSupported && <SettingsSection title={t('阅读数据', 'Reading Data')}>
        <SettingsLink testID="settings-clear-reading-progress" label={t('清除阅读进度', 'Clear Reading Progress')}
          destructive onPress={confirmClearProgress} />
      </SettingsSection>}
      <SettingsSection title={t('帮助', 'Support')}>
        <SettingsLink label={t('意见反馈', 'Send Feedback')} icon="chatbubble-ellipses-outline" onPress={() => router.push('/feedback')} />
        <SettingsLink label={t('关于芦苇', 'About Reed')} icon="information-circle-outline" onPress={() => router.push('/appinfo')} />
      </SettingsSection>
      <SettingsSection title={t('协议与隐私', 'Terms & Privacy')}>
        <SettingsLink label={t('用户协议', 'Terms of Use')} onPress={() => openUrl(origin + '/reed/protocol/user', locale)} />
        <SettingsLink label={t('隐私政策', 'Privacy Policy')} onPress={() => openUrl(origin + '/reed/protocol/privacy', locale)} />
      </SettingsSection>
      {!!user && <SettingsSection title={t('账号', 'Account')}>
        <SettingsLink label={t('注销账号', 'Delete Account')} destructive onPress={confirmDeletion} />
      </SettingsSection>}
    </SettingsForm>
    {pending && <AccountLoading style={[StyleSheet.absoluteFillObject, { backgroundColor: p.background + 'bb' }]}
      label={pending === 'delete-account' ? t('正在注销账号', 'Deleting account') : t('正在清除阅读进度', 'Clearing reading progress')} />}
  </View>
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
})
