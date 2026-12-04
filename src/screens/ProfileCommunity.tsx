import { Asset } from 'expo-asset'
import { Image } from 'expo-image'
import { Alert, findNodeHandle, Modal, Platform, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native'
import { useRef } from 'react'
import { useReduceMotion } from '../components/AnchoredMenu'
import { Text } from '../components/ui'
import { message } from '../lib/api'
import { useI18n } from '../lib/i18n'

const qr = require('../../assets/reed/profile-community.jpg')

export function ProfileCommunity({ onClose }: { onClose: () => void }) {
  const { locale, t } = useI18n()
  const reduced = useReduceMotion()
  const qrView = useRef<View>(null)
  const canShare = Platform.OS === 'ios'

  async function shareImage() {
    try {
      const asset = await Asset.fromModule(qr).downloadAsync()
      if (!asset.localUri) return
      const anchor = findNodeHandle(qrView.current) ?? undefined
      await Share.share({ url: asset.localUri }, { anchor })
    } catch (error) { Alert.alert(message(error, locale)) }
  }

  return <Modal animationType={reduced ? 'none' : 'fade'} transparent onRequestClose={onClose}>
    <View style={styles.backdrop} accessibilityViewIsModal>
      <Pressable accessible={false} onPress={onClose} style={StyleSheet.absoluteFill} />
      <View style={styles.ticket}>
        <ScrollView bounces={false} showsVerticalScrollIndicator={false}>
          <View style={styles.heading}>
            <Text accessibilityRole="header" style={styles.title}>{t('谢谢使用芦苇', 'Thanks for using Reed')}</Text>
          </View>
          <View style={styles.tear} />
          <View style={styles.body}>
            <Text style={styles.greeting}>{t('你好，真的很高兴在芦苇遇见你。', 'It’s great to meet you on Reed.')}</Text>
            <Text style={styles.description}>{t('如果你有任何反馈、需要帮忙，或想加入社群，都欢迎来找我。', 'Get in touch if you have feedback, need help, or want to join the community.')}</Text>
            <Pressable ref={qrView} accessibilityRole={canShare ? 'button' : 'image'}
              accessibilityLabel={t('芦苇社群二维码', 'Reed community QR code')} accessibilityHint={canShare ? t('长按保存或分享二维码', 'Touch and hold to save or share the QR code') : undefined}
              accessibilityActions={canShare ? [{ name: 'activate', label: t('保存或分享二维码', 'Save or share QR code') }] : undefined}
              onAccessibilityAction={canShare ? () => void shareImage() : undefined}
              onLongPress={canShare ? () => void shareImage() : undefined} style={styles.qrFrame}>
              <Image accessible={false} source={qr} style={styles.qr} contentFit="contain" />
            </Pressable>
            <Text style={styles.hint}>{canShare ? t('长按二维码保存或识别', 'Touch and hold to save or scan the QR code') : t('使用微信扫一扫识别二维码', 'Scan this code in WeChat')}</Text>
            <Pressable accessibilityRole="button" onPress={onClose}
              style={({ pressed }) => [styles.confirm, pressed && styles.pressed]}>
              <Text style={styles.confirmText}>{t('收下邀请', 'Accept invitation')}</Text>
            </Pressable>
          </View>
        </ScrollView>
      </View>
    </View>
  </Modal>
}

const styles = StyleSheet.create({
  backdrop: { backgroundColor: '#0009', flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16 },
  ticket: { width: '100%', maxWidth: 316, maxHeight: '100%', backgroundColor: '#fdfdfc', borderColor: '#2d2a26', borderWidth: 1, borderRadius: 20, overflow: 'hidden' },
  heading: { paddingTop: 25, paddingHorizontal: 24, paddingBottom: 20, backgroundColor: '#f3f3f1' },
  title: { color: '#121212', fontSize: 22, lineHeight: 30, fontWeight: '300', textAlign: 'center', letterSpacing: -0.8 },
  tear: { borderTopColor: '#92908c', borderTopWidth: 1, borderStyle: 'dashed', height: 9 },
  body: { paddingTop: 10, paddingHorizontal: 24, paddingBottom: 24 },
  greeting: { color: '#3f3e3a', textAlign: 'center', fontSize: 16, lineHeight: 23, fontWeight: '600' },
  description: { color: '#3f3e3a', textAlign: 'center', fontSize: 14, lineHeight: 21, marginTop: 5 },
  qrFrame: { alignSelf: 'center', width: 190, height: 190, padding: 7, borderColor: '#d5d3cf', borderWidth: 1, borderRadius: 14, backgroundColor: '#fff', marginTop: 15, marginBottom: 10 },
  qr: { flex: 1, width: '100%' },
  hint: { color: '#625e58', textAlign: 'center', fontSize: 13, lineHeight: 18 },
  confirm: { minHeight: 42, paddingHorizontal: 12, paddingVertical: 6, justifyContent: 'center', marginTop: 18, marginHorizontal: 12, borderRadius: 21, backgroundColor: '#3f3e3a' },
  confirmText: { color: '#fff', textAlign: 'center', fontSize: 15, fontWeight: '500', letterSpacing: 1 },
  pressed: { opacity: 0.68 },
})
