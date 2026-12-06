import { Stack, useIsFocused } from 'expo-router'
import { Page } from '../components/ui'
import { useI18n } from '../lib/i18n'
import { ForYou } from '../screens/ForYou'

export default function Topics() {
  const { t } = useI18n()
  const visible = useIsFocused()
  return <Page>
    <Stack.Screen options={{ title: t('主题订阅', 'Topics') }} />
    <ForYou visible={visible} scrollToTop={0} />
  </Page>
}
