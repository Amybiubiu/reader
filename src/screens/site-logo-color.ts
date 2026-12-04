type RGB = [number, number, number]
export type SiteLogoColors = { primary: RGB; secondary?: RGB }

export const siteSampleSize = 32

type ColorBucket = {
  mass: number
  weight: number
  red: number
  green: number
  blue: number
}

export function siteLogoColors(pixels: ArrayLike<number>, size: number): SiteLogoColors | undefined {
  if (pixels.length !== size * size * 4) return
  const binCount = 12
  const bins: ColorBucket[] = Array.from({ length: binCount }, () =>
    ({ mass: 0, weight: 0, red: 0, green: 0, blue: 0 }))
  let visible = 0

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const offset = (y * size + x) * 4
      const alpha = pixels[offset + 3] / 255
      if (alpha < 0.45) continue
      visible += alpha
      const red = Math.min(255, pixels[offset] / alpha)
      const green = Math.min(255, pixels[offset + 1] / alpha)
      const blue = Math.min(255, pixels[offset + 2] / alpha)
      const max = Math.max(red, green, blue)
      const chroma = max - Math.min(red, green, blue)
      // Flat light/dark backgrounds and slight JPEG color noise shouldn't outvote the logo.
      if (chroma < 25 || max < 42) continue
      const hue = max === red ? (green - blue) / chroma
        : max === green ? (blue - red) / chroma + 2 : (red - green) / chroma + 4
      const bucket = bins[(Math.round(hue * 2) + binCount) % binCount]
      const distance = Math.hypot((x + 0.5) / size - 0.5, (y + 0.5) / size - 0.5)
      const weight = alpha * (0.42 + 0.58 * Math.sqrt(chroma / 255)) * (1 - 0.35 * distance)
      bucket.mass += alpha
      bucket.weight += weight
      bucket.red += red * weight
      bucket.green += green * weight
      bucket.blue += blue * weight
    }
  }

  const neighbors = (index: number) => [bins[(index + binCount - 1) % binCount], bins[(index + 1) % binCount]]
  const score = (bucket: ColorBucket, index: number) => bucket.weight + neighbors(index).reduce((sum, bin) => sum + 0.35 * bin.weight, 0)
  const minSupport = Math.max(size * size * 0.006, visible * 0.012)
  const clusters = bins.map((core, index) => ({
    index,
    score: score(core, index),
    support: core.mass + neighbors(index).reduce((sum, bin) => sum + bin.mass, 0),
  })).filter(({ support }) => support >= minSupport).sort((first, second) => second.score - first.score)
  const first = clusters[0]
  if (!first) return
  const second = clusters.find(({ index, score }) => {
    const distance = Math.abs(index - first.index)
    // Neighboring hues belong to the same pigment. Tiny accent pixels don't tint the whole page.
    return Math.min(distance, binCount - distance) >= 3 && score >= first.score * 0.22
  })
  const color = (index: number): RGB => {
    const core = bins[index]
    const adjacent = neighbors(index)
    const combine = (key: 'weight' | 'red' | 'green' | 'blue') =>
      core[key] + adjacent.reduce((sum, bin) => sum + 0.35 * bin[key], 0)
    const weight = combine('weight')
    return [Math.round(combine('red') / weight), Math.round(combine('green') / weight), Math.round(combine('blue') / weight)]
  }
  return { primary: color(first.index), secondary: second ? color(second.index) : undefined }
}
