import { useIsFocused, useNavigation } from 'expo-router'
import { useEffect, useState } from 'react'
import { MainTabHeader } from '../../components/MainTabHeader'
import { Page } from '../../components/ui'
import { useI18n } from '../../lib/i18n'
import { ForYou } from '../../screens/ForYou'

export default function ForYouTab() {
  const { t } = useI18n()
  const visible = useIsFocused()
  const navigation = useNavigation()
  const [scrollToTop, setScrollToTop] = useState(0)

  useEffect(() => {
    const tabs = navigation as typeof navigation & { addListener: (event: 'tabPress', listener: () => void) => () => void }
    return tabs.addListener('tabPress', () => {
      if (navigation.isFocused()) setScrollToTop((request) => request + 1)
    })
  }, [navigation])

  return <Page>
    <MainTabHeader title={t('为你', 'Topics')} />
    <ForYou visible={visible} scrollToTop={scrollToTop} />
  </Page>
}
