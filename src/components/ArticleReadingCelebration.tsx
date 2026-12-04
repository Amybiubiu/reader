import { useEffect, useMemo } from 'react'
import { StyleSheet, View } from 'react-native'
import { WebView } from 'react-native-webview'
import type { ReadingCompletion } from '../learning/reading-types'
import { useI18n } from '../lib/i18n'
import { usePalette } from '../lib/state'
import { useReduceMotion } from './AnchoredMenu'
import { GlassControlSurface } from './GlassControl'
import { ReedGlyph } from './ReedGlyph'
import { Text } from './ui'

let cachedSource: { html: string } | undefined

function celebrationSource() {
  if (cachedSource) return cachedSource
  const player = require('../../assets/reed/animations/lottie-player.json') as { script: string }
  const animation = JSON.stringify(require('../../assets/reed/animations/celebrate.json')).replace(/</g, '\\u003c')
  const script = player.script.replace(/<\/script/gi, '<\\/script')
  cachedSource = { html: `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-celebration'; style-src 'unsafe-inline';">
<style>html,body,#confetti{width:100%;height:100%;margin:0;overflow:hidden;background:transparent}</style>
</head><body><div id="confetti" aria-hidden="true"></div>
<script nonce="celebration">${script}</script>
<script nonce="celebration">
  const animation = lottie.loadAnimation({
    container: document.getElementById('confetti'),
    renderer: 'svg',
    autoplay: false,
    loop: false,
    animationData: ${animation}
  });
  animation.addEventListener('complete', () => window.ReactNativeWebView?.postMessage('complete'));
  animation.setSpeed(1.2);
  animation.play();
</script></body></html>` }
  return cachedSource
}

export function ArticleReadingCelebration({ completion, bottom, onDone }: {
  completion?: ReadingCompletion
  bottom: number
  onDone: () => void
}) {
  const { t, formatNumber } = useI18n()
  const p = usePalette()
  const reduceMotion = useReduceMotion()
  const source = useMemo(() => reduceMotion ? undefined : celebrationSource(), [reduceMotion])
  useEffect(() => {
    const timeout = setTimeout(onDone, reduceMotion ? 1800 : 5800)
    return () => clearTimeout(timeout)
  }, [onDone, reduceMotion])
  const days = formatNumber(completion?.streak ?? 0)
  const title = t('今天阅读计划已完成', 'Today’s reading plan is complete')
  const streak = completion && completion.streak > 1 ? t(`连续打卡 ${days} 天`, `${days}-day reading streak`) : undefined

  return <View testID="article-reading-celebration" pointerEvents="none" style={styles.overlay}>
    {source && <View testID="article-reading-confetti" style={styles.overlay}
      accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <WebView source={source} style={styles.player} originWhitelist={['about:blank']} scrollEnabled={false}
        onShouldStartLoadWithRequest={({ url }) => url === 'about:blank'}
        onMessage={({ nativeEvent }) => { if (nativeEvent.data === 'complete') onDone() }} />
    </View>}
    <View style={[styles.captionPosition, { bottom }]}>
      <View style={[styles.caption, { backgroundColor: p.raised, borderColor: p.border }]}>
        <GlassControlSurface radius={20} interactive={false} />
        <ReedGlyph name="check" color={p.green} size={16} />
        <View>
          <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[styles.label, { color: p.foreground }]}>{title}</Text>
          {!!streak && <Text style={[styles.streak, { color: p.secondary }]}>{streak}</Text>}
        </View>
      </View>
    </View>
  </View>
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFillObject },
  player: { flex: 1, backgroundColor: 'transparent' },
  captionPosition: { position: 'absolute', left: 16, right: 16, alignItems: 'center' },
  caption: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingVertical: 9, paddingHorizontal: 14,
    borderWidth: StyleSheet.hairlineWidth, borderRadius: 20 },
  label: { fontSize: 14, fontWeight: '600' },
  streak: { fontSize: 12, marginTop: 3 },
})
