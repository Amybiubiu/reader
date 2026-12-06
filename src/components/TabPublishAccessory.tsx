import { router } from 'expo-router'
import { Pressable, StyleSheet } from 'react-native'
import { useI18n } from '../lib/i18n'
import { usePalette, useSession } from '../lib/state'
import { ReedGlyph } from './ReedGlyph'

export function TabPublishAccessory() {
  const p = usePalette()
  const { t } = useI18n()
  const { requireUser } = useSession()

  return <Pressable accessibilityRole="button" accessibilityLabel={t('发布', 'New post')} testID="reader-publish"
    onPress={() => { if (requireUser()) router.push('/record') }}
    style={({ pressed }) => [styles.control, pressed && styles.pressed]}>
    <ReedGlyph name="add" size={28} color={p.foreground} />
  </Pressable>
}

const styles = StyleSheet.create({
  control: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.68 },
})
