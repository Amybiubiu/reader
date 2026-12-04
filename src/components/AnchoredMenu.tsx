import MaterialIcons from '@expo/vector-icons/MaterialIcons'
import { useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, Animated, BackHandler, Easing, Platform, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native'
import { Image } from 'expo-image'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { usePalette } from '../lib/state'
import { type NativeMenuAction } from './NativeMenuButton'
import { Text } from './ui'

export type MenuAnchor = { right: number; top: number }
export type MenuAction = NativeMenuAction & { icon?: number; iconSize?: number }

export function useReduceMotion() {
  const [reduced, setReduced] = useState<boolean>()
  useEffect(() => {
    let active = true
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced)
    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (active) setReduced(enabled)
    }).catch(() => { if (active) setReduced(false) })
    return () => {
      active = false
      subscription.remove()
    }
  }, [])
  return reduced !== false
}

export function AnchoredMenu({ anchor, actions, onClose, variant = 'detail', width }: {
  anchor?: MenuAnchor
  actions: readonly MenuAction[]
  onClose: () => void
  variant?: 'detail' | 'comment' | 'profile'
  width?: number
}) {
  const p = usePalette()
  const frame = useWindowDimensions()
  const safeArea = useSafeAreaInsets()
  const reduced = useReduceMotion()
  const progress = useRef(new Animated.Value(1)).current
  const visible = !!anchor
  const plain = variant === 'comment'
  const menuWidth = Math.min(frame.width - 16, (width ?? (plain ? 128 : 184)) * Math.max(1, frame.fontScale))
  const rowHeight = Math.max(44, 20 * frame.fontScale + 18)
  const paddingVertical = 6

  useEffect(() => {
    if (!visible || reduced) {
      progress.setValue(1)
      return
    }
    progress.setValue(0)
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: 100,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web',
    })
    animation.start()
    return () => animation.stop()
  }, [progress, reduced, visible])

  useEffect(() => {
    if (!visible || Platform.OS !== 'android') return
    const back = BackHandler.addEventListener('hardwareBackPress', () => { onClose(); return true })
    return () => back.remove()
  }, [onClose, visible])

  if (!anchor) return null
  const contentHeight = rowHeight * actions.length + paddingVertical * 2
  const top = Math.max(safeArea.top + 8, Math.min(anchor.top + (variant === 'detail' ? 4 : 8), frame.height - safeArea.bottom - contentHeight - 8))
  const right = Math.max(8, Math.min(anchor.right + (variant === 'detail' ? 2 : 0), frame.width - menuWidth - 8))

  return <View style={styles.overlay}>
    <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={onClose} />
    <Animated.View accessibilityViewIsModal style={[styles.menu, {
      top, right, width: menuWidth, paddingVertical,
      backgroundColor: p.background,
      borderColor: p.dark ? '#ffffff33' : '#20242026',
      opacity: progress,
      transform: [{ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1] }) }],
    }]}>
      {actions.map((action, index) => <Pressable key={action.id ?? action.label} accessibilityRole="button" accessibilityLabel={action.label}
        disabled={action.disabled} accessibilityState={{ selected: action.selected, disabled: action.disabled }}
        style={({ pressed }) => [styles.row, {
          minHeight: rowHeight,
          opacity: action.disabled ? 0.42 : 1,
          backgroundColor: pressed || action.selected ? (p.dark ? '#ffffff14' : '#1111110b') : undefined,
        }]} onPress={() => { onClose(); action.run() }}>
        {action.icon != null ? <Image accessibilityIgnoresInvertColors source={action.icon} contentFit="contain"
          tintColor={p.dark ? p.foreground : undefined}
          style={{ width: action.iconSize ?? 19, height: action.iconSize ?? 19 }} />
          : action.symbol === 'textformat.size' && <MaterialIcons name="text-fields" size={19} color={p.foreground} accessible={false} />}
        <Text style={{ flexShrink: 1, fontSize: 15, lineHeight: 22, fontWeight: '500',
          color: action.destructive ? p.danger : p.foreground }}>{action.label}</Text>
        {plain && index < actions.length - 1 &&
          <View style={[styles.rule, { backgroundColor: p.dark ? '#ffffff24' : '#d3d3d1' }]} />}
      </Pressable>)}
    </Animated.View>
  </View>
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFillObject, zIndex: 100 },
  menu: { position: 'absolute', borderRadius: 18, borderWidth: StyleSheet.hairlineWidth,
    transformOrigin: 'right top', boxShadow: '0px 5px 20px #00000018' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 6, paddingHorizontal: 10, borderRadius: 12 },
  rule: { position: 'absolute', bottom: 0, left: 16, right: 16, height: StyleSheet.hairlineWidth },
})
