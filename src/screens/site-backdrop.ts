import type { SiteArtworkLayout, SitePigmentRegion } from './site-logo-color'

type RGB = readonly [number, number, number]

export type SiteBackdropColors = {
  background: RGB
  primary: RGB
  secondary: RGB
  wash: RGB
  layout: SiteArtworkLayout
}

const width = 64
const height = 136
const rowBytes = width * 3 + 1
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const backdrops = new Map<string, string>()
const crcTable = Uint32Array.from({ length: 256 }, (_, byte) => {
  let crc = byte
  for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  return crc
})

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

function randomSequence(seed: number) {
  let state = seed
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0
    return state / 0x100000000
  }
}

function pigmentField(region: SitePigmentRegion, sway: number) {
  const centerX = clamp(0.5 + (region.x - 0.5) * 1.5, 0.12, 0.88)
  const centerY = clamp(0.5 + (region.y - 0.5) * 1.6, 0.10, 0.90)
  const cosine = Math.cos(region.angle)
  const sine = Math.sin(region.angle)
  const length = 0.54 + clamp(region.spreadX, 0, 0.4) * 0.65
  const breadth = 0.22 + clamp(region.spreadY, 0, 0.4) * 0.45 + region.share * 0.09

  return (x: number, y: number) => {
    const across = x - centerX
    const down = y - centerY
    const longitudinal = across * cosine + down * sine
    const lateral = down * cosine - across * sine
    const bend = sway * longitudinal * (Math.abs(longitudinal) + 0.2)
    const taper = 1 + 0.23 * Math.tanh(longitudinal * 2.8)
    const distance = (longitudinal / length) ** 2 + ((lateral - bend) / (breadth * taper)) ** 2
    return Math.exp(-1.9 * distance)
  }
}

export function siteBackdropUri(colors: SiteBackdropColors) {
  const key = JSON.stringify(colors)
  const cached = backdrops.get(key)
  if (cached) return cached
  const { background, primary, secondary, wash, layout } = colors
  const { primary: region, secondary: other } = layout
  const random = randomSequence(layout.seed)
  const phaseX = random() * Math.PI * 2
  const phaseY = random() * Math.PI * 2
  const sweep = 0.24 + random() * 0.15
  const wave = 0.14 + random() * 0.12
  const curve = (random() > 0.5 ? 1 : -1) * (0.55 + random() * 0.45)
  const counterpoint = other ?? {
    x: clamp(0.5 - (region.x - 0.5) * 0.7 + Math.cos(phaseY) * 0.33, 0.09, 0.91),
    y: clamp(0.5 - (region.y - 0.5) * 0.7 + Math.sin(phaseY) * 0.36, 0.09, 0.91),
    spreadX: 0.32,
    spreadY: 0.20,
    angle: region.angle + Math.cos(phaseX) * 1.26,
    share: 0.35,
  }
  const mainField = pigmentField(region, curve)
  const otherField = pigmentField(counterpoint, -curve)
  const scanlines = new Uint8Array(rowBytes * height)

  for (let row = 0; row < height; row++) {
    const y = row / (height - 1)
    for (let column = 0; column < width; column++) {
      const x = column / (width - 1)
      // Bend the pigment regions together into broad, continuous folds across the page.
      const warpedX = x + sweep * Math.sin(Math.PI * (1.36 * y + 0.68 * x) + phaseX)
        + 0.082 * Math.sin(Math.PI * (2.8 * y - 1.1 * x) + phaseY)
      const warpedY = y + wave * Math.sin(Math.PI * (1.47 * x - 0.74 * y) + phaseY)
      const main = mainField(warpedX, warpedY) * (0.83 + region.share * 0.17)
      const support = otherField(warpedX, warpedY) * (other ? 0.72 + other.share * 0.28 : 0.85)
      const flow = 0.20 + 0.15 * (1 + Math.sin(Math.PI * (warpedX + warpedY * 1.5) + phaseY))
      const supportAmount = support * (1 - main)
      const groundAmount = 1 - main - supportAmount
      const offset = row * rowBytes + 1 + column * 3
      for (let channel = 0; channel < 3; channel++) {
        const ground = background[channel] + (wash[channel] - background[channel]) * flow
        scanlines[offset + channel] = Math.round(ground * groundAmount + primary[channel] * main
          + secondary[channel] * supportAmount)
      }
    }
  }

  const uri = 'data:image/png;base64,' + encodeBase64(encodePng(scanlines))
  if (backdrops.size >= 16) {
    const oldest = backdrops.keys().next().value
    if (oldest) backdrops.delete(oldest)
  }
  backdrops.set(key, uri)
  return uri
}

// A small RGB image fits in one uncompressed zlib block and avoids a native codec or dependency.
function encodePng(scanlines: Uint8Array) {
  const header = new Uint8Array(13)
  const headerView = new DataView(header.buffer)
  headerView.setUint32(0, width)
  headerView.setUint32(4, height)
  header.set([8, 2, 0, 0, 0], 8)

  const contents = new Uint8Array(scanlines.length + 11)
  const contentsView = new DataView(contents.buffer)
  contents.set([0x78, 0x01, 0x01])
  contentsView.setUint16(3, scanlines.length, true)
  contentsView.setUint16(5, ~scanlines.length & 0xffff, true)
  contents.set(scanlines, 7)
  let adlerA = 1
  let adlerB = 0
  for (const byte of scanlines) {
    adlerA = (adlerA + byte) % 65521
    adlerB = (adlerB + adlerA) % 65521
  }
  contentsView.setUint32(contents.length - 4, (adlerB << 16) | adlerA)

  const png = new Uint8Array(8 + 3 * 12 + header.length + contents.length)
  const pngView = new DataView(png.buffer)
  png.set([137, 80, 78, 71, 13, 10, 26, 10])
  let offset = 8
  for (const [name, data] of [['IHDR', header], ['IDAT', contents], ['IEND', new Uint8Array(0)]] as const) {
    pngView.setUint32(offset, data.length)
    for (let index = 0; index < 4; index++) png[offset + 4 + index] = name.charCodeAt(index)
    png.set(data, offset + 8)
    const end = offset + 8 + data.length
    let crc = 0xffffffff
    for (let index = offset + 4; index < end; index++) crc = (crc >>> 8) ^ crcTable[(crc ^ png[index]) & 0xff]
    pngView.setUint32(end, crc ^ 0xffffffff)
    offset = end + 4
  }
  return png
}

function encodeBase64(bytes: Uint8Array) {
  let encoded = ''
  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index]
    const second = bytes[index + 1] ?? 0
    const third = bytes[index + 2] ?? 0
    encoded += alphabet[first >> 2] + alphabet[((first & 3) << 4) | (second >> 4)]
    encoded += index + 1 < bytes.length ? alphabet[((second & 15) << 2) | (third >> 6)] : '='
    encoded += index + 2 < bytes.length ? alphabet[third & 63] : '='
  }
  return encoded
}
