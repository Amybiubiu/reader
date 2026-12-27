import { Image } from 'expo-image'
import type { ReactNode } from 'react'
import { Pressable, StyleSheet, View, type DimensionValue } from 'react-native'
import { useI18n } from '../lib/i18n'
import { usePalette } from '../lib/state'
import { Text } from './ui'

const titleLines = ['85%', '60%'] as const
const bodyLines = [['100%', '95%', '88%', '92%', '75%'], ['90%', '85%', '78%']] as const

export function ArticleDetailSkeleton({ title, metadata }: { title?: ReactNode; metadata?: ReactNode }) {
  const p = usePalette()
  const fill = p.dark ? '#ffffff20' : '#11111116'
  return <View>
    {title ?? <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.titleLines}>
      {titleLines.map((width) => <Placeholder key={width} width={width} height={18} color={fill} />)}
    </View>}
    {metadata ?? <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.metadata}>
      <Placeholder width={68} height={11} color={fill} /><Placeholder width={72} height={11} color={fill} />
    </View>}
    <ArticleBodySkeleton />
  </View>
}

export function ArticleBodySkeleton() {
  const { t } = useI18n()
  const p = usePalette()
  const fill = p.dark ? '#ffffff20' : '#11111116'
  return <View testID="article-body-placeholder" accessible accessibilityRole="progressbar"
    accessibilityLabel={t('正在加载文章', 'Loading article')} style={styles.bodyLines}>
    {bodyLines.map((group, index) => <View key={index} style={styles.paragraph}>
      {group.map((width) => <Placeholder key={width} width={width} height={13} color={fill} />)}
    </View>)}
  </View>
}

function Placeholder({ width, height, color }: { width: DimensionValue; height: number; color: string }) {
  return <View style={[styles.line, { width, height, backgroundColor: color }]} />
}

export function ArticleDetailError({ label, action }: {
  label: string
  action?: { label: string; onPress: () => void }
}) {
  const p = usePalette()
  return <View style={styles.error}>
    <Image source={require('../../assets/reed/icons/article-unavailable.svg')} contentFit="contain" style={styles.errorIcon} />
    <Text accessibilityRole="alert" style={[styles.errorText, { color: p.dark ? p.secondary : '#5e5e58' }]}>{label}</Text>
    {action && <Pressable accessibilityRole="button" onPress={action.onPress} hitSlop={8}>
      <Text style={[styles.retry, { color: p.link }]}>{action.label}</Text>
    </Pressable>}
  </View>
}

const styles = StyleSheet.create({
  line: { borderRadius: 4 },
  titleLines: { gap: 8, paddingTop: 3, paddingBottom: 10 },
  metadata: { height: 32, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  bodyLines: { gap: 26, paddingTop: 7, paddingBottom: 12 },
  paragraph: { gap: 14 },
  error: { paddingTop: 120, paddingHorizontal: 28, alignItems: 'center', gap: 16 },
  errorIcon: { width: 36, height: 36 },
  errorText: { fontSize: 15, lineHeight: 22, textAlign: 'center' },
  retry: { fontSize: 15, lineHeight: 23 },
})
