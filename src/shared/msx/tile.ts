/**
 * `*.tiles.json` (Spec 08): the pattern-mode tileset model, stored as the
 * hardware bytes so export is a memcpy, plus the constraint logic that makes
 * illegal tiles impossible.
 *
 * Hardware recap:
 * - **sc2 / sc4** — 8 pattern bytes per tile (bit set = foreground) and 8
 *   color bytes, one per 8×1 row, packed `FG<<4 | BG`.
 * - **sc1** — same 8 pattern bytes, but one color byte per *group of 8 tiles*
 *   (32 bytes for a 256-tile bank). Every pixel of all 8 tiles in the group
 *   shares that FG/BG pair.
 */

import { defineName, type HelperC } from './emitC'
import { MSX1_PALETTE_GRB } from './palette'
import { isTileMode, type TileMode } from './modes'
import type { ExportBlock } from './resource'

export const TILE_SIZE = 8
export const MAX_TILES = 256
/** sc1 shares one color byte across this many consecutive tiles. */
export const SC1_GROUP = 8

export interface TileEntry {
  /** 8 bytes, one per row, MSB = leftmost pixel. */
  pattern: number[]
  /** 8 bytes `FG<<4 | BG`, one per row. Empty in sc1 (see `groupColors`). */
  color: number[]
}

export interface TilesDoc {
  version: 1
  mode: TileMode
  /**
   * Reserves tile 0 as "nothing": locked all-blank, drawn as a checkerboard,
   * and skipped when a meta-tile is stamped over it. That last part is the
   * point — a name table has no holes, so the only way to see through a cell
   * is not to write it, and a meta-tile needs exactly that to be transparent.
   *
   * False in every file written before meta-tiles became objects, because tile
   * 0 is real art in real projects: `demo_msx1`'s tileset holds a solid block
   * there and its background map draws it 274 times. True for newly created
   * tilesets. Turning it on for an existing one is a migration — every index
   * shifts by one — not a toggle.
   */
  reserveTile0: boolean
  /** MSX1 modes: null (fixed TMS9918A palette). sc4: 16 packed GRB333 entries. */
  palette: number[] | null
  count: number
  tiles: TileEntry[]
  /** sc1 only: `ceil(count / 8)` bytes, one FG/BG pair per group of 8 tiles. */
  groupColors: number[]
  /**
   * Eight gameplay bits per tile, one byte each, in the manner of PICO-8's
   * sprite flags: what a tile *means* to the game rather than how it looks.
   * Meaning is entirely the game's to decide (bit 0 solid, bit 1 collectable,
   * and so on). Exported as a table indexed by tile id, so collision is a
   * lookup rather than a chain of comparisons.
   */
  flags: number[]
  /** Named multi-tile designs over the tiles above. Empty in files that predate them. */
  blocks: TileBlock[]
  export: ExportBlock | null
  /**
   * Per-bank overrides for SCREEN 2/4's three pattern banks, `[bank0, bank1,
   * bank2]`. `bankTiles[b][i]`, when present, is the art bank `b` shows at
   * hardware index `i` instead of `tiles[i]`.
   *
   * Empty in every file that predates banking and in every tileset that does
   * not need it — which is most of them: a game that draws the same tile at any
   * screen height wants one bank replicated, which is what falling back to
   * `tiles` gives it, and what `VDP_LoadPattern_GM2` already does.
   */
  bankTiles: TileEntry[][]

  /**
   * How many indices, counting down from 255, are reserved for meta-tiles —
   * shared, so a meta's index means the same art in every bank. Stored rather
   * than derived: an all-blank tile is legitimate art, so "the trailing shared
   * entries" cannot be read off the data.
   */
  sharedTiles: number

  /**
   * Where each bank's own art was copied from — another tileset's path, per
   * bank, or null — so the map editor can copy it again on demand. A record,
   * not a link: the art is this tileset's from then on, edited here, and
   * nothing rebuilds it behind the user's back. Absent until a bank has one.
   */
  bankSources?: (string | null)[]

  /**
   * Animations attached to this tileset (`*.anim-tiles.json`), each driving a
   * window of consecutive slots. Empty in every file written before animations
   * were their own resource. See `TileAnimBinding`.
   */
  animations: TileAnimBinding[]

  /**
   * Meta-tiles attached to this tileset (`*.meta-tiles.json` version 3, which
   * own their pixels), each resolved into tile numbers here. Empty in every
   * file written before meta-tiles were their own entities. See `MetaBinding`.
   */
  metas: MetaBinding[]
}

/**
 * A meta-tile attached to a tileset: the tile each of its cells shows *in this
 * tileset*. The meta owns its pixels and names no tileset, so attaching is what
 * turns its art into numbers a name table can hold — and the same meta can be
 * attached to several tilesets, each with its own numbers.
 *
 * - A **see-through** cell (the meta's `holes`) is 0, and only then: a meta's
 *   art never resolves to tile 0, so a 0 here always means "skip this write" —
 *   the convention every meta draw already follows.
 * - A **still** cell is a tile holding its art, shared with any identical tile
 *   already in the set (`findOrCreateTile`).
 * - A cell that **changes between poses** is a slot of the meta's window: an
 *   ordinary `TileAnimBinding` filed under the meta's path, which the tileset's
 *   `_Animate()` plays like any attached animation.
 *
 * `cells` is derived data, as everything on a binding is: the tile editor
 * re-resolves it from the meta file on load, and the exporter before every
 * export, through one `resolveMeta` (`meta-owned.ts`).
 */
export interface MetaBinding {
  /** Project-relative path of the `.meta-tiles.json`. */
  path: string
  /** The meta's export symbol — what comments and the window's C name. */
  name: string
  width: number
  height: number
  /** The meta's eight gameplay bits, for the tileset's meta table. */
  flags: number
  /** Poses, mirrored; more than one means the meta has a window. */
  frames: number
  /** `width * height` tile numbers, row-major; 0 is a see-through cell. */
  cells: number[]
}

/** True for the path of a meta-tile file — a window filed under one belongs to that meta. */
export function isMetaPath(path: string): boolean {
  return /\.meta-tiles\.json$/i.test(path)
}

/** How an animation runs past its last pose. */
export type AnimLoop = 'loop' | 'pingpong' | 'once'
export const ANIM_LOOPS: readonly AnimLoop[] = ['loop', 'pingpong', 'once']

/**
 * An animation attached to a tileset: the window of slots it drives, and what
 * the tileset's generated C needs to know about the animation without opening
 * its file.
 *
 * The window is `slot … slot + width*height - 1`, consecutive and row-major, so
 * one step is one `VDP_LoadPattern_GM2` with a count rather than a call per
 * cell. Its static art is the animation's frame 0, written there by whoever has
 * the animation in hand (the tile editor on attach and load, the exporter
 * before every export) — so a map, an export or an editor that does not play
 * animations shows the resting pose, never stale art.
 *
 * Everything after `bank` is a **mirror** of the animation file, for the reason
 * `MetaRef` mirrors a meta: `shared/` is dependency-free and the exporter
 * renders one resource at a time. `animRefFrom` (`tile-anim.ts`) is the one
 * builder, used by the editor and the exporter alike.
 */
export interface TileAnimBinding {
  /** Project-relative path of the `.anim-tiles.json`. */
  path: string
  /** First slot of the window. */
  slot: number
  /**
   * Null: the common set, shown in every bank (an unbanked tileset, or a
   * banked one's index no bank overrides). 0-2: that bank's own art at those
   * indices — the step writes that bank only.
   */
  bank: number | null
  /** The animation's export symbol — what the generated C `extern`s. */
  name: string
  width: number
  height: number
  frames: number
  /** False when every pose has the same colour bytes — the step then copies patterns only. */
  colorsVary: boolean
  loop: AnimLoop
}

/** Tiles in an animation window. */
export function animCells(binding: { width: number; height: number }): number {
  return binding.width * binding.height
}

/**
 * A design bigger than one tile — a door, a tree, a boss face — authored on
 * one canvas instead of as N separate 8×8 cells the user has to assemble in
 * their head.
 *
 * A block owns no pixels: it is `width × height` *references* into `tiles`,
 * so painting a block paints the tiles it points at, and the same tile may
 * appear in several blocks (or in none). Structurally this is `map-editor`'s
 * `Stamp` plus a name, deliberately — a block can be handed to `applyStamp`
 * as-is.
 */
export interface TileBlock {
  name: string
  /** In tiles, not pixels. */
  width: number
  height: number
  /** `width * height` tile indices, row-major. */
  tiles: number[]
}

/** How many gameplay bits a tile carries. Eight, so one byte per tile. */
export const TILE_FLAG_COUNT = 8

/** Tiles per axis in a block. 8 × 8 tiles = 64 × 64 px, past any practical design. */
/**
 * Widest and tallest a block may be, per axis. There is no hardware unit here —
 * a block is just references into the bank — so the limit is what the generated
 * C can express: `_DrawBlock` takes the width and height as `u8`. The table
 * offset is a `u16`, so many large blocks are fine; it is the axes that cap.
 *
 * Anything past 32x24 cannot be stamped onto the screen in one call, but the
 * data is still valid, so that is left to judgement rather than enforced.
 */
export const MAX_BLOCK = 255

const zeros = (n: number): number[] => new Array<number>(n).fill(0)

/**
 * What tile 0 holds under `reserveTile0` — pattern and colour both zero, not
 * the `0xf1` white-on-black every other blank tile gets. Colour 0 is the MSX's
 * transparent palette entry, so this renders through the checkerboard path
 * `TileCanvas.vue` already has for index 0, with no new drawing code.
 */
export function blankTileEntry(mode: TileMode): TileEntry {
  return { pattern: zeros(TILE_SIZE), color: mode === 'sc1' ? [] : zeros(TILE_SIZE) }
}

/** SCREEN 2/4's pattern table is three banks of 256; SCREEN 1's is one. */
export const BANK_COUNT = 3

/** True once any bank carries art of its own. Never true in sc1. */
export function isBanked(doc: TilesDoc): boolean {
  return doc.bankTiles.some((bank) => bank.length > 0)
}

/**
 * The art a name-table byte means, for a cell in the given bank.
 *
 * The one place the override rule lives, so the editors, the map renderer and
 * the exporter cannot disagree about what a screen actually shows.
 */
export function bankTileAt(doc: TilesDoc, bank: number, index: number): TileEntry {
  return doc.bankTiles[bank]?.[index] ?? doc.tiles[index] ?? blankTileEntry(doc.mode)
}

/**
 * Bank `bank` of `doc`, its art replaced by a copy of `source`'s — the tiles
 * `source` shows in that same third of the screen, which for an unbanked
 * source is its one set. `path` is recorded in `bankSources` so the copy can
 * be made again. A string is why it cannot be done.
 *
 * Capped beneath the shared meta-tile region, as every bank is; `dropped`
 * says how many did not fit. A window an animation drives in this bank would
 * go on writing its poses over the new art, so that refuses. The source's
 * attached meta-tiles do not come along — their tiles arrive as plain art.
 */
export function fillBank(
  doc: TilesDoc,
  bank: number,
  source: TilesDoc,
  path: string
): { doc: TilesDoc; copied: number; dropped: number } | string {
  if (!isBanked(doc)) return 'Switch the screen to Banked first — a repeated set has no bank of its own to fill.'
  if (bank < 0 || bank >= BANK_COUNT) return `There is no bank ${bank + 1}.`
  if (source.mode !== doc.mode) return `${path.split('/').pop()} is ${source.mode.toUpperCase()}, and this tileset is ${doc.mode.toUpperCase()}.`
  const animated = doc.animations.find((binding) => binding.bank === bank)
  if (animated) return `An animation (${animated.path.split('/').pop()}) plays in bank ${bank + 1}. Detach it first.`
  const length = Math.max(source.count, source.bankTiles[bank]?.length ?? 0)
  const art = Array.from({ length }, (_, i) => bankTileAt(source, bank, i))
  const budget = MAX_TILES - doc.sharedTiles
  const copy = art.slice(0, budget).map((entry) => ({ pattern: entry.pattern.slice(), color: entry.color.slice() }))
  const sources = Array.from({ length: BANK_COUNT }, (_, b) => (b === bank ? path : (doc.bankSources?.[b] ?? null)))
  const next = normalizeTiles({
    ...doc,
    bankTiles: doc.bankTiles.map((tiles, b) => (b === bank ? copy : tiles)),
    bankSources: sources
  })
  return { doc: next, copied: copy.length, dropped: art.length - copy.length }
}

/**
 * How many more tiles this bank can take before its own art would collide with
 * the shared reservation at the top. The shared tiles cost every bank, which is
 * the price of a meta index meaning one picture everywhere.
 */
export function bankCapacityLeft(doc: TilesDoc, bank: number): number {
  return MAX_TILES - (doc.bankTiles[bank]?.length ?? 0) - doc.sharedTiles
}

/**
 * `reserveTile0` defaults to **false** here, matching `normalizeTiles`, so the
 * factory and the normalizer never disagree about a document neither was told
 * anything about. Reserving is a decision the *new-tileset command* makes and
 * passes in — not something a low-level factory does to every caller, most of
 * which are tests building a bank to assert on.
 */
export function createTilesDoc(mode: TileMode = 'sc2', count = 256, reserveTile0 = false): TilesDoc {
  return normalizeTiles({ mode, count, reserveTile0 })
}

function byte(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? ((value | 0) & 0xff) : 0
}

/** Fills in everything a hand-edited or older file is missing; never throws. */
export function normalizeTiles(raw: unknown): TilesDoc {
  const input = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<TilesDoc>
  const mode: TileMode = isTileMode(String(input.mode)) ? (input.mode as TileMode) : 'sc2'
  const rawTiles = Array.isArray(input.tiles) ? input.tiles : []
  // `count` is how many tiles the bank *holds*, not how many it could — every
  // append lands at `count` and is refused past `MAX_TILES`. So a document with
  // neither a count nor any tiles is an empty bank (1 tile), not a full one:
  // defaulting to MAX_TILES here made every tileset created from `{"mode":…}`
  // — which is exactly what the Resources panel writes — born at the ceiling,
  // so the first stroke against it was refused as "the tileset is full".
  const count = Math.max(1, Math.min(MAX_TILES, Number(input.count) || rawTiles.length || 1))
  const perRowColor = mode !== 'sc1'
  // Read off the *raw* input, not the normalized `bankTiles` built further
  // down (too late — `sharedTiles` has to exist before that runs, since the
  // shared-region decode loop below needs `sharedStart`). sc1 never banks
  // (one pattern table, not three), so it is unbanked unconditionally here.
  const rawBanked =
    mode !== 'sc1' &&
    Array.isArray(input.bankTiles) &&
    input.bankTiles.some((bank) => Array.isArray(bank) && bank.length > 0)
  // On an unbanked document every bank already falls back to `tiles` (see
  // `bankTileAt`), so there is no "shared vs. common" distinction to make —
  // every tile is already shown everywhere. A nonzero `sharedTiles` with no
  // bank to justify it is therefore incoherent state, not a real capability:
  // clamped to 0 here rather than left for every consumer (the exported
  // tables, the constants, the `_Load` helper) to separately decide what it
  // means. This also covers sc1 and a stale value left behind by converting a
  // banked sc2/sc4 tileset down to it.
  const sharedTiles = rawBanked ? Math.max(0, Math.min(MAX_TILES, Number(input.sharedTiles) || 0)) : 0
  const sharedStart = MAX_TILES - sharedTiles

  const decodeEntry = (i: number): TileEntry => {
    const entry = (rawTiles[i] ?? {}) as Partial<TileEntry>
    const pattern = zeros(TILE_SIZE)
    const color = perRowColor ? zeros(TILE_SIZE) : []
    for (let y = 0; y < TILE_SIZE; y++) {
      pattern[y] = byte(entry.pattern?.[y])
      // A blank tile with color 0x00 would be invisible-on-invisible; white-on-black
      // is the useful default and matches what the editor shows for a fresh bank.
      if (perRowColor) color[y] = entry.color?.[y] === undefined ? 0xf1 : byte(entry.color[y])
    }
    return { pattern, color }
  }

  const tiles: TileEntry[] = []
  for (let i = 0; i < count; i++) tiles.push(decodeEntry(i))
  // Meta-tiles allocate shared slots at MAX_TILES - sharedTiles .. MAX_TILES - 1,
  // far above `count` (see `TilesDoc.sharedTiles`) — `findOrCreateTile` writes
  // them straight into `doc.tiles` without going through this function. Every
  // *other* caller (a file load, the export mirror-refresh, a mode conversion,
  // `removeTile`'s own re-normalize) does funnel back through here, so without
  // this second pass the loop above — bounded to `count` — would silently drop
  // the entire shared region on every one of them. That is the corruption
  // three rounds of `removeTile` fixes kept rediscovering one caller at a time:
  // the producer never knew the shared region existed. Rebuilt at each tile's
  // own hardware index, so a meta's reference never renumbers. When `count`
  // already reaches into this range (an accounting-only fixture, not a state
  // any editor produces) the two passes just decode the same bytes twice.
  for (let i = sharedStart; i < MAX_TILES; i++) tiles[i] = decodeEntry(i)

  // Enforced here rather than at the call sites, so a hand-edited file cannot
  // present artwork in tile 0 while also claiming the flag. Ordered after the
  // shared-region rebuild above so it always wins: a degenerate `sharedTiles
  // === MAX_TILES` doc has `sharedStart === 0`, and rebuilding tile 0 as a
  // shared entry must not un-blank it.
  const reserveTile0 = input.reserveTile0 === true
  if (reserveTile0 && tiles[0]) tiles[0] = blankTileEntry(mode)

  const groupCount = Math.ceil(count / SC1_GROUP)
  const groupColors = mode === 'sc1' ? zeros(groupCount) : []
  if (mode === 'sc1') {
    for (let g = 0; g < groupCount; g++) {
      groupColors[g] = input.groupColors?.[g] === undefined ? 0xf1 : byte(input.groupColors[g])
    }
  }

  const palette =
    Array.isArray(input.palette) && input.palette.length
      ? Array.from({ length: 16 }, (_, i) => Number(input.palette?.[i]) || 0)
      : null

  // Absent in files written before tile flags existed, so default to none.
  const rawFlags = Array.isArray(input.flags) ? input.flags : []

  // sc1's pattern table is one bank of 256, so banking cannot apply — a file
  // claiming otherwise is wrong rather than interesting.
  const rawBanks = mode === 'sc1' || !Array.isArray(input.bankTiles) ? [] : input.bankTiles
  const bankTiles: TileEntry[][] = Array.from({ length: BANK_COUNT }, (_, b) => {
    const bank = Array.isArray(rawBanks[b]) ? rawBanks[b] : []
    return bank.slice(0, MAX_TILES).map((entry) => {
      const source = (entry ?? {}) as Partial<TileEntry>
      const pattern = zeros(TILE_SIZE)
      const color = perRowColor ? zeros(TILE_SIZE) : []
      for (let y = 0; y < TILE_SIZE; y++) {
        pattern[y] = byte(source.pattern?.[y])
        if (perRowColor) color[y] = source.color?.[y] === undefined ? 0xf1 : byte(source.color[y])
      }
      return { pattern, color }
    })
  })

  return {
    version: 1,
    mode,
    reserveTile0,
    palette: mode === 'sc4' ? palette : null,
    count,
    tiles,
    groupColors,
    flags: Array.from({ length: count }, (_, i) => (Number(rawFlags[i]) || 0) & 0xff),
    blocks: normalizeBlocks(input.blocks, count),
    export: (input.export as ExportBlock | undefined) ?? null,
    bankTiles,
    sharedTiles,
    ...normalizeBankSources(input.bankSources, bankTiles),
    animations: normalizeAnimBindings(input.animations, bankTiles.some((bank) => bank.length > 0)),
    metas: normalizeMetaBindings(input.metas)
  }
}

/** A bank's source only means something while the bank has art; none at all leaves the field out of the file. */
function normalizeBankSources(raw: unknown, bankTiles: TileEntry[][]): { bankSources?: (string | null)[] } {
  const list = Array.isArray(raw) ? raw : []
  const sources = Array.from({ length: BANK_COUNT }, (_, b) =>
    typeof list[b] === 'string' && list[b] && bankTiles[b].length ? (list[b] as string) : null
  )
  return sources.some((source) => source !== null) ? { bankSources: sources } : {}
}

/** Meta-tiles are capped at 16 tiles a side; see `MAX_META_SIZE` in `meta-tile.ts`. */
const MAX_META_SIDE = 16

/**
 * Reads attached meta-tiles back. An entry without a path means nothing and
 * goes; a cell list of the wrong length is padded or cut to the meta's size —
 * with see-through cells, which the next refresh resolves from the meta file.
 */
function normalizeMetaBindings(raw: unknown): MetaBinding[] {
  if (!Array.isArray(raw)) return []
  const int = (value: unknown, min: number, max: number, fallback: number): number => {
    const n = Math.round(Number(value))
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback
  }
  const out: MetaBinding[] = []
  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null) continue
    const input = entry as Partial<MetaBinding>
    const path = String(input.path ?? '')
    if (!path || out.some((binding) => binding.path === path)) continue
    const width = int(input.width, 1, MAX_META_SIDE, 1)
    const height = int(input.height, 1, MAX_META_SIDE, 1)
    out.push({
      path,
      name: String(input.name ?? ''),
      width,
      height,
      flags: int(input.flags, 0, 0xff, 0),
      frames: int(input.frames, 1, 255, 1),
      cells: Array.from({ length: width * height }, (_, i) => int(input.cells?.[i], 0, MAX_TILES - 1, 0))
    })
  }
  return out
}

/**
 * Follows a renumbering with every attached meta's cells. A see-through 0
 * stays 0; a cell whose tile was dropped becomes 0 too, and the next refresh
 * (`resolveMeta`) gives it a tile again from the meta's own art — so a delete
 * cannot leave a meta pointing at whatever slid into the gap.
 */
export function remapMetaBindings(bindings: readonly MetaBinding[], mapping: readonly number[]): MetaBinding[] {
  return bindings.map((binding) => ({
    ...binding,
    cells: binding.cells.map((tile) => (tile === 0 ? 0 : (mapping[tile] ?? 0)))
  }))
}

/** Every tile an attached meta shows — what compaction must keep. Windows included. */
export function metaCellSlots(doc: TilesDoc): Set<number> {
  const slots = new Set<number>()
  for (const binding of doc.metas) for (const tile of binding.cells) if (tile !== 0) slots.add(tile)
  return slots
}

/**
 * The most tiles one window in a tileset can hold: `_AnimInfo` stores the
 * count in a byte, and MSXgl's `VDP_LoadPattern_GM2` takes it as a `u8`. A
 * meta-tile's moving cells may fill that much; a `.anim-tiles.json` of its
 * own is held to `MAX_ANIM_CELLS` (`tile-anim.ts`) when it is edited, not here,
 * where a window is only read back.
 */
export const MAX_WINDOW_CELLS = 255

/**
 * Reads attached animations back, dropping any entry that could not mean
 * anything: no path, or a window that runs past the hardware's 256 slots. A
 * bank number on a tileset that has no banks is meaningless, so it becomes the
 * common set.
 */
function normalizeAnimBindings(raw: unknown, banked: boolean): TileAnimBinding[] {
  if (!Array.isArray(raw)) return []
  const int = (value: unknown, min: number, max: number, fallback: number): number => {
    const n = Math.round(Number(value))
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback
  }
  const out: TileAnimBinding[] = []
  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null) continue
    const input = entry as Partial<TileAnimBinding>
    const path = String(input.path ?? '')
    if (!path) continue
    const width = int(input.width, 1, MAX_WINDOW_CELLS, 1)
    const height = int(input.height, 1, Math.floor(MAX_WINDOW_CELLS / width), 1)
    const slot = int(input.slot, 0, MAX_TILES - 1, 0)
    if (slot + width * height > MAX_TILES) continue
    const bank = banked && typeof input.bank === 'number' ? int(input.bank, 0, BANK_COUNT - 1, 0) : null
    out.push({
      path,
      slot,
      bank,
      name: String(input.name ?? ''),
      width,
      height,
      frames: int(input.frames, 1, 255, 1),
      colorsVary: input.colorsVary === true,
      loop: ANIM_LOOPS.includes(input.loop as AnimLoop) ? (input.loop as AnimLoop) : 'loop'
    })
  }
  return out
}

/**
 * Follows a renumbering (`mapping[old] = new`) with every common-set window.
 *
 * A window has to stay consecutive — the generated step writes `cells` slots
 * from `slot` in one call — so a renumbering that splits one (a tile removed or
 * moved out of the middle of it) detaches that animation rather than leaving
 * it to write over whatever art moved into the gap. A bank's own window does
 * not move: a bank's indices never renumber (see `removeTile`).
 */
export function remapAnimBindings(bindings: readonly TileAnimBinding[], mapping: readonly number[]): TileAnimBinding[] {
  return bindings.flatMap((binding) => {
    if (binding.bank !== null) return [binding]
    const slot = mapping[binding.slot] ?? binding.slot
    for (let i = 0; i < animCells(binding); i++) {
      const old = binding.slot + i
      if ((mapping[old] ?? old) !== slot + i) return []
      // A tile mapped to 0 from anything but 0 was dropped, not moved there.
      if (slot + i === 0 && old !== 0) return []
    }
    return [{ ...binding, slot }]
  })
}

/** Every common-set slot an attached animation drives — what compaction must never drop. */
export function animWindowSlots(doc: TilesDoc): Set<number> {
  const slots = new Set<number>()
  for (const binding of doc.animations) {
    if (binding.bank !== null) continue
    for (let i = 0; i < animCells(binding); i++) slots.add(binding.slot + i)
  }
  return slots
}

/**
 * The window slots a stroke or a search *in this view* must leave alone: every
 * common-set window, plus — in a bank's view — that bank's own. An allocator
 * that "finds" one would point static art at a tile that animates; one that
 * rewrote one in place would lose the edit to the animation's frame 0 at the
 * next export.
 */
export function animWindowSlotsIn(doc: TilesDoc, bank: number | null): Set<number> {
  const slots = new Set<number>()
  for (const binding of doc.animations) {
    if (binding.bank !== null && binding.bank !== bank) continue
    for (let i = 0; i < animCells(binding); i++) slots.add(binding.slot + i)
  }
  return slots
}

/**
 * The attached meta-tile a still cell of which shows tile `index`, or null.
 * That tile is derived: `resolveMeta` rebuilds the meta's art from its own file
 * every time the tileset opens and before every export, so an edit or a delete
 * made to it here would not survive. 0 is never one — a meta's 0 is a hole.
 */
export function metaOwning(doc: TilesDoc, index: number): MetaBinding | null {
  if (index === 0) return null
  return doc.metas.find((binding) => binding.cells.includes(index)) ?? null
}

/** Clamps a block list to the grid limits and to tiles that actually exist. */
function normalizeBlocks(raw: unknown, count: number): TileBlock[] {
  if (!Array.isArray(raw)) return []
  const extent = (value: unknown): number =>
    typeof value === 'number' && Number.isFinite(value) ? Math.min(MAX_BLOCK, Math.max(1, value | 0)) : 1
  return raw.map((entry, index) => {
    const block = (typeof entry === 'object' && entry !== null ? entry : {}) as Partial<TileBlock>
    const width = extent(block.width)
    const height = extent(block.height)
    return {
      name: String(block.name ?? `block_${index}`),
      width,
      height,
      // A reference past the end of the bank would paint nothing; tile 0 is the blank one.
      tiles: Array.from({ length: width * height }, (_, i) => {
        const tile = Number(block.tiles?.[i]) || 0
        return tile >= 0 && tile < count ? tile : 0
      })
    }
  })
}

// ── color-pair access ───────────────────────────────────────────────────────

/** The FG/BG byte governing tile `index` row `y` — per row in sc2/sc4, per group in sc1. */
export function colorByteAt(doc: TilesDoc, index: number, y: number): number {
  return doc.mode === 'sc1' ? (doc.groupColors[index >> 3] ?? 0) : (doc.tiles[index]?.color[y] ?? 0)
}

export function splitColorByte(value: number): { fg: number; bg: number } {
  return { fg: (value >> 4) & 0x0f, bg: value & 0x0f }
}

export function mergeColorByte(fg: number, bg: number): number {
  return ((fg & 0x0f) << 4) | (bg & 0x0f)
}

// ── pixels ↔ bytes ──────────────────────────────────────────────────────────

/** Decodes one tile to 64 palette indices, row-major. */
export function tilePixels(doc: TilesDoc, index: number): Uint8Array {
  const out = new Uint8Array(TILE_SIZE * TILE_SIZE)
  const tile = doc.tiles[index]
  if (!tile) return out
  for (let y = 0; y < TILE_SIZE; y++) {
    const { fg, bg } = splitColorByte(colorByteAt(doc, index, y))
    const bits = tile.pattern[y]
    for (let x = 0; x < TILE_SIZE; x++) out[y * TILE_SIZE + x] = bits & (0x80 >> x) ? fg : bg
  }
  return out
}

/**
 * `tilePixels`, but for what bank `bank` actually shows at hardware index
 * `index` (`bankTileAt`) rather than the common tile there. A bank's own
 * grid needs this for every one of its 256 hardware slots on every redraw
 * (see `TileGrid.vue`), so this decodes straight from the resolved entry
 * instead of `tilePixels`'s `doc.tiles.slice()`-and-substitute trick — that
 * trick is fine once per edit, not 256 times per frame.
 */
export function bankTilePixels(doc: TilesDoc, bank: number, index: number): Uint8Array {
  const out = new Uint8Array(TILE_SIZE * TILE_SIZE)
  const tile = bankTileAt(doc, bank, index)
  for (let y = 0; y < TILE_SIZE; y++) {
    const { fg, bg } = splitColorByte(doc.mode === 'sc1' ? (doc.groupColors[index >> 3] ?? 0) : (tile.color[y] ?? 0))
    const bits = tile.pattern[y]
    for (let x = 0; x < TILE_SIZE; x++) out[y * TILE_SIZE + x] = bits & (0x80 >> x) ? fg : bg
  }
  return out
}

/** Sheet cells per row — matches `sheet.ts`'s own `TILESET_COLUMNS`, so the map editor's stacked-bank layout tiles into the same shape as its unbanked one. */
const BANKED_SHEET_COLUMNS = 16

/**
 * The three pattern banks as one 768-cell sheet, `BANKED_SHEET_COLUMNS` wide:
 * cell `bank * MAX_TILES + index` holds what `bankTileAt(doc, bank, index)`
 * resolves for every hardware index, shared region included.
 *
 * This is the layout `sheet.ts`'s `tilesetSheet` paints from rather than
 * looping itself — `sheet.ts` is renderer code vitest cannot reach (see
 * CLAUDE.md), so the loop that decides *which cell holds which tile* has to
 * live here, where a transposed `index * BANK_COUNT + bank` would be caught.
 * One stacked sheet rather than three separate ones, because the map editor's
 * sheet cache is a single module-level slot — three per-bank sheets would
 * thrash it once per row of the canvas draw loop.
 *
 * 256 is a multiple of `BANKED_SHEET_COLUMNS`, so each bank starts on its own
 * row boundary and every consumer's existing `cell % cols` / `cell / cols`
 * arithmetic keeps working unmodified against the stacked layout.
 */
export function bankedSheetPixels(doc: TilesDoc): { width: number; height: number; indices: Uint8Array } {
  const cols = BANKED_SHEET_COLUMNS
  const totalCells = BANK_COUNT * MAX_TILES
  const width = cols * TILE_SIZE
  const height = (totalCells / cols) * TILE_SIZE
  const indices = new Uint8Array(width * height)
  for (let bank = 0; bank < BANK_COUNT; bank++) {
    for (let index = 0; index < MAX_TILES; index++) {
      const cell = bank * MAX_TILES + index
      const pixels = bankTilePixels(doc, bank, index)
      const ox = (cell % cols) * TILE_SIZE
      const oy = Math.floor(cell / cols) * TILE_SIZE
      for (let y = 0; y < TILE_SIZE; y++) {
        indices.set(pixels.subarray(y * TILE_SIZE, y * TILE_SIZE + TILE_SIZE), (oy + y) * width + ox)
      }
    }
  }
  return { width, height, indices }
}

/** A block's pixels as one image, `width*8 × height*8` palette indices, row-major. */
export function blockPixels(doc: TilesDoc, block: TileBlock): Uint8Array {
  const width = block.width * TILE_SIZE
  const out = new Uint8Array(width * block.height * TILE_SIZE)
  for (let cy = 0; cy < block.height; cy++) {
    for (let cx = 0; cx < block.width; cx++) {
      const pixels = tilePixels(doc, block.tiles[cy * block.width + cx] ?? 0)
      for (let y = 0; y < TILE_SIZE; y++) {
        out.set(pixels.subarray(y * TILE_SIZE, y * TILE_SIZE + TILE_SIZE), (cy * TILE_SIZE + y) * width + cx * TILE_SIZE)
      }
    }
  }
  return out
}

/** The tile a block-space pixel belongs to, and where it lands inside it. Null outside the block. */
export function blockTileAt(block: TileBlock, x: number, y: number): { tile: number; tx: number; ty: number } | null {
  const cx = Math.floor(x / TILE_SIZE)
  const cy = Math.floor(y / TILE_SIZE)
  if (x < 0 || y < 0 || cx >= block.width || cy >= block.height) return null
  return { tile: block.tiles[cy * block.width + cx] ?? 0, tx: x % TILE_SIZE, ty: y % TILE_SIZE }
}

/** Black in the MSX1's fixed palette (index 0 is transparent). */
export const BLACK = 1

/**
 * The palette index that is black: 1 in the fixed MSX1 palette (`palette`
 * null), else the first of entries 1-15 set to black (GRB 0) in a SCREEN 4
 * palette, or null when none is.
 */
export function blackIndex(palette: readonly number[] | null | undefined): number | null {
  if (!palette) return BLACK
  if (palette[BLACK] === 0) return BLACK
  for (let i = 2; i < Math.min(16, palette.length); i++) if (palette[i] === 0) return i
  return null
}

/**
 * Ink and paper for colours `ranked` most-used first: an sc2/sc4 row, or a
 * whole SCREEN 1 tile. The two most used are kept; any other dot shows the
 * most used, its nearest by count (the quantizer's span fit makes sure an
 * import never has a third).
 *
 * `black` is the paper whenever it is kept, so black reads as background
 * everywhere an import puts it: an all-black row is no ink on black paper
 * (`0xF1`, like a new row), and code that recolours ink leaves black alone.
 * Otherwise the most used is the ink. `black` null leaves every row to the
 * most-used rule.
 *
 * `ink(value)` says whether a dot of that colour is drawn in ink — the pattern
 * bit — so the dots show exactly the same colours whichever rule picked the
 * roles.
 */
export function inkAndPaper(ranked: readonly number[], black: number | null): { fg: number; bg: number; ink: (value: number) => boolean } {
  const first = ranked[0] ?? 0
  const second = ranked[1]
  let fg: number
  let bg: number
  if (black !== null && first === black) {
    bg = black
    fg = second ?? (black === 15 ? 0 : 15)
  } else {
    fg = first
    bg = second ?? (first === 0 ? 1 : 0)
  }
  const ink = (value: number): boolean => {
    const color = value & 0x0f
    const shown = second !== undefined && color === second ? second : first
    return shown === fg && fg !== bg
  }
  return { fg, bg, ink }
}

/**
 * Packs 64 palette indices into sc2/sc4 hardware bytes, reducing any row that
 * uses more than two colors to its two most frequent ones. `lossyRows` lists
 * the rows that had to be reduced — the import dialog reports them.
 *
 * `black` (default `BLACK`) is the index that is always paper when a row keeps
 * it (`inkAndPaper`); null leaves the most-used colour as ink, the rule before
 * for bytes that must not change (software sprite exports).
 */
export function tileFromPixels(
  pixels: ArrayLike<number>,
  options: { black?: number | null } = {}
): TileEntry & { lossyRows: number[] } {
  const black = options.black === undefined ? BLACK : options.black
  const pattern = zeros(TILE_SIZE)
  const color = zeros(TILE_SIZE)
  const lossyRows: number[] = []

  for (let y = 0; y < TILE_SIZE; y++) {
    const counts = new Map<number, number>()
    for (let x = 0; x < TILE_SIZE; x++) {
      const value = (pixels[y * TILE_SIZE + x] ?? 0) & 0x0f
      counts.set(value, (counts.get(value) ?? 0) + 1)
    }
    // Sort by frequency, then by index so identical input always yields identical bytes.
    const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([value]) => value)
    if (ranked.length > 2) lossyRows.push(y)
    const { fg, bg, ink } = inkAndPaper(ranked, black)
    color[y] = mergeColorByte(fg, bg)
    let bits = 0
    for (let x = 0; x < TILE_SIZE; x++) if (ink(pixels[y * TILE_SIZE + x] ?? 0)) bits |= 0x80 >> x
    pattern[y] = bits
  }
  return { pattern, color, lossyRows }
}

export interface PackResult {
  doc: TilesDoc
  /** Tile index per source cell, row-major over `width/8 × height/8`. */
  layout: number[]
  /** Tiles whose rows (sc2/sc4) or groups (sc1) had to drop colors. */
  lossyTiles: number[]
}

/**
 * Cuts an indexed image into 8×8 tiles for `mode`. `dedup` folds identical
 * tiles together (the import option in Spec 08) and the returned `layout` is
 * exactly the name table Spec 10's map editor wants. `black` is the palette's
 * black (`blackIndex`), made paper wherever a row keeps it (`tileFromPixels`).
 */
export function packTiles(
  indices: ArrayLike<number>,
  width: number,
  height: number,
  mode: TileMode,
  options: { dedup?: boolean; black?: number | null } = {}
): PackResult {
  const cols = Math.floor(width / TILE_SIZE)
  const rows = Math.floor(height / TILE_SIZE)
  const tiles: TileEntry[] = []
  const layout: number[] = []
  const lossyTiles: number[] = []
  const seen = new Map<string, number>()
  // Set by the first cell that needs a 257th tile: `layout` stops there. A cell
  // that repeats a tile already placed still lands after the bank fills — a
  // picture of exactly 256 tiles is placed whole.
  let full = false

  for (let ty = 0; ty < rows && !full; ty++) {
    for (let tx = 0; tx < cols; tx++) {
      const pixels = new Uint8Array(TILE_SIZE * TILE_SIZE)
      for (let y = 0; y < TILE_SIZE; y++) {
        for (let x = 0; x < TILE_SIZE; x++) {
          pixels[y * TILE_SIZE + x] = indices[(ty * TILE_SIZE + y) * width + tx * TILE_SIZE + x] ?? 0
        }
      }
      const { pattern, color, lossyRows } = tileFromPixels(pixels, { black: options.black })
      const key = options.dedup ? `${pattern.join(',')}|${color.join(',')}` : ''
      const existing = options.dedup ? seen.get(key) : undefined
      if (existing !== undefined) {
        layout.push(existing)
        continue
      }
      if (tiles.length >= MAX_TILES) {
        full = true
        break
      }
      const index = tiles.length
      if (options.dedup) seen.set(key, index)
      tiles.push({ pattern, color })
      layout.push(index)
      if (lossyRows.length) lossyTiles.push(index)
    }
  }

  const doc = normalizeTiles({ mode, count: Math.max(1, tiles.length), tiles })
  // sc1 can only keep one pair per group of 8 tiles: take each group's first row pair
  // and re-derive the patterns against it, so the stored bytes really are displayable.
  if (mode === 'sc1') {
    for (let g = 0; g < doc.groupColors.length; g++) {
      const first = tiles[g * SC1_GROUP]
      doc.groupColors[g] = first ? first.color[0] : 0xf1
      for (let t = g * SC1_GROUP; t < Math.min(doc.count, (g + 1) * SC1_GROUP); t++) {
        const source = tiles[t]
        if (!source) continue
        if (source.color.some((value) => value !== doc.groupColors[g]) && !lossyTiles.includes(t)) lossyTiles.push(t)
      }
    }
  }
  return { doc, layout, lossyTiles }
}

export interface BankedPackResult {
  doc: TilesDoc
  /**
   * Bank-relative tile index per source cell, row-major over the whole
   * `width/8 × height/8` grid. It only reads as one flat row-major array
   * because each band's cells are appended in the same order the grid's rows
   * already put them in — band 0 is tile-rows 0..7, band 1 is 8..15, band 2 is
   * 16..23, so concatenating "band 0's rows, then band 1's, then band 2's" is
   * indistinguishable from reading the 24-row grid straight through.
   */
  layout: number[]
  /**
   * Tiles across all three banks whose rows had to drop colors, numbered
   * `bank * MAX_TILES + index` so an entry from one bank can never collide
   * with one from another — nothing today reads more than `.length`, but a
   * bank-relative index alone would be ambiguous the moment something does.
   */
  lossyTiles: number[]
  /** Cells bank `b`'s own budget could not place — see `packBankedTiles`. */
  unplaced: number[]
}

/**
 * SCREEN 2/4's importer path for a full 256×192 screen. The picture is cut
 * into `BANK_COUNT` eight-tile-row bands — rows 0-7, 8-15, 16-23, matching the
 * three hardware pattern banks a real SCREEN 2/4 has — and each band dedups
 * *within its own bank*, from index 0 up, with the same `tileFromPixels` +
 * `pattern|color` dedup key `packTiles` already uses. A 256×192 band is
 * exactly 32 cols × 8 tile-rows = `MAX_TILES` cells, which is also a bank's
 * raw capacity, so with no shared reservation a band can never run out of
 * room — every distinct 8×8 pattern it could possibly contain still fits.
 * Overflow only becomes possible once `options.shared` (an existing
 * tileset's own meta-tile region, the art itself — not just the count
 * `bankCapacityLeft` reads) eats into that budget from the top: this
 * function never grows a bank past `MAX_TILES - options.shared.length`, and
 * every entry `options.shared` passes in is carried into the returned doc's
 * `tiles` at its own hardware index, unchanged. So packing into a tileset
 * that already backs meta-tiles genuinely can't overwrite them, but only
 * when the caller hands those tiles in — this function has no other way to
 * know they exist. Called with no `options` at all (every caller today),
 * the returned doc's shared region is simply empty; there is nothing to
 * preserve when nothing was given to preserve.
 *
 * `unplaced[b]` counts only genuinely new art with nowhere left to go; a cell
 * whose pattern repeats one this bank already placed keeps matching for free
 * even after the *new*-tile budget fills, since that costs no room. A cell
 * that cannot be placed still gets an entry in `layout` (tile 0, the bank's
 * own first tile) rather than being dropped: unlike `packTiles`'s single
 * bank, where a shortfall only ever trails the very end of the image, a gap
 * here would misalign every cell that follows once the next band's cells are
 * appended after it — bands are appended positionally, not each into a fresh
 * array, so `layout` must stay exactly `cols × rows` long.
 *
 * Only ever called for sc2/sc4 at most 192 dots tall (`bankedPackBlocker`):
 * sc1 has one pattern table, not three, so there is no bank for this to fill.
 * The bands are always the screen's eight tile-rows each, so a shorter picture
 * is packed as a full screen with blank rows below it — `layout` is always
 * `cols × 24`, the height a map against a banked tileset must have.
 */
export function packBankedTiles(
  indices: ArrayLike<number>,
  width: number,
  height: number,
  mode: TileMode,
  options: { shared?: TileEntry[]; black?: number | null } = {}
): BankedPackResult {
  const cols = Math.floor(width / TILE_SIZE)
  const bandRows = 8
  // `shared[i]` is the entry `sharedPatternBytes`/`sharedColorBytes` read at
  // hardware index `sharedStart + i` on the doc it came from — the same
  // ordering, so re-threading it below (`sharedStart + i` again) reproduces
  // that doc's shared region byte-for-byte rather than merely its size.
  const shared = options.shared ?? []
  const sharedTiles = Math.min(MAX_TILES, shared.length)
  const sharedStart = MAX_TILES - sharedTiles
  const budget = MAX_TILES - sharedTiles

  const bankTiles: TileEntry[][] = []
  const layout: number[] = []
  const lossyTiles: number[] = []
  const unplaced: number[] = []

  for (let bank = 0; bank < BANK_COUNT; bank++) {
    const tiles: TileEntry[] = []
    const seen = new Map<string, number>()
    const rowOffset = bank * bandRows
    let missed = 0

    for (let ty = 0; ty < bandRows; ty++) {
      const absRow = rowOffset + ty
      for (let tx = 0; tx < cols; tx++) {
        const pixels = new Uint8Array(TILE_SIZE * TILE_SIZE)
        for (let y = 0; y < TILE_SIZE; y++) {
          for (let x = 0; x < TILE_SIZE; x++) {
            const py = absRow * TILE_SIZE + y
            pixels[y * TILE_SIZE + x] = py < height ? (indices[py * width + tx * TILE_SIZE + x] ?? 0) : 0
          }
        }
        const { pattern, color, lossyRows } = tileFromPixels(pixels, { black: options.black })
        const key = `${pattern.join(',')}|${color.join(',')}`
        const existing = seen.get(key)
        if (existing !== undefined) {
          layout.push(existing)
          continue
        }
        if (tiles.length >= budget) {
          // Genuinely new art, but this bank's budget is spent — placed as
          // tile 0 (see the function comment) and counted, not dropped.
          layout.push(0)
          missed++
          continue
        }
        const index = tiles.length
        seen.set(key, index)
        tiles.push({ pattern, color })
        layout.push(index)
        if (lossyRows.length) lossyTiles.push(bank * MAX_TILES + index)
      }
    }
    bankTiles.push(tiles)
    unplaced.push(missed)
  }

  // `count: 1` — a single blank common tile, never referenced by `layout`
  // (every cell is bank-relative and every bank starts its own numbering at
  // 0). Nothing here has "common" art of its own to offer: a fresh import has
  // no existing tileset to fall back to, so there is nothing to put in the
  // common range beyond the minimum `normalizeTiles` already requires.
  //
  // The shared region is different: whatever `options.shared` handed in is
  // real art from a real caller, so it goes into `tiles` at its own hardware
  // index (`normalizeTiles`'s shared-region decode loop reads exactly this
  // range — see `TilesDoc.sharedTiles`) rather than being left for that loop
  // to default to blank. An empty `shared` (every caller today) puts nothing
  // here, and the loop below is a no-op.
  const tiles: TileEntry[] = []
  for (let i = 0; i < sharedTiles; i++) tiles[sharedStart + i] = shared[i]
  const doc = normalizeTiles({ mode, count: 1, tiles, bankTiles, sharedTiles })
  return { doc, layout, lossyTiles, unplaced }
}

/** Whether cell `cell` of a `width`-dot-wide picture is every dot colour 0. */
export function isBlankCell(indices: ArrayLike<number>, width: number, cell: number): boolean {
  const cols = width / TILE_SIZE
  const ox = (cell % cols) * TILE_SIZE
  const oy = Math.floor(cell / cols) * TILE_SIZE
  for (let y = 0; y < TILE_SIZE; y++) {
    for (let x = 0; x < TILE_SIZE; x++) if (indices[(oy + y) * width + ox + x]) return false
  }
  return true
}

/**
 * Keeps tile 0 the reserved blank on a banked pack. `packBankedTiles` numbers
 * each bank from 0, so a blank is prepended per bank and every layout index
 * shifts by one; a cell `blank(cell)` says is empty stays tile 0, so its
 * see-through survives. A bank that had all its slots in use loses its last
 * tile to the shift — placed as tile 0 and counted in `unplaced`, the way the
 * packer counts a cell it has no room for. `cols` is the picture's width in tiles.
 */
export function reserveBankTile0(
  packed: BankedPackResult,
  mode: TileMode,
  cols: number,
  blank: (cell: number) => boolean
): { bankTiles: TileEntry[][]; layout: number[]; unplaced: number[] } {
  const budget = MAX_TILES - packed.doc.sharedTiles
  const bandRows = packed.layout.length / cols / BANK_COUNT
  const unplaced = packed.unplaced.slice()
  const bankTiles = packed.doc.bankTiles.map((bank) => [blankTileEntry(mode), ...bank].slice(0, budget))
  const layout = packed.layout.map((index, cell) => {
    if (blank(cell)) return 0
    const shifted = index + 1
    if (shifted < budget) return shifted
    unplaced[Math.min(BANK_COUNT - 1, Math.floor(cell / cols / bandRows))]++
    return 0
  })
  return { bankTiles, layout, unplaced }
}

/**
 * How an image import uses SCREEN 2/4's three pattern banks: one set of 256
 * repeated in every third of the screen, a set per third (up to 768 tiles on
 * screen), or — `auto` — one set unless the picture needs more than 256 and
 * can be banked.
 */
export type BankChoice = 'auto' | 'repeat' | 'banked'

/** Why a picture `height` dots tall cannot be split into the three banks in `mode`, or null. */
export function bankedPackBlocker(mode: TileMode, height: number): string | null {
  if (mode !== 'sc2' && mode !== 'sc4') return `${mode.toUpperCase()} has one pattern table — banks are SCREEN 2 and 4 only.`
  const tall = BANK_COUNT * 8 * TILE_SIZE
  if (height > tall) {
    return `Banked splits the picture into the screen's three thirds, so it can be at most ${tall} dots (24 tiles) tall — this one is ${height}.`
  }
  return null
}

export type ChosenPack = ({ banked: false } & PackResult) | ({ banked: true } & BankedPackResult)

/**
 * Packs an imported picture the way `banks` says. A string when `banked` was
 * asked for and cannot be done; `auto` falls back to one set when it cannot.
 */
export function packChosen(
  indices: ArrayLike<number>,
  width: number,
  height: number,
  mode: TileMode,
  banks: BankChoice,
  options: { dedup?: boolean; shared?: TileEntry[]; black?: number | null } = {}
): ChosenPack | string {
  const banked = (): ChosenPack => ({ banked: true, ...packBankedTiles(indices, width, height, mode, { shared: options.shared, black: options.black }) })
  if (banks === 'banked') return bankedPackBlocker(mode, height) ?? banked()
  const single = packTiles(indices, width, height, mode, { dedup: options.dedup, black: options.black })
  const short = Math.floor(width / TILE_SIZE) * Math.floor(height / TILE_SIZE) > single.layout.length
  if (banks === 'auto' && short && bankedPackBlocker(mode, height) === null) return banked()
  return { banked: false, ...single }
}

/**
 * Fixes up `groupColors` after prepending exactly one blank tile at index 0
 * (`reserveTile0`'s migration, and the tile editor's own import into a bank
 * that already reserves it) — **only** valid immediately after that specific
 * shift, not as a general sc1 sanity check.
 *
 * The shift moves every old tile up by one, so group boundaries move too: new
 * group `g` (for `g >= 1`) is the *last* tile of old group `g - 1` followed by
 * the first seven tiles of old group `g`. Seven of eight tiles keep the pair
 * they were authored with — `doc.groupColors[g]`, untouched, is already right
 * for them — so this does not re-derive every tile against a chosen "first"
 * one the way `packTiles`'s own sc1 loop does: that convention picks whichever
 * tile sits at the group's first slot, which after this shift is always the
 * *foreign* tile from the old group before it. Anchoring there would flag the
 * seven tiles that already agree instead of the one that does not — the
 * opposite of "one tile in eight" lossy. What can genuinely change is only
 * that one carried-over tile at each new group's first slot (index `g *
 * SC1_GROUP`): it renders with `groupColors[g]` now, not the `groupColors[g -
 * 1]` it was authored with, so it is lossy exactly when those two differ — a
 * fact both sides of the comparison already have, read straight off the
 * unmodified array, no history beyond `doc` itself required.
 *
 * A group with no old sibling to inherit from (the bank grew past a new
 * multiple of eight) repeats the previous group's pair: its one tile is not
 * competing with anything, so it costs nothing.
 *
 * `blankTileEntry` never lands in a comparison: group 0 has no "group -1" to
 * differ from, so the prepended blank is never counted lossy, and the 7
 * genuine tiles behind it keep `groupColors[0]` exactly as before.
 *
 * A no-op outside sc1, so both call sites can run it unconditionally.
 */
export function regroupAfterTile0Shift(doc: TilesDoc): { doc: TilesDoc; lossyTiles: number[] } {
  if (doc.mode !== 'sc1') return { doc, lossyTiles: [] }
  const groupCount = Math.ceil(doc.count / SC1_GROUP)
  const groupColors = new Array<number>(groupCount)
  for (let g = 0; g < groupCount; g++) {
    groupColors[g] = g < doc.groupColors.length ? doc.groupColors[g] : (groupColors[g - 1] ?? 0xf1)
  }
  const lossyTiles: number[] = []
  for (let g = 1; g < groupCount; g++) {
    if (groupColors[g - 1] !== groupColors[g]) lossyTiles.push(g * SC1_GROUP)
  }
  return { doc: { ...doc, groupColors }, lossyTiles }
}

// ── paint with conflict resolution (the Spec 08 core) ───────────────────────

export interface PaintConflict {
  /** sc2/sc4 constrain one 8×1 pattern row; sc1 constrains a whole group of 8 tiles. */
  scope: 'row' | 'group'
  /** Row index 0–7 within the tile, or the group index (`tileIndex >> 3`). */
  index: number
  /** The pair currently in force. */
  fg: number
  bg: number
  /** The color the user tried to paint. */
  wanted: number
}

export type PaintResult = { ok: true; doc: TilesDoc; changed: boolean } | { ok: false; conflict: PaintConflict }

/** Shallow-clones just enough of `doc` that the caller's previous value stays intact (undo stack). */
function cloneForEdit(doc: TilesDoc, index: number): TilesDoc {
  const tiles = doc.tiles.slice()
  const tile = tiles[index]
  tiles[index] = { pattern: tile.pattern.slice(), color: tile.color.slice() }
  return { ...doc, tiles, groupColors: doc.groupColors.slice() }
}

/**
 * Sets a pixel to whichever color its row already carries: `fg` sets the
 * pattern bit, `bg` clears it. This is the plain pixel-art edit, and unlike
 * `paintPixel` it can never ask the row for a third color, so it never
 * conflicts. Returns `doc` unchanged when the bit is already what was asked.
 */
export function setPixelRole(
  doc: TilesDoc,
  tileIndex: number,
  x: number,
  y: number,
  role: 'fg' | 'bg'
): TilesDoc {
  if (!doc.tiles[tileIndex] || x < 0 || x > 7 || y < 0 || y > 7) return doc
  const bit = 0x80 >> x
  const pattern = doc.tiles[tileIndex].pattern
  const next = role === 'fg' ? pattern[y] | bit : pattern[y] & ~bit & 0xff
  if (next === pattern[y]) return doc
  const edited = cloneForEdit(doc, tileIndex)
  edited.tiles[tileIndex].pattern[y] = next
  return edited
}

/** Is FG (bit set) / BG (bit clear) still used anywhere in the constrained area, ignoring the pixel being painted? */
function rolesInUse(
  doc: TilesDoc,
  index: number,
  x: number,
  y: number
): { fgUsed: boolean; bgUsed: boolean } {
  const bit = 0x80 >> x
  let fgUsed = false
  let bgUsed = false
  const scan = (tileIndex: number, row: number): void => {
    const bits = doc.tiles[tileIndex]?.pattern[row] ?? 0
    const mask = tileIndex === index && row === y ? 0xff & ~bit : 0xff
    if (bits & mask) fgUsed = true
    if (~bits & mask & 0xff) bgUsed = true
  }
  if (doc.mode === 'sc1') {
    const first = (index >> 3) * SC1_GROUP
    for (let t = first; t < Math.min(doc.count, first + SC1_GROUP); t++) {
      for (let row = 0; row < TILE_SIZE; row++) scan(t, row)
    }
  } else {
    scan(index, y)
  }
  return { fgUsed, bgUsed }
}

function writeColorByte(doc: TilesDoc, index: number, y: number, value: number): void {
  if (doc.mode === 'sc1') doc.groupColors[index >> 3] = value
  else doc.tiles[index].color[y] = value
}

/**
 * Paints one pixel, enforcing the mode's two-colors-per-row (sc2/sc4) or
 * per-group (sc1) rule.
 *
 * Resolution order — the first branch that holds wins:
 * 1. the color already *is* the row's FG or BG → just set/clear the bit;
 * 2. the pixel's current role (FG if the bit is set, BG if not) is used
 *    nowhere else in the constrained area → recolor that role, keep the bit;
 * 3. the *other* role is unused → recolor it and flip the bit;
 * 4. both are still in use → a real conflict; the caller must re-call with
 *    `resolution: 'fg' | 'bg'` (the popover's two choices).
 *
 * Never mutates `doc`; on success it returns a new document.
 */
export function paintPixel(
  doc: TilesDoc,
  tileIndex: number,
  x: number,
  y: number,
  colorIndex: number,
  resolution?: 'fg' | 'bg'
): PaintResult {
  if (!doc.tiles[tileIndex] || x < 0 || x > 7 || y < 0 || y > 7) {
    throw new RangeError(`paintPixel out of range: tile ${tileIndex}, pixel ${x},${y}`)
  }
  const wanted = colorIndex & 0x0f
  const bit = 0x80 >> x
  const current = colorByteAt(doc, tileIndex, y)
  const { fg, bg } = splitColorByte(current)
  const isSet = (doc.tiles[tileIndex].pattern[y] & bit) !== 0

  const apply = (role: 'fg' | 'bg', recolor: boolean): PaintResult => {
    const next = cloneForEdit(doc, tileIndex)
    if (recolor) {
      writeColorByte(next, tileIndex, y, role === 'fg' ? mergeColorByte(wanted, bg) : mergeColorByte(fg, wanted))
    }
    const pattern = next.tiles[tileIndex].pattern
    pattern[y] = role === 'fg' ? pattern[y] | bit : pattern[y] & ~bit & 0xff
    const changed = recolor || pattern[y] !== doc.tiles[tileIndex].pattern[y]
    return { ok: true, doc: next, changed }
  }

  if (resolution) return apply(resolution, true)
  if (wanted === fg) return apply('fg', false)
  if (wanted === bg) return apply('bg', false)

  const { fgUsed, bgUsed } = rolesInUse(doc, tileIndex, x, y)
  const currentRole = isSet ? 'fg' : 'bg'
  const currentUsed = isSet ? fgUsed : bgUsed
  const otherUsed = isSet ? bgUsed : fgUsed
  if (!currentUsed) return apply(currentRole, true)
  if (!otherUsed) return apply(isSet ? 'bg' : 'fg', true)

  return {
    ok: false,
    conflict: {
      scope: doc.mode === 'sc1' ? 'group' : 'row',
      index: doc.mode === 'sc1' ? tileIndex >> 3 : y,
      fg,
      bg,
      wanted
    }
  }
}

/** Swaps a row's (or group's) FG and BG, inverting the affected patterns. Spec 08's "FG/BG swap". */
export function swapRowColors(doc: TilesDoc, tileIndex: number, y: number): TilesDoc {
  const next = cloneForEdit(doc, tileIndex)
  const { fg, bg } = splitColorByte(colorByteAt(doc, tileIndex, y))
  writeColorByte(next, tileIndex, y, mergeColorByte(bg, fg))
  if (doc.mode === 'sc1') {
    const first = (tileIndex >> 3) * SC1_GROUP
    for (let t = first; t < Math.min(doc.count, first + SC1_GROUP); t++) {
      next.tiles[t] = { pattern: doc.tiles[t].pattern.map((v) => ~v & 0xff), color: doc.tiles[t].color.slice() }
    }
  } else {
    next.tiles[tileIndex].pattern[y] = ~next.tiles[tileIndex].pattern[y] & 0xff
  }
  return next
}

/**
 * Moves tile `from` to position `to`. Returns the new document plus the
 * old-index → new-index mapping Spec 10 replays over maps that reference it.
 */
export function reorderTiles(doc: TilesDoc, from: number, to: number): { doc: TilesDoc; mapping: number[] } {
  // A shared tile's index must never move — every meta that references it
  // means that index specifically, the same invariant `removeTile` refuses to
  // break. There is no reorder UI over the shared region yet (the tile grid
  // only shows 0..count-1), but nothing else stops a caller from asking.
  const sharedStart = MAX_TILES - doc.sharedTiles
  if (from >= sharedStart || to >= sharedStart) return { doc, mapping: doc.tiles.map((_, i) => i) }
  // A banked tileset's common range never renumbers either. One guard covers
  // the whole common range here: the check above already refused anything at
  // or above `sharedStart`, so everything that reaches this line is common by
  // construction. A bank's own override sits at a fixed hardware index; it
  // does not move when the common tile under it does, so a live reorder would
  // silently repoint whichever map cell resolves through `bankTileAt` to
  // different art than the one the user moved. That could, in principle, be
  // fixed for the LIVE caller
  // (`onTilesReordered`, which has the current tileset in hand) but not for
  // `replayReorders` (`map-editor.ts`), which reapplies a logged mapping to a
  // map opened later using whatever `bankTiles` lengths exist at replay time —
  // not what they were when the event was emitted. An index unshadowed at
  // emit time can be shadowed by replay time, so the per-cell "does the bank
  // override this?" test gives a different answer than it would have live,
  // and a common-tile cell silently misses its renumber. Refusing here, for
  // every caller, is the only way live and replayed agree.
  if (isBanked(doc)) return { doc, mapping: doc.tiles.map((_, i) => i) }
  const tiles = doc.tiles.slice()
  const [moved] = tiles.splice(from, 1)
  tiles.splice(to, 0, moved)
  const flags = doc.flags.slice()
  const [movedFlag] = flags.splice(from, 1)
  flags.splice(to, 0, movedFlag)
  const mapping = doc.tiles.map((_, index) => {
    if (index === from) return to
    if (from < to) return index > from && index <= to ? index - 1 : index
    return index >= to && index < from ? index + 1 : index
  })
  // Flags travel with the tile — that is the whole point of them, so a
  // re-arranged tileset doesn't break the game. `groupColors` deliberately
  // stay put: in sc1 the colour belongs to the *position*, not the tile.
  return { doc: applyTileMapping({ ...doc, tiles, flags }, mapping), mapping }
}

/**
 * Drops the shared-region tiles in `drop` from a banked tileset and closes the
 * region up: the survivors move up towards 255 in their order, so only shared
 * indices change and every index below the region means what it meant — which
 * is what makes this safe where renumbering a bank's own art is not (see
 * `removeTile`). Indices in `drop` outside the region are ignored. Returns
 * `mapping` for the reorder seam, dropped tiles mapping to 0, or null when
 * nothing was dropped.
 */
export function removeSharedTiles(doc: TilesDoc, drop: ReadonlySet<number>): { doc: TilesDoc; mapping: number[] | null } {
  const mapping = Array.from({ length: MAX_TILES }, (_, i) => i)
  const survivors: number[] = []
  for (let i = MAX_TILES - doc.sharedTiles; i < MAX_TILES; i++) {
    if (drop.has(i)) mapping[i] = 0
    else survivors.push(i)
  }
  if (survivors.length === doc.sharedTiles) return { doc, mapping: null }
  const tiles = doc.tiles.slice(0, doc.count)
  const top = MAX_TILES - survivors.length
  survivors.forEach((old, j) => {
    tiles[top + j] = doc.tiles[old]
    mapping[old] = top + j
  })
  const next = normalizeTiles({
    ...doc,
    tiles,
    sharedTiles: survivors.length,
    blocks: doc.blocks.map((block) => ({ ...block, tiles: block.tiles.map((tile) => mapping[tile] ?? tile) })),
    animations: remapAnimBindings(doc.animations, mapping),
    metas: remapMetaBindings(doc.metas, mapping)
  })
  return { doc: next, mapping }
}

/** Where the tiles bank `bank` shows end: its own art, or the common set showing through past it. */
export function bankEnd(doc: TilesDoc, bank: number): number {
  return Math.min(MAX_TILES - doc.sharedTiles, Math.max(doc.bankTiles[bank]?.length ?? 0, doc.count))
}

/**
 * Drops the tiles in `drop` from bank `bank`'s own art on a banked tileset:
 * the bank's tiles above each one move down, the other banks and the shared
 * region stay where they are. The mapping is for that bank's rows of a map
 * only — publish it with `bank` on the reorder event, so `remapTiles` leaves
 * the other two thirds of the screen alone. A reserved tile 0 is never
 * dropped; a window an animation drives in this bank moves with its tiles, or
 * is detached when one of them goes. Null `mapping` when nothing was dropped.
 */
export function removeBankTiles(doc: TilesDoc, bank: number, drop: ReadonlySet<number>): { doc: TilesDoc; mapping: number[] | null } {
  // Past its own art a bank shows the common set; deleting one of those makes
  // the bank's copy of them its own first, so the indices it keeps still show
  // what they showed.
  const end = bankEnd(doc, bank)
  const shown = doc.bankTiles[bank] ?? []
  const own = [...drop].some((i) => i >= shown.length && i < end) ? Array.from({ length: end }, (_, i) => bankTileAt(doc, bank, i)) : shown
  const mapping = Array.from({ length: MAX_TILES }, (_, i) => i)
  const kept: TileEntry[] = []
  own.forEach((entry, i) => {
    if (drop.has(i) && !(i === 0 && doc.reserveTile0)) mapping[i] = 0
    else {
      mapping[i] = kept.length
      kept.push(entry)
    }
  })
  if (kept.length === own.length) return { doc, mapping: null }
  const animations = doc.animations.flatMap((binding) => {
    if (binding.bank !== bank) return [binding]
    const slots = Array.from({ length: animCells(binding) }, (_, i) => binding.slot + i)
    return slots.some((slot) => drop.has(slot) && slot < own.length) ? [] : [{ ...binding, slot: mapping[binding.slot] }]
  })
  return { doc: normalizeTiles({ ...doc, bankTiles: doc.bankTiles.map((tiles, b) => (b === bank ? kept : tiles)), animations }), mapping }
}

/**
 * Deletes a tile and renumbers everything above it. The tiles that referenced
 * the deleted one — map cells, block cells — fall back to tile 0, the blank
 * one, since there is nothing else honest to point them at.
 *
 * Returns `mapping[oldIndex] = newIndex` for the same Spec 10 remap seam a
 * reorder uses, so open maps renumber the same way.
 */
export function removeTile(doc: TilesDoc, index: number): { doc: TilesDoc; mapping: number[] } {
  const identity = doc.tiles.map((_, i) => i)
  if (doc.count <= 1 || !doc.tiles[index]) return { doc, mapping: identity }

  // Shared tiles (on a banked tileset) live at MAX_TILES - sharedTiles down to
  // MAX_TILES - 1. They must only be removed from the newest (lowest index) one,
  // and only by decrementing sharedTiles — removing from anywhere else would
  // renumber shared indices and break every map drawn with the tileset.
  const sharedStart = MAX_TILES - doc.sharedTiles
  if (index >= sharedStart) {
    // Refuse to remove a shared tile unless it is the newest one.
    if (index !== sharedStart) return { doc, mapping: identity }

    // Removing the newest shared tile: decrement sharedTiles, do not renumber.
    // The tile stays in the tiles array (at a now-unreachable index), and nothing
    // else shifts.
    const mapping = identity.map((i) => (i === index ? 0 : i))
    return {
      doc: {
        ...doc,
        sharedTiles: doc.sharedTiles - 1
      },
      mapping
    }
  }

  // A banked tileset's common range never renumbers — same invariant, same
  // reasoning as `reorderTiles`'s guard above: a bank's own override sits at a
  // fixed hardware index and does not follow the common tile under it when
  // this shifts everything above `index` down a slot, so a map cell resolving
  // through `bankTileAt` would end up pointing at different art. It cannot be
  // fixed by teaching `replayReorders` (`map-editor.ts`) about banks, because
  // it replays a logged mapping onto a map opened later using whatever
  // `bankTiles` lengths exist at replay time, not what they were when the
  // event was emitted — an index unshadowed at emit time can be shadowed by
  // replay time, silently changing the answer. Placed *after* the shared-region
  // branch above, which must keep working on a banked doc: it is how the meta
  // editor reclaims orphaned meta art, and it is safe here precisely because it
  // decrements `sharedTiles` without publishing any renumbering.
  if (isBanked(doc)) return { doc, mapping: identity }

  // Common tiles (unbanked only, now that the guard above has run): renumber
  // as before. Remap *before* normalizing: normalizeTiles clamps block
  // references against the new, smaller count, so an un-remapped reference to
  // the last tile would be clamped to 0 instead of following the tile down a
  // slot.
  //
  // The shared region sits at sharedStart..255 in this same sparse `tiles`
  // array, far above `count`, but it is real, live art a meta may be the only
  // reference to. A whole-array `.filter` here — the bug this function exists
  // to fix — compacts those entries down into the gap this removal opens, and
  // normalizeTiles's count-bounded rebuild loop then discards them outright:
  // removing one ordinary tile destroyed every shared tile, including ones
  // this removal never touched. So both the index shift and `mapping` below
  // are bounded to `[0, commonEnd)` — the common range this removal can
  // actually affect — leaving the shared region, and any reference to it,
  // exactly where they were.
  const commonEnd = Math.min(doc.count, sharedStart)
  const mapping = identity.map((i) => (i === index ? 0 : i > index && i < commonEnd ? i - 1 : i))
  const remapped = applyTileMapping(doc, mapping)
  const tiles: TileEntry[] = []
  for (let i = 0; i < index; i++) tiles[i] = doc.tiles[i]
  for (let i = index; i < commonEnd - 1; i++) tiles[i] = doc.tiles[i + 1]
  for (let i = sharedStart; i < MAX_TILES; i++) tiles[i] = doc.tiles[i]
  return {
    doc: normalizeTiles({
      ...remapped,
      count: doc.count - 1,
      tiles,
      flags: doc.flags.filter((_, i) => i !== index),
      // sc1 colours belong to positions, so the tail slides up a slot with the tiles.
      groupColors: doc.groupColors
    }),
    mapping
  }
}

/** Rewrites every tile reference inside the document itself — blocks, attached animations' windows and attached metas' cells. */
function applyTileMapping(doc: TilesDoc, mapping: readonly number[]): TilesDoc {
  if (!doc.blocks.length && !doc.animations.length && !doc.metas.length) return doc
  return {
    ...doc,
    blocks: doc.blocks.map((block) => ({ ...block, tiles: block.tiles.map((tile) => mapping[tile] ?? 0) })),
    animations: remapAnimBindings(doc.animations, mapping),
    metas: remapMetaBindings(doc.metas, mapping)
  }
}

// ── mode conversion ─────────────────────────────────────────────────────────

/**
 * True when the target mode can't hold what this tileset already says about
 * colour: sc2/sc4 give every row its own pair, sc1 gives one pair per group of
 * eight tiles, so going to sc1 keeps one row's colours per group and drops the
 * rest.
 */
export function tileModeConversionLossy(doc: TilesDoc, mode: TileMode): boolean {
  if (doc.mode === mode || mode !== 'sc1') return false
  // sc1 has one pattern table, not three — a banked tileset (or one still
  // holding shared meta slots) has no sc1 equivalent at all: every bank
  // override and the whole shared reservation would simply vanish. That is
  // real loss on its own, reported the same way a colour-per-row loss is,
  // and it sidesteps the group-base lookup below: index - (index % SC1_GROUP)
  // for a shared tile at (say) 255 lands on 248, which is a hole whenever
  // `count` is small — real art has never lived at a "group" that far past
  // the common range.
  if (isBanked(doc) || doc.sharedTiles > 0) return true
  return doc.tiles.some((tile, index) => {
    const first = tile.color[0]
    // Differs down the tile, or differs from the tile that will own the group.
    return tile.color.some((value) => value !== first) || first !== doc.tiles[index - (index % SC1_GROUP)].color[0]
  })
}

/**
 * Switches the tileset's mode, keeping every pattern byte. Colour follows the
 * target's model: sc1 → sc2/sc4 spreads each group's pair over its tiles' rows,
 * sc2/sc4 → sc1 keeps the first tile of each group's row 0 (see
 * `tileModeConversionLossy`), and sc2 ↔ sc4 differ only by the palette.
 */
export function convertTileMode(doc: TilesDoc, mode: TileMode): TilesDoc {
  if (doc.mode === mode) return doc
  const toGroups = mode === 'sc1'
  const tiles = doc.tiles.map((tile, index) => ({
    pattern: tile.pattern.slice(),
    color: toGroups ? [] : doc.mode === 'sc1' ? zeros(TILE_SIZE).map(() => colorByteAt(doc, index, 0)) : tile.color.slice()
  }))
  const groupColors = toGroups
    ? Array.from({ length: Math.ceil(doc.count / SC1_GROUP) }, (_, group) => doc.tiles[group * SC1_GROUP]?.color[0] ?? 0xf1)
    : []
  return normalizeTiles({
    ...doc,
    mode,
    tiles,
    groupColors,
    // sc4 is the only mode with a programmable palette; the MSX1 modes drop it.
    palette: mode === 'sc4' ? (doc.palette ?? [...MSX1_PALETTE_GRB]) : null
  })
}

// ── validation ──────────────────────────────────────────────────────────────

/** Structural check of a document. Empty array = valid. */
// ── block export ────────────────────────────────────────────────────────────

/** Where each block starts in the flat `_Blocks` table, for the emitted `#define`s. */
export interface BlockPlacement {
  name: string
  base: number
  width: number
  height: number
}

export function blockPlacements(doc: TilesDoc): BlockPlacement[] {
  let base = 0
  return doc.blocks.map((block) => {
    const placement = { name: block.name, base, width: block.width, height: block.height }
    base += block.tiles.length
    return placement
  })
}

/** Every block's tile indices, row-major, concatenated in block order. */
export function blockBytes(doc: TilesDoc): Uint8Array {
  return Uint8Array.from(doc.blocks.flatMap((block) => block.tiles.map((tile) => tile & 0xff)))
}

/**
 * The ready-made C for blocks: stamps a block's `width × height` tile indices
 * into the name table in one call. Opt-in (`ExportBlock.helpers`) because it
 * calls MSXgl's VDP module.
 *
 * `VDP_WriteLayout_GM2` is the engine's own rectangle writer — it walks the
 * 32-column name table, so it serves sc1 as well as sc2/sc4, but it compiles
 * only when the project enables `VDP_USE_MODE_G2` or `VDP_USE_MODE_G3`.
 */
export function tileHelperC(doc: TilesDoc, name: string): HelperC {
  const prefix = name.replace(/[^A-Za-z0-9]/g, '_').toUpperCase()
  const first = doc.blocks[0]?.name ?? 'BLOCK'
  const id = `${prefix}_${first.replace(/[^A-Za-z0-9]/g, '_').toUpperCase()}`
  const signature = `void ${name}_DrawBlock(u8 x, u8 y, u16 base, u8 w, u8 h)`
  return {
    header: [
      '',
      `// Stamps one block of ${name} into the name table at tile column/row (x, y).`,
      '// Needs MSXgl\'s VDP module (#include "msxgl.h" before this header) built',
      '// with VDP_USE_MODE_G2 or VDP_USE_MODE_G3.',
      '//',
      '// Example:',
      `//   ${name}_DrawBlock(10, 5, ${id}_BASE, ${id}_W, ${id}_H);`,
      `${signature};`
    ],
    source: ['', signature, '{', `\tVDP_WriteLayout_GM2(${name}_Blocks + base, x, y, w, h);`, '}']
  }
}

/**
 * The ready-made C that puts a banked tileset where SCREEN 2/4 expects it:
 * each bank's own overrides, the common set's tail from that bank's own
 * offset — a different slice per bank, since each shows the common set from
 * wherever its own overrides stop — and the shared (meta-tile) region once
 * per bank, because a meta's index has to mean the same picture everywhere.
 *
 * Only ever built for a banked doc (`isBanked` — see the `resourceCode`
 * caller): an unbanked tileset keeps the single `VDP_LoadPattern_GM2`/
 * `VDP_LoadColor_GM2` call it always emitted, untouched.
 */
export function bankLoadHelperC(doc: TilesDoc, name: string): HelperC {
  const prefix = defineName(name)
  const signature = `void ${name}_Load(void)`
  const body: string[] = [
    "\t// Each bank shows the common set above its own overrides, so each loads a",
    '\t// different slice of it — one shared slice for all three would draw the',
    '\t// wrong art in every bank that overrides less than its neighbours.'
  ]
  for (let bank = 0; bank < BANK_COUNT; bank++) {
    const overrides = doc.bankTiles[bank]?.length ?? 0
    // A bank's own overrides can reach or pass `doc.count` (a fresh tileset
    // has count 1 but nothing caps how far a bank grows into it — see
    // `bankCapacityLeft`), leaving no common tail above them at all. Skip the
    // tail load in that case rather than emit it with a zero-or-negative
    // count: `VDP_LoadBankPattern_GM2`'s count is a `u8` where **0 means
    // 256**, so `TILES - overrides` landing on 0 would load 256 tiles of
    // whatever follows the table in ROM over the bank, shared region included.
    if (overrides < doc.count) {
      // A bank with no overrides shows the common set in full, from offset 0 —
      // written without the "+ 0 * 8" / "- 0" a uniform formula would leave in,
      // since that bank has nothing to skip.
      const patternSrc = overrides > 0 ? `${name}_Patterns + ${overrides} * 8` : `${name}_Patterns`
      const colorSrc = overrides > 0 ? `${name}_Colors + ${overrides} * 8` : `${name}_Colors`
      const tailCount = overrides > 0 ? `${prefix}_TILES - ${overrides}` : `${prefix}_TILES`
      body.push(
        `\tVDP_LoadBankPattern_GM2(${patternSrc}, ${tailCount}, ${bank}, ${overrides});`,
        `\tVDP_LoadBankColor_GM2(${colorSrc}, ${tailCount}, ${bank}, ${overrides});`
      )
    }
    // A bank with no overrides of its own has no `_Bank<n>_...` table to load.
    if (overrides > 0) {
      body.push(
        `\tVDP_LoadBankPattern_GM2(${name}_Bank${bank}_Patterns, ${prefix}_BANK${bank}_TILES, ${bank}, 0);`,
        `\tVDP_LoadBankColor_GM2(${name}_Bank${bank}_Colors, ${prefix}_BANK${bank}_TILES, ${bank}, 0);`
      )
    }
  }
  if (doc.sharedTiles > 0) {
    const sharedStart = MAX_TILES - doc.sharedTiles
    body.push(
      '',
      "\t// The shared (meta-tile) region means one picture in every bank — it is",
      "\t// never a bank's own table, so it loads into all three at the same offset."
    )
    for (let bank = 0; bank < BANK_COUNT; bank++) {
      body.push(
        `\tVDP_LoadBankPattern_GM2(${name}_Shared_Patterns, ${prefix}_SHARED_TILES, ${bank}, ${sharedStart});`,
        `\tVDP_LoadBankColor_GM2(${name}_Shared_Colors, ${prefix}_SHARED_TILES, ${bank}, ${sharedStart});`
      )
    }
  }
  return {
    header: [
      '',
      `// Loads all three SCREEN 2/4 banks of ${name}. Call this instead of`,
      '// VDP_LoadPattern_GM2/VDP_LoadColor_GM2 — this tileset shows different art',
      '// above index 0 in each bank, so one plain load call cannot serve it.',
      `${signature};`
    ],
    source: ['', signature, '{', ...body, '}']
  }
}

export function validateTiles(doc: TilesDoc): string[] {
  const problems: string[] = []
  if (doc.version !== 1) problems.push(`Unsupported version ${doc.version}`)
  if (!isTileMode(doc.mode)) problems.push(`Unknown mode "${doc.mode}"`)
  if (doc.count < 1 || doc.count > MAX_TILES) problems.push(`count ${doc.count} outside 1..${MAX_TILES}`)
  // On a banked doc `tiles` also holds the shared region far above `count`
  // (see `TilesDoc.sharedTiles`), so its `.length` legitimately runs past
  // `count` — only *fewer* entries than claimed is an actual problem.
  if (doc.tiles.length < doc.count) problems.push(`count ${doc.count} but only ${doc.tiles.length} tiles`)

  const inRange = (values: number[]): boolean =>
    values.every((value) => Number.isInteger(value) && value >= 0 && value <= 0xff)

  doc.tiles.forEach((tile, index) => {
    if (tile.pattern.length !== TILE_SIZE || !inRange(tile.pattern)) problems.push(`Tile ${index}: bad pattern bytes`)
    if (doc.mode === 'sc1') {
      if (tile.color.length) problems.push(`Tile ${index}: sc1 tiles carry no per-row color`)
    } else if (tile.color.length !== TILE_SIZE || !inRange(tile.color)) {
      problems.push(`Tile ${index}: bad color bytes`)
    }
  })

  if (doc.mode === 'sc1') {
    const expected = Math.ceil(doc.count / SC1_GROUP)
    if (doc.groupColors.length !== expected) {
      problems.push(`sc1 needs ${expected} group colors, found ${doc.groupColors.length}`)
    }
    if (!inRange(doc.groupColors)) problems.push('sc1 group colors out of byte range')
  } else if (doc.groupColors.length) {
    problems.push(`${doc.mode} does not use group colors`)
  }

  doc.blocks.forEach((block, index) => {
    const label = `Block ${index} (${block.name})`
    if (block.width < 1 || block.width > MAX_BLOCK || block.height < 1 || block.height > MAX_BLOCK) {
      problems.push(`${label}: ${block.width}×${block.height} outside 1..${MAX_BLOCK}`)
    }
    if (block.tiles.length !== block.width * block.height) {
      problems.push(`${label}: ${block.width}×${block.height} needs ${block.width * block.height} tiles, found ${block.tiles.length}`)
    }
    if (block.tiles.some((tile) => tile < 0 || tile >= doc.count)) {
      problems.push(`${label}: references a tile outside the bank`)
    }
  })

  problems.push(...animWindowProblems(doc))
  problems.push(...metaBindingProblems(doc))

  if (doc.palette) {
    if (doc.mode !== 'sc4') problems.push(`${doc.mode} uses the fixed TMS9918A palette; palette must be null`)
    if (doc.palette.length !== 16) problems.push(`Palette must hold 16 entries, found ${doc.palette.length}`)
    if (doc.palette.some((value) => (value & ~0x0777) !== 0)) problems.push('Palette entry outside the GRB333 space')
  }
  return problems
}

/**
 * What would make an attached animation write over art it does not own.
 *
 * Every rule here is one way a step's VRAM write lands somewhere else than the
 * window the user sees: past the end of the set it indexes, over another
 * window, over the reserved see-through tile 0, or — for a common-set window
 * on a banked tileset, which the step mirrors into all three banks — over a
 * bank's own art at those indices.
 */
export function animWindowProblems(doc: TilesDoc): string[] {
  const problems: string[] = []
  const owner = new Map<string, string>()
  doc.animations.forEach((binding) => {
    const label = `Animation ${binding.name || binding.path}`
    const cells = animCells(binding)
    const last = binding.slot + cells - 1
    if (binding.bank === null) {
      if (last >= doc.count) problems.push(`${label}: tiles ${binding.slot}-${last} run past the tileset's ${doc.count} tiles`)
      if (doc.reserveTile0 && binding.slot === 0) problems.push(`${label}: tile 0 is the reserved see-through tile`)
      doc.bankTiles.forEach((bank, index) => {
        if (bank.length > binding.slot) {
          problems.push(
            `${label}: bank ${index + 1} has its own art at tile ${binding.slot}, which a step in every bank would overwrite — attach it to that bank instead`
          )
        }
      })
    } else if (last >= (doc.bankTiles[binding.bank]?.length ?? 0)) {
      problems.push(`${label}: tiles ${binding.slot}-${last} run past bank ${binding.bank + 1}'s own tiles`)
    }
    // A common-set window writes every bank, so it collides with any window at
    // the same index; two bank windows only with one in the same bank.
    const scopes = binding.bank === null ? ['0', '1', '2'] : [String(binding.bank)]
    for (let i = 0; i < cells; i++) {
      for (const scope of scopes) {
        const key = `${scope}:${binding.slot + i}`
        const other = owner.get(key)
        if (other && other !== label) problems.push(`${label}: tile ${binding.slot + i} is also driven by ${other.replace(/^Animation /, '')}`)
        else owner.set(key, label)
      }
    }
  })
  return [...new Set(problems)]
}

/**
 * What would make an attached meta draw something other than its art: a cell
 * list that does not cover the meta, or a cell pointing at a tile this set does
 * not hold in every bank. A meta is drawn on any row, so on a banked tileset
 * its tiles are the common range or the shared region — never a bank's own.
 */
export function metaBindingProblems(doc: TilesDoc): string[] {
  const problems: string[] = []
  const sharedStart = MAX_TILES - doc.sharedTiles
  for (const binding of doc.metas) {
    const label = `Meta-tile ${binding.name || binding.path}`
    if (binding.cells.length !== binding.width * binding.height) {
      problems.push(`${label}: ${binding.cells.length} cells for ${binding.width}×${binding.height}`)
      continue
    }
    const outside = binding.cells.find((tile) => tile !== 0 && tile >= doc.count && !(isBanked(doc) && tile >= sharedStart))
    if (outside !== undefined) problems.push(`${label}: tile ${outside} is past the tileset's ${doc.count} tiles`)
  }
  return problems
}

/**
 * Checks an indexed *image* against a row-constrained mode: every 8-pixel span
 * on every scanline must use at most two colors. Returns the offending spans
 * (`{x, y}` = the span's top-left), so the quantizer's constraint-fit pass can
 * be verified end-to-end.
 */
export function rowColorViolations(
  indices: ArrayLike<number>,
  width: number,
  height: number
): { x: number; y: number; colors: number[] }[] {
  const out: { x: number; y: number; colors: number[] }[] = []
  for (let y = 0; y < height; y++) {
    for (let x = 0; x + TILE_SIZE <= width; x += TILE_SIZE) {
      const colors = new Set<number>()
      for (let i = 0; i < TILE_SIZE; i++) colors.add(indices[y * width + x + i] ?? 0)
      if (colors.size > 2) out.push({ x, y, colors: [...colors] })
    }
  }
  return out
}

// ── export bytes ────────────────────────────────────────────────────────────

export function tilePatternBytes(doc: TilesDoc): Uint8Array {
  const out = new Uint8Array(doc.count * TILE_SIZE)
  // A bounded loop, not `.forEach`: on a banked doc `tiles` also holds the
  // shared region far past `count` (see `TilesDoc.sharedTiles`), and
  // `.forEach` walks every populated index, not just the common range this
  // table exports — `.set` at a shared tile's own offset then throws, since
  // `out` is sized for `count` tiles only. The shared/per-bank tables are a
  // banked export's own job, not this one's.
  for (let index = 0; index < doc.count; index++) out.set(doc.tiles[index].pattern, index * TILE_SIZE)
  return out
}

/** sc2/sc4: 8 bytes per tile. sc1: one byte per group of 8 tiles. */
export function tileColorBytes(doc: TilesDoc): Uint8Array {
  if (doc.mode === 'sc1') return Uint8Array.from(doc.groupColors)
  const out = new Uint8Array(doc.count * TILE_SIZE)
  // See `tilePatternBytes`: bounded to `count` for the same reason.
  for (let index = 0; index < doc.count; index++) out.set(doc.tiles[index].color, index * TILE_SIZE)
  return out
}

/** One bank's own patterns — its overrides only, from index 0 up. */
export function bankPatternBytes(doc: TilesDoc, bank: number): Uint8Array {
  const tiles = doc.bankTiles[bank] ?? []
  const out = new Uint8Array(tiles.length * TILE_SIZE)
  tiles.forEach((tile, index) => out.set(tile.pattern, index * TILE_SIZE))
  return out
}

/** One bank's own colors. sc1 never banks, so this is sc2/sc4 shaped throughout. */
export function bankColorBytes(doc: TilesDoc, bank: number): Uint8Array {
  const tiles = doc.bankTiles[bank] ?? []
  const out = new Uint8Array(tiles.length * TILE_SIZE)
  tiles.forEach((tile, index) => out.set(tile.color, index * TILE_SIZE))
  return out
}

/**
 * The shared region's own bytes — the meta-tile art every bank must show at
 * the same hardware index (see `TilesDoc.sharedTiles`). Never a bank's own
 * table: `bankTileAt` never lets a bank override this range, so it is one
 * copy of the bytes, loaded into all three banks at the same offset.
 *
 * `tilePatternBytes` deliberately stops at `count` and never reaches this
 * range (see its own comment) — this is the "banked export's own job" that
 * comment defers to.
 */
export function sharedPatternBytes(doc: TilesDoc): Uint8Array {
  const out = new Uint8Array(doc.sharedTiles * TILE_SIZE)
  const start = MAX_TILES - doc.sharedTiles
  for (let i = 0; i < doc.sharedTiles; i++) out.set(doc.tiles[start + i].pattern, i * TILE_SIZE)
  return out
}

/** The shared region's colors — see `sharedPatternBytes`. */
export function sharedColorBytes(doc: TilesDoc): Uint8Array {
  const out = new Uint8Array(doc.sharedTiles * TILE_SIZE)
  const start = MAX_TILES - doc.sharedTiles
  for (let i = 0; i < doc.sharedTiles; i++) out.set(doc.tiles[start + i].color, i * TILE_SIZE)
  return out
}
