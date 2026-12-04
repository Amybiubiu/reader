import { Children, Fragment, useState, type ReactNode } from 'react'
import { Platform, PlatformColor, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { type Palette, usePalette } from '../lib/state'
import { NativeMenuButton } from './NativeMenuButton'
import { Icon, type IconName, Text } from './ui'

const iosGroupedSurface = Platform.OS === 'ios' ? PlatformColor('secondarySystemGroupedBackground') : undefined
const iosSeparator = Platform.OS === 'ios' ? PlatformColor('separator') : undefined
const modernGroups = Platform.OS === 'ios' && Number.parseInt(String(Platform.Version), 10) >= 26

export function settingsBackground(palette: Palette) {
  // The native stack's header takes a string color. Use the same grouped background on both surfaces.
  if (palette.grouped) return palette.grouped
  if (Platform.OS === 'ios') return palette.dark ? '#000000' : '#f2f2f7'
  return palette.dark ? palette.background : palette.raised
}

export function SettingsForm({ children, disabled = false, testID }: { children: ReactNode; disabled?: boolean; testID?: string }) {
  const p = usePalette()
  const { left, right, bottom } = useSafeAreaInsets()
  return <ScrollView testID={testID} style={{ backgroundColor: settingsBackground(p) }} contentInsetAdjustmentBehavior="never"
    accessibilityElementsHidden={disabled} importantForAccessibility={disabled ? 'no-hide-descendants' : 'auto'} scrollEnabled={!disabled}
    contentContainerStyle={[styles.form, { paddingLeft: left + 16, paddingRight: right + 16, paddingBottom: bottom + 28 }]}>
    {children}
  </ScrollView>
}

export function SettingsSection({ title, children }: { title?: string; children: ReactNode }) {
  const p = usePalette()
  const rows = Children.toArray(children)
  const separator = p.grouped ? p.border : iosSeparator ?? p.border
  return <View style={styles.section}>
    {title && <Text accessibilityRole="header" dynamicTypeRamp="footnote" style={[styles.heading, { color: p.secondary }]}>{title}</Text>}
    <View style={[styles.group, { backgroundColor: p.grouped ? p.background : iosGroupedSurface ?? (p.dark ? p.raised : p.background) }]}>
      {rows.map((row, i) => <Fragment key={i}>
        {i > 0 && <View style={[styles.separator, { backgroundColor: separator }]} />}
        {row}
      </Fragment>)}
    </View>
  </View>
}

type RowContent = { label: string; detail?: string; icon?: IconName; swatch?: string; destructive?: boolean; accessory?: 'link' | 'choice' }

function RowContents({ label, detail, icon, swatch, destructive, accessory }: RowContent) {
  const p = usePalette()
  const { width, fontScale } = useWindowDimensions()
  const stackLabels = width < 355 || fontScale > 1.28
  return <View style={styles.row}>
    {icon && <Icon name={icon} size={19} color={p.secondary} />}
    <View style={[styles.copy, stackLabels && styles.stacked]}>
      <Text style={[styles.label, destructive && { color: p.danger }]}>{label}</Text>
      {detail && <View style={[styles.detail, stackLabels && styles.stackedDetail]}>
        {swatch && <View style={[styles.swatch, { backgroundColor: swatch, borderColor: p.border }]} />}
        <Text dynamicTypeRamp="subheadline" style={[styles.value, { color: p.secondary }, stackLabels && styles.stackedValue]}>{detail}</Text>
      </View>}
    </View>
    {accessory && <Icon name={accessory === 'link' ? 'chevron-forward' : 'chevron-expand-outline'} color={p.tertiary} size={14} />}
  </View>
}

export function SettingsLink({ label, detail, icon, destructive, testID, onPress }: Omit<RowContent, 'accessory' | 'swatch'> & {
  testID?: string; onPress: () => void
}) {
  return <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label}
    accessibilityValue={detail ? { text: detail } : undefined} onPress={onPress} style={({ pressed }) => pressed && styles.pressed}>
    <RowContents label={label} detail={detail} icon={icon} destructive={destructive} accessory={destructive ? undefined : 'link'} />
  </Pressable>
}

export function SettingsChoice<T extends string>({ label, identifier, value, options, onChange }: {
  label: string; identifier: string; value: T
  options: readonly { value: T; label: string; swatch?: string }[]
  onChange: (value: T) => void
}) {
  const p = usePalette()
  const [expanded, setExpanded] = useState(false)
  const choice = options.find((option) => option.value === value) ?? options[0]
  const contents = <RowContents label={label} detail={choice.label} swatch={choice.swatch} accessory="choice" />
  const testID = `reader-${identifier}`
  return <NativeMenuButton label={`${label}, ${choice.label}`} testID={testID}
    actions={options.map((option) => ({ id: option.value, label: option.label,
      selected: value === option.value, run: () => onChange(option.value) }))}
    fallback={<>
      <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label} accessibilityValue={{ text: choice.label }}
        accessibilityState={{ expanded }} onPress={() => setExpanded(!expanded)} style={({ pressed }) => pressed && styles.pressed}>
        {contents}
      </Pressable>
      {expanded && <View accessibilityRole="radiogroup" accessibilityLabel={label}
        style={[styles.expanded, { borderColor: iosSeparator ?? p.border }]}>
        {options.map((option) => <Pressable key={option.value} testID={`${testID}-${option.value}`} accessibilityRole="radio"
          accessibilityLabel={option.label} accessibilityState={{ checked: value === option.value }}
          onPress={() => { onChange(option.value); setExpanded(false) }}
          style={({ pressed }) => [styles.radio, pressed && styles.pressed]}>
          <Text style={styles.radioLabel}>{option.label}</Text>
          {option.value === value && <Icon name="checkmark" size={17} color={p.green} />}
        </Pressable>)}
      </View>}
    </>}>
    {contents}
  </NativeMenuButton>
}

const styles = StyleSheet.create({
  form: { width: '100%', maxWidth: 620, alignSelf: 'center', paddingTop: 18, gap: 23 },
  section: { gap: 7 },
  heading: { fontSize: 13, lineHeight: 18, fontWeight: '500', paddingHorizontal: 16 },
  group: { borderRadius: modernGroups ? 20 : 13, overflow: 'hidden' },
  row: { minHeight: 49, paddingVertical: 11, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 10 },
  copy: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12 },
  stacked: { flexDirection: 'column', alignItems: 'stretch', gap: 2 },
  label: { flexGrow: 1, flexShrink: 1, minWidth: 0, fontSize: 16, lineHeight: 23 },
  detail: { maxWidth: '45%', flexShrink: 1, gap: 5, minWidth: 0, flexDirection: 'row', alignItems: 'center' },
  stackedDetail: { maxWidth: '100%' },
  value: { flexShrink: 1, fontSize: 14, lineHeight: 20, textAlign: 'right' },
  stackedValue: { textAlign: 'left' },
  swatch: { width: 13, height: 13, borderRadius: 6.5, borderWidth: 1 },
  separator: { marginLeft: 16, height: StyleSheet.hairlineWidth },
  pressed: { opacity: 0.62 },
  expanded: { borderTopWidth: StyleSheet.hairlineWidth, paddingBottom: 5 },
  radio: { minHeight: 44, paddingVertical: 7, paddingHorizontal: 16, paddingLeft: 30,
    flexDirection: 'row', alignItems: 'center', gap: 8 },
  radioLabel: { flex: 1, fontSize: 15, lineHeight: 21 },
})
