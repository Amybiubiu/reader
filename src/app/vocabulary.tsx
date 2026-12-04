import { Stack } from 'expo-router'
import { useI18n } from '../lib/i18n'
import { ProfileVocabulary } from '../screens/ProfileVocabulary'

export default function VocabularyRoute() {
  const { t } = useI18n()

  return <>
    <Stack.Screen options={{ title: t('生词本', 'Vocabulary') }} />
    <ProfileVocabulary />
  </>
}
