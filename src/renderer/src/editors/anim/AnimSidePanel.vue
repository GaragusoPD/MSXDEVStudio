<script setup lang="ts">
/**
 * The pose editor's sidebar: colour, size, timing and loop,
 * what a step costs, where the file is attached, and its export target — plus,
 * for a meta-tile, its eight gameplay flags.
 * Readouts of session state and calls into it — every decision is in
 * `./session`, which is tested; this file is not.
 */
import { computed, nextTick } from 'vue'
import { paletteToRgb } from '../../../../shared/msx/palette'
import { ANIM_LOOPS, type AnimLoop } from '../../../../shared/msx/tile'
import { MAX_ANIM_CELLS } from '../../../../shared/msx/tile-anim'
import { MAX_META_SIZE } from '../../../../shared/msx/meta-tile'
import { movingCells } from '../../../../shared/msx/meta-owned'
import { useTabsStore } from '../../stores/tabsStore'
import Icon from '../../components/Icon.vue'
import InkPaperSwatches from '../../components/InkPaperSwatches.vue'
import {
  doc,
  findAttachments,
  ownedMeta,
  patchExport,
  removeFromTileset,
  resize,
  setBgColor,
  setColor,
  setDuration,
  setLoop,
  setFlag,
  setPair,
  setupExport,
  stepBytes,
  swapColors,
  type AnimSession
} from './session'

const props = defineProps<{ session: AnimSession }>()
const tabsStore = useTabsStore()

const anim = computed(() => doc(props.session))
const meta = computed(() => ownedMeta(props.session))
const moving = computed(() => (meta.value ? movingCells(meta.value).length : 0))
const maxSide = computed(() => (meta.value ? MAX_META_SIZE : MAX_ANIM_CELLS))
const rgb = computed(() => paletteToRgb(null))
const LOOP_LABELS: Record<AnimLoop, string> = { loop: 'Loop', pingpong: 'Ping-pong', once: 'Play once' }

const allDurations = computed(() => {
  const first = anim.value.frames[0]?.duration ?? 8
  return anim.value.frames.every((frame) => frame.duration === first) ? first : null
})

/**
 * `valueAsNumber`, not `Number(value)`: an emptied field is NaN, which the
 * session ignores, where `Number('')` is 0 and would set every pose to 1. The
 * field then shows what the poses hold — Vue leaves it alone when the bound
 * value did not move, so a refused or clamped entry would otherwise stay typed.
 */
async function setAllDurations(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  setDuration(props.session, null, input.valueAsNumber)
  await nextTick()
  input.value = String(allDurations.value ?? '')
}

function openTileset(path: string): void {
  tabsStore.openFile(path, path.split('/').pop() ?? path)
}
</script>

<template>
  <aside class="side">
    <section>
      <h3>Colour</h3>
      <InkPaperSwatches
        :rgb="rgb"
        :ink="session.color"
        :paper="session.bgColor"
        @ink="setColor(session, $event)"
        @paper="setBgColor(session, $event)"
        @swap="swapColors(session)"
      />
      <p class="hint">
        <strong>Left</strong> button paints a row's ink in the front colour, <strong>right</strong> its
        paper in the background colour.
        <template v-if="anim.mode === 'sc4'">
          Shown in the MSX1 palette; the tileset's own palette applies once attached.
        </template>
      </p>
      <div
        v-if="anim.mode === 'sc1'"
        class="row"
      >
        <span>Pair</span>
        <select
          :value="anim.pair >> 4"
          title="Ink"
          @change="setPair(session, Number(($event.target as HTMLSelectElement).value), anim.pair & 15)"
        >
          <option
            v-for="(_, index) in rgb"
            :key="index"
            :value="index"
          >
            {{ index }}
          </option>
        </select>
        <select
          :value="anim.pair & 15"
          title="Paper"
          @change="setPair(session, anim.pair >> 4, Number(($event.target as HTMLSelectElement).value))"
        >
          <option
            v-for="(_, index) in rgb"
            :key="index"
            :value="index"
          >
            {{ index }}
          </option>
        </select>
      </div>
    </section>

    <section>
      <h3>{{ meta ? 'Size' : 'Window' }}</h3>
      <div class="row">
        <label>W <input
          type="number"
          min="1"
          :max="maxSide"
          :value="anim.width"
          @change="resize(session, Number(($event.target as HTMLInputElement).value), anim.height)"
        ></label>
        <label>H <input
          type="number"
          min="1"
          :max="maxSide"
          :value="anim.height"
          @change="resize(session, anim.width, Number(($event.target as HTMLInputElement).value))"
        ></label>
        <span class="unit">tiles</span>
      </div>
      <p
        v-if="meta && !moving"
        class="hint"
      >
        Still: every pose looks the same, so it costs nothing per frame. Add a pose that differs to animate it.
      </p>
      <p
        v-else-if="meta"
        class="hint"
      >
        {{ moving }} tile{{ moving === 1 ? '' : 's' }} change between poses — the window each tileset gives it.
        A step writes {{ stepBytes(anim) }} bytes of VRAM, only on the frames a pose changes, and moves every copy at once.
        <template v-if="moving > MAX_ANIM_CELLS">
          Past {{ MAX_ANIM_CELLS }} tiles that can take more than a third of an MSX1 frame: keep other big steps off the same frame.
        </template>
      </p>
      <p
        v-else
        class="hint"
      >
        A step writes {{ stepBytes(anim) }} bytes of VRAM, only on the frames a pose changes.
      </p>
    </section>

    <section v-if="meta">
      <h3>Flags</h3>
      <div class="flags">
        <label
          v-for="bit in 8"
          :key="bit"
          :title="`Flag ${bit} — what the meta means to the game is the game's to decide`"
        >
          <input
            type="checkbox"
            :checked="(meta.flags & (1 << (bit - 1))) !== 0"
            @change="setFlag(session, bit - 1, ($event.target as HTMLInputElement).checked)"
          >{{ bit }}
        </label>
      </div>
      <p class="hint">
        Exported in each tileset's <code>_MetaInfo</code> and in a map's meta table, for collision against
        the object rather than its tiles.
      </p>
    </section>

    <section>
      <h3>Timing</h3>
      <div class="row">
        <select
          :value="anim.loop"
          @change="setLoop(session, ($event.target as HTMLSelectElement).value as AnimLoop)"
        >
          <option
            v-for="loop in ANIM_LOOPS"
            :key="loop"
            :value="loop"
          >
            {{ LOOP_LABELS[loop] }}
          </option>
        </select>
        <label title="Set every pose's duration at once">All <input
          type="number"
          min="1"
          max="255"
          :value="allDurations ?? ''"
          :placeholder="allDurations === null ? 'mixed' : ''"
          @change="setAllDurations"
        ></label>
      </div>
      <p class="hint">
        Durations are in frames (VBlanks): 50 a second on a European MSX, 60 on a Japanese one.
      </p>
    </section>

    <section>
      <h3>Attached to</h3>
      <ul
        v-if="session.attachedTo.length"
        class="attached"
      >
        <li
          v-for="attachment in session.attachedTo"
          :key="`${attachment.tileset}:${attachment.slot}`"
        >
          <button
            type="button"
            class="link"
            @click="openTileset(attachment.tileset)"
          >
            {{ attachment.tileset.split('/').pop() }}
          </button>
          <span v-if="attachment.slot === null">still</span>
          <span v-else-if="attachment.cells > 1">tiles {{ attachment.slot }}-{{ attachment.slot + attachment.cells - 1 }}{{ attachment.bank !== null ? `, bank ${attachment.bank + 1}` : '' }}</span>
          <span v-else>tile {{ attachment.slot }}{{ attachment.bank !== null ? `, bank ${attachment.bank + 1}` : '' }}</span>
          <button
            v-if="meta"
            type="button"
            class="remove"
            :title="`Remove from ${attachment.tileset.split('/').pop()}, and from the maps drawn with it that place it — its tiles go too, unless a map still shows them`"
            @click="removeFromTileset(session, attachment.tileset)"
          >
            <Icon
              name="link_off"
              :size="14"
            />
          </button>
        </li>
      </ul>
      <p
        v-else-if="meta"
        class="hint"
      >
        Not attached yet. Attach it from a tileset's <strong>Meta-tiles</strong> panel, or place it on a
        map — that attaches it to the map's tileset.
      </p>
      <p
        v-else
        class="hint"
      >
        Not attached yet. Open a tileset, select the tile the map cells use, and attach this
        animation from its <strong>Animations</strong> panel.
      </p>
      <button
        type="button"
        @click="findAttachments(session)"
      >
        Refresh
      </button>
    </section>

    <section>
      <h3>Export</h3>
      <template v-if="anim.export">
        <label class="field">
          <span>Table name</span>
          <input
            type="text"
            spellcheck="false"
            :value="anim.export.name"
            @change="patchExport(session, { name: ($event.target as HTMLInputElement).value })"
          >
        </label>
        <label class="field">
          <span>Output</span>
          <input
            type="text"
            spellcheck="false"
            :value="anim.export.out"
            @change="patchExport(session, { out: ($event.target as HTMLInputElement).value })"
          >
        </label>
        <label class="field">
          <span>Format</span>
          <select
            :value="anim.export.format"
            @change="patchExport(session, { format: ($event.target as HTMLSelectElement).value as 'c' | 'bin' })"
          >
            <option value="c">C header</option>
            <option value="bin">Raw binary</option>
          </select>
        </label>
        <p
          v-if="anim.export.format === 'bin' && (!meta || moving)"
          class="hint"
        >
          A raw binary has no C names, so a tileset's ready-made <code>_Animate()</code> cannot link
          against it. Keep the C header unless your own code loads the poses.
        </p>
      </template>
      <template v-else>
        <p
          v-if="meta && !moving"
          class="hint"
        >
          Not exported. A still meta-tile can do without: each tileset draws it from its own tiles.
          Its header would hold its size and flags.
        </p>
        <p
          v-else-if="meta"
          class="hint"
        >
          Not exported. The poses of its moving tiles go into its own header, which every tileset it is
          attached to animates it from — those tilesets will not export until it has one.
        </p>
        <p
          v-else
          class="hint"
        >
          Not exported. Its poses go into its own header, which the <code>_Animate()</code> of every
          tileset it is attached to copies from.
        </p>
        <button
          type="button"
          class="wide"
          @click="setupExport(session)"
        >
          Set up export
        </button>
      </template>
    </section>
  </aside>
</template>

<style scoped>
.side {
  width: 220px;
  padding: 10px;
  overflow-y: auto;
  border-left: 1px solid var(--border, #333);
}

h3 {
  margin: 0 0 4px;
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--color-text-muted);
}

section {
  margin-bottom: 16px;
}

.swatches {
  display: grid;
  grid-template-columns: repeat(8, 1fr);
  gap: 2px;
}

.swatch {
  height: 20px;
  border: 1px solid var(--color-border);
  border-radius: 2px;
  cursor: pointer;
}

.swatch.current {
  outline: 2px solid var(--color-accent);
  outline-offset: 1px;
}

.row {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
}

.row input {
  width: 48px;
}

.unit {
  opacity: 0.7;
}

.flags {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 2px 6px;
  font-size: 12px;
}

.hint {
  margin: 4px 0;
  font-size: 10px;
  color: var(--color-text-muted);
}

.attached {
  margin: 0 0 6px;
  padding: 0;
  list-style: none;
  font-size: 12px;
}

.attached li {
  display: flex;
  gap: 6px;
  align-items: baseline;
}

.attached .remove {
  margin-left: auto;
  padding: 0 2px;
  line-height: 1;
}

.link {
  padding: 0;
  border: none;
  background: none;
  color: var(--color-accent);
  cursor: pointer;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-bottom: 6px;
  font-size: 11px;
}

.field > span {
  color: var(--color-text-muted);
}

.field input,
.field select {
  width: 100%;
  min-width: 0;
}

.wide {
  width: 100%;
  margin-top: 4px;
}
</style>
