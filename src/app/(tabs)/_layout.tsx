import { Tabs } from 'expo-router'
import { Platform } from 'react-native'
import { DeferredTabPreload } from '../../components/DeferredTabPreload'
import { ReedTabBar } from '../../components/ReedTabBar'
import { useI18n } from '../../lib/i18n'
import { usePalette } from '../../lib/state'

export default function MainTabs() {
  const p = usePalette()
  const { t } = useI18n()

  return <DeferredTabPreload><Tabs initialRouteName="index" tabBar={(props) => <ReedTabBar {...props} />} screenOptions={{
    headerShown: false,
    freezeOnBlur: Platform.OS !== 'web',
    sceneStyle: { backgroundColor: p.background },
  }}>
    <Tabs.Screen name="index" options={{ title: t('首页', 'Home') }} />
    <Tabs.Screen name="for-you" options={{ title: t('为你', 'Topics') }} />
    <Tabs.Screen name="messages" options={{ title: t('消息', 'Messages') }} />
    <Tabs.Screen name="follow" options={{ href: null }} />
    <Tabs.Screen name="share" options={{ href: null }} />
  </Tabs></DeferredTabPreload>
}
