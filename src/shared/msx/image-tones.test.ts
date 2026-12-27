import { describe, expect, it } from 'vitest'
import { bringOutDetail, looksDrawn, mapToRamp, removeStrayDots, TONE_RAMPS } from './image-tones'
import { MSX1_PALETTE_RGB } from './palette'
import { quantize, type RgbaImage } from './quantize'
import { rowColorViolations } from './tile'

function picture(width: number, height: number, at: (x: number, y: number) => [number, number, number, number?]): RgbaImage {
  const data = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b, a = 255] = at(x, y)
      data.set([r, g, b, a], (y * width + x) * 4)
    }
  }
  return { width, height, data }
}

const gray = (value: number): [number, number, number] => [value, value, value]
/** How far apart the lightest and darkest gray of a rectangle are. */
function contrast(image: RgbaImage, x0: number, x1: number): number {
  let low = 255
  let high = 0
  for (let y = 4; y < image.height - 4; y++) {
    for (let x = x0; x < x1; x++) {
      const value = image.data[(y * image.width + x) * 4]
      low = Math.min(low, value)
      high = Math.max(high, value)
    }
  }
  return high - low
}

/** Left half: a faint pattern in the dark. Right half: a bright, even sky. */
const nightAndSky = picture(64, 32, (x, y) => (x < 32 ? gray(((x >> 2) + (y >> 2)) % 2 ? 40 : 15) : gray(235)))

describe('bringOutDetail', () => {
  it('makes shapes in the dark show', () => {
    const lit = bringOutDetail(nightAndSky, 1)
    expect(contrast(nightAndSky, 4, 24)).toBe(25)
    expect(contrast(lit, 4, 24)).toBeGreaterThan(75)
  })

  it('keeps an even bright area even and bright', () => {
    const lit = bringOutDetail(nightAndSky, 1)
    expect(contrast(lit, 54, 62)).toBeLessThan(12)
    expect(lit.data[(16 * 64 + 60) * 4]).toBeGreaterThan(170)
  })

  it('returns the picture itself at 0, and does not touch the source otherwise', () => {
    const before = nightAndSky.data.slice()
    expect(bringOutDetail(nightAndSky, 0)).toBe(nightAndSky)
    bringOutDetail(nightAndSky, 1)
    expect(nightAndSky.data).toEqual(before)
  })

  it('leaves one flat colour as it is', () => {
    const flat = picture(16, 16, () => [70, 90, 40])
    expect(bringOutDetail(flat, 1)).toBe(flat)
  })

  it('keeps the hue: a dark green lit up is still green', () => {
    const lit = bringOutDetail(picture(32, 32, (x) => (x % 8 < 4 ? [20, 60, 25] : [5, 15, 6])), 1)
    for (let at = 0; at < lit.data.length; at += 4) {
      expect(lit.data[at + 1]).toBeGreaterThanOrEqual(lit.data[at])
      expect(lit.data[at + 1]).toBeGreaterThanOrEqual(lit.data[at + 2])
    }
  })

  it('ignores transparent dots, in what it changes and in what it measures', () => {
    const holed = (hidden: number): RgbaImage => picture(32, 16, (x, y) => (x < 16 ? gray((x + y) % 4 < 2 ? 40 : 20) : [hidden, hidden, hidden, 0]))
    const a = bringOutDetail(holed(0), 1)
    const b = bringOutDetail(holed(255), 1)
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) expect(a.data[(y * 32 + x) * 4]).toBe(b.data[(y * 32 + x) * 4])
      expect(b.data[(y * 32 + 20) * 4]).toBe(255)
      expect(b.data[(y * 32 + 20) * 4 + 3]).toBe(0)
    }
  })
})

describe('tone ramps', () => {
  const ramp = picture(256, 8, (x) => gray(x))

  it('are entries of the MSX1 palette, black first, none twice and never the transparent one', () => {
    for (const { colors } of TONE_RAMPS) {
      expect(colors[0]).toBe(1)
      expect(new Set(colors).size).toBe(colors.length)
      expect(colors.every((index) => index > 0 && index < 16)).toBe(true)
    }
  })

  it('go from the first colour to the last, with real black in them', () => {
    const colors = [1, 4, 5, 15].map((index) => MSX1_PALETTE_RGB[index])
    const mapped = mapToRamp(ramp, colors)
    const at = (x: number): number[] => [...mapped.data.slice(x * 4, x * 4 + 3)]
    expect(at(0)).toEqual([0, 0, 0])
    expect(at(50)).toEqual([0, 0, 0])
    expect(at(255)).toEqual([255, 255, 255])
  })

  it('convert a picture to those colours only, all of them, two per row', () => {
    for (const { colors } of TONE_RAMPS) {
      for (const dither of ['none', 'solid', 'bayer4', 'floyd'] as const) {
        const { indices } = quantize(ramp, { mode: 'sc2', dither, ramp: colors })
        expect([...new Set(indices)].sort()).toEqual([...colors].sort())
        expect(rowColorViolations(indices, 256, 8)).toEqual([])
      }
    }
  })
})

describe("the 'solid' dither", () => {
  it('dots only the middle of the way between two colours', () => {
    const { indices } = quantize(picture(256, 8, (x) => gray(x)), { mode: 'sc2', dither: 'solid', ramp: [1, 15] })
    const mixed = (x: number): boolean => new Set(Array.from({ length: 8 }, (_, y) => indices[y * 256 + x])).size > 1
    const columns = Array.from({ length: 256 }, (_, x) => x).filter(mixed)
    expect(columns.length).toBeGreaterThan(8)
    expect(columns.length).toBeLessThan(80)
    // One band, not specks everywhere: Bayer over the same ramp dots most of it.
    expect(columns[columns.length - 1] - columns[0]).toBeLessThan(80)
  })
})

describe('removeStrayDots', () => {
  it('gives a lone dot the other colour of its span, and keeps two that touch', () => {
    const w = 8
    const indices = new Uint8Array(w * 5).fill(1)
    indices[2 * w + 3] = 15 // alone
    expect(removeStrayDots(indices, w, 5, 8)).toBe(1)
    expect([...new Set(indices)]).toEqual([1])

    indices[1 * w + 3] = 15
    indices[2 * w + 4] = 15 // touching at a corner
    expect(removeStrayDots(indices, w, 5, 8)).toBe(0)
  })

  it('never puts a third colour in a span', () => {
    // The dot's neighbours are mostly colour 4, but its own span holds only 1 beside it.
    const w = 16
    const indices = new Uint8Array(w * 3).fill(4)
    for (let x = 8; x < 16; x++) indices[w + x] = 1
    indices[w + 8] = 15
    removeStrayDots(indices, w, 3, 8)
    expect(indices[w + 8]).toBe(1)
    expect(rowColorViolations(indices, w, 3)).toEqual([])
  })

  it('leaves transparent dots, and does not fill with them', () => {
    const indices = new Uint8Array(8 * 3)
    indices[8 + 4] = 6
    expect(removeStrayDots(indices, 8, 3, 8)).toBe(0)
    expect(indices[8 + 4]).toBe(6)
  })

  it('takes the commonest neighbour in a bitmap mode', () => {
    const indices = Uint8Array.from([3, 3, 5, 3, 9, 5, 3, 3, 5])
    expect(removeStrayDots(indices, 3, 3, 0)).toBe(1)
    expect(indices[4]).toBe(3)
  })
})

describe('looksDrawn', () => {
  it('tells pixel art from a painting by its colours', () => {
    expect(looksDrawn(picture(32, 32, (x, y) => gray(((x + y) % 6) * 40)))).toBe(true)
    expect(looksDrawn(picture(32, 32, (x, y) => [x * 8, y * 8, 90]))).toBe(false)
  })
})

describe('without the new options', () => {
  it('converts exactly as before: none of them is on by itself', () => {
    const image = picture(64, 32, (x, y) => [x * 4, y * 8, (x + y) * 2])
    for (const mode of ['sc2', 'sc5'] as const) {
      const plain = quantize(image, { mode })
      expect(quantize(image, { mode, detail: 0, ramp: null, removeStray: false }).indices).toEqual(plain.indices)
      expect(quantize(image, { mode, detail: 1 }).indices).not.toEqual(plain.indices)
    }
  })
})
