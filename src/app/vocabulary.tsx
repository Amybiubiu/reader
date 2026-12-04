import { Stack } from 'expo-router'
import { useI18n } from '../lib/i18n'
import { PaletteProvider, useSystemPalette } from '../lib/state'
import { ProfileVocabulary } from '../screens/ProfileVocabulary'

export default function VocabularyRoute() {
  const { t } = useI18n()
  const palette = useSystemPalette()

  return <PaletteProvider palette={palette}>
    <Stack.Screen options={{
      title: t('生词本', 'Vocabulary'), fullScreenGestureEnabled: false,
      headerStyle: { backgroundColor: palette.background },
      contentStyle: { backgroundColor: palette.background },
    }} />
    <ProfileVocabulary />
  </PaletteProvider>
}
