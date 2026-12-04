import { useLocalSearchParams } from 'expo-router'
import { Profile } from '../../screens/Profile'

export default function UserProfile() {
  const { id, tab } = useLocalSearchParams<{ id: string; tab?: string }>()
  return <Profile key={id} id={id} initialTab={tab} />
}
