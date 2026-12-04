import { router } from 'expo-router'
import { useRef, useState } from 'react'
import { Alert, StyleSheet, View } from 'react-native'
import { SettingsChoice, SettingsForm, SettingsLink, SettingsSection, settingsBackground } from '../components/SettingsForm'
import { openUrl } from '../components/ui'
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
  const [deleting, setDeleting] = useState(false)

  async function removeAccount() {
    if (operation.current) return
    operation.current = true
    setDeleting(true)
    try {
      assertSuccess(await api('/auth/deleteAccount', { method: 'POST' }))
      await signOut(true)
      router.back()
    } catch (error) { Alert.alert(message(error, locale)) }
    finally { operation.current = false; setDeleting(false) }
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

  const language = preference === 'system' ? t('跟随系统', 'Follow System') : preference === 'en' ? 'English' : '简体中文'
  const yellow = appearancePalette('paper', p)

  return <View style={[styles.screen, { backgroundColor: settingsBackground(p) }]}>
    <SettingsForm disabled={deleting} testID="settings-form">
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
    {deleting && <AccountLoading style={[StyleSheet.absoluteFillObject, { backgroundColor: p.background + 'bb' }]} label={t('正在注销账号', 'Deleting account')} />}
  </View>
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
})
