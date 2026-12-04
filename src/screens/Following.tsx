import { router } from 'expo-router'
import { View } from 'react-native'
import { Feed } from '../components/Feed'
import { LoginInline } from '../components/LoginInline'
import { useReaderTabBarInset } from '../components/ReedTabBar'
import { useI18n } from '../lib/i18n'
import { useSession } from '../lib/state'
import { FollowInterest, useFollowInterest } from './FollowInterest'

export function Following({
  visible, scrollToTop, contentTopInset = 0, onScrollHostChange, animateEntrance,
}: {
  visible: boolean
  scrollToTop: number
  contentTopInset?: number
  onScrollHostChange?: (tag: number | null) => void
  animateEntrance?: boolean
}) {
  const { t } = useI18n()
  const tabBarInset = useReaderTabBarInset()
  const { user, ready, requireUser } = useSession()
  const interest = useFollowInterest(user?.userId)
  if (!ready || interest.done === undefined) return null
  if (user && interest.done) return <Feed key={user.userId} kind="latest" visible={visible} scrollToTop={scrollToTop}
    contentTopInset={contentTopInset} onScrollHostChange={onScrollHostChange} animateEntrance={animateEntrance}
    emptyAction={() => router.push('/add-subscription')} />

  return <View style={{ flex: 1, paddingTop: contentTopInset, paddingBottom: tabBarInset }}>
    {!interest.done ? <FollowInterest onFinish={interest.finish} />
      : <LoginInline subText={t('登录账号，查看你关注的精彩内容', 'Sign in to see updates from the people and sources you follow')}
        onPress={() => { requireUser() }} />}
  </View>
}
