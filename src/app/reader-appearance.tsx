import { useLocalSearchParams } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { GlassControlSurface, GlassPressable } from '../components/GlassControl'
import { hasNativeMenu, NativeMenuButton } from '../components/NativeMenuButton'
import { ReedGlyph } from '../components/ReedGlyph'
import { Text, back } from '../components/ui'
import { useI18n } from '../lib/i18n'
import { appearancePalette, readingFontStyle, readingSpacingOptions, useReadingPreferences,
  type ReadingFontStyle } from '../lib/reading-preferences'
import { usePalette, useSession } from '../lib/state'
import { useNativeGlass } from '../lib/useNativeGlass'

const sizeOrder = ['small', 'medium', 'large'] as const

export default function ReaderAppearance() {
  const { t } = useI18n()
  const p = usePalette()
  const glass = useNativeGlass()
  const { bottom, left, right } = useSafeAreaInsets()
  const { defaultFont } = useLocalSearchParams<{ defaultFont?: string }>()
  const { fontSize, setFontSize } = useSession()
  const { preferences, setPreference } = useReadingPreferences()
  const currentSize = sizeOrder.indexOf(fontSize)
  const selectedFont = readingFontStyle(preferences, defaultFont === 'serif' ? 'serif' : undefined)
  const spacingOptions = readingSpacingOptions(t)
  const fontOptions = [
    { value: 'serif', label: t('衬线体', 'Serif') },
    { value: 'sans', label: t('非衬线体', 'Sans Serif') },
    { value: 'sans-light', label: t('非衬线细体', 'Light Sans Serif') },
  ] satisfies Option<ReadingFontStyle>[]

  return <ScrollView testID="article-appearance-sheet" style={[styles.sheet, !glass && { backgroundColor: p.background }]}
    contentInsetAdjustmentBehavior="never" showsVerticalScrollIndicator={false}
    contentContainerStyle={[styles.content, {
      paddingBottom: Math.max(16, bottom), paddingLeft: left + 18, paddingRight: right + 18,
    }]}>
    <StatusBar style={p.dark ? 'light' : 'dark'} />
    <View style={styles.heading}>
      <Text accessibilityRole="header" dynamicTypeRamp="title3" style={styles.title}>
        {t('阅读外观', 'Reading Appearance')}
      </Text>
      <GlassPressable testID="article-appearance-close" accessibilityRole="button"
        accessibilityLabel={t('关闭', 'Close')} onPress={back}
        style={[styles.close, !glass && { backgroundColor: p.raised }]}>
        <ReedGlyph name="close" size={19} color={p.foreground} />
      </GlassPressable>
    </View>
    <View style={styles.row}>
      <Text style={styles.label}>{t('字号', 'Text Size')}</Text>
      <View style={styles.stepper}>
        {([-1, 1] as const).map((step) => {
          const destination = sizeOrder[currentSize + step]
          const disabled = destination == null
          const label = step < 0 ? t('缩小字体', 'Decrease text size') : t('放大字体', 'Increase text size')
          return <GlassPressable key={step} testID={step < 0 ? 'article-appearance-smaller' : 'article-appearance-larger'}
            accessibilityRole="button" accessibilityLabel={label}
            accessibilityValue={{ text: [t('小', 'Small'), t('中', 'Medium'), t('大', 'Large')][currentSize] }}
            accessibilityState={{ disabled }} disabled={disabled}
            onPress={() => { if (destination) setFontSize(destination) }}
            style={[styles.sizeButton, !glass && { backgroundColor: p.raised }]}>
            <Text allowFontScaling={false} style={[styles.sizeGlyph, { fontSize: step < 0 ? 15 : 23, opacity: disabled ? 0.38 : 1 }]}>
              {step < 0 ? t('小', 'A') : t('大', 'A')}
            </Text>
          </GlassPressable>
        })}
      </View>
    </View>
    <AppearanceSelector testID="article-appearance-background" title={t('应用背景', 'App Background')} value={preferences.appearance}
      options={[
        { value: 'system', label: t('跟随系统', 'System'), swatch: appearancePalette('system', p).background },
        { value: 'light', label: t('亮色', 'Light'), swatch: appearancePalette('light', p).background },
        { value: 'dark', label: t('暗色', 'Dark'), swatch: appearancePalette('dark', p).background },
        { value: 'paper', label: t('淡黄色', 'Pale Yellow'), swatch: appearancePalette('paper', p).background },
      ]} onSelect={(value) => setPreference('appearance', value)} />
    <AppearanceSelector testID="article-appearance-font" title={t('字体', 'Typeface')} value={selectedFont}
      options={fontOptions} onSelect={(value) => setPreference('fontStyle', value)} />
    <AppearanceSelector testID="article-appearance-line-spacing" title={t('行距', 'Line Spacing')} value={preferences.lines}
      options={spacingOptions} onSelect={(value) => setPreference('lines', value)} />
    <AppearanceSelector testID="article-appearance-paragraph-spacing" title={t('段距', 'Paragraph Spacing')} value={preferences.paragraphs}
      options={spacingOptions} onSelect={(value) => setPreference('paragraphs', value)} />
  </ScrollView>
}

type Option<T extends string> = { value: T; label: string; swatch?: string }

function AppearanceSelector<T extends string>({ testID, title, value, options, onSelect }: {
  testID: string
  title: string
  value: T
  options: readonly Option<T>[]
  onSelect: (value: T) => void
}) {
  const p = usePalette()
  const glass = useNativeGlass()
  const [expanded, setExpanded] = useState(false)
  const current = options.find((option) => option.value === value)
  const label = current ? `${title}, ${current.label}` : title
  const display = <View style={[styles.row, styles.selector, !glass && { backgroundColor: p.raised }]}>
    {glass && <GlassControlSurface radius={20} />}
    <Text style={styles.label}>{title}</Text>
    {!!current?.swatch && <View style={[styles.swatch, { backgroundColor: current.swatch, borderColor: p.border }]} />}
    <Text style={[styles.selection, { color: p.secondary }]}>{current?.label}</Text>
    <ReedGlyph name="forward" size={15} color={p.secondary} />
  </View>
  return <View>
    <NativeMenuButton label={label} testID={testID} actions={options.map((option) => ({
      id: option.value,
      label: option.label,
      selected: option.value === value,
      run: () => onSelect(option.value),
    }))} fallback={<Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label}
      accessibilityState={{ expanded }} onPress={() => setExpanded((open) => !open)}>
      {display}
    </Pressable>}>
      {display}
    </NativeMenuButton>
    {!hasNativeMenu && expanded && <View style={[styles.choices, { backgroundColor: p.raised }]}>
      {options.map((option) => <Pressable key={option.value} testID={`${testID}-${option.value}`}
        accessibilityRole="radio" accessibilityState={{ checked: option.value === value }}
        onPress={() => { onSelect(option.value); setExpanded(false) }}
        style={styles.option}>
        <Text>{option.label}</Text>
        {option.value === value && <ReedGlyph name="check" size={16} color={p.green} />}
      </Pressable>)}
    </View>}
  </View>
}

const styles = StyleSheet.create({
  sheet: { flex: 1 },
  content: { width: '100%', maxWidth: 600, alignSelf: 'center', paddingTop: 18, gap: 8 },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 4 },
  title: { flexShrink: 1, fontSize: 22, lineHeight: 27, fontWeight: '700' },
  close: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 48 },
  label: { flex: 1, minWidth: 0, fontSize: 16, lineHeight: 22, fontWeight: '500' },
  stepper: { flexDirection: 'row', gap: 7 },
  sizeButton: { minWidth: 46, minHeight: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  sizeGlyph: { lineHeight: 28, fontWeight: '600' },
  selector: { paddingHorizontal: 13, paddingVertical: 5, borderRadius: 20 },
  selection: { maxWidth: '50%', flexShrink: 1, fontSize: 15, lineHeight: 20, textAlign: 'right' },
  swatch: { width: 15, height: 15, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth },
  choices: { marginTop: 6, borderRadius: 14, paddingHorizontal: 13 },
  option: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 44 },
})
