/**
 * What happens to a picture **around** the two-colours-per-span fit
 * (`quantize.ts`), and what decides whether the result reads as pixel art: more
 * local contrast before it, one colour ramp for the whole picture when asked,
 * and stray dots removed after it.
 *
 * The fit already picks the best pair for each span, but it can only be as good
 * as what it is given. A dark painting sits almost whole on one side of the big
 * gap between black and the next MSX1 colour, so without the first step a face
 * in shadow comes out as a black cut-out.
 *
 * Pure math over an RGBA buffer, like the rest of the conversion.
 */

import type { Rgb } from './palette'
import type { RgbaImage } from './quantize'

/** One colour ramp, dark to light, as indices into the fixed MSX1 palette. */
export interface ToneRamp {
  id: string
  label: string
  colors: readonly number[]
}

/**
 * Ramps whose steps look evenly spaced and share a hue, so a picture mapped onto
 * one keeps its shading. Black first in all of them: it is the background in
 * every pattern mode.
 */
export const TONE_RAMPS: readonly ToneRamp[] = [
  { id: 'stone', label: 'Stone: black, gray, white', colors: [1, 14, 15] },
  { id: 'night', label: 'Night: black, blues, white', colors: [1, 4, 5, 15] },
  { id: 'ice', label: 'Ice: black, blue, cyan, white', colors: [1, 4, 7, 15] },
  { id: 'moss', label: 'Moss: black, greens', colors: [1, 12, 2, 3] },
  { id: 'blood', label: 'Blood: black, reds, white', colors: [1, 6, 9, 15] },
  { id: 'gold', label: 'Gold: black, red, yellows', colors: [1, 6, 10, 11] },
  { id: 'dusk', label: 'Dusk: black, blue, magenta, light red', colors: [1, 4, 13, 9] }
]

/** Blur radius of the "around here" average, in output dots: about one tile. */
const LOCAL_RADIUS = 7
/** How far one local standard deviation moves a dot from the middle. */
const LOCAL_GAIN = 0.28
/** Keeps flat areas flat: without it, noise in an even sky is stretched to full contrast. */
const FLAT_FLOOR = 0.05
/** Full detail still keeps this much of the picture's own light. */
const KEEP_GLOBAL = 0.25
/**
 * How much of an area's own light its middle keeps: at 0 a bright sky and a dark
 * wall both even out to mid gray, at 1 a shape in the dark stays in the dark.
 */
const KEEP_AREA = 0.55
/**
 * Light below this is the ramp's first colour, flat. MSX1 colours are all bright
 * (the darkest after black is mid-light), so spread evenly a ramp has hardly any
 * black in it and the picture loses its shadows and outlines.
 */
const RAMP_BLACK = 0.24
/** Radius and amount of the sharpening that makes up for the scaling down. */
const SHARPEN_RADIUS = 1.2
const SHARPEN = 1.5

/** Gaussian blur of `values`, counting only where `weight` is set; `weight` blurred the same way divides it. */
function blur(values: Float32Array, weight: Float32Array, width: number, height: number, sigma: number): Float32Array {
  const radius = Math.ceil(sigma * 3)
  const kernel = Float32Array.from({ length: radius * 2 + 1 }, (_, i) => Math.exp(-((i - radius) ** 2) / (2 * sigma * sigma)))
  const pass = (from: Float32Array, step: number, length: number, lines: number, lineStep: number): Float32Array => {
    const out = new Float32Array(from.length)
    for (let line = 0; line < lines; line++) {
      const base = line * lineStep
      for (let i = 0; i < length; i++) {
        let sum = 0
        const first = Math.max(-radius, -i)
        const last = Math.min(radius, length - 1 - i)
        for (let k = first; k <= last; k++) sum += from[base + (i + k) * step] * kernel[k + radius]
        out[base + i * step] = sum
      }
    }
    return out
  }
  const both = (from: Float32Array): Float32Array => pass(pass(from, 1, width, height, width), width, height, width, 1)
  const top = both(values.map((value, i) => value * weight[i]))
  const bottom = both(weight)
  return top.map((value, i) => (bottom[i] > 1e-6 ? value / bottom[i] : 0))
}

/** The value a share `at` (0-1) of the opaque dots fall below. */
function percentile(sorted: Float32Array, at: number): number {
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(at * (sorted.length - 1))))] : 0
}

/**
 * The picture with its light evened out, `detail` 0 (untouched) to 1: each dot
 * is measured against its surroundings, so shapes in the dark and in the glare
 * both show. Hue is kept; only how light each dot is changes. Dots under half
 * alpha are left alone and count for nothing.
 */
export function bringOutDetail(image: RgbaImage, detail: number): RgbaImage {
  const amount = Math.max(0, Math.min(1, detail))
  if (amount === 0) return image
  const { width, height } = image
  const count = width * height
  const light = new Float32Array(count)
  const weight = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    light[i] = lightOf(image.data, i * 4)
    weight[i] = image.data[i * 4 + 3] < 128 ? 0 : 1
  }
  const soft = blur(light, weight, width, height, SHARPEN_RADIUS)
  const sharp = light.map((value, i) => value + SHARPEN * amount * (value - soft[i]))

  const sorted = sharp.filter((_, i) => weight[i] > 0).sort()
  const low = percentile(sorted, 0.02)
  const range = percentile(sorted, 0.98) - low
  // One flat colour has no detail to bring out, and stretching it would only move it.
  if (range < 0.02) return image
  const even = sharp.map((value) => unit((value - low) / range))
  const mean = blur(even, weight, width, height, LOCAL_RADIUS)
  const spread = blur(even.map((value, i) => (value - mean[i]) ** 2), weight, width, height, LOCAL_RADIUS)

  const data = Uint8ClampedArray.from(image.data)
  const local = amount * (1 - KEEP_GLOBAL)
  for (let i = 0; i < count; i++) {
    if (!weight[i]) continue
    const middle = 0.5 + (mean[i] - 0.5) * KEEP_AREA
    const here = unit(middle + ((even[i] - mean[i]) / (Math.sqrt(spread[i]) + FLAT_FLOOR)) * LOCAL_GAIN)
    // Eased in from the picture's own light, so a little detail is a little change.
    const global = light[i] + (even[i] - light[i]) * amount
    relight(data, i * 4, light[i], global * (1 - local) + here * local)
  }
  return { width, height, data }
}

/**
 * The picture redrawn in one ramp: how light a dot is picks its place along
 * `ramp`, and it takes the mix of the two colours it falls between. The span fit
 * then chooses between the ramp's colours only.
 */
export function mapToRamp(image: RgbaImage, ramp: readonly Rgb[]): RgbaImage {
  if (ramp.length < 2) return image
  const data = Uint8ClampedArray.from(image.data)
  for (let at = 0; at < data.length; at += 4) {
    if (data[at + 3] < 128) continue
    const place = unit((lightOf(image.data, at) - RAMP_BLACK) / (1 - RAMP_BLACK)) * (ramp.length - 1)
    const step = Math.min(ramp.length - 2, Math.floor(place))
    const from = ramp[step]
    const to = ramp[step + 1]
    const share = place - step
    data[at] = from.r + (to.r - from.r) * share
    data[at + 1] = from.g + (to.g - from.g) * share
    data[at + 2] = from.b + (to.b - from.b) * share
  }
  return { width: image.width, height: image.height, data }
}

/**
 * Removes dots that touch no other dot of their colour, corners included: what
 * is left of a texture too fine for this resolution, and a tile of its own each
 * time. `span` is 8 where two colours share each 8×1 span (the dot then takes
 * the span's other colour, so the span still has at most two), 0 in a bitmap
 * mode (it takes the commonest colour around it). Transparent dots (index 0)
 * neither move nor count. Mutates `indices`; returns how many dots changed.
 */
export function removeStrayDots(indices: Uint8Array, width: number, height: number, span: 0 | 8): number {
  const before = indices.slice()
  let changed = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = y * width + x
      const own = before[at]
      if (own === 0) continue
      const around = new Map<number, number>()
      let alone = true
      for (let dy = -1; dy <= 1 && alone; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          const ny = y + dy
          if ((dx === 0 && dy === 0) || nx < 0 || ny < 0 || nx >= width || ny >= height) continue
          const other = before[ny * width + nx]
          if (other === own) {
            alone = false
            break
          }
          if (other !== 0) around.set(other, (around.get(other) ?? 0) + 1)
        }
      }
      if (!alone) continue
      let into = own
      if (span) {
        const start = y * width + x - (x % span)
        for (let i = start; i < start + Math.min(span, width - (x - (x % span))); i++) {
          if (before[i] !== own && before[i] !== 0) into = before[i]
        }
      } else {
        let most = 0
        for (const [color, count] of around) {
          if (count > most || (count === most && color < into)) {
            most = count
            into = color
          }
        }
      }
      if (into === own) continue
      indices[at] = into
      changed++
    }
  }
  return changed
}

/** Few enough colours that the picture was drawn, not photographed or painted: converting it should not redraw it. */
const DRAWN_COLORS = 48

/** Whether a picture is already pixel art, judged by how few colours its opaque dots use. */
export function looksDrawn(image: RgbaImage): boolean {
  const seen = new Set<number>()
  for (let at = 0; at < image.data.length; at += 4) {
    if (image.data[at + 3] < 128) continue
    seen.add((image.data[at] << 16) | (image.data[at + 1] << 8) | image.data[at + 2])
    if (seen.size > DRAWN_COLORS) return false
  }
  return true
}

function unit(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value
}

/** How light a dot looks, 0-1, from its gamma-encoded RGB (the 30/59/11 weights). */
function lightOf(data: ArrayLike<number>, at: number): number {
  return (data[at] * 0.299 + data[at + 1] * 0.587 + data[at + 2] * 0.114) / 255
}

/** Sets how light the dot at `at` is, keeping its hue; what a full channel cannot take turns it toward white. */
function relight(data: Uint8ClampedArray, at: number, was: number, to: number): void {
  const target = unit(to)
  if (was < 1 / 255) {
    data[at] = data[at + 1] = data[at + 2] = target * 255
    return
  }
  const scale = target / was
  const rgb = [data[at] * scale, data[at + 1] * scale, data[at + 2] * scale]
  const most = Math.max(...rgb)
  const gray = target * 255
  const keep = most > 255 && most > gray ? (255 - gray) / (most - gray) : 1
  for (let channel = 0; channel < 3; channel++) data[at + channel] = gray + (rgb[channel] - gray) * keep
}
