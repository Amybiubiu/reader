import { useLocalSearchParams } from 'expo-router'
import { useSession } from '../lib/state'
import { Profile } from '../screens/Profile'

export default function My() {
  const { tab } = useLocalSearchParams<{ tab?: string }>()
  const { user } = useSession()
  return <Profile key={user?.userId ?? 'guest'} mine initialTab={tab} />
}
