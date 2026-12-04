import { StyleSheet } from 'react-native'
import { LoginInline } from '../../components/LoginInline'
import { MainTabHeader } from '../../components/MainTabHeader'
import { Page } from '../../components/ui'
import { useI18n } from '../../lib/i18n'
import { useSession } from '../../lib/state'
import { AccountLoading } from '../../screens/AccountListStates'
import { Notifications } from '../../screens/Notifications'

export default function MessagesTab() {
  const { ready, user, requireUser } = useSession()
  const { t } = useI18n()

  if (user) return <Notifications key={user.userId} inTab />

  return <Page>
    <MainTabHeader title={t('消息', 'Messages')} />
    {ready ? <LoginInline subText={t('登录后查看你的互动消息', 'Sign in to see your notifications')}
      onPress={() => { requireUser() }} /> : <AccountLoading style={styles.loading} />}
  </Page>
}

const styles = StyleSheet.create({ loading: { flex: 1 } })
