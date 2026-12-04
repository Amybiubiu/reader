import { Redirect } from 'expo-router'

export default function FollowRedirect() {
  return <Redirect href={{ pathname: '/', params: { homeTab: 'follow' } }} />
}
