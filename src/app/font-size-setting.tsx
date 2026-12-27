import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { canRenderNativeArticleText, NativeArticleText } from '../components/NativeArticleText'
import { SettingsChoice, SettingsForm, SettingsSection } from '../components/SettingsForm'
import { Text } from '../components/ui'
import { useI18n } from '../lib/i18n'
import { appearancePalette, readingFontStyle, readingMetrics, readingSizes, readingSpacingOptions, readingTextStyle,
  readingTitleStyle, useReadingPreferences, useReadingSerifFonts } from '../lib/reading-preferences'
import { formatReadingSentences } from '../lib/reading-sentences'
import { usePalette, useSession } from '../lib/state'

export default function ReadingSettings() {
  const { fontSize, setFontSize } = useSession()
  const { preferences, setPreference } = useReadingPreferences()
  const p = usePalette()
  const { locale, t } = useI18n()
  const system = appearancePalette('system', p)
  const light = appearancePalette('light', p)
  const dark = appearancePalette('dark', p)
  const yellow = appearancePalette('paper', p)
  const sample = p
  const font = readingFontStyle(preferences, locale === 'en' ? 'serif' : undefined)
  const serifFonts = useReadingSerifFonts(font === 'serif', locale === 'zh-CN')
  const typography = readingTextStyle(font, locale, serifFonts)
  const size = readingSizes[fontSize]
  const { lineHeight, paragraphSpacing, margin } = readingMetrics(preferences, size)
  const paragraphs = [
    t('天色放晴，河面有了微光。几只水鸟掠过芦苇，飞向河湾。',
      'The sky clears and the river begins to gleam. Waterbirds skim the reeds and turn toward the bend.'),
    t('我放慢脚步，沿着河岸走了一会儿。风里还是清晨的凉意。',
      'I slow my steps and walk along the bank awhile. The breeze still carries the chill of morning.'),
  ].map((paragraph) => preferences.sentences === 'sentence' ? formatReadingSentences(paragraph) : paragraph)
  const nativePreview = canRenderNativeArticleText(font)
  const waitingForSerif = serifFonts.latin === undefined || serifFonts.chinese === undefined
  const [previewMeasured, setPreviewMeasured] = useState(false)
  const showNativePreview = nativePreview && !waitingForSerif && previewMeasured
  const spacingOptions = readingSpacingOptions(t)

  return <SettingsForm testID="reading-appearance-form">
    <View style={[styles.preview, { backgroundColor: sample.background, borderColor: sample.border, paddingHorizontal: margin }]}
      testID="reading-settings-preview">
      <Text accessibilityRole="header" dynamicTypeRamp="title3" style={[styles.previewTitle,
        readingTitleStyle(font, locale, /\p{Script=Han}/u.test(t('河岸清晨', 'Morning by the River')), serifFonts), {
          color: sample.foreground, fontSize: size + 2, lineHeight: (size + 2) * 1.4,
        }]}>{t('河岸清晨', 'Morning by the River')}</Text>
      <View style={styles.previewText}>
        {!showNativePreview && paragraphs.map((paragraph, index) => <Text key={paragraph} style={[typography, {
          color: sample.foreground, fontSize: size, lineHeight, marginTop: index ? paragraphSpacing : 0,
        }]}>{paragraph}</Text>)}
        {nativePreview && !waitingForSerif && <View style={showNativePreview ? undefined : styles.measurePreview}
          accessibilityElementsHidden={!showNativePreview} pointerEvents={showNativePreview ? 'auto' : 'none'}>
          <NativeArticleText text={paragraphs.join('\n\n')} color={sample.foreground} size={size} lineHeight={lineHeight}
            paragraphSpacing={paragraphSpacing} language={locale} fontStyle={font}
            latinSerifLoaded={serifFonts.latin === true} chineseSerifLoaded={serifFonts.chinese === true}
            selectable={false} onHeight={() => setPreviewMeasured(true)} />
        </View>}
      </View>
    </View>
    <SettingsSection title={t('外观', 'Appearance')}>
      <SettingsChoice label={t('应用背景', 'App Background')} identifier="appearance" value={preferences.appearance}
        onChange={(value) => setPreference('appearance', value)} options={[
          { value: 'system', label: t('跟随系统', 'System'), swatch: system.background },
          { value: 'light', label: t('亮色', 'Light'), swatch: light.background },
          { value: 'dark', label: t('暗色', 'Dark'), swatch: dark.background },
          { value: 'paper', label: t('淡黄色', 'Pale Yellow'), swatch: yellow.background },
        ]} />
      <SettingsChoice label={t('字体', 'Font')} identifier="font-style" value={font}
        onChange={(value) => setPreference('fontStyle', value)} options={[
          { value: 'serif', label: t('衬线体', 'Serif') },
          { value: 'sans', label: t('非衬线体', 'Sans Serif') },
          { value: 'sans-light', label: t('非衬线细体', 'Light Sans Serif') },
        ]} />
    </SettingsSection>
    <SettingsSection title={t('排版', 'Layout')}>
      <SettingsChoice label={t('字体大小', 'Text Size')} identifier="size" value={fontSize} onChange={setFontSize} options={[
        { value: 'small', label: t('小', 'Small') }, { value: 'medium', label: t('中', 'Medium') },
        { value: 'large', label: t('大', 'Large') },
      ]} />
      <SettingsChoice label={t('断句', 'Sentence Flow')} identifier="sentences" value={preferences.sentences}
        onChange={(value) => setPreference('sentences', value)} options={[
          { value: 'paragraph', label: t('随段落', 'By Paragraph') }, { value: 'sentence', label: t('逐句换行', 'One Per Line') },
        ]} />
      <SettingsChoice label={t('行距', 'Line Spacing')} identifier="lines" value={preferences.lines}
        onChange={(value) => setPreference('lines', value)} options={spacingOptions} />
      <SettingsChoice label={t('段距', 'Paragraph Spacing')} identifier="paragraphs" value={preferences.paragraphs}
        onChange={(value) => setPreference('paragraphs', value)} options={spacingOptions} />
      <SettingsChoice label={t('左右边距', 'Side Margins')} identifier="margins" value={preferences.margins}
        onChange={(value) => setPreference('margins', value)} options={[
          { value: 'narrow', label: t('窄', 'Narrow') }, { value: 'standard', label: t('默认', 'Default') },
          { value: 'wide', label: t('宽', 'Wide') },
        ]} />
    </SettingsSection>
    <SettingsSection title={t('翻译', 'Translation')}>
      <SettingsChoice label={t('网页翻译显示', 'Webpage Translation')} identifier="translation-display" value={preferences.translationDisplay}
        onChange={(value) => setPreference('translationDisplay', value)} options={[
          { value: 'bilingual', label: t('双语对照', 'Bilingual') }, { value: 'translation', label: t('仅译文', 'Translation Only') },
        ]} />
    </SettingsSection>
  </SettingsForm>
}

const styles = StyleSheet.create({
  preview: { paddingVertical: 18, borderRadius: 14, borderCurve: 'continuous', borderWidth: StyleSheet.hairlineWidth },
  previewTitle: { fontWeight: '600' },
  previewText: { marginTop: 6 },
  measurePreview: { position: 'absolute', left: 0, right: 0, top: 0, opacity: 0 },
})
