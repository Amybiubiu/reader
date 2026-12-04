type RGB = [number, number, number]
export type SitePigmentRegion = {
  // Spreads measure along and across the principal axis in normalized image coordinates.
  x: number; y: number; spreadX: number; spreadY: number; angle: number; share: number
}
export type SiteArtworkLayout = { seed: number; primary: SitePigmentRegion; secondary?: SitePigmentRegion }
export type SiteLogoColors = { primary: RGB; secondary?: RGB; layout: SiteArtworkLayout }

export const siteSampleSize = 32

type Moments = {
  weight: number
  x: number
  y: number
  xx: number
  yy: number
  xy: number
}

type ColorBucket = Moments & {
  mass: number
  red: number
  green: number
  blue: number
}

function addSample(moment: Moments, weight: number, x: number, y: number) {
  moment.weight += weight
  moment.x += weight * x
  moment.y += weight * y
  moment.xx += weight * x * x
  moment.yy += weight * y * y
  moment.xy += weight * x * y
}

function region(moment: Moments, totalWeight: number): SitePigmentRegion {
  const { weight } = moment
  const x = moment.x / weight
  const y = moment.y / weight
  const varianceX = Math.max(0, moment.xx / weight - x * x)
  const varianceY = Math.max(0, moment.yy / weight - y * y)
  const covariance = moment.xy / weight - x * y
  const axis = varianceX - varianceY
  const anisotropy = Math.hypot(axis, 2 * covariance)
  const principal = (varianceX + varianceY + anisotropy) / 2
  const cross = Math.max(0, (varianceX + varianceY - anisotropy) / 2)
  return { x, y, spreadX: Math.sqrt(principal), spreadY: Math.sqrt(cross),
    angle: anisotropy > 1e-6 ? Math.atan2(2 * covariance, axis) / 2 : 0,
    share: Math.min(1, weight / totalWeight) }
}

function lightness(red: number, green: number, blue: number) {
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

function neutralPigment(pixels: ArrayLike<number>, size: number, seed: number, visible: number,
  background: number, useCoverage: boolean): SiteLogoColors | undefined {
  const moment: Moments = { weight: 0, x: 0, y: 0, xx: 0, yy: 0, xy: 0 }
  let support = 0
  let tone = 0
  let temperature = 0
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const offset = (y * size + x) * 4
      const alpha = pixels[offset + 3] / 255
      if (alpha < 0.45) continue
      const red = Math.min(255, pixels[offset] / alpha)
      const green = Math.min(255, pixels[offset + 1] / alpha)
      const blue = Math.min(255, pixels[offset + 2] / alpha)
      const shade = lightness(red, green, blue)
      const difference = Math.abs(shade - background) - 4
      if (!useCoverage && difference <= 0) continue
      const weight = useCoverage ? alpha : alpha * difference / 255
      addSample(moment, weight, (x + 0.5) / size, (y + 0.5) / size)
      support += alpha
      tone += shade * weight
      temperature += (red - blue) * weight
    }
  }
  if (!useCoverage && (moment.weight < 0.5 || support < Math.max(size * size * 0.006, visible * 0.012))) {
    return neutralPigment(pixels, size, seed, visible, background, true)
  }
  if (moment.weight < 0.5) return
  const gray = 52 + 0.30 * (tone / moment.weight)
  const warmth = Math.max(-1, Math.min(1, temperature / (moment.weight * 14)))
  const primary: RGB = [gray + 7 + 14 * warmth, gray + 10, gray + 15 - 8 * warmth].map(Math.round) as RGB
  return { primary, layout: { seed, primary: region(moment, visible) } }
}

export function siteLogoColors(pixels: ArrayLike<number>, size: number): SiteLogoColors | undefined {
  if (size < 1 || pixels.length !== size * size * 4) return
  const binCount = 12
  const bins: ColorBucket[] = Array.from({ length: binCount }, () =>
    ({ mass: 0, weight: 0, x: 0, y: 0, xx: 0, yy: 0, xy: 0, red: 0, green: 0, blue: 0 }))
  let visible = 0
  let totalLightness = 0
  let squareLightness = 0
  let perimeterWeight = 0
  let perimeterLightness = 0
  const perimeterWidth = Math.max(1, Math.round(size * 0.09))
  let seed = 2166136261

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const offset = (y * size + x) * 4
      const opacity = pixels[offset + 3]
      // Hash the quantized visual pixels in scan order so equivalent artwork keeps its layout.
      const visual = opacity < 16 ? 0 : (pixels[offset] >> 4) << 12 | (pixels[offset + 1] >> 4) << 8
        | (pixels[offset + 2] >> 4) << 4 | (opacity >> 4)
      seed = Math.imul(seed ^ visual, 16777619)
      const alpha = opacity / 255
      if (alpha < 0.45) continue
      visible += alpha
      const red = Math.min(255, pixels[offset] / alpha)
      const green = Math.min(255, pixels[offset + 1] / alpha)
      const blue = Math.min(255, pixels[offset + 2] / alpha)
      const shade = lightness(red, green, blue)
      totalLightness += alpha * shade
      squareLightness += alpha * shade * shade
      if (x < perimeterWidth || y < perimeterWidth || x >= size - perimeterWidth || y >= size - perimeterWidth) {
        perimeterWeight += alpha
        perimeterLightness += alpha * shade
      }
      const max = Math.max(red, green, blue)
      const chroma = max - Math.min(red, green, blue)
      // Flat light/dark backgrounds and slight JPEG color noise shouldn't outvote the logo.
      if (chroma < 25 || max < 42) continue
      const hue = max === red ? (green - blue) / chroma
        : max === green ? (blue - red) / chroma + 2 : (red - green) / chroma + 4
      const bucket = bins[(Math.round(hue * 2) + binCount) % binCount]
      const u = (x + 0.5) / size
      const v = (y + 0.5) / size
      const distance = Math.hypot(u - 0.5, v - 0.5)
      const weight = alpha * (0.42 + 0.58 * Math.sqrt(chroma / 255)) * (1 - 0.35 * distance)
      bucket.mass += alpha
      addSample(bucket, weight, u, v)
      bucket.red += red * weight
      bucket.green += green * weight
      bucket.blue += blue * weight
    }
  }
  seed >>>= 0

  const neighbors = (index: number) => [bins[(index + binCount - 1) % binCount], bins[(index + 1) % binCount]]
  const score = (bucket: ColorBucket, index: number) => bucket.weight + neighbors(index).reduce((sum, bin) => sum + 0.35 * bin.weight, 0)
  const minSupport = Math.max(size * size * 0.006, visible * 0.012)
  const clusters = bins.map((core, index) => ({
    index,
    score: score(core, index),
    support: core.mass + neighbors(index).reduce((sum, bin) => sum + bin.mass, 0),
  })).filter(({ support }) => support >= minSupport).sort((first, second) => second.score - first.score)
  const first = clusters[0]
  if (!first) {
    if (visible < Math.max(Math.min(2, size * size), size * size * 0.006)) return
    const average = totalLightness / visible
    const perimeterSize = size * size - Math.max(0, size - 2 * perimeterWidth) ** 2
    const alphaShape = visible < size * size * 0.94 && perimeterWeight < perimeterSize * 0.68
    const variation = Math.max(0, squareLightness / visible - average * average)
    return neutralPigment(pixels, size, seed, visible,
      perimeterWeight > perimeterSize * 0.35 ? perimeterLightness / perimeterWeight : average, alphaShape || variation < 9)
  }
  const second = clusters.find(({ index, score }) => {
    const distance = Math.abs(index - first.index)
    // Neighboring hues belong to the same pigment. Tiny accent pixels don't tint the whole page.
    return Math.min(distance, binCount - distance) >= 3 && score >= first.score * 0.22
  })
  const totalPigment = bins.reduce((total, bucket) => total + bucket.weight, 0)
  const pigment = (index: number): { color: RGB; area: SitePigmentRegion } => {
    const core = bins[index]
    const adjacent = neighbors(index)
    const combine = (key: keyof ColorBucket) =>
      core[key] + adjacent.reduce((sum, bin) => sum + 0.35 * bin[key], 0)
    const weight = combine('weight')
    return {
      color: [Math.round(combine('red') / weight), Math.round(combine('green') / weight), Math.round(combine('blue') / weight)],
      area: region({ weight, x: combine('x'), y: combine('y'), xx: combine('xx'), yy: combine('yy'), xy: combine('xy') }, totalPigment),
    }
  }
  const primary = pigment(first.index)
  const secondary = second ? pigment(second.index) : undefined
  return { primary: primary.color, secondary: secondary?.color, layout: { seed, primary: primary.area, secondary: secondary?.area } }
}
