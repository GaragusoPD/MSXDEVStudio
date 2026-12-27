/**
 * State behind the shared "Import image" flow (Spec 07 D): decode a picked
 * image, re-quantize it in a worker whenever an option changes, and expose the
 * before/after previews plus the lossiness report.
 *
 * Specs 08–10 mount `ImportImageDialog.vue` on top of this; the Resources
 * panel uses it standalone until they exist.
 */

import { onUnmounted, reactive, ref, shallowRef, toRaw, watch, type Ref } from 'vue'
import type { LossReport, PaletteChoice, DitherMode } from '../../../shared/msx/quantize'
import { looksDrawn } from '../../../shared/msx/image-tones'
import { reduceTiles } from '../../../shared/msx/tile-reduce'
import { MODES, type ScreenMode } from '../../../shared/msx/modes'
import type { Rgb } from '../../../shared/msx/palette'
import type { QuantizeRequest, QuantizeResponse } from '../workers/quantize.worker'

export interface ImportOptions {
  mode: ScreenMode
  palette: PaletteChoice
  dither: DitherMode
  /** The target document's size, when it has one of its own — see `fitToMode`. */
  fitWidth?: number
  fitHeight?: number
  /** With a locked palette: the entries the conversion may refill — see `QuantizeOptions.freeEntries`. */
  freeEntries?: number[]
  /** The part of the picked image to convert, in its own pixels; null for all of it. */
  crop?: CropRect | null
  /** See `QuantizeOptions`: local contrast 0-1, one colour ramp for the whole picture, stray dots out. */
  detail: number
  ramp: number[] | null
  removeStray: boolean
}

/** What a painting or a photo starts on in a two-colours-per-row mode; pixel art starts with everything off. */
export const PAINTED_TONES = { dither: 'solid', detail: 0.5, removeStray: true } as const
export const DRAWN_TONES = { dither: 'none', detail: 0, removeStray: false } as const

export interface CropRect {
  x: number
  y: number
  width: number
  height: number
}

export interface ImportResult {
  width: number
  height: number
  indices: Uint8Array
  palette: number[] | null
  rgb: Rgb[]
  report: LossReport
}

export interface ImageImport {
  fileName: Ref<string | null>
  source: Ref<ImageData | null>
  options: ImportOptions
  /** What the dialog hands over: the conversion, brought down to `reduceTo` tiles when that is set. */
  result: Ref<ImportResult | null>
  /** The conversion before any reduction — what the picture needs. */
  converted: Ref<ImportResult | null>
  /** "Reduce to fit": at most this many distinct tiles in `result`, merging the most alike. Null: as converted. */
  reduceTo: Ref<number | null>
  /** How many tiles the reduction merged away. */
  merged: Ref<number>
  busy: Ref<boolean>
  error: Ref<string | null>
  loadFile(file: File): Promise<void>
  reset(): void
  /** Paints an ImageData of the converted result — the "after" preview. */
  toImageData(result: ImportResult): ImageData
}

/**
 * Scales an image to what the mode can actually hold, when it is larger.
 *
 * Only SCREEN 3 needs it in practice: its screen is 64×48 *blocks*, so a 256×192
 * picture has to be reduced 4:1 before quantizing rather than cropped — the
 * aspect is unchanged because a block is square, and reducing first is also what
 * gives the quantizer a fair average of each block's colours.
 *
 * The browser's own scaler does the work; there is no resampler here to get
 * wrong. Images already small enough are returned untouched.
 */
export function fitToMode(image: ImageData, mode: ScreenMode, fitWidth?: number, fitHeight?: number): ImageData {
  const info = MODES[mode]
  // The target is the *document's* size when it has one — a screen larger than
  // the display is a world, and importing into it should fill the world rather
  // than shrink it back to one screenful.
  const limitW = fitWidth ?? info.width
  const limitH = fitHeight ?? info.height
  if (image.width <= limitW && image.height <= limitH) return image
  const scale = Math.min(limitW / image.width, limitH / image.height)
  const width = Math.max(1, Math.round(image.width * scale))
  const height = Math.max(1, Math.round(image.height * scale))
  const from = new OffscreenCanvas(image.width, image.height)
  const fromContext = from.getContext('2d')
  const to = new OffscreenCanvas(width, height)
  const context = to.getContext('2d')
  if (!fromContext || !context) return image
  fromContext.putImageData(image, 0, 0)
  // The default quality skips source pixels on a big reduction, and what it
  // keeps by chance becomes noise once each row has two colours.
  context.imageSmoothingQuality = 'high'
  context.drawImage(from, 0, 0, width, height)
  return context.getImageData(0, 0, width, height)
}

/** Decodes any image the browser understands into raw RGBA. Exported (Spec 10): the screen editor
 *  also decodes a `Blob` built from a project file's bytes (`fs:readBinary`), not just a picked `File`. */
export async function decode(file: Blob): Promise<ImageData> {
  const bitmap = await createImageBitmap(file)
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Could not get a 2D context to decode the image.')
    context.drawImage(bitmap, 0, 0)
    return context.getImageData(0, 0, bitmap.width, bitmap.height)
  } finally {
    bitmap.close()
  }
}

/**
 * `suggest`: set the dither, detail and stray-dot options from each picture
 * picked (`PAINTED_TONES` or `DRAWN_TONES`) instead of leaving them as given.
 */
export function useImageImport(initial: Partial<ImportOptions> = {}, { suggest = false } = {}): ImageImport {
  const fileName = ref<string | null>(null)
  const source = ref<ImageData | null>(null)
  const converted = shallowRef<ImportResult | null>(null)
  const result = shallowRef<ImportResult | null>(null)
  const reduceTo = ref<number | null>(null)
  const merged = ref(0)
  const busy = ref(false)
  const error = ref<string | null>(null)
  const options = reactive<ImportOptions>({
    mode: initial.mode ?? 'sc2',
    palette: Array.isArray(initial.palette) ? [...initial.palette] : (initial.palette ?? 'optimized'),
    freeEntries: initial.freeEntries ? [...initial.freeEntries] : [],
    dither: initial.dither ?? 'none',
    fitWidth: initial.fitWidth,
    fitHeight: initial.fitHeight,
    crop: initial.crop ?? null,
    detail: initial.detail ?? 0,
    ramp: initial.ramp ? [...initial.ramp] : null,
    removeStray: initial.removeStray ?? false
  })

  /** What the options were last suggested for: the same kind again keeps what the user has set since. */
  let suggestedFor: boolean | null = null
  function suggestTones(): void {
    if (!suggest || !source.value) return
    const model = MODES[options.mode].colorModel
    const painted = (model === 'row2' || model === 'group2') && !looksDrawn(source.value)
    if (painted === suggestedFor) return
    suggestedFor = painted
    Object.assign(options, painted ? PAINTED_TONES : DRAWN_TONES)
  }

  const worker = new Worker(new URL('../workers/quantize.worker.ts', import.meta.url), { type: 'module' })
  let nextId = 0
  let pending = -1

  worker.onmessage = (event: MessageEvent<QuantizeResponse>): void => {
    // Options can change while a conversion is in flight; ignore stale answers.
    if (event.data.id !== pending) return
    busy.value = false
    if (event.data.error) {
      error.value = event.data.error
      converted.value = null
      return
    }
    error.value = null
    converted.value = {
      width: event.data.width,
      height: event.data.height,
      indices: new Uint8Array(event.data.indices),
      palette: event.data.palette,
      rgb: event.data.rgb,
      report: event.data.report
    }
  }

  function convert(): void {
    const picked = source.value
    if (!picked) return
    // Reduce before quantizing, not after: SCREEN 3's 64×48 is four times
    // smaller than the art it is usually made from, and averaging the colours
    // down is the conversion, not a step after it.
    const image = fitToMode(cropImage(picked, options.crop ?? null), options.mode, options.fitWidth, options.fitHeight)
    busy.value = true
    pending = ++nextId
    // The worker consumes the buffer, so hand it a copy: the source stays live
    // for the "before" preview and for the next option change.
    const data = image.data.slice().buffer as ArrayBuffer
    // `toRaw`: a locked palette is an array, and through the reactive proxy
    // it is a Proxy — which structured clone refuses to post.
    const raw = toRaw(options)
    const request: QuantizeRequest = {
      id: pending,
      width: image.width,
      height: image.height,
      data,
      options: {
        ...raw,
        palette: Array.isArray(raw.palette) ? [...toRaw(raw.palette)] : raw.palette,
        freeEntries: [...toRaw(raw.freeEntries ?? [])],
        // Ramps are entries of the MSX1 palette; any other palette has other colours there.
        ramp: raw.ramp && usesMsx1Palette(raw) ? [...toRaw(raw.ramp)] : null
      }
    }
    worker.postMessage(request, [data])
  }

  // Before the conversion's own watcher, so a new mode converts once, with its options.
  watch(() => options.mode, suggestTones, { flush: 'sync' })
  watch(
    () => [
      options.mode,
      options.palette,
      options.dither,
      options.fitWidth,
      options.fitHeight,
      options.freeEntries,
      options.crop,
      options.detail,
      options.ramp,
      options.removeStray
    ],
    convert
  )

  // Whole tiles are swapped for their nearest kept neighbour, after the
  // conversion and on the main thread: about 20 ms for a screen.
  watch(
    [converted, reduceTo],
    ([conversion, budget]) => {
      merged.value = 0
      if (!conversion || budget === null) {
        result.value = conversion
        return
      }
      const reduced = reduceTiles(conversion.indices, conversion.width, conversion.height, conversion.rgb, budget)
      merged.value = reduced.merged
      result.value = reduced.merged ? { ...conversion, indices: reduced.indices } : conversion
    },
    { immediate: true }
  )

  async function loadFile(file: File): Promise<void> {
    try {
      error.value = null
      fileName.value = file.name
      options.crop = null
      source.value = await decode(file)
      suggestTones()
      convert()
    } catch (loadError) {
      error.value = loadError instanceof Error ? loadError.message : String(loadError)
      source.value = null
      converted.value = null
    }
  }

  function reset(): void {
    fileName.value = null
    source.value = null
    converted.value = null
    error.value = null
    options.crop = null
  }

  function toImageData(converted: ImportResult): ImageData {
    const out = new ImageData(converted.width, converted.height)
    for (let i = 0; i < converted.indices.length; i++) {
      const color = converted.rgb[converted.indices[i]] ?? { r: 0, g: 0, b: 0 }
      out.data[i * 4] = color.r
      out.data[i * 4 + 1] = color.g
      out.data[i * 4 + 2] = color.b
      // Index 0 is the MSX's transparent entry; show it as a hole, not black.
      out.data[i * 4 + 3] = converted.indices[i] === 0 ? 0 : 255
    }
    return out
  }

  onUnmounted(() => worker.terminate())

  return { fileName, source, options, result, converted, reduceTo, merged, busy, error, loadFile, reset, toImageData }
}

/** Whether a conversion comes out in the fixed MSX1 colours, by the mode or by choice: what a tone ramp needs. */
export function usesMsx1Palette(options: Pick<ImportOptions, 'mode' | 'palette'>): boolean {
  const { palette } = MODES[options.mode]
  return palette === 'fixed' || (palette === 'grb333' && options.palette === 'msx1')
}

/** The part of `image` inside `crop`, clamped to it; the image itself when there is no crop. */
export function cropImage(image: ImageData, crop: CropRect | null): ImageData {
  if (!crop) return image
  const x = Math.max(0, Math.min(image.width - 1, Math.round(crop.x)))
  const y = Math.max(0, Math.min(image.height - 1, Math.round(crop.y)))
  const width = Math.max(1, Math.min(image.width - x, Math.round(crop.width)))
  const height = Math.max(1, Math.min(image.height - y, Math.round(crop.height)))
  if (x === 0 && y === 0 && width === image.width && height === image.height) return image
  const out = new ImageData(width, height)
  for (let row = 0; row < height; row++) {
    const from = ((y + row) * image.width + x) * 4
    out.data.set(image.data.subarray(from, from + width * 4), row * width * 4)
  }
  return out
}
