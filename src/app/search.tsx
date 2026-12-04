import { Stack } from 'expo-router'
import { StyleSheet, View } from 'react-native'
import { Page, Text } from '../components/ui'
import { useI18n } from '../lib/i18n'
import { usePalette } from '../lib/state'

export default function Search() {
  const { t } = useI18n()
  const p = usePalette()
  return <Page>
    <Stack.Screen options={{ title: t('搜索', 'Search') }} />
    <View style={styles.content} testID="search-preview">
      <Text dynamicTypeRamp="subheadline" style={[styles.pending, { color: p.secondary }]}>
        {t('搜索功能准备中', 'Search is coming soon')}
      </Text>
    </View>
  </Page>
}

const styles = StyleSheet.create({
  content: { width: '100%', alignSelf: 'center', paddingTop: 32, paddingHorizontal: 24 },
  pending: { textAlign: 'center', fontSize: 14 },
})
