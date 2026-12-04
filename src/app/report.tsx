import { useLocalSearchParams } from 'expo-router'
import { FeedbackForm } from '../screens/FeedbackForm'
export default function Report() {
  const { articleId, commentId, userId } = useLocalSearchParams<{ articleId?: string; commentId?: string; userId?: string }>()
  return <FeedbackForm articleId={articleId} commentId={commentId} userId={userId} />
}
