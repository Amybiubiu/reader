import { GlassPressable } from '../components/GlassControl'
import { useEffect, useState } from 'react'
import { ActivityIndicator, Modal, Pressable, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useReduceMotion } from '../components/AnchoredMenu'
import { Icon, Text } from '../components/ui'
import { api, assertSuccess, message } from '../lib/api'
import { usePalette } from '../lib/state'
import { useI18n } from '../lib/i18n'

type RatingResult = { result?: { myRating?: number }; myRating?: number }
const scores = [1, 2, 3, 4, 5]

function ratingOrZero(value?: number) {
  return typeof value === 'number' && value >= 1 && value <= 5 ? value : 0
}

export function ProfileRating({ userId, rating, onClose, onSave }: {
  userId: number; rating?: number; onClose: () => void; onSave: (rating: number) => void
}) {
  const { locale, t, formatNumber } = useI18n()
  const p = usePalette()
  const { bottom } = useSafeAreaInsets()
  const reduced = useReduceMotion()
  const [score, setScore] = useState(() => ratingOrZero(rating))
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<unknown>()

  useEffect(() => {
    const controller = new AbortController()
    void api<RatingResult>('/profile/rating', { params: { userId }, signal: controller.signal }).then((data) => {
      assertSuccess(data)
      if (!controller.signal.aborted) setScore(ratingOrZero(data?.result?.myRating ?? data?.myRating))
    }).catch((cause) => {
      if (!controller.signal.aborted) setError(cause)
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [userId])

  async function save() {
    if (loading || saving || score < 1) return
    setSaving(true)
    setError(undefined)
    try {
      const data = await api<RatingResult>('/profile/rating', { method: 'POST', body: { userId, rating: score } })
      assertSuccess(data)
      onSave(ratingOrZero(data?.result?.myRating ?? data?.myRating) || score)
    } catch (cause) { setError(cause) }
    finally { setSaving(false) }
  }

  const dismiss = () => { if (!saving) onClose() }
  const disabled = loading || saving || score < 1
  return <Modal animationType={reduced ? 'none' : 'slide'} transparent onRequestClose={dismiss}>
    <View style={styles.backdrop} accessibilityViewIsModal>
      <Pressable accessible={false} onPress={dismiss} style={StyleSheet.absoluteFill} />
      <View style={[styles.sheet, { backgroundColor: p.background, paddingBottom: bottom + 18 }]}>
        <View style={styles.header}>
          <Text accessibilityRole="header" style={styles.title}>{t('信息源评分', 'Rate this source')}</Text>
          <GlassPressable accessibilityRole="button" accessibilityLabel={t('关闭', 'Close')} accessibilityState={{ disabled: saving }}
            disabled={saving} hitSlop={8} style={styles.close} onPress={dismiss}>
            <Icon name="close" size={22} color={p.secondary} />
          </GlassPressable>
        </View>
        <View style={[styles.rating, { borderColor: p.border }]}>
          <Text style={[styles.label, { color: p.secondary }]}>{t('我的评分', 'My rating')}</Text>
          {loading ? <View style={styles.stars}><ActivityIndicator accessibilityLabel={t('正在加载评分', 'Loading rating')} color={p.green} /></View>
            : <View style={styles.stars} accessible accessibilityRole="adjustable" accessibilityLabel={t('我的评分', 'My rating')}
              accessibilityState={{ disabled: saving }} accessibilityValue={{ min: 0, max: 5, now: score,
                text: t(`${score} 星`, `${formatNumber(score)} ${score === 1 ? 'star' : 'stars'}`) }}
              accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
              onAccessibilityAction={({ nativeEvent }) => {
                if (!saving) setScore((current) => Math.max(0, Math.min(5, current + (nativeEvent.actionName === 'increment' ? 0.5 : -0.5))))
              }}>
              {scores.map((value) => <Pressable key={value} accessible={false} disabled={saving}
                style={({ pressed }) => [styles.star, pressed && styles.pressed]}
                onPress={({ nativeEvent }) => setScore(value - (nativeEvent.locationX < 20 ? 0.5 : 0))}>
                <View pointerEvents="none">
                  <Icon name={score >= value ? 'star' : score > value - 1 ? 'star-half' : 'star'} size={32}
                    color={score > value - 1 ? '#f5a623' : '#d8d5ce'} />
                </View>
              </Pressable>)}
            </View>}
          {!!error && <Text accessibilityRole="alert" style={styles.error}>{message(error, locale)}</Text>}
        </View>
        <Pressable accessibilityRole="button" accessibilityState={{ disabled, busy: saving }} disabled={disabled}
          style={({ pressed }) => [styles.confirm, { backgroundColor: p.green }, disabled && styles.disabled, pressed && styles.pressed]}
          onPress={() => void save()}>
          <Text style={styles.confirmText}>{saving ? t('保存中...', 'Saving…') : t('确认', 'OK')}</Text>
        </Pressable>
      </View>
    </View>
  </Modal>
}

const styles = StyleSheet.create({
  backdrop: { backgroundColor: '#0009', flex: 1, justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingHorizontal: 20 },
  header: { minHeight: 48, paddingHorizontal: 28, alignItems: 'center', justifyContent: 'center' },
  title: { textAlign: 'center', fontSize: 16, fontWeight: '600' },
  close: { position: 'absolute', right: 0, width: 28, height: 34, alignItems: 'center', justifyContent: 'center' },
  rating: { alignItems: 'center', paddingTop: 26, paddingBottom: 22, borderBottomWidth: StyleSheet.hairlineWidth },
  label: { fontSize: 13, marginBottom: 12 },
  stars: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', minHeight: 40 },
  star: { width: 40, minHeight: 40, justifyContent: 'center', alignItems: 'center' },
  error: { textAlign: 'center', color: '#ba3c30', fontSize: 13, marginTop: 10 },
  confirm: { minHeight: 42, marginTop: 14, paddingVertical: 8, borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
  confirmText: { color: '#fff', fontSize: 15, fontWeight: '600' },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.65 },
})
