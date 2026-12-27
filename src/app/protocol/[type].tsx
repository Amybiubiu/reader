import { Stack, useLocalSearchParams } from 'expo-router'
import RenderHTML from 'react-native-render-html'
import { ScrollView, StyleSheet, useWindowDimensions } from 'react-native'
import { Page } from '../../components/ui'
import { usePalette } from '../../lib/state'
import { defaultProtocol, protocols } from '../../content/protocols'
import { useI18n } from '../../lib/i18n'

export default function Protocol() {
  const { type } = useLocalSearchParams<{ type?: string }>()
  const { t } = useI18n()
  const p = usePalette()
  const { width } = useWindowDimensions()
  const protocol = protocols[type || ''] || defaultProtocol
  const contentWidth = Math.max(0, width - 32)

  return <Page footer>
    <Stack.Screen options={{ title: protocol.title || t('协议', 'Terms') }} />
    <ScrollView contentContainerStyle={styles.content}>
      <RenderHTML
        contentWidth={contentWidth}
        source={{ html: protocol.content }}
        baseStyle={{ color: p.foreground, fontSize: 15, lineHeight: 24 }}
        tagsStyles={{
          h1: { fontSize: 24, lineHeight: 32, marginBottom: 18, color: p.foreground },
          h2: { fontSize: 19, lineHeight: 27, marginTop: 18, marginBottom: 8, color: p.foreground },
          h3: { fontSize: 17, lineHeight: 25, marginTop: 14, marginBottom: 6, color: p.foreground },
          p: { marginTop: 0, marginBottom: 10 },
          li: { marginBottom: 6 },
          a: { color: p.link },
          table: { borderWidth: StyleSheet.hairlineWidth, borderColor: p.border },
          th: { fontWeight: '700' },
          td: { padding: 6, borderWidth: StyleSheet.hairlineWidth, borderColor: p.border },
        }}
      />
    </ScrollView>
  </Page>
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 32 },
})
