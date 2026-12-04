/**
 * The `CLAUDE.md` / `AGENTS.md` pair scaffolded into a new project: what an AI
 * coding agent has to know to work inside an MSXDEVStudio project without
 * fighting the IDE (hand-editing generated files) or inventing MSXgl APIs.
 *
 * Same shape as `launcherScripts` in `project.ts`, so `createProject` and the
 * examples fork write both families the same way. Electron-free.
 */

import {
  attributionLines,
  GAME_SOURCE_DIR,
  isBitmapMode,
  type NewGameRequest
} from '../../shared/game-kit'
import { includesMsx1 } from '../../shared/msxgl-consts'
import type { MsxProject } from '../../shared/msxproj'

/**
 * Sprite mode 1 is MSX1's; everything newer gets mode 2. A range that includes
 * MSX1 (`12`, `122P`) is described with mode 2 and a caveat (the sprite
 * section), so this is narrower than `includesMsx1`.
 */
const isMsx1 = (machine: string): boolean => machine === '1'

/**
 * One guide, written twice under the two names agents look for. Content is
 * mostly fixed; the header states this project's facts and the sprite section
 * follows the machine, because OR-color layers are a sprite mode 2 feature.
 */
export function agentGuideFiles(
  project: MsxProject,
  msxglPath: string,
  kit?: Pick<NewGameRequest, 'kit' | 'audio' | 'displayMode'>
): { name: string; content: string }[] {
  const content = agentGuide(project, msxglPath, kit)
  return [
    { name: 'CLAUDE.md', content },
    { name: 'AGENTS.md', content }
  ]
}

function agentGuide(
  project: MsxProject,
  msxglPath: string,
  kit?: Pick<NewGameRequest, 'kit' | 'audio' | 'displayMode'>
): string {
  const msx1 = isMsx1(project.machine)
  // The VRAM calls follow msxgl_config.h, which comes from the template:
  // VDP_VRAM_ADDR_14 for every range that includes MSX1 (`templateDirFor`).
  const vram16k = includesMsx1(project.machine)
  const path = msxglPath.split('\\').join('/')
  return `# ${project.name}

An MSX game project created with **MSXDEVStudio**, built on the **MSXgl** C
library. This file was written once at project creation and is never
regenerated — edit it freely as the project grows.

| | |
|---|---|
| MSXgl checkout | \`${path}\` |
| Machine | \`${project.machine}\` (MSXgl \`Machine\`) |
| Target | \`${project.target}\` (MSXgl \`Target\`) |
| Language | C, compiled by SDCC 4.6 (Z80) — bundled inside MSXgl |

## Build and run

Use the launchers in this folder. They call MSXgl's own build script with its
bundled Node and SDCC, from this directory:

\`\`\`sh
./build.sh all       # compile + link + package + deploy    (build.bat on Windows)
./build.sh run       # the above, then launch the emulator
./build.sh rebuild   # full rebuild — wipes out/ first
./build.sh compile   # compile only
\`\`\`

Never invoke \`sdcc\`, \`sdasz80\` or \`sdldz80\` directly, and never write a
Makefile. MSXgl's build script owns the include paths, the segment layout, the
CRT0 and the packaging step; bypassing it produces binaries that don't boot.

Artifacts land in \`out/\` (objects, \`.ihx\`) and \`emul/\` (the ROM/BIN/DSK you
actually run). Both are gitignored.

Notable exit codes: **20/30/35/40/50** a tool path is wrong, **110** an unknown
entry in \`LibModules\`, **500** openMSX has no turbo R C-BIOS machine, **540**
meisei was asked to run a non-ROM target. On Linux/macOS they arrive mod 256.

### When MSXDEVStudio's MCP tools are connected

If you have tools named \`mcp__msxdevstudio__*\` (the user turned on Preferences ▸
Claude (MCP) in MSXDEVStudio), you are working **in the IDE the user has
open**. Prefer them to the shell for these jobs:

- \`build\` instead of \`./build.sh\`: the same build, but the user watches it in
  the Output panel, it exports \`res/\` first (\`./build.sh\` does not), and you
  get the problems back with file and line. A resource whose export failed
  does not stop the build: MSXgl compiles whatever header an earlier export
  left in \`content/\`, a success that is not running your art. So the result
  then starts \`"Build succeeded, but 1 resource export failed"\`, lists each
  failure as an error against its \`res/\` file, and comes back as an error
  although MSXgl itself succeeded. Fix those before trusting the ROM.
- \`read_resource\` / \`write_resource\` for anything in \`res/\`: they go through
  the editors' own parser, fill in missing fields, and report what the export
  would refuse in the document, checked against the other files it uses (a map
  against its tileset and meta-tiles, a world against its rooms, any other
  resource writing its \`out\`) by the same code \`export_resources\` runs. What a
  file copies from other files is refreshed from them on the way through — a
  map's \`metas\` entries are rebuilt from each meta-tile and its attachment, so
  an entry you write with only \`path\` and \`name\` comes back and is saved
  complete. A map's \`tilesetReorderSeen\` and a tileset's \`reorderLog\` come back
  as the file has them; \`write_resource\` keeps the file's own when your doc
  leaves them out, so pass them back unchanged rather than inventing them. A
  **new** file written without an \`"export"\` key gets the default export block
  \`create_resource\` gives one (\`"export": null\` means none). They refuse to
  overwrite a file open with unsaved changes, so ask the user to save it, or
  call \`save_all\`.
- \`emulator_start\` after a build, wait ~10 s for C-BIOS, then
  \`emulator_screenshot\` and \`emulator_peek\` (VRAM: SCREEN 2 name table at
  0x1800) to *see* the result instead of assuming it. \`emulator_keys\` presses
  SPACE, the arrows, RETURN…
- \`open_file\` to show the user what you changed, and \`show_message\` to tell
  them what you did or what you need.

## What you may edit, and what is generated

**Yours:**

- \`main.c\` and any other \`.c\`/\`.h\` you add — the game.
- \`msxgl_config.h\` — engine compile-time features (~257 \`#define\`s: which VDP
  driver, input driver, scroll/tile options, …). Editing it changes what gets
  compiled into the engine; a change here needs a \`rebuild\`.
- \`${project.name}.msxproj\` — the project model (settings, resource list). The
  IDE owns it, but it is plain JSON and safe to read.

**Generated — do not hand-edit, your changes are overwritten:**

- \`project_config.js\` — regenerated from the \`.msxproj\` before every build.
  To take it over permanently, set \`customConfig\` in the \`.msxproj\` (Project
  Settings → *use a custom config*); after that the IDE stops touching it.
- \`content/*.h\` and \`content/*.c\` — resource declarations and tables exported
  from \`res/\` (see below). Both halves are generated; the \`.c\` is compiled for
  you, listed in \`ProjModules\`.
- \`out/\`, \`emul/\`, \`${project.name}_rawdef.h\`, \`version.h\` — build output.

Config values are resolved in this order, last wins:
engine \`setup_global.js\` → \`${path}/projects/default_config.js\` (user-global,
where the emulator path lives) → this project's \`project_config.js\` → CLI args.
So a setting missing from \`project_config.js\` is not unset — it is inherited.

## Resources: \`res/\` in, \`content/\` out

Graphics and sound are authored in the IDE's editors as JSON under \`res/\`
(\`.tiles.json\`, \`.btiles.json\`, \`.meta-tiles.json\`, \`.meta-btiles.json\`,
\`.anim-tiles.json\`, \`.sprites.json\`, \`.map.json\`, \`.screen.json\`, \`.sfx.json\`,
\`.music.json\`, \`.world.json\`) and exported to C in
\`content/\` automatically before every build the IDE runs (its Build button, or
the MCP \`build\` tool) — a \`.h\` of declarations and a \`.c\` of tables, both
generated. \`./build.sh\` exports nothing: it compiles \`content/\` as it is. Edit
the \`res/\` file (or the editor), never either half of the output.

Three rules about which files are resources, and where they go:

- **Anything whose name starts with a dot is not a resource** — a file or a
  folder, at any depth: \`.scratch/old.tiles.json\` is not listed, a build or
  *Export all* does not export it, and no \`.c\` of its is compiled. Keep
  before/after copies there.
- **No two resources may write the same file** — the same \`out\`, or the \`.c\`
  beside it. Every resource in such a clash fails and none of them is written,
  until each has its own \`out\`. A copy of a resource elsewhere in the tree
  (not in a dot folder) is exactly this clash.
- **A failed export is an error in the Problems panel** (and in the MCP
  \`build\` result), against the resource's own file. The build still runs, so
  it compiles the header the last good export left behind (or stops at a
  missing one) — a green build does not mean that resource got through.

A header carries the data tables plus a \`_SIZE\` define per table, and
\`#define\`s locating each named group inside them. If the resource's *Export
ready-made C* box is ticked it also carries working helper functions; that is
off by default, because helpers call into MSXgl and a data-only header must
not. Include \`msxgl.h\` before any header that has helpers.

\`\`\`c
#include "msxgl.h"
#include "content/mytiles.h"
\`\`\`

### Tiles and maps

\`\`\`c
VDP_SetMode(VDP_MODE_GRAPHIC2);                  // SCREEN 2
VDP_LoadPattern_GM2(g_MyTiles_Patterns, 64, 0);  // 64 tiles from tile 0
VDP_LoadColor_GM2(g_MyTiles_Colors, 64, 0);
${
  vram16k
    ? `VDP_WriteVRAM_16K(g_MyMap_Background, g_ScreenLayoutLow, 32 * 24);`
    : `VDP_WriteVRAM(g_MyMap_Background, g_ScreenLayoutLow, g_ScreenLayoutHigh, 32 * 24);`
}
\`\`\`

\`VDP_LoadPattern_GM2\` mirrors the data into all three SCREEN 2 banks for you —
true for an **ordinary** tileset, which shows the same art in every third of
the screen. **A banked tileset is the exception: those two calls are wrong for
it**, whatever your export settings — they mirror whatever you hand them into
all three banks, so calling them on a banked tileset copies bank 0's art over
banks 1 and 2 and leaves two-thirds of the screen wrong. With *Export
ready-made C* on, call the generated \`g_MyTiles_Load()\` instead; with it off
\`_Load()\` does not exist, and you call the same per-bank loaders it wraps
yourself. See *Banked tilesets* below for what makes a tileset banked and both
forms. \`count\` is a **tile count**
(0 means all 256), while the \`VDP_WriteVRAM*\` count is in **bytes**. On
SCREEN 1 there are no banks to mirror — write the tables directly instead of
using the \`_GM2\` helpers.
${
  vram16k
    ? `
**Use the \`_16K\` VRAM calls.** ${
        msx1 ? 'This project is MSX1' : `\`Machine\` \`${project.machine}\` includes MSX1`
      }, so \`VDP_VRAM_ADDR_14\` is in
force and \`g_ScreenLayoutHigh\` does not exist — the four-argument
\`VDP_WriteVRAM(src, destLow, destHigh, count)\` is for MSX2's 17-bit addressing.
It compiles cleanly here and silently writes nothing useful. Use
\`VDP_WriteVRAM_16K(src, dest, count)\` and \`VDP_Poke_16K(value, dest)\`.${
        msx1
          ? ''
          : `

This project's \`msxgl_config.h\` came from MSXgl's MSX1 template, so the ROM
boots on the MSX1 half of the range. Keep \`VDP_VRAM_ADDR_14\` and the
\`PRINT_USE_BITMAP\`/\`_VRAM\`/\`_FX_*\` options FALSE: with them MSXgl writes
V9938 registers (R#8 and up) even on an MSX1, and the TMS9918 takes those
writes as R#0–R#7 — a blank screen, garbage tables or a flickering border.
MSXgl's \`config_validate.h\` corrects them only when \`Machine\` is \`1\`.`
      }
`
    : ''
}

A map exports one byte-per-cell array *per layer*, named after the layer
(\`background\` → \`g_MyMap_Background\`), plus \`_W\`/\`_H\`. Collision comes from the
tileset's \`_Flags\`, not from the map: \`g_MyTiles_Flags[tile] & FLAG_SOLID\`.
In a pattern mode there is no transparent cell — \`_DrawLayer\` writes the whole
rectangle in one call, so a layer over another paints every cell of it. If you
want holes, compose the rows yourself before writing them (the usual trick is a
flag bit meaning "see through", tested per cell as the row is built).

A tile *block* (a named rectangle of tiles) gets \`_BASE\`, \`_W\`, \`_H\`, so you can
stamp it without knowing where it landed in the bank. With helpers on:

\`\`\`c
// void g_Scenery_DrawBlock(u8 x, u8 y, u16 base, u8 w, u8 h);   // via VDP_WriteLayout_GM2
g_Scenery_DrawBlock(10, 4, G_SCENERY_HOUSE_BASE, G_SCENERY_HOUSE_W, G_SCENERY_HOUSE_H);
// void g_MyMap_DrawLayer(const u8* layer, u8 x, u8 y);
g_MyMap_DrawLayer(g_MyMap_Background, 0, 0);
\`\`\`

### Banked tilesets (SCREEN 2/4 only)

SCREEN 2 and SCREEN 4 do not have one 256-tile pattern table — they have
**three**, one per third of the screen: bank 0 covers name-table rows 0–7,
bank 1 rows 8–15, bank 2 rows 16–23 (\`bank = row >> 3\`). \`VDP_LoadPattern_GM2\`
writes the same picture into all three, which is why an ordinary tileset never
has to think about banks — one name-table byte means one picture no matter
which third of the screen it lands in.

**A banked tileset gives that up on purpose.** The tile editor's *Banks* panel
lets a bank override the common set at some of its indices, so the same
name-table byte draws *different* art depending on which third of the screen
it's in — up to 768 distinct tiles on screen at once instead of 256. Most
tilesets are not banked; this section only applies once a bank has at least
one override, and an unbanked tileset keeps exporting exactly what it always
did.

With *Export ready-made C* on, a banked tileset's header adds a loader — call
it instead of \`VDP_LoadPattern_GM2\`/\`VDP_LoadColor_GM2\`:

\`\`\`c
void g_MyTiles_Load(void);   // loads all three banks correctly — never VDP_LoadPattern_GM2 on a banked tileset
\`\`\`

The header also carries, for **each bank that overrides anything** — a bank
with no art of its own emits no table at all and shows the common set:

\`\`\`c
extern const u8 g_MyTiles_Bank0_Patterns[];   // this bank's own tiles, at hardware index 0 up
extern const u8 g_MyTiles_Bank0_Colors[];
#define G_MYTILES_BANK0_TILES 40              // how many indices bank 0 overrides
\`\`\`

If the tileset also holds meta-tile art, that art is shared rather than
per-bank (allocated from index 255 down, so one meta means one picture in
every bank): \`g_MyTiles_Shared_Patterns\`/\`_Colors\`, sized by
\`G_MYTILES_SHARED_TILES\`. \`_Load()\` loads the bank tables, the shared table
into all three banks, and the common tail each bank doesn't override.

**With *Export ready-made C* off there is no \`_Load()\`** — the tables and
\`#define\`s above are still emitted (they are data, not helper C), so you call
the same per-bank loaders yourself, in the same order \`_Load()\` would:

\`\`\`c
// Per bank (0, 1, 2) that overrides anything — a bank with none has no
// G_MYTILES_BANKn_TILES define and no g_MyTiles_BankN_... table; for that
// bank, skip these four lines and load the whole common table below instead.
VDP_LoadBankPattern_GM2(g_MyTiles_Patterns + G_MYTILES_BANK0_TILES * 8,
                         G_MYTILES_TILES - G_MYTILES_BANK0_TILES, 0, G_MYTILES_BANK0_TILES);
VDP_LoadBankColor_GM2(g_MyTiles_Colors + G_MYTILES_BANK0_TILES * 8,
                       G_MYTILES_TILES - G_MYTILES_BANK0_TILES, 0, G_MYTILES_BANK0_TILES);
VDP_LoadBankPattern_GM2(g_MyTiles_Bank0_Patterns, G_MYTILES_BANK0_TILES, 0, 0);
VDP_LoadBankColor_GM2(g_MyTiles_Bank0_Colors, G_MYTILES_BANK0_TILES, 0, 0);
// Skip the first two calls above (not the last two) for a bank whose own
// overrides already reach G_MYTILES_TILES — nothing is left in the common
// range for that bank to show.

// Once, only when the tileset also holds meta-tile art
// (G_MYTILES_SHARED_TILES is defined) — same offset, into all three banks:
for (u8 bank = 0; bank < 3; bank++) {
    VDP_LoadBankPattern_GM2(g_MyTiles_Shared_Patterns, G_MYTILES_SHARED_TILES,
                             bank, 256 - G_MYTILES_SHARED_TILES);
    VDP_LoadBankColor_GM2(g_MyTiles_Shared_Colors, G_MYTILES_SHARED_TILES,
                           bank, 256 - G_MYTILES_SHARED_TILES);
}
\`\`\`

**A software sprite in a pattern mode (SCREEN 1/2/4) reserves patterns
192–255** (see *Software sprites* below) — the same 64 indices in *every*
bank, because \`VDP_LoadPattern_GM2\` mirrors whatever a sprite writes there
into all three. Nothing here reserves that range for you, and a banked
tileset can land in it two ways:

- **The shared (meta-tile) region always does, the moment it exists.** It is
  allocated from index 255 down, and the sprite range's top is also 255, so
  any banked tileset with \`sharedTiles > 0\` overlaps by
  \`min(sharedTiles, 64)\` tiles — guaranteed, starting at 255. This is
  specific to banking: an unbanked tileset has no shared region to collide.
- **A bank's own overrides do too, once they pass index 192.** The *Banks*
  panel's budget lets a bank grow to the full 256 (or \`256 - sharedTiles\`
  with meta-tile art in the mix) with nothing in the readout saying the top
  64 of that belong to a software sprite if this project uses them.

Either way the collision is silent: a sprite's next load overwrites whatever
real art sat there, in every bank at once, and the only symptom is corrupted
patterns at runtime — there is no validation for this yet. If this project
uses software sprites in a pattern mode, keep bank art and the shared region
under index 192.

**A map drawn against a banked tileset must be exactly 24 rows.** Row 24 has
no bank to read from, so a taller map is refused at export rather than
silently drawing whatever bank the arithmetic falls into. Width is free —
banks are picked by row, not column, so a banked tileset scrolls horizontally
with no special handling.

With *Export ready-made C* on, loading and drawing the map together look like
this — off, call the per-bank loaders shown above instead of \`_Load()\`:

\`\`\`c
#include "msxgl.h"
#include "content/mytiles.h"    // banked: some indices differ per bank
#include "content/mylevel.h"    // 32x24 — must be exactly 24 rows against a banked tileset

void main(void)
{
    VDP_SetMode(VDP_MODE_GRAPHIC2);   // SCREEN 2

    g_MyTiles_Load();                 // not VDP_LoadPattern_GM2 — this tileset differs per bank
${
  vram16k
    ? `    VDP_WriteVRAM_16K(g_MyLevel_Background, g_ScreenLayoutLow, 32 * 24);`
    : `    VDP_WriteVRAM(g_MyLevel_Background, g_ScreenLayoutLow, g_ScreenLayoutHigh, 32 * 24);`
}

    while (TRUE) {}
}
\`\`\`

Once loaded, the map draws exactly like an ordinary one — \`g_MyLevel_Background\`
is still one plain byte per cell. What changed is only what a byte *means*:
the same value 12 can be a rock in bank 0's rows and a cloud in bank 2's,
because the art each bank shows for index 12 differs, not the map data.

### Meta-tiles — designs bigger than one cell

The hardware's unit is an 8×8 cell, and almost nothing in a game is 8×8. A
**meta-tile** (\`res/*.meta-tiles.json\`, one per file) is a design that is
several cells across — a tree, a door, a torch — with its own art, its own
poses, the cells it leaves **see-through**, and eight gameplay flag bits for
what it *means* to the game.

It **owns its pixels** and names no tileset. It is **attached** to tilesets —
in the tile editor's *Meta-tiles* panel, or by placing it on a map, which
attaches it to the map's tileset — and attaching gives it tile numbers there:

- a **see-through** cell is 0, and is *not written* when the meta is drawn, so
  whatever is on screen shows through — the only transparency a name table has;
- a cell that looks the same in every pose is an ordinary tile, shared with any
  identical art already in the tileset;
- the cells that **change between poses** get a *window* the tileset's
  \`_Animate()\` rewrites (see *Animated tiles*): every copy of the meta
  animates in step, on screen or not, baked or live, for nothing per copy. A
  house with a smoking chimney rewrites the chimney, not the house.

So its numbers belong to each tileset it is attached to, and are exported there:

\`\`\`c
#define G_MYTILES_METAS        3
#define G_MYTILES_META_TORCH   1          // a name per attached meta
extern const u8 g_MyTiles_MetaInfo[];     // per meta: w, h, flags, offset lo, hi — 5 bytes
extern const u8 g_MyTiles_MetaCells[];    // every meta's tiles, row-major; 0 is see-through

// With helpers on. Skips see-through cells.
g_MyTiles_DrawMeta(G_MYTILES_META_TORCH, 10, 5);   // top-left at tile column 10, row 5
\`\`\`

A meta that animates is played like any attached animation —
\`g_MyTiles_AnimReset()\` once, \`g_MyTiles_Animate()\` every frame — and its
index for \`_AnimSetActive\`/\`_AnimRestart\`/\`_AnimGetFrame\` is
\`G_MYTILES_ANIM_TORCH\`. Its own header holds its size and flags
(\`G_TORCH_W\`/\`_H\`/\`_FLAGS\`, \`G_TORCH_FRAMES\`, and \`G_TORCH_MOVING\`, how many
of its tiles move) and, when it animates, the poses of those moving tiles
(\`g_Torch_Patterns\`, \`_Colors\`, \`_Durations\`) and which cells they are
(\`g_Torch_MovingCells\`), which the tileset's \`_Animate()\` copies from — so
that header has to be exported and compiled, which the IDE does.

**An animated meta-tile needs an export target of its own** (\`"export"\` in its
file — the meta-tile editor's side panel sets one up). Its poses go only to its
own header, never into the tileset's, so without one the tileset's export
**fails**: there would be nothing for \`_Animate()\` to link against, or for your
own code to read. With the tileset's ready-made C on, the meta's export must
also be C (\`"format": "c"\`), because \`_Animate()\` names its tables; a raw
binary is fine only when your own code plays the poses. A still meta (one
pose) needs no export.

**Change a meta's art in its own file, never in the tileset.** The tileset's
numbers are re-resolved from it at every export (and when the tile editor
opens), keeping every tile that still shows the right art and appending what
changed — nothing else drawn with the tileset moves. Don't hand-edit a
\`.tiles.json\`'s \`metas\` list: it is derived. To take a meta out of a
tileset, remove it in the tile editor's *Meta-tiles* panel — that removes it
from every map drawn with the tileset too, because a map that places a meta its
tileset does not have will not export. Its tiles leave the tileset with it
(unless a map's grid, a block or another meta still shows them), so the tiles
above them renumber: re-read the tileset header's constants rather than keep
tile numbers in C. A **new** map file you write for a tileset whose
\`.tiles.json\` has a \`reorderLog\` should carry \`"tilesetReorderSeen"\` set to
the last entry's \`at\` — the build replays every newer entry over the map, and
leaves a map without one exactly as written. Rewriting an existing map through
\`write_resource\` keeps the stamp the file already has, so leave it alone
there; a shell edit of the JSON must keep the key itself.

### Placing meta-tiles on a map

A map's grid is still one byte per cell of plain tile indices — that has not
changed and every existing map exports exactly what it always did. Meta-tiles
sit **beside** the grid as *placements*: a list of \`{slot, x, y}\`, over a table
of the metas the map uses.

\`\`\`c
#define G_LEVEL_METAS      2
#define G_LEVEL_PLACEMENTS 12
#define G_LEVEL_META_G_TREE 0    // a name per meta, so code says the name
#define G_LEVEL_FLAGS_G_TREE 0x01
extern const u8 g_Level_MetaInfo[];     // per slot: width, height, flags — 3 bytes each
extern const u8 g_Level_Placements[];   // slot | baked<<7, x, y — 3 bytes each

// With helpers on:
g_Level_DrawLayer(g_Level_Background, 0, 0);   // the grid, one call
g_Level_DrawPlacements();                      // the metas over it
\`\`\`

The map draws each meta with the tiles its attachment to the map's tileset gives
it, mirrored into the map's own \`_MetaCells\`, so it needs no other header. A
meta that animates needs no redraw: \`_Animate()\` changes its tiles' art in
place, wherever they are.

Two kinds of placement, and the difference is where the tiles are:

- **Live** (the default) — the grid under it holds tile 0 and
  \`_DrawPlacements\` draws it every time.
- **Baked** — its tiles were written into the grid by the editor, so
  \`_DrawLayer\` already drew it and \`_DrawPlacements\` skips it (bit 7 of the
  slot byte). Costs nothing at runtime. An animated meta still animates baked:
  its moving cells are window tiles either way.

Collision still reads the tileset's \`_Flags\`, indexed by tile, for anything in
the grid. A placement's own \`_FLAGS_\` define is for asking what the *object*
is — is this one solid, is it a hazard — without going through the tiles under
it. That flag belongs to the object, not to the tiles it is drawn from: those
are shared with the rest of the map, so the meta's meaning cannot travel through
a tile index.

\`_MetaInfo\` is how a game reads that per slot instead of per name — width,
height, flags, three bytes each, in the map's own slot order. It is a data table,
not helper C, so it is there whether or not *Export ready-made C* is ticked:

\`\`\`c
// A RAM grid of flag bytes, from the tiles first and the objects over them.
u8 collision[G_LEVEL_W * G_LEVEL_H];
for(u16 i = 0; i < G_LEVEL_W * G_LEVEL_H; ++i)
    collision[i] = g_MyTiles_Flags[g_Level_Background[i]];
for(u8 i = 0; i < G_LEVEL_PLACEMENTS; ++i)
{
    const u8* p = g_Level_Placements + i * 3;
    const u8* m = g_Level_MetaInfo + (p[0] & 0x7F) * 3;   // bit 7 is baked, not slot
    for(u8 y = 0; y < m[1]; ++y)                          // baked or live, it still collides
        for(u8 x = 0; x < m[0]; ++x)
            collision[(p[2] + y) * G_LEVEL_W + p[1] + x] |= m[2];
}
\`\`\`

Nothing there names a meta, so adding a third one is an edit in the map editor
and no C at all. Reaching into each meta's own \`_META_W\`/\`_FLAGS\` header
instead costs an include, a hand-written row, and a hand-kept agreement with the
map's slot order — get that order wrong and you stamp a house where a rock goes,
silently.

One map places at most **128** different meta-tiles: bit 7 of the slot byte
carries \`baked\`, so a slot is seven bits. The number of *placements* is not
capped.

### Indexed layers — a map made of meta-tiles

A map built from meta-tiles should not store every cell. A layer can be
**indexed** (the map editor's *tiles / indexed* toggle on the layer): it holds
meta-tiles only, in any mix of sizes, and exports **one byte per meta-tile**. A
screen of 2×2 metas is 192 bytes instead of 768. Meta-tiles there may overlap,
and stack as they were placed — later on top.

\`\`\`c
extern const u8 g_Level_Terrain[];       // in reading order: slot + 1 per meta, 0 = an empty cell;
                                         // then slot + 1, x, y per overlay; then 0
extern const u8 g_Level_MetaCells[];     // each slot's tiles, row-major; 0 is see-through
extern const u8 g_Level_MetaCellsAt[];   // where each slot starts in _MetaCells, 2 bytes, low first

// With helpers on: expand it into a tile map in RAM, then draw that.
u8 g_Map[G_LEVEL_W * G_LEVEL_H];         // a global — fill it before expanding
for(u16 i = 0; i < G_LEVEL_W * G_LEVEL_H; ++i) g_Map[i] = g_Level_Background[i];
g_Level_Expand(g_Level_Terrain, g_Map, NULL);
VDP_WriteLayout_GM2(g_Map, 0, 0, G_LEVEL_W, G_LEVEL_H);
\`\`\`

- **Only the cells a meta draws are written.** See-through cells and empty ones
  keep what the buffer held, so layers compose: copy (or expand) the lower layer
  first, into the same buffer. RAM is not cleared at boot on a ROM target, so a
  cell nothing writes is boot garbage unless you filled the buffer.
- **\`objects\`**, the third argument, gets the slot + 1 of the meta covering each
  cell it draws — \`G_LEVEL_META_<NAME>\` + 1 — for collision against the object
  rather than its tiles (\`g_Level_MetaInfo[(objects[i] - 1) * 3 + 2]\` is its
  flags). Zero it first, for the same reason.
- **Animated meta-tiles need nothing.** Their moving cells expand to window
  tiles, and \`_Animate()\` moves every copy — including ones a scrolling view
  only reaches later.
- **The cost is RAM**: \`G_LEVEL_W * G_LEVEL_H\` bytes, and as much again for
  \`objects\`. A scrolling game draws its view from that buffer a row at a time
  (\`VDP_WriteVRAM(g_Map + row * G_LEVEL_W + scroll, …)\`), as it would from any
  map in RAM.
- The stream ships raw even when the map's tile layers are RLEp-packed:
  \`_Expand\` reads it byte by byte. With packed tile layers, draw the expanded
  buffer with \`VDP_WriteLayout_GM2\` rather than \`_DrawLayer\`, which unpacks.
- **Overlaps cost a little.** The byte stream names, at each cell no earlier
  meta covers, the meta that starts there — so it draws in reading order. A
  meta that starts inside another's rectangle, or that must be drawn over one
  that comes later in reading order, is an *overlay* record after the stream
  (slot + 1, x, y), drawn after it in placing order — x and y two bytes each,
  low first, on a map wider or taller than 256. Where one of two overlapping
  metas is see-through, their order does not matter and nothing extra is spent.

### Entities — what a level contains

A map can carry **entities**: typed markers on cells — spawn points, chests,
keys, doors, NPCs — placed with the map editor's entity tool (the flag). They
are not art: the VDP never sees them, and the game decides what each becomes.
In the \`.map.json\` they are \`"entities": [{ "type": "chest", "x": 4, "y": 9,
"param": 3 }]\` — a C-identifier type name, a cell, and one byte the game reads
its own way (which key, which enemy variant). A map with entities exports:

\`\`\`c
extern const u8 g_Level_Entities[];   // type, x, y, param — 4 bytes each
#define G_LEVEL_ENTITIES 2            // how many
#define G_LEVEL_ENTITY_BYTES 4
#define G_LEVEL_ENT_CHEST 1           // this map's own ids: its types sorted, from 1
#define G_LEVEL_ENT_KEY 2

for (u8 i = 0; i < G_LEVEL_ENTITIES; i++)
{
\tconst u8* e = g_Level_Entities + i * G_LEVEL_ENTITY_BYTES;
\tif (e[0] == G_LEVEL_ENT_CHEST) SpawnChest(e[1], e[2], e[3]);
}
\`\`\`

Always compare against the \`_ENT_\` defines, never a literal: a map's ids are
its types in name order, so adding a type can renumber the ones after it. A
**world** numbers them once for every room (below).

### Worlds — flip-screen rooms on a grid (\`*.world.json\`)

A world places ordinary maps, one per grid cell: an overworld, its dungeons.
**Every room is a complete map that exports and draws itself** — its own
header, its own \`_DrawLayer\`, its live (and animated) meta-tiles through its
own \`_DrawPlacements\` and its tileset's \`_Animate()\` — and rooms need not
share a size. The world is **navigation only**: two rooms side by side connect
at their edges, an empty cell is a wall, **doors** connect anything else (a cave
mouth, stairs), and the world declares the **entity types**, so \`_ENT_CHEST\`
is the same number in every room. A project can have any number of worlds.

\`\`\`c
#define G_OVER_ROOMS 12        // room ids 0..11, in grid reading order
#define G_OVER_NONE 0xFF       // "no room" — a wall, an empty cell, no door
#define G_OVER_NORTH 0         // _EAST 1, _SOUTH 2, _WEST 3
#define G_OVER_ROOM_FOREST 4   // a define per room, named after its map file
#define G_OVER_TILESET_CAVE 1  // which tileset a room draws with (_TilesetOf)
#define G_OVER_ENT_CHEST 1     // the world's entity ids, from 1, for every room
#define G_OVER_BUFFER_BYTES 768 // what _DrawRoom's buffer holds; 0 when no room is packed
// tables: _Grid, _Neighbours, _RoomSize (w, h per room), _RoomTileset,
//         _EntityOffsets + _Entities, _Doors (room, x, y, to, toX, toY)

// With helpers on:
u8   g_Over_RoomAt(u8 col, u8 row);          // room id, or G_OVER_NONE
u8   g_Over_Neighbour(u8 room, u8 dir);      // the room past an edge, or G_OVER_NONE
u8   g_Over_RoomW(u8 room);                  // its size in tiles
u8   g_Over_RoomH(u8 room);
u8   g_Over_TilesetOf(u8 room);              // a G_OVER_TILESET_ index
const u8* g_Over_RoomEntities(u8 room);      // [count] then type, x, y, param per entity
u8   g_Over_DoorAt(u8 room, u8 x, u8 y);     // index into _Doors, or G_OVER_NONE
bool g_Over_LoadTileset(u8 tileset);         // calls the tileset's own loader (_Load() if banked)
void g_Over_Animate(u8 tileset);             // its _Animate() — only when a tileset animates
bool g_Over_DrawRoom(u8 room, u8* buffer);   // the room's own _DrawLayer + _DrawPlacements
\`\`\`

\`\`\`c
u8 g_Room;
u8 g_Tileset = G_OVER_NONE;
u8 g_RoomBuffer[G_OVER_BUFFER_BYTES + 1];   // a global; only packed rooms use it

void EnterRoom(u8 room)
{
\tu8 i;
\tconst u8* e;
\tg_Room = room;
\tif (g_Over_TilesetOf(room) != g_Tileset)
\t\tg_Over_LoadTileset(g_Tileset = g_Over_TilesetOf(room));
\tif (!g_Over_DrawRoom(room, g_RoomBuffer))
\t\tDrawBigRoom(room);   // FALSE: a room it leaves to you, e.g. one bigger than a screen
\te = g_Over_RoomEntities(room);
\tfor (i = 0; i < e[0]; i++)
\t\tSpawn(e[1 + i * 4], e[2 + i * 4], e[3 + i * 4], e[4 + i * 4]);   // type, x, y, param
}

// Walking off the east edge:
u8 next = g_Over_Neighbour(g_Room, G_OVER_EAST);
if (next != G_OVER_NONE) { EnterRoom(next); playerX = 0; }

// Stepping on a door:
u8 d = g_Over_DoorAt(g_Room, tileX, tileY);
if (d != G_OVER_NONE)
{
\tconst u8* door = g_Over_Doors + d * G_OVER_DOOR_BYTES;   // room, x, y, to, toX, toY
\tEnterRoom(door[3]); tileX = door[4]; tileY = door[5];
}
\`\`\`

- **\`_DrawRoom\` only dispatches.** It calls each room's own \`_DrawLayer\` (its
  first tile layer, at 0,0) and \`_DrawPlacements\`, so a room needs its own
  *Export ready-made C* on — rooms the world editor makes or slices have it.
  It returns FALSE for a room it cannot draw in one call: bigger than a screen
  (scroll it with MSXgl's \`scroll\` module), a bitmap map, an indexed layer, no
  ready-made C. The world editor lists those under *Left to your code*.
- **\`_LoadTileset\` dispatches too** — to a banked tileset's own \`_Load()\`, or
  \`VDP_LoadPattern_GM2\`/\`VDP_LoadColor_GM2\` for an ordinary one — and resets
  its animations. Call \`g_Over_Animate(g_Tileset)\` once per frame for animated
  tiles and meta-tiles.
- **Collision reads the room's own tables**: its layer (\`g_Forest_Background\`,
  or the unpacked buffer when the room is packed) and the tileset's \`_Flags\`.
- A room packed with RLEp (in its own map editor) needs \`"compress"\` in
  LibModules, and \`_DrawRoom\` unpacks it into the buffer you pass.
- The map editor's **Slice into rooms…** cuts a big map into rooms plus a world
  — design the overworld on one canvas, ship it as rooms.

### Animated tiles

There are two ways to make every coin in a level spin: change *which* tile each
cell points at, or change what that tile *looks like*. **Prefer the second** —
and let the IDE write it.

**An animation is its own resource**, \`res/*.anim-tiles.json\`: the poses (tile
bytes, owned by the file — it references no tileset), how many frames each is
held, and loop / ping-pong / play-once. It is **attached** to a tileset in the
tile editor's *Animations* panel, at the tile the map cells already use; that
window of slots shows the first pose, and the poses themselves stay in the
animation's own ROM table rather than costing tileset slots. A tileset with
something attached, and *Export ready-made C* on, exports:

\`\`\`c
#define G_MYTILES_ANIMS            1
#define G_MYTILES_ANIM_COIN        0    // index for _AnimSetActive
#define G_MYTILES_ANIM_COIN_SLOT   6    // first tile of its window
#define G_MYTILES_ANIM_COIN_FRAMES 4    // its poses
#define G_MYTILES_ANIM_COIN_TILES  1    // tiles in its window: what one pose rewrites

g_MyTiles_AnimReset();               // once the tiles are in VRAM — RAM is not
                                     // cleared at boot, and it shows pose 0
while(1)
{
    Halt();
    g_MyTiles_Animate();             // once per frame; writes VRAM only when a
    ...                              // pose changes, at its own pace
}
g_MyTiles_AnimSetActive(G_MYTILES_ANIM_COIN, FALSE);   // pause: holds the pose it shows
g_MyTiles_AnimSetActive(G_MYTILES_ANIM_COIN, TRUE);    // resume from there, mid-pose
g_MyTiles_AnimRestart(G_MYTILES_ANIM_DOOR);            // that one from pose 0, the rest untouched
if(g_MyTiles_AnimGetFrame(G_MYTILES_ANIM_DOOR) == G_MYTILES_ANIM_DOOR_FRAMES - 1)
    OpenDoorForReal();                                 // its last pose is on screen
\`\`\`

\`_AnimReset()\` restarts *every* animation; \`_AnimRestart(anim)\` restarts one, and
is what replays a **play-once** animation (a door, a chest) when its event
comes round again — a finished play-once animation holds its last pose, and
\`_AnimSetActive(…, TRUE)\` alone does not replay it.

**Change the timing or the poses in the animation file, not in C.** The
generated step copies a pose's colours only when the poses differ in colour
(colour writes mirror into all three thirds of the screen, so they would undo
any per-third recolouring your game does), writes one bank only for a window on
a bank's own art, and writes SCREEN 1's single pattern table directly. Copies
that must animate *independently* — each at its own phase, or stopping one at a
time — need a name-table write per copy: your own code swapping tile numbers.

**An animated meta-tile is a meta-tile with more than one pose** (see
*Meta-tiles*): its moving cells get a window like this, in every tileset it is
attached to, and play through the same \`_Animate()\` — every copy in step,
**baked placements included**.

Without *Export ready-made C* there is no \`_Animate()\`; the defines above and
the animation's own \`g_Coin_Patterns\`/\`_Colors\`/\`_Durations\` tables are still
there, and the manual version below is what the generated one does.

**The poses live only in the animation's own export**, never in the tileset's,
so an attached animation needs an export target of its own (\`"export"\` in the
\`.anim-tiles.json\`; the animated-tile editor's side panel sets one up) — and C,
not a raw binary, while the tileset's ready-made C is on, since \`_Animate()\`
names its tables. Without one the tileset's export fails rather than ship a
window nothing can play. Same rule for an animated meta-tile.

#### Your own loader: poses at tiles you placed

\`_Animate()\` writes each window at the tileset's own tile numbers, from tables
it reads in place. A game that puts tiles elsewhere — loading each third of the
screen with only the tiles it uses, or reading the poses from a MegaROM segment
it pages in — plays the poses itself, from data that is all in the headers:

- the tileset: \`_ANIM_<NAME>_SLOT\` (the window's first tile),
  \`_ANIM_<NAME>_TILES\` (its length) and \`_ANIM_<NAME>_FRAMES\`;
- the animation or meta-tile's own header: \`_Patterns\` (every pose end to
  end, \`_TILES\` tiles of 8 bytes each — the animation's own \`_CELLS\`, the
  meta's \`_MOVING\`), \`_Colors\` (the same layout; none in SCREEN 1),
  \`_Durations\` (VBlanks per pose) and \`_LOOP\` (its loop mode: 0 loop,
  1 ping-pong, 2 play-once, the numbers the generated \`_Animate()\` uses) — so
  pose \`p\`, tile \`k\` is \`_Patterns + (p * TILES + k) * 8\`, shown at tileset
  tile \`_SLOT + k\`;
- for a meta-tile, \`_MovingCells\`: tile \`k\` of a pose is the meta's cell
  \`_MovingCells[k]\` (cell = row × \`_W\` + column). A game that draws a meta's
  cells at slots of its own picking rewrites exactly those cells, without
  diffing the poses;
- by index rather than by name, for a game that draws its metas by index
  (\`_MetaInfo\`): the tileset's \`_MetaAnim\` holds each attached meta's
  animation index, or \`_META_STILL\` (0xFF) for one that holds still, and
  \`_AnimInfo\` holds, per animation index, its first slot, tiles, poses, loop
  and bank (0-2, or 0xFF for every bank) — \`_ANIM_INFO_BYTES\` (5) bytes each.
  Both are data, there with or without ready-made C; \`_MetaAnim\` only once an
  attached meta animates. The poses themselves are still in each meta's own
  header, under the name its export gives them.

\`\`\`c
// SCREEN 2. The torch's cells were drawn at VRAM slots TORCH_SLOT + cell, in
// bank 2 only (a loader that fills each third with the tiles it uses).
#define TORCH_SLOT 200
#define TORCH_BANK 2
u8 g_TorchPose;     // globals: zero all three in your init — RAM is not cleared at boot
u8 g_TorchHeld;
bool g_TorchBack;   // ping-pong only: running backwards

void Torch_Animate(void)   // once per frame
{
    if(++g_TorchHeld < g_Torch_Durations[g_TorchPose])
        return;
    g_TorchHeld = 0;
    if(G_TORCH_LOOP == 1 && G_TORCH_FRAMES > 1)   // ping-pong: turns at either end
    {
        if(g_TorchPose == 0) g_TorchBack = FALSE;
        else if(g_TorchPose == G_TORCH_FRAMES - 1) g_TorchBack = TRUE;
        if(g_TorchBack) --g_TorchPose; else ++g_TorchPose;
    }
    else if(g_TorchPose < G_TORCH_FRAMES - 1) ++g_TorchPose;
    else if(G_TORCH_LOOP == 2) return;            // play-once: holds its last pose
    else g_TorchPose = 0;                         // loop: back to the first
    const u8* pattern = g_Torch_Patterns + (u16)g_TorchPose * G_TORCH_MOVING * 8;
    const u8* color = g_Torch_Colors + (u16)g_TorchPose * G_TORCH_MOVING * 8;
    for(u8 k = 0; k < G_TORCH_MOVING; ++k)
    {
        u8 slot = TORCH_SLOT + g_Torch_MovingCells[k];
        VDP_LoadBankPattern_GM2(pattern + k * 8, 1, TORCH_BANK, slot);   // one bank, not all three
        VDP_LoadBankColor_GM2(color + k * 8, 1, TORCH_BANK, slot);
    }
}
\`\`\`

\`G_TORCH_MOVING\` is the same number as the tileset's \`_ANIM_TORCH_TILES\`.
Kept in a MegaROM segment, the tables are read the same way once the segment
is paged in. \`_LOOP\` follows the file's \`"loop"\` (set in the meta-tile
editor), so changing the mode there reaches this code with the next export. An
animation's own header has its \`_LOOP\` too.

#### By hand, from a block of poses

Keep the poses as a block — a 4×1 rectangle named e.g. "coin" — then read their
pattern indices out of \`_Blocks\` instead of treating \`_BASE\` as one of them.
\`_BASE\`/\`_W\`/\`_H\` only say **where** the block's data starts inside
\`_Blocks\`, an array of **name-table bytes** for \`_DrawBlock\`/
\`VDP_WriteLayout_GM2\` to stamp onto the map (see *Tiles and maps* above); the
pattern index a pose actually lives at is \`_Blocks[BASE + n]\`, not \`BASE + n\`
itself. \`_Blocks\` is data — present whenever the tileset has a block, whether
or not *Export ready-made C* is on:

\`\`\`c
// _Blocks[G_MYTILES_COIN_BASE + n] is pose n's own pattern-table index. The
// map's coin cells hold pose 0's index (_Blocks[G_MYTILES_COIN_BASE]) — rewrite
// that slot, never the cell, to animate every coin at once.
const u8 slot = g_MyTiles_Blocks[G_MYTILES_COIN_BASE];
const u8 pose = g_MyTiles_Blocks[G_MYTILES_COIN_BASE + step];
VDP_LoadPattern_GM2(g_MyTiles_Patterns + pose * 8, 1, slot);
VDP_LoadColor_GM2(g_MyTiles_Colors + pose * 8, 1, slot);
\`\`\`

**Copy the colours too.** In SCREEN 2/4 a tile is two 8-byte records — its
pattern (which dots are ink) *and* its colours (the ink/paper pair of each
row) — and they live in separate tables. Copying only the pattern draws the new
pose's shape in the *old* pose's colours: harmless while every pose happens to
share them, wrong the moment one doesn't. If you know they all share colours you
may drop the second call and save half the cost; the moment a pose is recoloured
in the tile editor, that shortcut becomes a bug nothing reports.

That is 8 pattern + 8 colour bytes into each of the three banks — 48 bytes, once
— and every cell holding that pattern index animates, including the ones
scrolled off screen. Re-pointing cells costs a name-table write per copy per
step and leaves off-screen ones behind. The catch is that it is all-or-nothing:
*every* cell showing that index animates, so anything that must hold still
needs its own tile.

\`VDP_LoadColor_GM2\` writes all three thirds of the colour table. If your game
deliberately recolours one third by hand (an icon that needs a different paper
in the HUD), the colour copy overwrites that every step — either redo the
recolouring after it, or keep the poses' colours identical and copy patterns
only.

**SCREEN 1 is the exception.** It has one pattern table, not three, and a tile
has no colours of its own — eight consecutive tiles share one colour byte. Copy
the pose's 8 pattern bytes straight into that table; every pose then shows in
the colours of the *slot's* group, so draw the poses for that pair:

\`\`\`c
${
  vram16k
    ? `VDP_WriteVRAM_16K(g_MyTiles_Patterns + pose * 8, g_ScreenPatternLow + slot * 8, 8);`
    : `VDP_WriteVRAM(g_MyTiles_Patterns + pose * 8, g_ScreenPatternLow + slot * 8, g_ScreenPatternHigh, 8);`
}
\`\`\`

A hand-picked literal (\`#define COIN_TILE 20\`) would compile and behave the
same way — until the next tile reorder, which renumbers a map and \`_Blocks\`
together but has no way to reach into your C source and update a constant you
typed yourself. Read the index out of \`_Blocks\`; don't write it down.

**On a banked tileset this is only right for a shared-region tile.** There
the mirror is exactly what you want — the same picture belongs in all three
banks anyway, so the animation now plays in every third of the screen. It is
**wrong for a tile that is one bank's own override**: \`VDP_LoadPattern_GM2\`
still writes the new pose into all three banks at that index, so it stamps
the animation over whatever unrelated art the other two banks show there.
Load only the bank that owns it instead — the index inside that bank's own
\`g_MyTiles_BankN_Patterns\` table *is* its hardware index in that bank (see
*Banked tilesets* above), so no translation is needed:

\`\`\`c
VDP_LoadBankPattern_GM2(g_MyTiles_Bank0_Patterns + (base + step) * 8, 1, 0, base);
VDP_LoadBankColor_GM2(g_MyTiles_Bank0_Colors + (base + step) * 8, 1, 0, base);
\`\`\`

Pace it yourself — hold each pose for several frames (a counter in the VBlank
loop), don't rewrite VRAM at 50/60 Hz.

${
  msx1
    ? `This is the MSX1 answer and the MSX2 answer alike, in any pattern mode. MSX2
also has palette animation — rewriting one palette entry recolours everything
drawn in it for free, cheaper than any pattern rewrite — but SCREEN 1/2 have a
fixed palette, so it is not available here.`
    : `The same holds in SCREEN 4. In the **bitmap** modes (5–8) there are no
patterns to rewrite: a tile is pixels, so you animate by blitting a different
tile out of the sheet (\`g_MyTiles_Draw(tile, x, y, sheetY)\`, below) at the cell
you want. Cheaper still on MSX2: \`VDP_SetPaletteEntry(i, color)\` recolours
everything drawn in palette index \`i\` at once — colour cycling costs two bytes
per step and no VRAM traffic at all.`
}

### Sprites

Patterns go to VRAM once; after that a character is placed by writing hardware
sprite attributes each frame.

\`\`\`c
VDP_EnableSprite(TRUE);
VDP_SetSpriteFlag(VDP_SPRITE_SIZE_16);
VDP_LoadSpritePattern(g_MyHero_Patterns, 0, G_MYHERO_PATTERNS_SIZE / 8);
${
  msx1
    ? `VDP_SetSpriteSM1(0, x, y, 0, COLOR_WHITE);       // sprite mode 1: one colour per sprite`
    : `VDP_SetSpriteExMultiColor(0, x, y, 0, g_MyHero_Colors);  // mode 2: one colour per line`
}
VDP_DisableSpritesFrom(1);                       // hide the unused planes
\`\`\`

${
  msx1
    ? `In sprite mode 1 (MSX1) a hardware sprite is a single colour. \`_Colors\` is
one byte per plane; pass \`g_MyHero_Colors[plane]\`.`
    : `In sprite mode 2 (MSX2+) each of the 16 lines of a sprite has its own colour
byte, so \`_Colors\` holds **16 bytes per plane** and
\`VDP_SetSpriteExMultiColor\` takes a pointer into it, not a colour.${
        project.machine.includes('1')
          ? `

Careful: \`Machine\` is \`${project.machine}\`, which includes MSX1 — this ROM is
expected to boot on a machine that has no sprite mode 2. Branch on the detected
MSX version at run time and fall back to \`VDP_SetSpriteSM1\`, or drop MSX1 from
\`Machine\` in Project Settings.`
          : ''
      }`
}

#### Where each character is — never count frames

A \`.sprites.json\` is a sheet of *characters* (a hero, a coin, a cursor…), each
with its own frames, and the export lays every plane of every frame of every
character end to end in \`_Patterns\`/\`_Colors\`, character after character. So
where a character starts depends on how many frames everything before it has:
the day a character earlier in the sheet gains a frame, every offset counted by
hand after it shows the wrong art, with no warning and no build error. The
header states each one instead — for **every** character, one plane or many:

\`\`\`c
#define G_CURSORS_CHARS          5   // characters in the sheet
#define G_CURSORS_PLANE_PATTERNS 4   // VDP patterns per plane: 4 at 16x16, 1 at 8x8
#define G_CURSORS_ARROW_BASE     0   // its first plane, counting every plane before it
#define G_CURSORS_ARROW_PLANES   1   // hardware sprites per frame
#define G_CURSORS_ARROW_FRAMES   4
#define G_CURSORS_ARROW_ID       0   // its position in the sheet: the chr the helpers take
#define G_CURSORS_ARROW_PATTERN  0   // VDP pattern number of its first plane, sheet loaded at 0
#define G_CURSORS_ARROW_FRAME0   0   // its first byte in g_Cursors_Durations
#define G_CURSORS_DOWN_BASE      4
#define G_CURSORS_DOWN_PLANES    1
#define G_CURSORS_DOWN_FRAMES    1
#define G_CURSORS_DOWN_ID        1
#define G_CURSORS_DOWN_PATTERN   16
#define G_CURSORS_DOWN_FRAME0    4
\`\`\`

Plane \`n\` of frame \`f\` is plane \`_BASE + f * _PLANES + n\`; its VDP pattern
number is that times \`_PLANE_PATTERNS\`, and its colour is
${
  msx1
    ? `\`g_Cursors_Colors[plane]\` (one byte per plane in sprite mode 1 — for a
one-plane character, one byte per frame):`
    : `the 16 line bytes at \`g_Cursors_Colors + plane * 16\` (sprite mode 2; a
mode-1 sheet has one byte per plane instead):`
}

\`\`\`c
// Not "#define SHAPE_DOWN 16" — that is "the arrow has 4 frames", written down by hand.
u8 plane = G_CURSORS_DOWN_BASE + f * G_CURSORS_DOWN_PLANES;
${
  msx1
    ? `VDP_SetSpriteSM1(1, x, y, plane * G_CURSORS_PLANE_PATTERNS, g_Cursors_Colors[plane]);`
    : `VDP_SetSpriteExMultiColor(1, x, y, plane * G_CURSORS_PLANE_PATTERNS, g_Cursors_Colors + plane * 16);`
}
\`\`\`

\`_FRAME0\` and \`_Durations\` exist once some character has more than one
frame. Two characters whose names make the same C identifier (\`Hero\` and
\`hero\`, two \`sprite_1\`) would define the same names twice, so only the first
gets its defines and the header's notes name the other — rename one. A sheet
with more planes than the sprite pattern table holds (64 at 16×16, 256 at 8×8)
gets a note too: \`_PATTERN\` and the helpers assume the whole sheet at pattern 0.

#### Frame timing

Every frame has a \`"duration"\` in VBlanks, 1–255 (default 8), set under each
frame in the sprite editor's filmstrip: \`"frames": [{ "duration": 6, "layers":
[…] }, …]\`. It is the unit meta-tile and animated-tile poses use, so one number
means the same speed everywhere. They are exported as \`g_Cursors_Durations\`,
one byte per frame, characters in sheet order — a character's frames start at
its \`_FRAME0\`. 8 VBlanks is 6.25 frames a second at 50 Hz and 7.5 at 60 Hz;
the editor's preview plays at 50 Hz. Change the speed in the sheet, not in C.

#### Ready-made animation

With *Export ready-made C* on, a sheet with any animated character also gets:

\`\`\`c
// void g_Cursors_SetFrame(u8 index, u8 chr, u8 frame); // a frame's patterns + colours, every plane
// bool g_Cursors_AnimStep(u8 chr, u8* state);          // one VBlank on; TRUE when the frame changed
u8 g_ArrowAnim[2];   // [0] the frame shown, [1] VBlanks spent on it

g_ArrowAnim[0] = 0;  // in your init: RAM is not cleared at boot on a ROM target
g_ArrowAnim[1] = 0;
${
  msx1
    ? `VDP_SetSpriteSM1(0, x, y, G_CURSORS_ARROW_PATTERN, g_Cursors_Colors[G_CURSORS_ARROW_BASE]);`
    : `VDP_SetSpriteExMultiColor(0, x, y, G_CURSORS_ARROW_PATTERN, g_Cursors_Colors + G_CURSORS_ARROW_BASE * 16);`
}
while(1)
{
    Halt();
    if(g_Cursors_AnimStep(G_CURSORS_ARROW_ID, g_ArrowAnim))
        g_Cursors_SetFrame(0, G_CURSORS_ARROW_ID, g_ArrowAnim[0]);
    VDP_SetSpritePosition(0, x, y);
}
\`\`\`

- \`_SetFrame(index, chr, frame)\` writes the pattern and colour of each of the
  character's \`_PLANES\` planes onto hardware sprites \`index\` onward, and
  leaves their positions alone: place them yourself. A frame past the last
  shows frame 0; a \`chr\` past the last character does nothing.
- \`_AnimStep(chr, state)\` advances one VBlank — call it once a frame — and
  holds each frame for its \`_Durations\` byte, looping. \`state\` is two bytes
  you own per animated sprite; zero them first (a garbage frame number starts
  over at 0).
- A group (below) is placed and shown in one call by \`_SetMeta\`, so step it
  with \`_AnimStep\` and pass \`_BASE + state[0] * _PLANES\` as \`_SetMeta\`'s
  \`base\`.${
  msx1
    ? ''
    : `
- A sprite mode 2 sheet's helpers call \`VDP_SetSpriteMultiColor\`, which MSXgl
  compiles only for MSX2 and later.`
}

### Layered sprites (the important one)

A character bigger or more colourful than one hardware sprite is drawn by
several *planes*. Two things stack:

- **Cells** — \`cols × rows\` of 8×8 or 16×16 sprites: a metasprite.
- **Layers** — up to 4 planes on the *same* cell, drawn on top of each other.
  ${
    msx1
      ? `In sprite mode 1 layers are plain superposition — each plane keeps its own
  single colour and higher-priority planes win, which is the only way to get a
  multi-coloured character on MSX1.`
      : `In sprite mode 2 a layer whose colour byte has the **CC bit** (\`0x40\`) set
  shares priority with the plane above it and their colour codes are **OR'ed**
  where they overlap — that is how you exceed one colour per line. The editor
  writes those bits into \`_Colors\` for you.`
  }

Once any character spans cells or stacks layers, the export adds a \`_Layout\`
table (2 bytes per plane: \`dx, dy\` in dots from the character's top-left) to
the per-character defines above:

\`\`\`c
#define G_MYHERO_WALK_BASE    0   // first plane of the character
#define G_MYHERO_WALK_PLANES  6   // hardware sprites per frame
#define G_MYHERO_WALK_FRAMES  4   // animation frames
\`\`\`

Placing frame \`f\` means writing \`_PLANES\` attribute entries from one
coordinate. With *Export ready-made C* on, that loop is already written
(\`_SetMeta\` exists only in a sheet that has a group):

\`\`\`c
// void g_MyHero_SetMeta(u8 index, u8 x, u8 y, u8 base, u8 planes);
g_MyHero_SetMeta(0, x, y,
    G_MYHERO_WALK_BASE + f * G_MYHERO_WALK_PLANES,
    G_MYHERO_WALK_PLANES);
\`\`\`

\`index\` is the first hardware sprite plane [0:31] to write — advance it by
\`_PLANES\` for each character you place, and call
\`VDP_DisableSpritesFrom(total)\` once afterwards. Frames are consecutive in the
pattern table, which is why the \`base + f * planes\` arithmetic works.

Budget: the VDP has **32 planes** in total and will draw only
**${msx1 ? '4' : '8'} of them on any one scanline** (sprite mode ${msx1 ? '1' : '2'}) — the rest simply
vanish. Every cell and every layer costs one, so a 6-plane hero and two 6-plane
enemies at the same height is already over. Watch the per-line limit before the
total; the sprite editor shows what each character spends.

### Software sprites (\`*.swsprites.json\`)

A different file from \`*.sprites.json\`, and a different thing: those are the
VDP's 32 hardware sprites, these are images blitted **into** the picture. Use
them when the hardware runs out — of colours, of size, or of the four (MSX1) or
eight (MSX2) per scanline.

**Every character carries its own size**, which is why this is not a tileset
with named blocks: a 16×16 hero and an 8×8 bullet live in one sheet. Frames of
one character are all the same size — that is what makes them an animation.

The export is always \`_Data\` plus \`_Info\` (offsetLo, offsetHi, width, height,
frames per character) and a \`#define\` per name, but the *runtime* is whatever
the mode actually has:

| Mode | How a frame is drawn |
|---|---|
| SCREEN 3 | Blitted from ROM by the CPU into the shadow buffer, transparent index skipped |
| SCREEN 5–8 | Every frame in one strip, uploaded once with \`HMMC\`; each draw is one \`LMMM\` with \`VDP_OP_TIMP\` |
| SCREEN 1/2/4 | No pixels to blit — the frame's 8×8 cells are written into a reserved pattern range and the name table points at them |

\`\`\`c
// SCREEN 3, with a screen resource's shadow buffer:
g_Sw_Restore(g_Screen, under, G_SW_HERO, oldX, oldY);
g_Sw_Save(g_Screen, under, G_SW_HERO, x, y);
g_Sw_Draw(g_Screen, G_SW_HERO, frame, x, y);
g_Play_Mark(x, y, g_Sw_Width(G_SW_HERO), g_Sw_Height(G_SW_HERO));
g_Play_Flush(g_Screen);
\`\`\`

Sizes snap to what the blitter can address and the editor will not let you past
it: multiples of 2 blocks across in SCREEN 3, of the mode's dots-per-byte in a
bitmap mode, of 8 in a pattern mode. In SCREEN 1/2/4 the two-colours-per-row
rule applies to sprite art as much as to tiles, and the Problems panel says so
before the export flattens it. The pattern-mode runtime also **borrows real
patterns** — reserve that range in your tileset (\`..._FIRST_PATTERN\` up) or the
sprite overwrites tiles the map is using. On a banked tileset that reservation
has to hold in every bank and in the shared meta-tile region too — see the
caveat under *Banked tilesets* above; nothing checks it for you.

### SCREEN 3 (MULTICOLOR) — the mode with no colour clash

Available on **every** machine, MSX1 included. 64×48 blocks of 4×4 dots, any of
the fixed 16 colours per block, plus the 32 hardware sprites (mode 1). It is the
hardware version of what recent chunky-pixel ZX Spectrum games do by hand.

MSXgl gives you \`VDP_SetModeMultiColor()\` and nothing else — no name-table
initialiser, no conversion, no sample, and \`Draw_*\` is V9938-only. Everything
below is emitted by the exporter, and it calls MSXgl for every VRAM access.

**Two runtime shapes, and a game is in one of them.** The name table decides:

| | Resource | How a screen is drawn | Use it for |
|---|---|---|---|
| Framebuffer | \`*.screen.json\` at \`sc3\` | The name table is boilerplate that makes the pattern table a 1536-byte bitmap | Chunky arcade and puzzle, software sprites, per-block collision |
| Name table | \`*.btiles.json\` at \`sc3\`, **2×2 blocks**, plus a map | \`VDP_WriteLayout_GM2\`, exactly as SCREEN 1/2 | Multi-screen worlds and scrolling |

The cost decides which: a 50 Hz frame is about 71,600 T-states and MSX1 VRAM
runs at ~30 per byte, so a whole framebuffer is 1536 bytes ≈ **64 % of a frame**
and a whole name table is 768 ≈ 32 %. That is why the framebuffer shape never
uploads all of itself per frame, and why a scrolling SCREEN 3 game uses the name
table — where a scroll edge is a couple of dozen bytes and MSXgl's \`scroll\`
module drives it unchanged.

Both shapes need \`VDP_USE_MODE_MC TRUE\` in \`msxgl_config.h\`. **Check it before
anything else if the screen stays blank:** with it FALSE,
\`VDP_SetMode(VDP_MODE_SCREEN3)\` is a silent no-op — no error, and
\`VDP_GetMode()\` still reports MULTICOLOR. The name-table shape also needs
\`VDP_USE_MODE_G2 TRUE\`, which is what compiles \`VDP_WriteLayout_GM2\`.

**Do not \`Print\` in SCREEN 3.** MSXgl's Print module is an empty \`case\` for
this mode, and the pattern table a font would load into *is* the picture. Run
title, menu and credits in SCREEN 1 and switch to SCREEN 3 for play — the
game-kit wizard emits \`GAME_TEXT_VDP_MODE\` for exactly this.

#### Pictures bigger than the screen

A \`*.screen.json\` states its own \`width\`/\`height\`, and they may be **larger
than the display**. That is the only thing separating a screen from a map: past
one screenful the same document is a *world* — packed row by row rather than in
the VDP's byte order, and windowed instead of uploaded.

\`\`\`c
// SCREEN 3: copy the 64x48 view at (camX, camY) into the shadow buffer.
g_World_DrawWindow(g_Screen, camX, camY);   // camX even
g_World_Flush(g_Screen);
\`\`\`

\`_W\`/\`_H\` are the world's size; \`_VIEW_W\`/\`_VIEW_H\` are the display's, and
\`_STRIDE\` is the world's bytes per row. In the bitmap modes the world stays in
ROM and \`_DrawRow(camX, camY, row, destY)\` copies one line with \`HMMC\` — a
scroller calls it for the line coming into view and leaves the rest alone.

Use a world when the art is one continuous picture; use a tilemap when it
repeats, which is almost always cheaper in ROM. They are not exclusive: a map's
tileset can be cut from a world.

#### The framebuffer shape

\`_InitScreen()\` is not optional: it sets the mode *and* writes the 768-byte
name table that makes the pattern table a bitmap. Then everything is drawn into a
RAM shadow you own, and only the 8-byte column strips that changed go to VRAM:

\`\`\`c
static u8 g_Screen[G_PLAY_SIZE];          // 1536 bytes

g_Play_InitScreen();
g_Play_ToBuffer(g_Screen);                // start from the exported picture
g_Play_FlushAll(g_Screen);
// every frame:
g_Play_Plot(g_Screen, x, y, COLOR_WHITE); // blocks, 0..63 by 0..47
g_Play_Flush(g_Screen);                   // only what changed
\`\`\`

\`_Get(buf, x, y)\` reads a block back, and in a mode with no colour clash that
*is* your collision test — the picture is the map. \`_Plot\`, \`_FillRect\`,
\`_Blit\` and \`_DrawTile\` all mark what they touched, so \`_Flush()\` finds it.

Positions and widths must be **even horizontally** (two blocks share a VRAM byte
and the blitters copy bytes); vertically every block row is free.

Turn on **double buffering** in the resource's export block and \`_Flush()\` also
flips the page. It costs no copy: the two pages are two pattern tables and the
flip is one \`VDP_SetPatternTable()\` — the name table holds *indices*, so it is
written once and shared.

#### Chunky software sprites

Use \`*.swsprites.json\` (above): each character its own size, its own frames,
and a \`_Draw\`/\`_Save\`/\`_Restore\` cycle over the shadow buffer.

Two lighter alternatives exist and are worth knowing. A \`*.btiles.json\` tile is
a frame too, and a 1×N block of them is an animation — fine when everything is
one size. And a screen's named **fragments** are frames cut straight out of the
picture, with \`_DrawFrame\`/\`_SaveFrame\` to match. Hardware sprites still float
over all of it, and are the cheaper choice for actors that only move.

#### The name-table shape

A 2×2-block tile is exactly one name-table entry, and nothing else can be. Its
pattern is the tile's two bytes repeated four times, which is what makes it draw
the same at every screen row — the exporter does that, but it is why the table
is \`_Patterns\` and 8 bytes a tile rather than 2.

\`\`\`c
VDP_SetMode(VDP_MODE_SCREEN3);   // not _InitScreen(): the map replaces that name table
g_Tiles_Upload();                // patterns to 0x0000
g_Level_DrawLayer(g_Level_Background, 0, 0);
\`\`\`

Bigger tiles have no name-table shape at all: their map exports a \`_DrawRow\`
that blits into the shadow buffer instead.

**Meta-tiles in SCREEN 3 depend on the tile size.** A **2×2** tileset makes its
map a name-table map, so meta-tiles place there exactly as they do in SCREEN
1/2 — including a cell holding tile 0 being skipped. Any other sc3 tile size
blits its cells, and this machine has no command engine to blit with, so
placements on those maps are refused at export rather than emitting
\`VDP_CommandHMMM\` an MSX1 cannot run.

${
  msx1
    ? `### What this machine does not have

Screen resources (\`.screen.json\`) and bitmap tiles (\`.btiles.json\`) also come
in SCREEN 5–12 flavours, and those need an MSX2 — as do the VDP command engine
(\`VDP_Command*\`), the programmable palette, and the software sprites built on
them. On this machine those two file kinds are useful at \`sc3\` only, described
above. Everything else on screen here is patterns, colour attributes and the 32
hardware sprites. A full-screen SCREEN 2 picture is a tileset plus a map that
uses every tile once; that is what the title screen of \`demo_msx1\` is.`
    : `### Screens, bitmap tiles and bitmap sprites

A converted picture exports \`_Data\` (+ \`_Palette\` where the mode has one) and
\`_W\`/\`_H\`:

\`\`\`c
VDP_SetMode(VDP_MODE_SCREEN5);
VDP_SetPalette(g_Title_Palette + 2);   // entries 1-15 — see below
VDP_WriteVRAM(g_Title_Data, g_ScreenLayoutLow, g_ScreenLayoutHigh, G_TITLE_DATA_SIZE);
\`\`\`

\`_Palette\` holds all 16 entries, 2 bytes each, entry 0 first. MSXgl's
\`VDP_SetPalette()\` loads entries **1-15** unless \`VDP_USE_PALETTE16\` is TRUE in
\`msxgl_config.h\` (the template leaves it FALSE), so pass the table from entry 1
— \`g_Title_Palette + 2\` — or turn that on and pass the table itself. Passing it
whole under the default shifts every colour by one entry.

**Bitmap tiles** are the SCREEN 5/6/7/8 counterpart of a pattern tileset: a bank
of small images (any size, not just 8×8) addressed by number. They live in VRAM
off-screen and are blitted by the VDP command engine, so \`VDP_USE_COMMAND\` must
stay TRUE in \`msxgl_config.h\`. With helpers on the header carries the whole
cycle:

\`\`\`c
// void g_MyTiles_Upload(UY sheetY);                                  // HMMC, once at startup
// void g_MyTiles_Draw(u8 tile, UX x, UY y, UY sheetY);               // HMMM out of the sheet
// void g_MyTiles_DrawBlock(const u8* block, u8 w, u8 h, UX x, UY y, UY sheetY);
g_MyTiles_Upload(256);                 // park the sheet below the visible page
g_MyTiles_Draw(cell, x, y, 256);       // one tile onto the screen
\`\`\`

\`sheetY\` is where you parked it — SCREEN 5 shows 212 lines of a 256-line page,
so lines 212+ and the other pages are free VRAM. Keep the sheet at a fixed Y and
pass the same value everywhere.

A **bitmap-mode map** (one whose tileset is a bitmap tileset or a screen read as
a grid) exports \`_DrawRow()\` instead of \`_DrawLayer()\` — one \`HMMM\` per cell,
a row at a time, which is the unit a vertical scroller actually draws. It blits
every cell, so stacking layers needs the map's **transparent cell** set in the
editor; that adds \`_DrawRowOver()\`, the same blit with \`_TRANSPARENT\` skipped:

\`\`\`c
g_Stage_DrawRow(g_Stage_Terrain, row, ATLAS_Y, destY);      // background: every cell
g_Stage_DrawRowOver(g_Stage_Foreground, row, ATLAS_Y, destY); // then what sits on top
\`\`\`

There is no default — cell 0 is an ordinary picture, so a map that names no
transparent cell has none, and the Problems panel says so once it has more than
one layer.

Meta-tiles work in bitmap modes too, as their own kind: a \`*.meta-btiles.json\`
is made of one \`*.btiles.json\` set's tiles — it references them, painted in
its editor and resolved into the set as you draw — and is placed on maps over
that set. The blit differs: there is no name table, so the helpers take the
atlas position and copy cells out of it, and each meta carries its own table.

\`\`\`c
#define G_ROCK_CELL_W      16
#define G_ROCK_CELL_H      16
#define G_ROCK_ATLAS_COLS  16
#define G_ROCK_TRANSPARENT 0    // only present when the tileset nominates one

g_Rock_Draw(64, 32, 0, ATLAS_Y);              // one meta, frame 0
g_Stage_DrawPlacements(frames, ATLAS_Y);      // every live placement
\`\`\`

A bitmap mode has no pattern table to swap, so a bitmap meta-tile animates per
copy: \`frames[slot]\` is the frame each one shows — advance it and draw again,
pacing it yourself. **If you make \`frames\` a global, zero it explicitly** — see
rule 4 under *Working in this project*. Nothing clears uninitialised RAM on a
ROM target; the helper clamps an out-of-range index back to frame 0, so the
worst case is a wrong pose rather than whatever byte followed in ROM, but a
zeroed array is the actual fix.

Each frame of a bitmap meta carries a \`"duration"\` in VBlanks, 1–255 (default
8), set under each frame in the editor's animation bar:
\`"frames": [{ "tiles": […], "duration": 8 }, …]\`. A file saved before frames
had durations reads as 8 for every frame. They are exported as
\`g_Rock_Durations\` — one byte per frame, after the frames table, and only when
the meta has more than one frame — in the **meta's own header** (its export's
\`out\`; below, the default names), which the map's header does not include:
include both.
**No helper is emitted that steps it**: you keep one tick byte per animated
meta and advance \`frames[slot]\` when it runs out. Here the stage places one
animated rock at slot 0 (\`G_ROCK_FRAMES\` is its frame count):

\`\`\`c
#include "msxgl.h"
#include "content/rock_metabtiles.h"  // the meta's: g_Rock_Durations, G_ROCK_FRAMES
#include "content/stage_map.h"        // the map's: G_STAGE_METAS, g_Stage_DrawPlacements

static u8 frames[G_STAGE_METAS];      // the frame each placed meta shows
static u8 ticks;                      // VBlanks the rock has been on its frame

// in main(), once the screen and the atlas are set up:
Mem_Set(0, frames, sizeof(frames));   // a global is not zero at boot
ticks = 0;
g_Stage_DrawPlacements(frames, ATLAS_Y);
while(1)
{
    Halt();
    if(++ticks >= g_Rock_Durations[frames[0]])
    {
        ticks = 0;
        frames[0] = (frames[0] + 1) % G_ROCK_FRAMES;
        g_Stage_DrawPlacements(frames, ATLAS_Y);   // over the old frame: an opaque rock only
    }
}
\`\`\`

That draws the new frame over the old one, which is right only for an opaque
meta. A see-through one — cells holding tile 0, which are not blitted, or
colour 0 copied with TIMP — keeps the old frame's dots wherever the new frame
is clear, so put back what is beneath it first: redraw the map rows it covers
with the map's \`_DrawRow\` (above), then \`_DrawPlacements\`.

Two kinds of transparency, and they compose. A cell holding tile 0 is not
blitted at all. If the tileset nominates **colour 0** as transparent, the copy
is \`VDP_CommandLMMM\` with \`VDP_OP_TIMP\` instead of \`VDP_CommandHMMM\`, so
colour-0 pixels *inside* a cell show through as well. Only colour 0 — the V9938
hardwires TIMP to it — and a tileset naming any other index gets an opaque copy
plus a comment saying why.

SCREEN 3 has no command engine. Its **2×2** form is a name-table map, so
meta-tiles place there normally; any other sc3 tile size blits, and placements
on those maps are refused at export rather than emitting V9938 calls an MSX1
cannot run.

**Bitmap sprites (software sprites)** are how you get a moving object bigger or
more colourful than the hardware allows in a bitmap mode. MSXgl ships no module
for them — the exporter generalises the engine's \`s_swsprt\` sample instead.
Draw the frames as named *fragments* of a screen resource; they export as one
side-by-side strip, so a single \`HMMC\` uploads every frame at once. With
helpers on you get a save/restore/blit cycle per object:

\`\`\`c
g_Hero_SwSprite hero = { 0 };   // zero it in your init if you make it a global
g_Hero_Upload(212);                              // strip → off-screen VRAM
g_Hero_Draw(&hero, G_HERO_WALK, x, y, 212);      // save background, then blit frame
// each frame, before moving:
g_Hero_Restore(&hero, 212);                      // put the saved background back
\`\`\`

The order is the whole trick: **restore what you covered, then draw at the new
position**, and do the VRAM work inside VBlank or you will see tearing. Each
object owns its own \`_SwSprite\` struct — that is where the saved background
lives, backups sitting \`_BACKUP_PITCH\` apart in VRAM.

Blit with the command engine (\`VDP_CommandHMMC\` CPU→VRAM, \`HMMM\` VRAM→VRAM,
\`LMMM\` with \`VDP_OP_TIMP\` for transparent copies), never a per-pixel loop.
Commands block: each \`VDP_Command*\` waits for the previous one, so a long HMMC
stalls the CPU. Hardware sprites are still free on MSX2 — use them for anything
that fits in 16×16 and save software sprites for what doesn't.`
}

### Sound

Sound effects (\`.sfx.json\`) export as an ayFX bank, music (\`.music.json\`) as
lVGM songs. Both go through \`g_PSG_Regs\`, so \`msxgl_config.h\` needs
\`AYFX_BUFFER\` set to \`AYFX_BUFFER_DEFAULT\` — the template ships
\`AYFX_BUFFER_PT3\`, which points ayFX at the PT3 player's buffer, and the link
then fails with \`Undefined Global _PT3_Regs\` — and music needs
\`LVGM_USE_MSXMUSIC\`, \`LVGM_USE_MSXAUDIO\` and \`LVGM_USE_SCC\` set to \`FALSE\` (the
template turns them on, and they need modules a PSG game doesn't link).
**LibModules**: \`"psg"\`, \`"vgm/lvgm_player"\` for music, \`"ayfx/ayfx_player"\` for
effects. The music editor's **Set up project** button makes all of these changes.

Every effect has a define named after its bank and itself — \`G_SFX_JUMP\` — so
use it rather than the effect's position in the list, which reordering changes.
A music bank exports one table per song, \`g_Music_<Song>\`, with \`_FRAMES\` and
\`_LOOP_FRAME\` defines. Tick *Export ready-made C* on both banks and that is all
the sound code a game needs:

\`\`\`c
g_Sfx_Init();                         // the bank, on the channel set in the SFX editor
g_Music_Play(g_Music_Theme, TRUE);    // TRUE: loop from the song's loop bar

g_Sfx_Play(G_SFX_JUMP);               // whenever: at the effect's own priority

// once per frame (after Halt(), or from the V-blank hook):
g_Music_Update();                     // the song, the effect over it, out to the PSG
\`\`\`

- **Priorities.** Each effect has one, 0 the most important. \`g_Sfx_Play()\` plays
  nothing and returns 1 while a more important effect is sounding, so a death cry
  is never cut short by a coin; equal priority replaces.
  \`g_Sfx_PlayPriority(id, priority)\` overrides it for one call. \`g_Sfx_Stop()\`,
  \`g_Sfx_IsPlaying()\`.
- **One per-frame call, never two.** \`g_Music_Update()\` runs the effects only when
  the music bank has an effects bank attached (the *Sound effects* picker in the
  music editor). A game with effects and no music calls \`g_Sfx_Update()\` instead.
- **Fades and pauses.** \`g_Music_FadeOut(speed)\` takes the volume down one step
  every \`speed\` frames — fifteen steps, so speed 4 is about a second at 60 Hz —
  then stops the song, and \`g_Music_IsPlaying()\` turns \`FALSE\`.
  \`g_Music_Pause()\`/\`g_Music_Resume()\` pause in place — \`_Resume()\` carries on
  only what \`_Pause()\` paused, and does nothing after a stop, a finished fade or
  a one-shot's end; \`g_Music_Stop()\` ends the song; \`g_Music_Play()\` starts any
  song from the top, fade or no fade. Every call is commented in the generated
  \`content/<bank>.h\` — read it rather than guessing.
- **Jingles.** \`g_Music_PlayJingle(g_Music_Win)\` plays a song once over the one
  playing: the song stops where it is and, the frame the jingle ends, carries on
  from there — still paused or fading if it was. Any song in any bank can be a
  jingle, and it always plays once. \`g_Music_IsJingle()\` is \`TRUE\` until it
  ends, so a stage-clear screen can wait for its fanfare. A jingle over a
  jingle replaces it and keeps the song; \`g_Music_Play()\`, \`g_Music_Stop()\` or the
  end of a \`g_Music_FadeOut()\` drop the song under it. Don't call \`LVGM_Play()\`
  for one yourself: there is one lVGM player, and only the helper puts the song
  back. Effects carry on over a jingle as over a song.
- **Don't call \`LVGM_Decode()\` directly** when effects play over music. lVGM
  writes only the registers that change, so an effect would leave its channel at
  the effect's pitch and volume until the song next touched them; the helper
  keeps a copy of the song's own registers and puts them back first. A game that
  needs its own order calls \`g_Music_Decode(); ayFX_Update(); PSG_Apply();\`.
- The player decodes one frame per call, so a bank authored at 50 Hz (its rate is
  in the header) runs 20% fast on a 60 Hz machine. Effects borrow channel C unless
  the bank says otherwise — keep the least important part there; drums on C lose
  the odd hit to an explosion and nobody notices.

### Compression

Maps${msx1 ? '' : ' and screens'} can be exported RLEp-packed (MSXgl's own format). When they
are, the header says so and adds \`_UNPACKED_SIZE\`; unpack with the engine's
\`RLEp_UnpackToRAM\`, which needs \`"compress"\` in **LibModules** (and
\`COMPRESS_USE_RLEP\`/\`COMPRESS_USE_RLEP_DEFAULT\` TRUE in \`msxgl_config.h\`, as
they are by default). The generated helpers change shape with it — a compressed
map's \`_DrawLayer\` takes a scratch buffer you size with \`_UNPACKED_SIZE\`:

\`\`\`c
// The define is per *table*, so it carries the layer's name — not G_MYMAP_UNPACKED_SIZE.
u8 buffer[G_MYMAP_BACKGROUND_UNPACKED_SIZE];
g_MyMap_DrawLayer(g_MyMap_Background, buffer, 0, 0);${
    msx1 ? '' : `
g_Title_Unpack(buffer, 0);   // packed screen: one band at a time, straight to VRAM`
  }
\`\`\`

A map packs all layers or none${
    msx1
      ? ''
      : `, and a packed screen is split into bands with a
\`_Bands\` offset table, because a full SCREEN 5 picture does not fit in one 16 KB
RAM page`
  }. Compression is declined automatically when it would not
shrink the data, so read the header's parameter block rather than assuming.

Compression pays when the data was going to be copied to RAM anyway — a level
you unpack once at startup and then read and write. Unpacking a map you meant to
read straight out of ROM costs you the RAM you were trying to save.

Placed meta-tiles do not change any of this. A map's tile layers are the same
arrays they always were and pack the same way; the \`_Placements\` table is left
**uncompressed** on purpose — it is three bytes an entry and the runtime indexes
straight into it, so packing it would cost a RAM copy to save almost nothing.

## Engine modules

\`#include "msxgl.h"\` pulls in the core (system, bios, vdp, draw, print, input,
memory, math, color, clock, compress, string). Anything else — \`scroll\`,
\`tile\`, \`sprite_fx\`, \`psg\`, \`scc\`, \`fsm\`, the audio replayers — must be listed
in **LibModules** (Project Settings, or \`LibModules\` in \`project_config.js\`) or
it will not be compiled in, and you get a link error, not a helpful one.

Engine sources: \`${path}/engine/src/\`. Ready-made fonts, palettes and math
tables: \`${path}/engine/content/\`. 56 worked samples: \`${path}/projects/samples/\`
— \`s_sprite\` (mode 2), \`s_sm1\` (mode 1), \`s_swsprt\` (software sprites),
\`s_scroll\`, \`s_vdpcmd\`, \`s_game\`. **Read the sample before writing new engine
calls** — it is the fastest way to get a signature right.

## Working rules

1. Prefer MSXgl's API over reimplementing it. If you are writing a VRAM copy
   loop or a sprite attribute writer by hand, there is an engine function for
   it.
2. Verify by building: \`./build.sh all\`. It is fast, and SDCC's errors are the
   only real check on Z80 C — no runtime will catch it later.
3. Z80 reality: no floats, 8-bit is cheaper than 16-bit, \`u8\`/\`u16\`/\`i8\`/\`i16\`
   from MSXgl's types, and globals beat locals for anything hot.
4. **On a ROM target, a global is not zero at boot.** Startup copies the
   *initialised* data out of ROM into RAM; it does not clear the uninitialised
   section, so a \`static u8 x;\` holds whatever that RAM held at power-on. It is
   deterministic, which is the trap — the same garbage every run reads as a
   logic bug rather than an uninitialised one. Zero anything you rely on being
   zero, in your init:

   \`\`\`c
   static u8 g_Frames[G_LEVEL_METAS];
   // ...
   Mem_Set(0x00, g_Frames, sizeof(g_Frames));   // in Play_Init, not at the declaration
   \`\`\`

   This bites hardest exactly where rule 3 sends you: an array that is safe as
   \`u8 frames[N] = { 0 };\` inside a function becomes unsafe the moment you hoist
   it to a global for speed. Every emitted helper that takes a buffer you own is
   one of these — \`_DrawPlacements\`'s \`frames\`, a sprite sheet's
   \`_AnimStep\` \`state\`, a software sprite's \`_SwSprite\` state.
5. When a resource looks wrong, fix it in the editor / \`res/\` file, then
   rebuild — not in \`content/\`. Rebuild from the IDE (or MCP \`build\` /
   \`export_resources\`): \`./build.sh\` does not export, so after a \`res/\`
   edit it compiles the old header.
${kit ? kitChapter(kit) : ''}`
}

function kitChapter(kit: Pick<NewGameRequest, 'kit' | 'audio' | 'displayMode'>): string {
  const credits = attributionLines(kit)
    .map((line) => `- ${line}`)
    .join('\n')
  const bitmap = isBitmapMode(kit.displayMode)
  return `
## This project's game kit

Created from the **${kit.kit}** kit (display \`${kit.displayMode}\`).

Authored C lives in \`${GAME_SOURCE_DIR}/\` — \`${GAME_SOURCE_DIR}/play.c\` is the
play state, \`${GAME_SOURCE_DIR}/screens.c\` is title/menu/credits. \`main.c\` at
the root only starts the state machine. Do not move those files to the root;
\`ProjModules\` lists them as \`${GAME_SOURCE_DIR}/play\` and \`${GAME_SOURCE_DIR}/screens\`.

### The state machine

\`State_Play()\` runs \`Play_Init()\` **once** and hands over to \`State_Resume()\`,
which is the per-frame loop — put gameplay code there, not in \`State_Play\`, or
it re-initializes on every frame. A state returning \`TRUE\` ends the frame;
\`FALSE\` runs the next state immediately (that is how the hand-over works).

### Fonts

\`Game_SetFont()\` in \`${GAME_SOURCE_DIR}/screens.c\` installs the right font for
this display mode${
    bitmap
      ? ": bitmap modes have no pattern table, so it uses MSXgl's own\n`g_Font_MGL_Sample8` rather than the BIOS font"
      : ': the BIOS font, from pattern 1 up. It overwrites tile\npatterns, which is why `Play_Init()` calls it *before* loading the tileset'
  }.

### msxgl_config.h was tuned for this kit

The wizard rewrote a few \`#define\`s the engine modules need — leave them alone
unless you know why they were set:
\`PAWN_USE_SPRT_FX\`/\`PAWN_USE_RT_LOAD\` off (nothing links \`spritefx\`),
\`PAWN_TILEMAP_SRC_VRAM\` (collision reads the map you uploaded), and
\`SCROLL_SRC_W\`/\`SCROLL_SRC_H\`, which **must** stay equal to the exported map's
size — resize \`res/*.map.json\` and you resize these too.
${
  bitmap
    ? `
### Pictures in a bitmap mode

A SCREEN ${kit.displayMode.slice(2)} picture is ~27 KB and does not fit in the 32 KB the mapper pages
in at boot, so this kit ships **no** screen resource — \`Play_Init()\` fills the
panel with a VDP command instead. To ship a real one: export it as a raw file
(\`format: "bin"\`), place it in the \`.msxproj\`'s \`files.rawFiles\` at an offset
whose bitmap starts on an 8 KB segment boundary, then page that segment into
bank 3 and blit it with \`VDP_CommandHMMC\` — the way \`demo_msx2\` does.
`
    : ''
}
### Credits you must keep

${credits}
`
}
