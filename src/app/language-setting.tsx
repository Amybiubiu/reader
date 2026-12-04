import { Stack } from 'expo-router'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Icon, Page, Text } from '../components/ui'
import { useI18n, type LanguagePreference } from '../lib/i18n'
import { usePalette } from '../lib/state'

export default function LanguageSetting() {
  const p = usePalette()
  const { locale, preference, setPreference, t } = useI18n()
  const { bottom, left, right } = useSafeAreaInsets()
  const background = p.dark ? p.background : p.raised
  const options: readonly { value: LanguagePreference; label: string }[] = [
    { value: 'system', label: t('跟随系统', 'Follow System') },
    { value: 'zh-CN', label: '简体中文' },
    { value: 'en', label: 'English' },
  ]
  return <Page>
    <Stack.Screen options={{ title: t('语言', 'Language'), headerStyle: { backgroundColor: background } }} />
    <ScrollView style={{ backgroundColor: background }}
      contentContainerStyle={[styles.content, { paddingBottom: bottom + 32, paddingLeft: left + 16, paddingRight: right + 16 }]}>
      <View style={[styles.group, { backgroundColor: p.dark ? p.raised : p.background }]} accessibilityRole="radiogroup">
        {options.map(({ value, label }, index) => <Pressable key={value} accessibilityRole="radio" accessibilityLabel={label}
          accessibilityLanguage={value === 'system' ? locale : value}
          accessibilityState={{ checked: preference === value }} onPress={() => setPreference(value)}
          style={({ pressed }) => [styles.row, pressed && { backgroundColor: p.dark ? '#ffffff12' : p.raised }]}>
          <Text style={styles.label}>{label}</Text>
          {preference === value && <Icon name="checkmark" color={p.green} size={19} />}
          {index < options.length - 1 && <View style={[styles.divider, { backgroundColor: p.dark ? '#ffffff16' : p.border }]} />}
        </Pressable>)}
      </View>
    </ScrollView>
  </Page>
}

const styles = StyleSheet.create({
  content: { width: '100%', maxWidth: 600, alignSelf: 'center', paddingTop: 20 },
  group: { borderRadius: 12, overflow: 'hidden' },
  row: { minHeight: 52, paddingVertical: 12, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12 },
  label: { flex: 1, minWidth: 0, fontSize: 16, lineHeight: 23, fontWeight: '500' },
  divider: { position: 'absolute', left: 16, right: 0, bottom: 0, height: StyleSheet.hairlineWidth },
})
