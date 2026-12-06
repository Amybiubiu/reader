// Guards the reader's bundled typefaces: the exact PostScript names the native module asks for,
// the family/weight pairs that make up each serif, and the character coverage those fonts must
// keep. Run with `npm run check:fonts`.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const fontDir = fileURLToPath(new URL('../assets/reed/fonts/', import.meta.url))

function tables(buffer) {
  const count = buffer.readUInt16BE(4)
  const found = {}
  for (let index = 0; index < count; index += 1) {
    const record = 12 + index * 16
    found[buffer.toString('ascii', record, record + 4)] = {
      offset: buffer.readUInt32BE(record + 8),
      length: buffer.readUInt32BE(record + 12),
    }
  }
  return found
}

function nameTable(buffer, table) {
  const base = table.offset
  const count = buffer.readUInt16BE(base + 2)
  const storage = base + buffer.readUInt16BE(base + 4)
  const names = new Map()
  for (let index = 0; index < count; index += 1) {
    const record = base + 6 + index * 12
    const platform = buffer.readUInt16BE(record)
    const encoding = buffer.readUInt16BE(record + 2)
    const nameID = buffer.readUInt16BE(record + 6)
    const length = buffer.readUInt16BE(record + 8)
    const offset = buffer.readUInt16BE(record + 10)
    if (names.has(nameID)) continue
    const bytes = buffer.subarray(storage + offset, storage + offset + length)
    if (platform === 3) names.set(nameID, Buffer.from(bytes).swap16().toString('utf16le'))
    else if (platform === 1 && encoding === 0) names.set(nameID, bytes.toString('latin1'))
  }
  return names
}

function cmapTable(buffer, table) {
  const base = table.offset
  const count = buffer.readUInt16BE(base + 2)
  let chosen
  for (let index = 0; index < count; index += 1) {
    const record = base + 4 + index * 8
    const platform = buffer.readUInt16BE(record)
    const encoding = buffer.readUInt16BE(record + 2)
    if (platform !== 3 || (encoding !== 1 && encoding !== 10)) continue
    const offset = base + buffer.readUInt32BE(record + 4)
    if (chosen === undefined || buffer.readUInt16BE(offset) === 12) chosen = offset
  }
  if (chosen === undefined) throw new Error('no Unicode cmap')
  return chosen
}

function codepoints(buffer, cmap) {
  const format = buffer.readUInt16BE(cmap)
  const points = new Set()
  if (format === 12) {
    const groups = buffer.readUInt32BE(cmap + 12)
    for (let index = 0; index < groups; index += 1) {
      const group = cmap + 16 + index * 12
      const start = buffer.readUInt32BE(group)
      const end = buffer.readUInt32BE(group + 4)
      for (let point = start; point <= end; point += 1) points.add(point)
    }
    return points
  }
  if (format === 4) {
    const segments = buffer.readUInt16BE(cmap + 6) / 2
    const ends = cmap + 14
    const starts = ends + segments * 2 + 2
    const deltas = starts + segments * 2
    const ranges = deltas + segments * 2
    for (let index = 0; index < segments; index += 1) {
      const start = buffer.readUInt16BE(starts + index * 2)
      const end = buffer.readUInt16BE(ends + index * 2)
      const delta = buffer.readUInt16BE(deltas + index * 2)
      const range = buffer.readUInt16BE(ranges + index * 2)
      for (let point = start; point <= end && point !== 0xFFFF; point += 1) {
        if (range === 0) points.add(point)
        else {
          const glyph = buffer.readUInt16BE(ranges + index * 2 + range + (point - start) * 2)
          if (glyph !== 0) points.add(point)
        }
      }
    }
    return points
  }
  throw new Error(`unsupported cmap format ${format}`)
}

const faces = [
  { file: 'ReaderSongtiSC.otf', postScript: 'NotoSerifCJKsc-Regular', family: 'Noto Serif CJK SC', expectedWeight: 400, chinese: true },
  { file: 'ReaderSongtiSC-Bold.otf', postScript: 'NotoSerifCJKsc-Bold', family: 'Noto Serif CJK SC', expectedWeight: 700, chinese: true },
  { file: 'SourceSerif4-Regular.otf', postScript: 'SourceSerif4-Regular', family: 'Source Serif 4', expectedWeight: 400 },
  { file: 'SourceSerif4-Bold.otf', postScript: 'SourceSerif4-Bold', family: 'Source Serif 4', expectedWeight: 700 },
  { file: 'SourceSerif4-It.otf', postScript: 'SourceSerif4-It', family: 'Source Serif 4', expectedWeight: 400 },
  { file: 'SourceSerif4-BoldIt.otf', postScript: 'SourceSerif4-BoldIt', family: 'Source Serif 4', expectedWeight: 700 },
]

// Text a reader can meet in an article: common Han, traditional forms, CJK punctuation, quotes
// and dashes, plus characters that used to be missing from the narrow subset.
const chineseSample = '今天的报道讨论了人工智能、经济增长与监管。读者在《金融时报》看到“引号”、破折号和省略号……臺北說個這黾龢爨齉'
const latinSample = 'The quick brown fox jumps over the lazy dog. “Quotes” — dashes, 0123456789.'

const loaded = []
for (const face of faces) {
  const buffer = readFileSync(fontDir + face.file)
  const table = tables(buffer)
  const names = nameTable(buffer, table.name)
  const points = codepoints(buffer, cmapTable(buffer, table.cmap))
  const weight = buffer.readUInt16BE(table['OS/2'].offset + 4)
  loaded.push({ ...face, names, points, actualWeight: weight })
}

const failures = []
function expect(condition, message) {
  if (!condition) failures.push(message)
}

for (const face of loaded) {
  expect(face.names.get(6) === face.postScript, `${face.file}: PostScript name ${face.names.get(6)}, expected ${face.postScript}`)
  expect(face.names.get(1) === face.family, `${face.file}: family ${face.names.get(1)}, expected ${face.family}`)
  expect(face.actualWeight === face.expectedWeight, `${face.file}: weight ${face.actualWeight}, expected ${face.expectedWeight}`)
}

const chineseRegular = loaded[0]
const chineseBold = loaded[1]
const han = [...chineseRegular.points].filter((point) => (point >= 0x3400 && point <= 0x9FFF) || (point >= 0xF900 && point <= 0xFAFF))
expect(han.length >= 10000, `Chinese serif covers only ${han.length} Han codepoints; the bundled subset must stay wide`)
expect(chineseRegular.points.size >= 11000, `Chinese serif maps only ${chineseRegular.points.size} codepoints`)
for (const character of chineseSample) {
  const point = character.codePointAt(0)
  expect(chineseRegular.points.has(point), `Chinese serif is missing ${character} (U+${point.toString(16).toUpperCase()})`)
  expect(chineseBold.points.has(point), `Chinese bold is missing ${character} (U+${point.toString(16).toUpperCase()})`)
}
for (const face of loaded.filter((item) => !item.chinese)) {
  for (const character of latinSample) {
    const point = character.codePointAt(0)
    expect(face.points.has(point), `${face.file} is missing ${JSON.stringify(character)}`)
  }
}

if (failures.length) {
  console.error(failures.join('\n'))
  process.exit(1)
}
console.log(`reader fonts ok: ${loaded.length} faces, ${chineseRegular.points.size} CJK codepoints`)
