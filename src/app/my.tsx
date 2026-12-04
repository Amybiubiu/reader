import { useLocalSearchParams } from 'expo-router'
import { useSession } from '../lib/state'
import { Profile } from '../screens/Profile'

export default function My() {
  const { tab } = useLocalSearchParams<{ tab?: string }>()
  const { user } = useSession()
  return <Profile key={JSON.stringify([user?.userId, tab])} mine initialTab={tab} />
}
