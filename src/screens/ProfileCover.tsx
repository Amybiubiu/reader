import { useOfflineImage } from '../learning/offline-media'
import { Image, type ImageRef } from 'expo-image'
import { requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core'
import { memo, useEffect, useMemo, useState } from 'react'
import { Platform, StyleSheet, View, useWindowDimensions, type ViewProps } from 'react-native'
import { Text, avatarColor } from '../components/ui'
import { webUrl } from '../lib/api'
import type { Palette } from '../lib/state'
import { siteBackdropUri, type SiteBackdropColors } from './site-backdrop'
import { siteLogoColors, siteSampleSize, type SiteLogoColors } from './site-logo-color'

const materialModule = Platform.OS === 'ios'
  ? requireOptionalNativeModule<{
    available: boolean
    supportsProfileGradient?: boolean
    sampleSiteArtwork?: (image: ImageRef) => Promise<number[] | null>
  }>('ReedProfileMaterial')
  : null
const CoverMaterial = materialModule?.available === true
  ? requireNativeViewManager<ViewProps>('ReedProfileMaterial')
  : null
const NativeProfileGradient = materialModule?.supportsProfileGradient
  ? requireNativeViewManager<ViewProps & { stops: GradientStop[] }>('ReedProfileMaterial', 'ReedProfileGradientView')
  : null

type RGB = [number, number, number]
type Accent = {
  primary: string; secondary: string; base: string; primarySoft: string; secondarySoft: string
  surface: RGB; hero: RGB; coverStatusBarStyle: 'light' | 'dark'
  flatLight?: boolean
  blurhash?: string
}
type ProfileArtwork = { avatar?: string; cover?: string; localAvatar?: boolean; localCover?: boolean }
type AtmosphereColors = { join: string; middle: string; blurhash?: string }
type GradientStop = { location: number; color: string }
export type ProfilePalette = Palette & {
  coverStatusBarStyle: 'light' | 'dark'
  hasCoverArtwork?: boolean
  atmosphere?: AtmosphereColors
  siteAtmosphere?: SiteBackdropColors
}
// These fallback colors and mixing strengths are shared with the original profile artwork.
const fallback: Accent = {
  primary: '#38656b', secondary: '#604660', base: '#17212a',
  primarySoft: '#38757947', secondarySoft: '#7d48743d',
  surface: [56, 101, 107], hero: [56, 101, 107], coverStatusBarStyle: 'light',
}
const accents = new Map<string, Accent>()
const accentRequests = new Map<string, Promise<Accent | undefined>>()
const siteColors = new Map<string, SiteLogoColors | null>()
const siteColorRequests = new Map<string, Promise<SiteLogoColors | null>>()
const accentImageSize = 128
const base83 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#$%*+,-.:;=?@[]^_{|}~'
const base64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

function readHash(hash: string, start: number, end: number) {
  let value = 0
  for (let index = start; index < end; index++) value = value * 83 + base83.indexOf(hash[index])
  return value
}

function sRGBToLinear(channel: number) {
  const value = channel / 255
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
}

function linearToSRGB(channel: number) {
  const value = Math.max(0, Math.min(1, channel))
  return Math.round(255 * (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055))
}

function average(samples: RGB[]) {
  const sum = samples.reduce<RGB>((total, rgb) => [total[0] + rgb[0], total[1] + rgb[1], total[2] + rgb[2]], [0, 0, 0])
  return sum.map((channel) => channel / samples.length) as RGB
}

function luminance([red, green, blue]: RGB) {
  return 0.2126 * sRGBToLinear(red) + 0.7152 * sRGBToLinear(green) + 0.0722 * sRGBToLinear(blue)
}

function dominantColor(samples: RGB[]) {
  const buckets = Array.from({ length: 12 }, () => ({ score: 0, colors: [] as RGB[] }))
  for (const color of samples) {
    const [red, green, blue] = color
    const max = Math.max(red, green, blue)
    const chroma = max - Math.min(red, green, blue)
    if (chroma < 18) continue
    const hue = max === red ? (green - blue) / chroma
      : max === green ? (blue - red) / chroma + 2 : (red - green) / chroma + 4
    const bucket = buckets[(Math.round(hue * 2) + 12) % 12]
    bucket.score += (chroma / 255) ** 2
    bucket.colors.push(color)
  }
  const dominant = buckets.reduce((best, bucket) => bucket.score > best.score ? bucket : best)
  return dominant.score < 0.28 ? average(samples) : average(dominant.colors)
}

function blurhashPixels(hash: string, size: number) {
  const flag = readHash(hash, 0, 1)
  const columns = flag % 9 + 1
  const rows = Math.floor(flag / 9) + 1
  const max = (readHash(hash, 1, 2) + 1) / 166
  const dc = readHash(hash, 2, 6)
  const coefficients: RGB[] = [[sRGBToLinear(dc >> 16), sRGBToLinear((dc >> 8) & 255), sRGBToLinear(dc & 255)]]
  for (let index = 1; index < columns * rows; index++) {
    const ac = readHash(hash, 4 + index * 2, 6 + index * 2)
    const decode = (channel: number) => Math.sign(channel - 9) * ((channel - 9) / 9) ** 2 * max
    coefficients.push([decode(Math.floor(ac / 361)), decode(Math.floor(ac / 19) % 19), decode(ac % 19)])
  }
  const samples: RGB[] = []
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const rgb: RGB = [0, 0, 0]
      coefficients.forEach((coefficient, index) => {
        const basis = Math.cos(Math.PI * (x + 0.5) * (index % columns) / size)
          * Math.cos(Math.PI * (y + 0.5) * Math.floor(index / columns) / size)
        rgb[0] += coefficient[0] * basis
        rgb[1] += coefficient[1] * basis
        rgb[2] += coefficient[2] * basis
      })
      samples.push([linearToSRGB(rgb[0]), linearToSRGB(rgb[1]), linearToSRGB(rgb[2])])
    }
  }
  return samples
}

function samplePalette(hash: string) {
  const samples = blurhashPixels(hash, 8)
  const nearest = (targetLightness: number, targetSaturation: number) => {
    let match = samples[0]
    let best = Infinity
    for (const rgb of samples) {
      const hi = Math.max(...rgb) / 255
      const lo = Math.min(...rgb) / 255
      const lightness = (hi + lo) / 2
      const saturation = hi === lo ? 0 : (hi - lo) / (1 - Math.abs(2 * lightness - 1))
      const score = 2 * Math.abs(lightness - targetLightness) + Math.abs(saturation - targetSaturation)
      if (score < best) { match = rgb; best = score }
    }
    return match
  }
  const primary = nearest(0.26, 0.8)
  const secondary = nearest(0.5, 0.3)
  const base = nearest(0.26, 0.3)
  const lowerArtwork = samples.slice(32)
  const dominant = dominantColor(samples)
  const coverTop = average(samples.slice(0, 16))
  const coverStatusBarStyle = luminance(coverTop) > 0.20 ? 'dark' : 'light'
  const flatLight = samples.every((color) => Math.min(...color) >= 235 && Math.max(...color) - Math.min(...color) <= 12)
  const hex = (value: number) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0')
  const tone = (color: RGB, factor: number) => '#' + color.map((channel, index) => hex(channel * factor + 8 + 2 * index)).join('')
  const soft = (color: RGB, factor: number, alpha: number) => '#' + color.map((channel) => hex(channel * factor)).join('') + hex(255 * alpha)
  return {
    blurhash: hash,
    primary: tone(primary, 0.72), secondary: tone(secondary, 0.58), base: tone(base, 0.34),
    primarySoft: soft(primary, 0.82, 0.28), secondarySoft: soft(secondary, 0.72, 0.24),
    surface: mix(average(lowerArtwork), dominant, 0.72),
    hero: mix(dominantColor(lowerArtwork), dominant, 0.65),
    coverStatusBarStyle, flatLight,
  } satisfies Accent
}

function loadAccent(source: string) {
  const cached = accents.get(source)
  if (cached) return Promise.resolve(cached)
  const pending = accentRequests.get(source)
  if (pending) return pending
  // BlurHash samples every source pixel. A thumbnail preserves the low-frequency color data.
  const request = Image.loadAsync(source, { maxWidth: accentImageSize, maxHeight: accentImageSize })
    .then((thumbnail) => Image.generateBlurhashAsync(thumbnail, [4, 4]))
    .then((hash) => {
      if (!hash) return
      const accent = samplePalette(hash)
      if (accents.size >= 64) {
        const oldest = accents.keys().next().value
        if (oldest) accents.delete(oldest)
      }
      accents.set(source, accent)
      return accent
    }).catch(() => undefined)
    .finally(() => { accentRequests.delete(source) })
  accentRequests.set(source, request)
  return request
}

function useAccent(source: string | null) {
  const [resolved, setResolved] = useState<{ source: string; accent: Accent | null }>()
  useEffect(() => {
    if (!source || (Platform.OS !== 'android' && Platform.OS !== 'ios')) return
    let active = true
    void loadAccent(source).then((accent) => {
      if (active) setResolved({ source, accent: accent ?? null })
    })
    return () => { active = false }
  }, [source])
  return source ? accents.get(source) ?? (resolved?.source === source ? resolved.accent : undefined) : undefined
}

async function sampleSiteColor(source: string): Promise<SiteLogoColors | undefined> {
  if (Platform.OS === 'web') {
    const logo = new window.Image()
    logo.crossOrigin = 'anonymous'
    logo.src = source
    await logo.decode()
    const canvas = document.createElement('canvas')
    canvas.width = siteSampleSize
    canvas.height = siteSampleSize
    const context = canvas.getContext('2d')
    if (!context || !logo.naturalWidth || !logo.naturalHeight) return
    const scale = siteSampleSize / Math.max(logo.naturalWidth, logo.naturalHeight)
    const width = logo.naturalWidth * scale
    const height = logo.naturalHeight * scale
    context.drawImage(logo, (siteSampleSize - width) / 2, (siteSampleSize - height) / 2, width, height)
    // Canvas returns straight RGBA. Match the Core Graphics sampling format.
    const pixels = context.getImageData(0, 0, siteSampleSize, siteSampleSize).data
    for (let index = 0; index < pixels.length; index += 4) {
      const alpha = pixels[index + 3] / 255
      pixels[index] *= alpha
      pixels[index + 1] *= alpha
      pixels[index + 2] *= alpha
    }
    return siteLogoColors(pixels, siteSampleSize)
  }

  const thumbnail = await Image.loadAsync(source, { maxWidth: accentImageSize, maxHeight: accentImageSize })
  const pixels = await materialModule?.sampleSiteArtwork?.(thumbnail).catch(() => null)
  if (pixels) return siteLogoColors(pixels, siteSampleSize)
  const hash = await Image.generateBlurhashAsync(thumbnail, [6, 6])
  const size = 12
  if (hash) return siteLogoColors(blurhashPixels(hash, size).flatMap((rgb) => [...rgb, 255]), size)
}

function useSiteColor(source: string | undefined) {
  const [resolved, setResolved] = useState<{ source: string; color: SiteLogoColors | null }>()
  useEffect(() => {
    if (!source || siteColors.has(source)) return
    let active = true
    let request = siteColorRequests.get(source)
    if (!request) {
      request = sampleSiteColor(source)
        .then((color) => {
          if (siteColors.size >= 64) {
            const oldest = siteColors.keys().next().value
            if (oldest) siteColors.delete(oldest)
          }
          siteColors.set(source, color ?? null)
          return color ?? null
        }, () => null)
        .finally(() => { siteColorRequests.delete(source) })
      siteColorRequests.set(source, request)
    }
    void request.then((color) => { if (active) setResolved({ source, color }) })
    return () => { active = false }
  }, [source])
  if (!source) return undefined
  const cached = siteColors.get(source)
  return cached !== undefined ? cached : resolved?.source === source ? resolved.color : undefined
}

function artworkUri(value?: string, local?: boolean) {
  const uri = typeof value === 'string' ? value.trim() : undefined
  if (uri?.startsWith('data:image/')) return uri
  return local ? uri || null : webUrl(uri)
}

function toRGB(color: string): RGB {
  const value = Number.parseInt(color.slice(1), 16)
  return [value >> 16 & 255, value >> 8 & 255, value & 255]
}

function mix(base: RGB, tint: RGB, amount: number): RGB {
  return base.map((channel, index) => Math.round(channel + (tint[index] - channel) * amount)) as RGB
}

function toHex(color: RGB) {
  return '#' + color.map((value) => value.toString(16).padStart(2, '0')).join('')
}

function contrast(first: number, second: number) {
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05)
}

function legibleMix(base: RGB, tint: RGB, amount: number, isLegible: (color: RGB) => boolean) {
  const target = mix(base, tint, amount)
  if (isLegible(target)) return target
  let low = 0
  let high = amount
  for (let step = 0; step < 8; step++) {
    const middle = (low + high) / 2
    if (isLegible(mix(base, tint, middle))) low = middle
    else high = middle
  }
  return mix(base, tint, low)
}

function sitePalette(base: Palette, colors: SiteLogoColors | null | undefined): ProfilePalette {
  const coverStatusBarStyle = base.dark ? 'light' : 'dark'
  const surface = toRGB(base.background)
  const foreground = toRGB(base.foreground)
  if (!colors) {
    const surfaceLightness = luminance(surface)
    const tertiary = legibleMix(foreground, toRGB(base.tertiary), 1, (value) =>
      contrast(luminance(value), surfaceLightness) >= 4.55)
    return { ...base, coverStatusBarStyle, tertiary: toHex(tertiary) }
  }
  const soften = (color: RGB, amount: number) => {
    const lightness = Math.round((Math.max(...color) + Math.min(...color)) / 2)
    return mix([lightness, lightness, lightness], color, amount)
  }
  const paper = base.grouped !== undefined
  const pigment = mix(soften(colors.primary, 0.84), [72, 70, 75], base.dark ? 0.03 : 0.08)
  const support = soften(colors.secondary ?? colors.primary, colors.secondary ? 0.72 : 0.42)
  const foregroundLightness = luminance(foreground)
  const baseTint = legibleMix(surface, pigment, base.dark ? 0.32 : paper ? 0.15 : 0.29, (color) =>
    contrast(foregroundLightness, luminance(color)) >= 9)
  const washToward = (tint: RGB, amount: number) => legibleMix(baseTint, tint, amount, (color) =>
    contrast(foregroundLightness, luminance(color)) >= 8)
  const liftDark = (color: RGB) => base.dark ? legibleMix(color, foreground, 0.065, (lifted) =>
    contrast(foregroundLightness, luminance(lifted)) >= 7) : color
  const background = liftDark(baseTint)
  const primary = liftDark(washToward(pigment, (base.dark ? 0.42 : paper ? 0.25 : 0.35) + colors.layout.primary.share * 0.12))
  const secondaryStrength = (base.dark ? 0.36 : paper ? 0.22 : 0.30)
    + (colors.layout.secondary ? 0.13 + colors.layout.secondary.share * 0.20 : 0.05)
  const secondary = liftDark(washToward(support, secondaryStrength))
  const wash = liftDark(washToward(mix(pigment, support, 0.36), base.dark ? 0.25 : paper ? 0.17 : 0.23))
  const raised = mix(background, foreground, base.dark ? 0.065 : 0.042)
  // The channel bound also covers colors between stops and where two fields overlap.
  const surfaces = [background, primary, secondary, wash, raised]
  const bound = [0, 1, 2].map((channel) => (base.dark ? Math.max : Math.min)(
    ...surfaces.map((color) => color[channel]),
  )) as RGB
  const surfaceLightness = [...surfaces, bound].map(luminance)
  const ink = (target: RGB) => toHex(legibleMix(foreground, target, 1, (value) => {
    const lightness = luminance(value)
    return surfaceLightness.every((sample) => contrast(lightness, sample) >= 4.55)
  }))

  return {
    ...base,
    coverStatusBarStyle,
    siteAtmosphere: { background, primary, secondary, wash, layout: colors.layout },
    background: toHex(background),
    raised: toHex(raised),
    border: toHex(mix(background, foreground, base.dark ? 0.13 : 0.09)),
    secondary: ink(mix(foreground, background, 0.31)),
    tertiary: ink(mix(foreground, background, 0.43)),
    link: ink(pigment),
    green: ink(toRGB(base.green)),
    danger: ink(toRGB(base.danger)),
  }
}

function siteFallbackColors(siteId: number): SiteLogoColors {
  const seed = Math.imul(siteId, 0x9e3779b1) >>> 0
  return {
    primary: mix(toRGB(avatarColor(siteId)), [117, 115, 114], 0.38),
    layout: { seed, primary: { x: 0.5, y: 0.5, spreadX: 0.30, spreadY: 0.21, angle: seed / 0x100000000 * Math.PI, share: 1 } },
  }
}

export function useProfilePalette(base: Palette, { cover, avatar, localCover, localAvatar, site, siteId }: ProfileArtwork & {
  site?: boolean; siteId?: number
}): ProfilePalette {
  const coverUri = useOfflineImage(site ? null : artworkUri(cover, localCover))
  const avatarUri = useOfflineImage(artworkUri(avatar, localAvatar))
  const brand = useSiteColor(site ? avatarUri : undefined)
  // H5 uses the user's avatar as the cover artwork when no custom background exists.
  // Keep the same source for the palette so the fallback has a matching atmosphere.
  const artworkUriForPalette = coverUri ?? avatarUri
  const coverAccent = useAccent(artworkUriForPalette ?? null)
  const unclassifiedCover = !!artworkUriForPalette && (Platform.OS === 'web' || coverAccent === null)
  return useMemo(() => {
    if (site) {
      const hasNoSample = !avatarUri || brand === null
      return sitePalette(base, brand ?? (hasNoSample && siteId != null ? siteFallbackColors(siteId) : undefined))
    }
    if (!coverAccent) return {
      ...base, hasCoverArtwork: !!artworkUriForPalette, coverStatusBarStyle: base.dark ? 'light' : 'dark',
    }
    if (coverAccent.flatLight && !!coverUri) return {
      ...base, hasCoverArtwork: unclassifiedCover, coverStatusBarStyle: base.dark ? 'light' : 'dark',
    }
    const accent = coverAccent
    const foreground = toRGB(base.foreground)
    const baseSurface = toRGB(base.background)
    const background = base.grouped ? baseSurface : mix(baseSurface, accent.surface, base.dark ? 0.22 : 0.17)
    const raised = mix(background, foreground, base.dark ? 0.065 : 0.042)
    const border = mix(background, foreground, base.dark ? 0.11 : 0.075)
    const foregroundLuminance = luminance(foreground)
    const isReadable = (surface: RGB) => contrast(foregroundLuminance, luminance(surface)) >= 7
    const join = legibleMix(baseSurface, accent.hero, base.dark ? 0.63 : 0.47, isReadable)
    const middle = mix(join, background, 0.44)
    // Budget for the artwork showing through the translucent stops, even at its brightest or darkest.
    const artworkLimit: RGB = base.dark ? [255, 255, 255] : [0, 0, 0]
    const luminances = [background, raised, join, middle, mix(join, middle, 0.5), mix(middle, background, 0.5),
      mix(join, artworkLimit, 0.16), mix(middle, artworkLimit, 0.16)].map(luminance)
    const readableInk = (color: string) => toHex(legibleMix(foreground, toRGB(color), 1, (ink) => {
      const value = luminance(ink)
      return luminances.every((background) => contrast(value, background) >= 4.55)
    }))
    return {
      ...base,
      hasCoverArtwork: true,
      coverStatusBarStyle: accent.coverStatusBarStyle,
      atmosphere: { join: toHex(join), middle: toHex(middle), blurhash: accent.blurhash },
      background: toHex(background),
      raised: toHex(raised),
      border: toHex(border),
      secondary: readableInk(base.secondary),
      tertiary: readableInk(base.tertiary),
      link: readableInk(base.link),
      green: readableInk(base.green),
      danger: readableInk(base.danger),
    }
  }, [artworkUriForPalette, avatarUri, base, brand, coverAccent, coverUri, site, siteId, unclassifiedCover])
}

function svgDataUri(svg: string) {
  let encoded = ''
  for (let index = 0; index < svg.length; index += 3) {
    const first = svg.charCodeAt(index)
    const second = svg.charCodeAt(index + 1) || 0
    const third = svg.charCodeAt(index + 2) || 0
    encoded += base64[first >> 2] + base64[((first & 3) << 4) | (second >> 4)]
    encoded += index + 1 < svg.length ? base64[((second & 15) << 2) | (third >> 6)] : '='
    encoded += index + 2 < svg.length ? base64[third & 63] : '='
  }
  return 'data:image/svg+xml;base64,' + encoded
}

const ProfileGradient = memo(function ProfileGradient({ stops, style }: {
  stops: GradientStop[]; style?: ViewProps['style']
}) {
  const source = useMemo(() => {
    if (NativeProfileGradient) return undefined
    const gradientStops = stops.map(({ location, color }) => {
      const alpha = color.length === 9 ? Number.parseInt(color.slice(7), 16) / 255 : 1
      return `<stop offset="${location}" stop-color="${color.slice(0, 7)}" stop-opacity="${alpha}"/>`
    }).join('')
    return { uri: svgDataUri(`<svg xmlns="http://www.w3.org/2000/svg" width="8" height="256">
      <defs><linearGradient id="color" x1="0%" y1="0%" x2="0%" y2="100%">${gradientStops}</linearGradient></defs>
      <rect width="8" height="256" fill="url(#color)"/>
    </svg>`) }
  }, [stops])
  const frame = [StyleSheet.absoluteFillObject, style]
  return NativeProfileGradient
    ? <NativeProfileGradient pointerEvents="none" accessible={false} style={frame} stops={stops} />
    : <View pointerEvents="none" style={frame}>
      <Image accessible={false} source={source} style={StyleSheet.absoluteFill} contentFit="fill" cachePolicy="memory" />
    </View>
})

export const ProfileAtmosphere = memo(function ProfileAtmosphere({ palette, throughTabs = false, style }: {
  palette: ProfilePalette; throughTabs?: boolean; style?: ViewProps['style']
}) {
  const { atmosphere, background } = palette
  const blurhash = throughTabs ? atmosphere?.blurhash : undefined
  const stops = useMemo((): GradientStop[] | undefined => {
    if (!atmosphere) return undefined
    const { join, middle } = atmosphere
    const joinColor = toRGB(join)
    const middleColor = toRGB(middle)
    return [
      { location: 0, color: join },
      { location: 0.12, color: toHex(mix(joinColor, middleColor, 0.08)) + (blurhash ? 'f5' : '') },
      { location: throughTabs ? 0.41 : 0.30, color: toHex(mix(joinColor, middleColor, 0.43)) + (blurhash ? 'd7' : '') },
      { location: throughTabs ? 0.76 : 0.53, color: middle + (blurhash ? 'd7' : '') },
      { location: throughTabs ? 0.93 : 0.83, color: toHex(mix(middleColor, toRGB(background), 0.74)) + (blurhash ? 'ed' : '') },
      { location: 1, color: background },
    ]
  }, [atmosphere, background, blurhash, throughTabs])
  if (!stops) return null
  if (!blurhash) return <ProfileGradient stops={stops} style={style} />
  return <View pointerEvents="none" style={[StyleSheet.absoluteFillObject, style, { backgroundColor: background }]}>
    {/* The cover's existing color sample also provides the blurred image, with no additional fetch. */}
    <Image accessible={false} source={{ blurhash, width: 32, height: 24 }}
      style={StyleSheet.absoluteFill} contentFit="fill" cachePolicy="memory" />
    <ProfileGradient stops={stops} />
  </View>
})

export const SiteProfileAtmosphere = memo(function SiteProfileAtmosphere({ palette }: { palette: ProfilePalette }) {
  const { siteAtmosphere } = palette
  const source = useMemo(() => siteAtmosphere ? { uri: siteBackdropUri(siteAtmosphere) } : undefined, [siteAtmosphere])
  return source ? <View pointerEvents="none" style={StyleSheet.absoluteFillObject}>
    <Image accessible={false} source={source} style={StyleSheet.absoluteFill} contentFit="fill" cachePolicy="memory" />
  </View> : null
})

function gradientSource(width: number, height: number, accent: Accent, overlay: boolean) {
  const colors = (value: string) => {
    const color = value.slice(0, 7)
    const opacity = value.length === 9 ? Number.parseInt(value.slice(7), 16) / 255 : 1
    return `stop-color="${color}" stop-opacity="${opacity}"`
  }
  const radial = (name: string, cx: number, cy: number, rx: number, ry: number, from: string, end: number) =>
    `<radialGradient id="${name}" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1"
      gradientTransform="translate(${width * cx} ${height * cy}) scale(${width * rx} ${height * ry})">
      <stop offset="0" ${colors(from)}/><stop offset="${end}" ${colors(from.slice(0, 7) + '00')}/>
    </radialGradient>`
  const linear = (name: string, angle: number, stops: [number, string][]) => {
    const radians = angle * Math.PI / 180
    const x = Math.sin(radians)
    const y = -Math.cos(radians)
    const length = (Math.abs(x) * width + Math.abs(y) * height) / 2
    return `<linearGradient id="${name}" gradientUnits="userSpaceOnUse"
      x1="${width / 2 - x * length}" y1="${height / 2 - y * length}"
      x2="${width / 2 + x * length}" y2="${height / 2 + y * length}">
      ${stops.map(([offset, value]) => `<stop offset="${offset}" ${colors(value)}/>`).join('')}
    </linearGradient>`
  }
  const layers = overlay ? [
    linear('diagonal', 112, [[0, '#04080b0a'], [0.52, '#04080b00'], [1, '#04080b1a']]),
    linear('shade', 180, [[0, '#04080b1f'], [0.68, '#04080b05']]),
    radial('right', 1, 0.08, 0.9, 1.4, accent.secondarySoft, 0.66),
    radial('left', 0, 0, 0.9, 1.5, accent.primarySoft, 0.68),
  ] : [
    linear('base', 128, [[0, accent.base], [0.48, '#263438'], [1, '#141d22']]),
    radial('bottom', 0.56, 1.12, 1.1, 1.6, accent.primary, 0.66),
    radial('right', 1, 0.08, 1, 1.45, accent.secondary, 0.64),
    radial('left', 0.04, 0, 0.92, 1.5, accent.primary, 0.68),
  ]
  const names = overlay ? ['diagonal', 'shade', 'right', 'left'] : ['base', 'bottom', 'right', 'left']
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <defs>${layers.join('')}</defs>${names.map((name) => `<rect width="${width}" height="${height}" fill="url(#${name})"/>`).join('')}
  </svg>`
  return svgDataUri(svg)
}

export const ProfileCover = memo(function ProfileCover({
  height, userId, name, avatar, cover, localAvatar = false, localCover = false, coverRatio, onCoverStatus, showInitial = true, surfaceColor,
}: {
  height: number; userId: number; name: string; coverRatio?: number
  onCoverStatus?: (uri: string, status: 'ready' | 'failed') => void; showInitial?: boolean; surfaceColor?: string
} & ProfileArtwork) {
  const { width } = useWindowDimensions()
  const [failedImages, setFailedImages] = useState<string[]>([])
  const [picture, setPicture] = useState<{ uri: string; ratio: number }>()
  const uploaded = useOfflineImage(artworkUri(cover, localCover))
  const avatarUrl = useOfflineImage(artworkUri(avatar, localAvatar))
  const image = [uploaded, avatarUrl].find((uri): uri is string => !!uri && !failedImages.includes(uri))
  const accent = useAccent(image ?? null) ?? fallback
  const baseGradient = useMemo(() => ({ uri: gradientSource(width, height, accent, false) }), [accent, height, width])
  const overlayGradient = useMemo(() => ({ uri: gradientSource(width, height, accent, true) }), [accent, height, width])
  const blend = useMemo((): GradientStop[] | undefined => {
    if (!surfaceColor) return undefined
    const fade = [[0.39, '00'], [0.48, '0e'], [0.56, '2e'], [0.64, '58'], [0.72, '8b'],
      [0.80, 'bb'], [0.88, 'e3'], [0.94, 'f8'], [0.985, 'ff'], [1, 'ff']] as const
    // Reach the summary color at zero slope so the transition stays continuous during elastic pull.
    return fade.map(([location, alpha]) => ({ location, color: surfaceColor + alpha }))
  }, [surfaceColor])
  const custom = !!image && image === uploaded
  const ratio = custom && coverRatio ? coverRatio : picture?.uri === image ? picture?.ratio : undefined
  const imageHeight = ratio ? Math.max(height, width * ratio) : height
  const cropTop = Math.min(imageHeight * 0.2, imageHeight - height)
  const background = image ? accent.base : surfaceColor ?? avatarColor(userId)

  return <View style={[styles.cover, { height, backgroundColor: background }]}>
    {image && <Image accessible={false} source={baseGradient} style={StyleSheet.absoluteFill} contentFit="fill" />}
    {image && <View pointerEvents="none" style={[StyleSheet.absoluteFill, !custom && styles.avatarLayer]}>
      <Image accessible={false} source={image} style={{ width, height: imageHeight,
        transform: [{ translateY: -cropTop }, { scale: custom ? 1.04 : 1.18 }] }}
        contentFit="cover" contentPosition="top center" blurRadius={custom || CoverMaterial ? 0 : 14}
        cachePolicy={(custom ? localCover : localAvatar) ? 'memory' : 'memory-disk'}
        onDisplay={custom && onCoverStatus ? () => onCoverStatus(image, 'ready') : undefined}
        onLoad={({ source }) => {
          if (source.width <= 0 || source.height <= 0) return
          const ratio = source.height / source.width
          setPicture((previous) => previous?.uri === image && previous.ratio === ratio ? previous : { uri: image, ratio })
        }} onError={() => {
          setFailedImages((previous) => previous.includes(image) ? previous : [...previous, image])
          if (custom) onCoverStatus?.(image, 'failed')
        }} />
    </View>}
    {image && !custom && CoverMaterial && <CoverMaterial style={StyleSheet.absoluteFill} />}
    {!image && showInitial && <Text style={styles.initial}>{Array.from(name?.trim() || '?')[0]}</Text>}
    {(image || !surfaceColor) && <Image accessible={false} source={overlayGradient} style={StyleSheet.absoluteFill} contentFit="fill" />}
    {blend && <ProfileGradient stops={blend} />}
  </View>
})

const styles = StyleSheet.create({
  cover: { overflow: 'hidden', justifyContent: 'center', alignItems: 'center' },
  initial: { color: '#fff', fontSize: 56, fontWeight: '700' },
  avatarLayer: { opacity: 0.72, filter: [{ brightness: 0.82 }] },
})
