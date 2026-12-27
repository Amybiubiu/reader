import { Stack, router } from 'expo-router'
import RenderHTML from 'react-native-render-html'
import { Alert, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native'
import { Page, Text } from '../components/ui'
import { api, assertSuccess, message } from '../lib/api'
import { useI18n } from '../lib/i18n'
import { usePalette, useSession } from '../lib/state'
import { protocols } from '../content/protocols'
import { useRef, useState } from 'react'

export default function DeleteAccount() {
  const { locale, t } = useI18n()
  const p = usePalette()
  const { width } = useWindowDimensions()
  const { user, signOut } = useSession()
  const [agreed, setAgreed] = useState(false)
  const [busy, setBusy] = useState(false)
  const working = useRef(false)
  const protocol = protocols.deleteAccount

  async function remove() {
    if (!user || !agreed || working.current) return
    working.current = true
    setBusy(true)
    try {
      assertSuccess(await api('/auth/deleteAccount', { method: 'POST' }))
      await signOut(true)
      router.replace('/')
    } catch (error) {
      Alert.alert(t('注销失败', 'Couldn’t delete account'), message(error, locale))
    } finally {
      working.current = false
      setBusy(false)
    }
  }

  return <Page footer>
    <Stack.Screen options={{ title: protocol.title }} />
    <ScrollView contentContainerStyle={styles.content}>
      <RenderHTML contentWidth={Math.max(0, width - 32)} source={{ html: protocol.content }}
        baseStyle={{ color: p.foreground, fontSize: 15, lineHeight: 24 }}
        tagsStyles={{ h1: { fontSize: 24, lineHeight: 32, marginBottom: 18, color: p.foreground },
          h2: { fontSize: 19, lineHeight: 27, marginTop: 18, marginBottom: 8, color: p.foreground },
          p: { marginTop: 0, marginBottom: 10 }, li: { marginBottom: 6 } }} />
      <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: agreed, disabled: busy }} disabled={busy}
        onPress={() => setAgreed((value) => !value)} style={styles.agreement}>
        <View style={[styles.checkbox, { borderColor: agreed ? p.green : p.tertiary, backgroundColor: agreed ? p.green : 'transparent' }]}>
          {agreed && <Text style={styles.check}>✓</Text>}
        </View>
        <Text style={styles.agreementText}>{t('我已阅读并确认注销账号', 'I have read and want to delete my account')}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityState={{ disabled: !agreed || busy, busy }} disabled={!agreed || busy}
        onPress={() => void remove()} style={[styles.deleteButton, { backgroundColor: p.danger }, (!agreed || busy) && styles.disabled]}>
        <Text style={styles.deleteText}>{busy ? t('注销中…', 'Deleting…') : t('确认注销账号', 'Delete account')}</Text>
      </Pressable>
    </ScrollView>
  </Page>
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 32 },
  agreement: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 18, minHeight: 44 },
  checkbox: { width: 22, height: 22, borderWidth: 1.5, borderRadius: 5, alignItems: 'center', justifyContent: 'center' },
  check: { color: '#fff', fontSize: 16, lineHeight: 20, fontWeight: '700' },
  agreementText: { flex: 1, fontSize: 14, lineHeight: 20 },
  deleteButton: { minHeight: 48, marginTop: 14, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  deleteText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  disabled: { opacity: 0.45 },
})
