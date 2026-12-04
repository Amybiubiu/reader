import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { usePalette } from '../lib/state'
import { Text } from './ui'

export function MainTabHeader({ title, trailing }: { title: string; trailing?: ReactNode }) {
  const { top, left, right } = useSafeAreaInsets()
  const p = usePalette()
  return <View style={[styles.bar, {
    paddingTop: top, paddingLeft: 16 + left, paddingRight: 16 + right, borderBottomColor: p.border,
  }]}>
    <View style={styles.row}>
      <Text accessibilityRole="header" dynamicTypeRamp="headline" style={styles.title}>{title}</Text>
      {trailing}
    </View>
  </View>
}

const styles = StyleSheet.create({
  bar: { borderBottomWidth: StyleSheet.hairlineWidth },
  row: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { flex: 1, fontSize: 18, fontWeight: '600' },
})
