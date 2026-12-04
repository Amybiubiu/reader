import { Image } from 'expo-image'
import { StyleSheet, View } from 'react-native'
import { useI18n } from '../lib/i18n'
import { usePalette } from '../lib/state'
import { GlassPressable } from './GlassControl'
import { Text } from './ui'

export function LoginInline({ subText, onPress }: { subText: string; onPress: () => void }) {
  const { t } = useI18n()
  const p = usePalette()
  return <View style={styles.screen}>
    <Image source={require('../../assets/reed/logo.png')} style={styles.logo} contentFit="contain" />
    <Text style={styles.title}>{t('欢迎登录芦苇:)', 'Welcome to Reed :)')}</Text>
    <Text style={[styles.description, { color: p.dark ? p.tertiary : '#999' }]}>{subText}</Text>
    <GlassPressable accessibilityRole="button" onPress={onPress} glassRadius={20}
      style={({ pressed }) => [styles.button, { backgroundColor: p.dark ? p.green : '#5a855a' }, pressed && { opacity: 0.85 }]}>
      <Text style={[styles.buttonText, { color: p.dark ? p.background : '#fff' }]}>{t('登录', 'Sign In')}</Text>
    </GlassPressable>
  </View>
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingBottom: 100 },
  logo: { width: 72, height: 72, borderRadius: 14, marginBottom: 20 },
  title: { fontSize: 20, fontWeight: '700', lineHeight: 28, marginBottom: 8 },
  description: { fontSize: 13, lineHeight: 19.5, textAlign: 'center', paddingHorizontal: 40, marginBottom: 28 },
  button: {
    borderRadius: 20, minHeight: 40, minWidth: 160, alignItems: 'center', justifyContent: 'center',
    boxShadow: '0px 2px 4px rgba(43, 82, 53, 0.14)',
  },
  buttonText: { fontSize: 15, fontWeight: '500' },
})
