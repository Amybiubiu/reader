import { BackButton, backButtonInset } from '../components/BackButton'
import { GlassPressable } from '../components/GlassControl'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Keyboard, Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { WebView, type WebViewMessageEvent } from 'react-native-webview'
import { Icon, IconButton, Page, Text, back, openUrl } from '../components/ui'
import { api, assertSuccess, message, origin } from '../lib/api'
import { useI18n, type AppLocale } from '../lib/i18n'
import { useAllowTextScaling, usePalette, useSession } from '../lib/state'
import { WithoutNativeGlass } from '../lib/useNativeGlass'

const captchaId = process.env.EXPO_PUBLIC_ALIYUN_CAPTCHA_ID || '8b929d6f91f8e86f282f0e84a47d443a'
function captchaPage(locale: AppLocale) {
  const language = locale === 'en' ? 'en' : 'zh-cn'
  return `<!doctype html><html lang="${locale}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body>
<div id="captcha"></div><script>
const post = (payload) => window.ReactNativeWebView.postMessage(JSON.stringify(payload));
function start() {
  if (!window.initAlicom4) { post({ error: 'load' }); return; }
  try {
    window.initAlicom4({ captchaId: ${JSON.stringify(captchaId).replace(/</g, '\\u003c')}, language: '${language}', product: 'bind' }, (captcha) => {
      const element = captcha.appendTo('#captcha') || captcha;
      element.onSuccess(() => {
        const result = captcha.getValidate();
        post(result ? { result } : { error: 'verification' });
      });
      element.onClose(() => post({ closed: true }));
      element.onError(() => post({ error: 'verification' }));
      element.showCaptcha();
    });
  } catch { post({ error: 'initialization' }); }
}
</script><script src="${origin}/reed/ct4.js" onload="start()" onerror="post({error:'load'})"></script></body></html>`
}

export default function Login() {
  const { t, locale, formatNumber } = useI18n()
  const captchaSource = useMemo(() => ({ html: captchaPage(locale), baseUrl: origin + '/reed/' }), [locale])
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const [agree, setAgree] = useState(false)
  const [captcha, setCaptcha] = useState(false)
  const [sending, setSending] = useState(false)
  const [signingIn, setSigningIn] = useState(false)
  const [remaining, setRemaining] = useState(0)
  const expires = useRef(0)
  const captchaActive = useRef(false)
  const p = usePalette()
  const fieldBackground = p.dark ? p.raised : '#f5f5f5'
  const hint = p.dark ? p.tertiary : '#bbb'
  const accent = p.dark ? p.green : '#5a855a'
  const allowFontScaling = useAllowTextScaling()
  const { signIn } = useSession()
  const { bottom, top, left } = useSafeAreaInsets()

  useEffect(() => {
    if (!remaining) return
    const timer = setInterval(() => setRemaining(Math.max(0, Math.ceil((expires.current - Date.now()) / 1000))), 500)
    return () => clearInterval(timer)
  }, [remaining])

  useEffect(() => {
    if (!captcha) return
    const timer = setTimeout(() => {
      captchaActive.current = false
      setCaptcha(false)
      Alert.alert(t('验证超时，请重试', 'Verification timed out. Try again.'))
    }, 120000)
    return () => clearTimeout(timer)
  }, [captcha, t])

  function closeCaptcha() {
    captchaActive.current = false
    setCaptcha(false)
  }

  async function receiveCaptcha(event: WebViewMessageEvent) {
    if (!captchaActive.current) return
    const nativeUrl = event.nativeEvent.url
    if (nativeUrl !== 'about:blank' && !nativeUrl.startsWith(origin + '/')) return
    closeCaptcha()
    try {
      const { result, closed, error } = JSON.parse(event.nativeEvent.data) as { result?: Record<string, unknown>; closed?: boolean; error?: string }
      if (closed) return
      if (!result) throw new Error(error === 'load' ? t('验证码加载失败', 'Could not load the security check')
        : error === 'initialization' ? t('验证码初始化失败', 'Could not start the security check')
          : t('验证失败，请重试', 'Verification failed. Try again.'))
      const validation = Object.fromEntries(Object.entries(result).filter(([key, value]) => key !== 'phone' && typeof value === 'string'))
      if (!validation.captcha_output) throw new Error(t('验证码结果不完整，请重试', 'Verification was incomplete. Try again.'))
      setSending(true)
      assertSuccess(await api('/auth/sendCode', { method: 'POST', body: { ...validation, captcha_id: validation.captcha_id || captchaId, phone } }))
      expires.current = Date.now() + 60000
      setRemaining(60)
    } catch (error) {
      Alert.alert(message(error, locale))
    } finally {
      setSending(false)
    }
  }

  async function login() {
    if (!agree || phone.length !== 11 || !code || signingIn) return
    setSigningIn(true)
    try {
      await signIn(phone, code)
      back()
    } catch (error) {
      Alert.alert(message(error, locale))
    } finally {
      setSigningIn(false)
    }
  }

  return <WithoutNativeGlass><Page>
    <View style={{ paddingTop: top, paddingLeft: left + backButtonInset }}>
      <BackButton />
    </View>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 24, paddingTop: 34, paddingBottom: bottom + 24 }}>
      <View style={{ marginBottom: 32, gap: 8 }}>
        <Text accessibilityRole="header" style={{ fontSize: 28, fontWeight: '600', color: p.dark ? p.foreground : '#333' }}>{t('手机号登录注册', 'Sign In with Phone')}</Text>
        <Text style={{ color: p.dark ? p.tertiary : '#999', fontSize: 14 }}>{t('限中国大陆号码', 'Mainland China numbers only')}</Text>
      </View>
      <View style={[styles.field, { backgroundColor: fieldBackground }]}>
        <TextInput allowFontScaling={allowFontScaling} accessibilityLabel={t('手机号', 'Phone Number')} value={phone} onChangeText={(value) => setPhone(value.replace(/\D/g, '').slice(0, 11))}
          inputMode="numeric" autoComplete="tel-national" placeholder={t('请输入手机号', 'Phone number')} placeholderTextColor={hint} style={[styles.input, { color: p.foreground }]} />
        {!!phone && <IconButton name="close-circle-outline" label={t('清空手机号', 'Clear Phone Number')} onPress={() => setPhone('')} />}
      </View>
      <View style={[styles.field, { backgroundColor: fieldBackground }]}>
        <TextInput allowFontScaling={allowFontScaling} accessibilityLabel={t('验证码', 'Verification Code')} value={code} onChangeText={(value) => setCode(value.replace(/\D/g, '').slice(0, 6))}
          inputMode="numeric" autoComplete="one-time-code" textContentType="oneTimeCode" placeholder={t('请输入验证码', 'Verification code')} placeholderTextColor={hint}
          style={[styles.input, { color: p.foreground }]} />
        <GlassPressable accessibilityRole="button" disabled={sending || remaining > 0 || phone.length !== 11} style={styles.send} onPress={() => {
          Keyboard.dismiss()
          captchaActive.current = true
          setCaptcha(true)
        }}>
          <Text dynamicTypeRamp="footnote" style={{ color: accent, fontSize: 14, fontWeight: '500' }}>
            {remaining ? t(`${formatNumber(remaining)}s 后重新获取`, `Resend in ${formatNumber(remaining)}s`)
              : sending ? t('发送中…', 'Sending…') : t('发送验证码', 'Send Code')}
          </Text>
        </GlassPressable>
      </View>
      <View style={styles.agree}>
        <Pressable accessibilityRole="checkbox" accessibilityLabel={t('同意用户协议和隐私政策', 'Agree to the Terms of Use and Privacy Policy')} accessibilityState={{ checked: agree }} style={{ paddingRight: 8 }} onPress={() => setAgree(!agree)}>
          <Icon name={agree ? 'checkmark-circle' : 'ellipse-outline'} size={18} color={agree ? accent : hint} />
        </Pressable>
        <Text dynamicTypeRamp="footnote" style={{ flex: 1, color: p.secondary, fontSize: 13, lineHeight: 18 }}>
          {t('我已阅读并同意「', 'I agree to the ')}
          <Text accessibilityRole="link" onPress={() => openUrl(origin + '/reed/protocol/user', locale)} style={{ color: accent }}>{t('用户协议', 'Terms of Use')}</Text>
          {t('」和「', ' and ')}
          <Text accessibilityRole="link" onPress={() => openUrl(origin + '/reed/protocol/privacy', locale)} style={{ color: accent }}>{t('隐私政策', 'Privacy Policy')}</Text>
          {t('」，未注册的手机号验证成功后将自动注册', '. Verifying a new phone number creates an account automatically.')}
        </Text>
      </View>
      <GlassPressable accessibilityRole="button" onPress={() => void login()} disabled={!agree || phone.length !== 11 || !code || signingIn}
        style={[styles.login, { backgroundColor: agree ? accent : p.dark ? p.raised : '#b8b8b8' }]}>
        <Text style={{ color: p.dark ? agree ? p.background : p.tertiary : '#fff', fontSize: 16, fontWeight: '600' }}>{signingIn ? t('登录中…', 'Signing In…') : t('登录', 'Sign In')}</Text>
      </GlassPressable>
    </ScrollView>
    <Modal visible={captcha} animationType="slide" presentationStyle="pageSheet" onRequestClose={closeCaptcha}>
      <View style={{ flex: 1, backgroundColor: p.background, paddingTop: 10 }}>
        <View style={{ alignSelf: 'flex-end', paddingRight: 8 }}><IconButton name="close" label={t('关闭安全验证', 'Close Security Check')} onPress={closeCaptcha} /></View>
        <WebView source={captchaSource} originWhitelist={['*']} incognito
          onShouldStartLoadWithRequest={(request) => request.url === 'about:blank' || request.url.startsWith(origin + '/reed/') || request.isTopFrame === false}
          onMessage={(event) => void receiveCaptcha(event)} onError={() => {
            closeCaptcha()
            Alert.alert(t('验证码加载失败，请重试', 'Could not load the security check. Try again.'))
          }} />
      </View>
    </Modal>
  </Page></WithoutNativeGlass>
}

const styles = StyleSheet.create({
  field: { minHeight: 52, borderRadius: 12, alignItems: 'center', flexDirection: 'row', paddingLeft: 16, marginBottom: 16 },
  input: { fontSize: 16, fontWeight: '500', flex: 1, paddingVertical: 12 },
  send: { paddingHorizontal: 16, paddingVertical: 12 },
  agree: { flexDirection: 'row', alignItems: 'flex-start', marginTop: 8 },
  login: { alignSelf: 'center', width: '100%', maxWidth: 280, minHeight: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', marginTop: 24 },
})
