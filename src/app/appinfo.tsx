import { Image } from 'expo-image'
import { Stack } from 'expo-router'
import { View } from 'react-native'
import { MenuRow, Page, Text, openUrl } from '../components/ui'
import { origin } from '../lib/api'
import { useI18n } from '../lib/i18n'
import { usePalette } from '../lib/state'

export default function AppInfo() {
  const p = usePalette()
  const { t, locale } = useI18n()
  return <Page footer>
    <Stack.Screen options={{ title: t('关于芦苇', 'About Reed') }} />
    <View style={{ alignItems: 'center', paddingVertical: 26, gap: 9 }}>
      <Image source={require('../../assets/reed/icon.png')} style={{ width: 76, height: 76, borderRadius: 17 }} />
      <Text accessibilityRole="header" dynamicTypeRamp="title2" style={{ fontSize: 24, fontWeight: '700' }}>{t('芦苇', 'Reed')}</Text>
      <Text dynamicTypeRamp="footnote" style={{ color: p.secondary }}>1.0.0</Text>
    </View>
    <MenuRow title={t('官网', 'Website')} onPress={() => openUrl(origin, locale)} />
    <MenuRow title={t('用户协议', 'Terms of Use')} onPress={() => openUrl(origin + '/reed/protocol/user', locale)} />
    <MenuRow title={t('隐私政策', 'Privacy Policy')} onPress={() => openUrl(origin + '/reed/protocol/privacy', locale)} />
  </Page>
}
