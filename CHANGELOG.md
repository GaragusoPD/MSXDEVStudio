# Changelog

All notable changes to MSXDEVStudio are recorded here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and
this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.4.0] - 2026-12-27

### Added

- **Imported paintings and photos come out as pixel art.** The conversion
  already chose the two best colours for each 8-dot row, but a dark picture
  reached it with everything in its shadows on one side of the gap between
  black and the next MSX1 colour, and came out as a black cut-out or, dithered,
  as dots all over. The Import image dialog has four new settings:
  - **Detail**, which evens out the light first, so shapes in the dark and in
    the glare both show;
  - **Tones**, which redraws a picture in one set of colours, dark to light
    (Night, Moss, Blood, Gold, Stone, Ice, Dusk), wherever the result has the
    MSX1 colours;
  - **Dither: Solid**, flat areas with dots only where two colours meet (also in
    the screen editor's own conversion);
  - **Remove stray dots**, which also saves the tiles they cost.

  In SCREEN 1/2/4 a painting or a photo starts on Solid, 50% detail and stray
  dots removed. A picture of 48 colours or fewer is taken for pixel art and
  starts with all of it off, as do the bitmap modes: at their own size those
  convert exactly as before.

### Changed

- **Large pictures are scaled down at the browser's best quality** before the
  conversion, instead of its default, which skips source dots on a big reduction.
- **Black is always the background in an imported picture.** In SCREEN 1/2/4
  a row that keeps black now has black as its paper and the other colour as
  its ink; it used to be ink whenever it was the most used colour, so most of
  a picture on black came in as black ink, and game code recolouring ink
  recoloured the black too. An all-black row is now no ink on black paper
  (`0xF1`, like a new row). The picture looks exactly the same: on a test
  logo, every dot and the tile count are unchanged, and black ink went from
  1,725 of 2,048 rows to none. Tile imports, map imports, pose sheets,
  switching a map between banked and repeated, and rotating a tile follow it;
  in SCREEN 4 a tileset or map import takes the palette's black entry.
  Software sprite exports keep their old bytes. Art imported before keeps
  black as ink until it is imported again, so a new meta-tile may not share a
  tile with older art that looks the same: that costs a tile, never a wrong
  picture.
- **A meta-tile may move more than 16 tiles between poses.** The export used
  to refuse one ("21 tiles change between poses; a meta-tile's window holds
  at most 16"), a cap borrowed from animated tiles, where 16 keeps a step
  under a third of an MSX1 frame. For a big figure that moves much of itself
  that is the game's call, so the window now holds as many tiles as the
  tileset has room for, up to 255 (a byte in `_AnimInfo` and in MSXgl's
  loaders). The pose editor says when a step passes 16 tiles. A tileset read
  back from disk keeps such a window whole: it used to be cut to 16 tiles
  while the meta's cells still pointed past it. Animated tiles
  (`.anim-tiles.json`) keep their 16. Still refused: more than 255 moving
  tiles, or poses whose tables pass 65,535 bytes, which the C reads with
  16-bit offsets.

## [0.3.8] - 2026-11-17

### Added

- **The mouse wheel zooms every drawing canvas**, centred on the pointer, one
  step a notch: the tile, map, screen, pose, bitmap tile, bitmap meta-tile,
  software sprite and world editors. `Shift`+wheel scrolls sideways,
  `Ctrl`+wheel up and down, and a middle-button drag pans; the middle button no
  longer paints.
- **A front and a background colour in the tile, pose and map paint
  editors.** The left button paints a row's ink in the front colour, the right
  button its paper in the background colour; click a swatch for the front
  colour, right-click one for the background, and ⇄ swaps them. One colour
  used to serve both buttons, so drawing red on black meant re-picking the
  colour at every switch between ink and paper.
- **A tileset finds an attached meta's animation by the meta's index.** Once
  an attached meta-tile animates, the tileset exports `_MetaAnim` (each meta's
  animation index, or `_META_STILL`, 0xFF) and every tileset with animations
  exports `_AnimInfo` (per animation: first slot, tiles, poses, loop, bank;
  `_ANIM_INFO_BYTES` each). A game drawing metas by index with its own loader
  no longer keeps that mapping by hand. Data, with or without ready-made C.
- **Crop in the Import image dialog.** Drag on the original to convert only
  part of it — a box with handles on its corners and edges, snapped to the
  8-dot tile grid — so one figure from a sheet or one corner of a big picture
  comes in without editing the file first.
- **The Import image dialog counts tiles and fits the picture to the limit.**
  It shows how many different tiles the converted picture needs (duplicates
  once, and per screen third in SCREEN 2/4) against what the target can take,
  and **Reduce to fit** merges the most alike tiles, the rarest first, until it
  fits — whole tiles swapped, never blended.

### Changed

- **A picture that needs more tiles than the tileset can take is fitted in the
  import dialog, not cut off or refused afterwards.** The whole picture always
  comes into the dialog; a tileset import waits until it fits (crop it, or
  Reduce to fit), where the 257th tile on used to be dropped silently. A map
  import warns, since it reuses the tileset's own tiles and may still fit. A
  tileset itself still holds at most 256 tiles per set.

### Fixed

- **A picture of exactly 256 tiles imports whole.** The packer stopped at the
  256th new tile and dropped every cell after it, repeats of tiles already
  placed included; now only a cell needing a 257th tile stops it.
- **Pictures imported for SCREEN 1/2/4 keep their colours.** Greens came in
  blue, yellows red, grays blue, and most pictures in four or five colours:
  every pixel went to the MSX colour nearest in brightness, then each 8-pixel
  row kept its two most frequent results. Now each row gets the two colours
  that best reproduce it, matched the way the eye sees (OKLab, where a wrong
  hue costs more than a wrong lightness, and colour added to a gray costs most).
  Dithering mixes those two colours only, in gamma space, so Floyd–Steinberg no
  longer leaves a rainbow speckle and a gray dithers from black, gray and white.

## [0.3.7] - 2026-11-17

### Added

- **One animation bar in the sprite, pose and bitmap meta-tile editors.** All
  three get the sprite editor's bottom bar: a live preview on a checkered or
  solid background, a thumbnail per frame with its duration in VBlanks, add,
  clone, delete, move and drag to reorder, play and pause, and onion skin. The
  preview plays at the game's speed (50 Hz) and, in the pose editor, in the
  file's loop, ping-pong or once order; the canvas stays on the frame being
  edited. The pose editor gains onion skin, and its Preview moved from the
  side panel into the bar.
- **Bitmap meta-tile frames have durations.** Each frame stores how long it
  shows (1–255 VBlanks, 8 by default; older files read as 8), and a meta with
  more than one frame exports a `_Durations` table after its frames, so
  nothing already exported moves. The fps box is gone.
- **Sprite frames have durations, and every character gets defines.** Each
  character exports `_BASE`, `_PLANES`, `_FRAMES`, `_ID` and `_PATTERN`, the
  sheet `_CHARS` and `_PLANE_PATTERNS`; an animated sheet adds `_FRAME0` and a
  `_Durations` table. With ready-made C on, `_SetFrame` and `_AnimStep` show
  a frame and play an animation at its stored timing.
- **More for a game that animates tiles itself.** A tileset header defines
  each animation's `_ANIM_<NAME>_TILES`, animations and pattern meta-tiles
  export their loop mode as `_LOOP`, and an animated meta-tile exports
  `_MovingCells`, the cells that change between poses. The pose editor's side
  panel has an Export section.
- **Map editor: right-click menu on meta-tiles.** Attach, Open, and Remove
  from the tileset; an unattached meta-tile attaches on a double-click.
- **Claude can work in the IDE (MCP).** Preferences ▸ Claude (MCP) starts a
  local MCP server on `http://127.0.0.1:47811/mcp`; Claude Code connects with
  one `claude mcp add` command, or through the project's `.mcp.json`, which the
  same page writes. Twenty-five tools act on the open project, in the user's
  window:
  - build and read the problems, export resources, read and write files;
  - read, write and create resources through the editors' own parser, and
    preview them;
  - boot the last build in an openMSX that can be screenshotted, read with
    `vpeek`/`peek`, driven with keys and typed text, or sent any console command;
  - list and open tabs, save all, and show the user a message.
  Writes over unsaved editor changes are refused. Only this computer can
  connect, and browser requests are refused. It is off until turned on, and a
  status-bar item shows it is running.

- **Entities on maps.** The map editor's new entity tool (the flag) drops typed
  markers — spawn points, chests, keys, doors, NPCs — each a type name, a cell
  and a parameter byte. Click to drop, drag to move, Delete to remove; the side
  panel lists and edits them. A map with entities exports `_Entities` (type, x,
  y, param) with an `_ENT_` define per type. Maps without entities export
  exactly what they did, and their files are unchanged.
- **Worlds (`*.world.json`).** A grid of rooms for flip-screen games, each
  room an ordinary map of any size that exports and draws itself — live and
  animated meta-tiles, banked tilesets and all. Rooms side by side connect; an
  empty cell is a wall; doors connect anything else. The world declares the
  entity types, so every room numbers its entities alike. It exports
  navigation only — the grid, neighbours, room sizes, tileset per room, entity
  lists and doors — and with ready-made C on, `_RoomAt`, `_Neighbour`,
  `_RoomW`/`_RoomH`, `_TilesetOf`, `_RoomEntities`, `_DoorAt`, and
  dispatchers that call the rooms' and tilesets' own helpers: `_LoadTileset`
  (a banked tileset's own `_Load()`), `_Animate`, `_DrawRoom` (a room's own
  `_DrawLayer` and `_DrawPlacements`). A project can hold any number of
  worlds. The world editor shows the rooms as thumbnails, has a library of
  every map in the project with previews to drag onto cells, makes a new empty
  room and opens it, imports map files from elsewhere, swaps rooms by drag, and
  lists what the build would refuse and what the ready-made C leaves to the
  game.
- **Slice into rooms…** in the map editor cuts a big map into rooms plus a
  world, so an overworld can be designed on one canvas and shipped as rooms.
  Each room exports its own C; placements and entities go to the room they are
  in; the last column and row are as big as what is left; empty rooms can be
  left out; nothing already there is overwritten.

### Fixed

- **A failed resource export is an error.** It shows in Problems and leads
  the MCP build report; before, it was a line in the output, and the stale
  header compiled cleanly.
- **An animation or animated meta-tile with no export target fails its
  tileset's export** with a message naming it, instead of producing a
  tileset whose `_Animate()` cannot link. So does a raw-binary export under
  `_Animate()`, which reads C symbols.
- **Resources in dot folders** (`.scratch/` and the like) are no longer
  exported.
- **Two resources writing the same file both fail**, and neither is written.
- **MCP `read_resource` and `write_resource` report what the export would**,
  with a map's meta-tiles refreshed from their files. A read-then-write round
  trip no longer drops a tileset's renumbering log or a map's reorder stamp,
  and a new resource written without an `export` gets the default one.
- **The map editor finds meta-tiles the Resources list has not listed yet**,
  and "not attached" says which field is missing.
- **Esc lets go of a picked or placed meta-tile** in the map editor; before,
  every click kept placing it.

## [0.3.6] - 2026-10-25

### Changed

- **Shared tiles can be painted from a bank view.** The first edit copies the
  shared tile into the bank on screen as a tile of its own, and that bank's
  rows of every map switch to the copy; the other banks keep showing the
  shared tile. The copy is its own undo step. A tile an attached meta-tile
  owns still has to be edited in the meta-tile's editor.

## [0.3.5] - 2026-10-25

### Fixed

- **Tiles can be deleted and added on a banked tileset.** Deleting in a bank
  renumbers that bank alone — maps follow in the rows that bank draws, and the
  other two banks keep their numbers. Tiles left in the shared meta-tile region
  at the top, by a meta-tile removed before 0.3.4, can be deleted too; the
  region closes up. **+ tile** adds to the bank on screen instead of to the
  common set every bank hides. Reordering a banked tileset is still not
  available.

## [0.3.4] - 2026-10-25

### Fixed

- **Removing a meta-tile from a banked tileset frees its tiles too.** Its art
  leaves the shared region at the top of the bank, which closes up; each bank's
  own tiles keep their numbers.
- **The build follows tile renumbering.** A map (or bitmap meta-tile) that was
  closed when its tileset's tiles were deleted, moved or reclaimed exported the
  old numbers until it was opened. The export now applies what it missed.
- **New maps no longer ask to renumber.** A map is stamped with the renumbering
  it was made in, when it is created and when it is saved, so opening it never
  replays changes from before it existed. A map whose renumbering you declined
  stays unstamped and asks again.
- **Undoing a meta-tile's removal** no longer turned an open map's blank cells
  into the meta's art.

## [0.3.3] - 2026-10-25

### Fixed

- **Removing a meta-tile from a tileset takes its tiles with it.** Its still
  tiles and its animation window leave the bank, except those a map's grid, a
  named block or another meta-tile still shows; the tiles above them move down,
  and every map drawn with the tileset follows. A banked tileset still keeps
  them.

## [0.3.2] - 2026-10-25

### Added

- **Import image… in the meta-tile and animated-tile editor.** One picture,
  fitted to the design, floats over the pose; drag it or nudge it with the
  arrow keys, then **Place** (Enter) cuts it in at the design's size and in its
  mode's colours.
- **A select button on each map layer**, left of the eye: the layer you are
  working on shows a pencil.

### Fixed

- **Banking a screen that places meta-tiles.** Switching to banked, rebuilding
  the banks or importing a picture banked refused any map with meta-tile
  placements. Live placements now survive: their art moves to the tiles every
  bank shares, and the cells under them cost no tile.
- **Imports fit the target's size.** The import dialog ignored the size it was
  given and always fitted to one screen.

## [0.3.1] - 2026-10-25

### Fixed

- **A picture shorter than the screen now imports banked.** Banks follow the
  screen's thirds, so a 256×168 picture fills rows 0–20 across all three banks
  and its map is padded to 24 rows. Before, Auto fell back to one set of 256
  and left every cell after that blank.

## [0.3.0] - 2026-10-25

### Added

- **Banks, chosen rather than imposed (SCREEN 2/4).** The map editor's tileset
  section has a **Repeat ⇄ Banked** switch: one set of 256 tiles in all three
  thirds of the screen, or a set per third, up to 768 on screen — either way,
  any time, repacked from what the screen shows so nothing on it changes.
  Banked, each third can be **filled from another tileset**: its tiles are
  copied into that bank, the source is remembered, and ↻ copies it again.
- **Bank choice on every image import.** Importing into a SCREEN 2/4 tileset or
  map asks **Auto** (one set, banked only when the picture needs more and can
  be), **Repeat** or **Banked**.
- **Make a meta-tile from a map selection** — a button beside cut/copy/paste
  turns the selected cells into a new `.meta-tiles.json` with those pixels as
  its own art, empty tiles see-through.
- **Copy and paste between maps and meta-tiles.** A copy keeps the pixels too:
  pasted into a map with another tileset it becomes that tileset's tiles;
  pasted into a meta-tile or animation pose it is drawn there, a meta-tile
  growing to fit. The pose editor gets Copy/Paste and Ctrl+C/V.
- **Replace a meta-tile's poses from an image** — *Import sheet* into an
  existing meta-tile or animation can replace its poses instead of adding to
  them, a meta-tile taking the picture's size: how a placeholder gets real art.
- **Map editor zoom to 32 pixels a dot**, for painting dot by dot.

### Changed

- **The Resources panel is an accordion of thumbnail cards.** Each kind is a
  section with its count, several open at once and remembered per project;
  each resource is a card with a thumbnail — a tileset's tiles, a meta-tile's
  pose, a map as the game draws it, a sprite, a screen — and its short name.
- **License: the credit is now any one of** the MSXDEVStudio logo, the text
  "Made with MSXDEVStudio", or the text "MSXDEVStudio by P.D.Garaguso". Games
  the wizard makes print "Made with MSXDEVStudio".
- An image import set to Auto no longer banks a 256×192 picture that fits in
  one set of 256 tiles.

### Fixed

- **A meta-tile's tiles no longer come back after being deleted, or lose an
  edit, in the tile editor.** They are its own art, rebuilt from its file, so
  the tile editor now refuses to paint or delete them and says where to edit
  them; the grid outlines them and names their meta-tile. Remove the meta-tile
  (now a labelled **Remove** button) and they become ordinary art. A tileset
  import that replaces the whole set asks once and removes its meta-tiles
  first, instead of having them rebuild over the new picture.
- The map editor's edit mode forks a meta-tile's tile instead of rewriting it.

## [0.2.5] - 2026-10-14

### Added

- **Music editor** — background music for the PSG, drawn on a piano roll over
  its three channels, in a new `.music.json` bank that holds every tune of a game
  and the instruments they share. Ready-made instruments (leads, bass, pluck,
  chord arpeggios, pad, kick, snare, hats, tom) and drum beats (rock, disco,
  march, gallop, shuffle, half-time, drive, hats only) that fill a channel in one
  pick; a new bank opens with a demo song. Space plays and loops it, and edits
  are heard while it loops. Pick a sound-effect bank and keys 1–9 fire its
  effects over the song on the channel you choose, as the game will. Songs
  export as lVGM for MSXgl's `vgm/lvgm_player`, one table per song, and the
  toolbar shows what each costs in the ROM. With *Export ready-made C*, the
  header gives `_Play`, `_Stop`, `_Pause`, `_Resume` and a per-frame `_Decode`
  that keeps the song's own registers, so a sound effect hands its channel back
  in tune. **Set up project** adds the LibModules and the `msxgl_config.h` lines
  music with sound effects needs. What the editor plays was checked against the
  real player in openMSX, register by register, frame by frame.

- **Ready-made C for music and sound effects.** One call per frame,
  `g_Music_Update()`, plays the song, the sound effect over it and writes the
  PSG; `g_Music_FadeOut(speed)` fades a song out and stops it, and
  `g_Music_IsPlaying()` says when it has. Sound-effect banks get their own:
  `g_Sfx_Init()`, `g_Sfx_Play(id)`, `g_Sfx_Stop()`, `g_Sfx_IsPlaying()` and, for a
  game without music, `g_Sfx_Update()`.

- **Jingles over the music.** `g_Music_PlayJingle(song)` plays a song once over
  the one playing — a stage-clear fanfare, an item pickup — and the song stops
  where it is and carries on from that spot when the jingle ends, still paused
  or fading if it was; `g_Music_IsJingle()` says when it has. Any song in a bank
  can be one. The music editor auditions it: the button beside a song plays it
  as a jingle over the song playing. Checked in openMSX against the editor's
  player, register by register, through effects, fades, pauses and stops.

- **Documented sound code.** The generated music and sound-effect headers now
  comment every call and open with an example using the bank's own songs and
  effects. The help has a full reference (*Sound effects and music* in the
  Resources guide: every call, what a jingle does to a paused or fading song,
  what each call does during one, what the helper does inside) and a new
  tutorial, **Music and sound effects**, whose complete program — effects,
  priorities, a jingle, pause and fade from the keyboard — was built against
  MSXgl and run in openMSX.

- **Sound-effect priorities and named ids.** Each effect has a priority, so an
  important sound (a death, a level clear) is never cut off by a minor one (a
  coin); the bank has a channel; and every exported bank names its effects —
  `G_SFX_JUMP` — so reordering the list no longer silently changes which sound
  a game plays. Banks saved before read back unchanged. The music editor saves
  the effects bank it plays with, and auditions with its priorities and channel.

### Fixed

- Game kits made with sound effects set `AYFX_BUFFER_DEFAULT`. The template's
  `AYFX_BUFFER_PT3` made the first call to ayFX fail to link
  (`Undefined Global _PT3_Regs`) in any kit that doesn't also play PT3 music, and
  the agent guide and the docs now say so for projects set up by hand.

## [0.2.4] - 2026-10-14

### Added

- **Import sheet…** — cells from an asset-pack sheet (a PNG of tiles or
  animation frames on a grid, the kind sold on itch.io) into a tileset, a map,
  an animated tile, a meta-tile or a sprite sheet — and on MSX2 into a bitmap
  tileset, a bitmap meta-tile, a software-sprite sheet (any of its modes) or a
  screen. A file with a palette keeps every colour it already draws with; the
  sheet's colours take the entries nothing uses. The pixel scale, the
  transparent colour and the grid — cell size, margin, gap — are guessed from
  the image and can be corrected; a key colour is picked by clicking the
  background. Pick cells by click, drag, Shift- and Ctrl-click; each row can
  become its own animation or character. Sprites drawn in several colours are
  split into stacked planes, per line in mode 2, and the result says how many
  sprites a line of the character crosses. From the Resources panel, or from
  any editor that can take cells — tile, map, pose, sprite, bitmap tile,
  bitmap meta-tile, software-sprite and screen — for its own file.

- **Select, move, cut, copy, paste and delete in the screen and map editors.**
  A new Select tool drags a rectangle — by the dot on a screen, by the cell on
  a map — and dragging inside it moves it (Ctrl+drag copies). What you move or
  paste floats over the picture until you place it: drag it as often as you
  like, nudge it with the arrow keys (Shift: 8), press Enter or click outside
  it to put it down as one undo step, or Esc (or Ctrl+Z) to take it back.
  Ctrl+X/C/V, Delete and Ctrl+A work as expected; on a map a move carries the
  meta-tiles placed inside the selection with it.
- **An imported image floats until you place it**, in both editors, instead of
  landing at the top-left corner. Its see-through pixels leave what is under
  them alone. On a map the tiles are only found or made once it is dropped, so
  the tile budget and the offer to bank are worked out for where it actually
  goes.
- **Several pictures on one screen, each in its own colours.** The import
  dialog's new *This screen's palette + N unused* choice — the default once a
  screen has art — keeps every colour already drawn and gives the new picture
  the palette entries nothing uses yet, so a second picture no longer has to
  borrow the first one's colours or recolour it.

### Changed

- **Importing an image into a screen pastes it onto the screen** rather than
  replacing the screen with it. The screen keeps its size, its mode and what is
  already drawn; the dialog converts to *This screen's palette* by default when
  there is art on it. A screen converted from a source image becomes a drawing
  when you place an import on it, since the result is no longer something the
  source converts to.
- The screen editor's old "cut" tool, which names a fragment, is now called
  **Fragment**, so it is not confused with Cut.

### Fixed

- **Loading an exported palette.** The agent guide, the resources reference
  and the bitmap and sprite-mode-2 tutorials loaded a 16-entry `_Palette` with
  `VDP_SetPalette(table)`; under the MSX2 template's `VDP_USE_PALETTE16 FALSE`
  that writes entries 0–14 into colours 1–15, every colour one off. They now
  pass `table + 2` and say why.
- **Importing a picture onto a SCREEN 4 map** converted it to a palette of its
  own and then drew it with the tileset's, so it came out in the wrong colours.
  It now converts to the tileset's palette.

## [0.2.3] - 2026-10-14

### Fixed

- **The app crashed on start under Wayland** on KDE with the NVIDIA driver:
  Electron 43 segfaults the moment it creates a window, before any of the app's
  code runs. Upgraded to Electron 44, which opens a native Wayland window on
  the same machine — no `--ozone-platform=x11` needed.

## [0.2.2] - 2026-10-13

### Meta-tiles: overlap, removal, one model

#### Added

- **Overlapping meta-tiles on indexed layers.** They stack as placed, later on
  top, and a see-through cell shows the one underneath; a click picks the top
  one. The layer still costs one byte per meta-tile: a meta that starts inside
  another, or that reading order would draw underneath, is an overlay record
  (slot + 1, x, y — two bytes per coordinate past 256) after the stream, which
  `_Expand()` draws last. Built by the real MSXgl and booted in openMSX: the
  expanded name table matches the editor's to the cell.
- **Removing a meta-tile from a tileset**, from the tile editor's *Meta-tiles*
  list or from the meta-tile's own *Attached to* list. A map cannot place a
  meta its tileset does not have, so every map drawn with the tileset follows:
  after a confirm naming them, an open map drops it as one undoable edit and a
  closed one is rewritten. Its tiles stay in the tileset as art, and a baked
  copy leaves its cells in the grid. From the meta's editor the tileset is
  saved straight away — with every open map that had nothing else unsaved, so
  the files the build reads agree — unless it already had unsaved edits of its
  own.

#### Changed

- **One kind of pattern meta-tile.** A `.meta-tiles.json` is always the kind
  that owns its pixels and is attached to tilesets; the older kind made of one
  tileset's tile numbers is gone, with its editor path, the *Make it
  independent* conversion and placing an attached animation inside a meta. A
  file from before opens as a blank meta at its own size.
- **A pattern map's `_DrawPlacements()` takes no frames array.** Every live
  placement draws from the map's own `_MetaCells`, and an animated meta-tile
  animates in place through the tileset's `_Animate()`. Bitmap and SCREEN 3
  maps keep `_DrawPlacements(frames, …)`: a `.meta-btiles.json` still redraws
  its frames per copy.
- The meta-tile editor is the `.meta-btiles.json` editor only.

## [0.2.1] - 2026-10-13

### Meta-tiles as their own entities, and maps indexed by them

A meta-tile now owns its pixels, the way an animation does, and is attached to
tilesets rather than made of one tileset's tiles. Maps built from meta-tiles can
store them one byte each.

#### Added

- **Meta-tiles that own their pixels** (`.meta-tiles.json` version 3, what the
  Resources panel now creates). Poses, see-through cells and eight flags live in
  the file, edited with the animation editor's canvas and pose strip plus a
  see-through tool and flag squares, at any size up to 16×16 tiles. One pose is
  a still meta; more, and it animates.
- **Attaching** a meta-tile to a tileset (the tile editor's *Meta-tiles* panel,
  or placing it on a map) gives it tiles there: still cells share any identical
  art, see-through cells are skipped, and the cells that change between poses
  get a window the tileset's `_Animate()` rewrites — every copy animates in
  step, on screen or not, for nothing per copy, and only what moves costs VRAM
  writes. The same meta can be attached to several tilesets.
- The tileset's header states what is attached: `G_<TILESET>_METAS`,
  `G_<TILESET>_META_<NAME>`, `_MetaInfo` and `_MetaCells`, and with helpers on,
  `_DrawMeta(meta, x, y)`. An animated meta is an animation there too, with its
  own `_ANIM_<NAME>` for `_AnimSetActive`/`_AnimRestart`/`_AnimGetFrame`.
- **Indexed layers.** A map layer can be indexed: meta-tiles only, any mix of
  sizes, never overlapping, exported as one byte per meta-tile in reading order
  — a screen of 2×2 metas is 192 bytes instead of 768. With helpers on,
  `_Expand(layer, tiles, objects)` writes it into a tile map in RAM over
  whatever is there (so layers compose), and optionally which object covers
  each cell. Animated meta-tiles keep animating, including ones a scrolling view
  reaches later. Booted in openMSX: a 64-wide level of mixed-size metas, both
  torches animating before and after the view scrolls.
- **Make it independent** converts an older meta-tile in place: its art is
  copied into the file and it stays attached to its tileset at the same tiles,
  so every map keeps drawing what it drew.

#### Changed

- A map that places meta-tiles now re-exports when its tileset changes, since a
  meta's tiles are resolved there.
- An attached meta-tile's tiles are kept by *Remove unused tiles*, and never
  merged into look-alikes.
- `docs/resources.md` no longer describes the meta-tile *set* model, which was
  removed before 0.1.

### Added

- **`g_Tiles_AnimRestart(anim)`** starts one animation over from its first
  pose — shown at once — leaving the others where they are. It is what replays
  a play-once animation (a door, a chest) when its event comes round again;
  `_AnimReset()` still restarts them all.
- **`g_Tiles_AnimGetFrame(anim)`** reads which pose an animation is showing, so
  the game can time a sound or a hitbox to it, and the tileset header gains
  `G_<TILESET>_ANIM_<NAME>_FRAMES` to compare it with. Booted in openMSX: a
  restarted play-once door replays 0 → 1 → 2 while a looping coin keeps its
  phase, and both reads match the pattern in VRAM.

## [0.2.0] - 2026-10-13

### Animated tiles

An animation is now a resource of its own — `*.anim-tiles.json` — that you
attach to a tileset instead of building out of a block and hand-written C.

#### Added

- **The animation editor.** Paint each pose (the tile editor's own colour
  rules), set how many frames each is held, loop / ping-pong / play-once, and
  watch a preview that steps exactly as the game will. It shows what a step
  costs in VRAM and which tilesets it is attached to.
- **Attach and detach, in the tile editor's Animations panel.** Select the tile
  your map cells use and attach: that tile shows the first pose and every cell
  drawing it animates. The other poses live in the animation, not in the
  tileset, so they no longer cost tileset slots. Detaching leaves the first
  pose behind as an ordinary tile. Animated tiles are marked in the grid and
  refuse edits there — edit the animation instead.
- **Make animation from a block**, for projects that animated by hand: select
  the block of poses, say how big a pose is and how long it is held, and the
  animation file is written and attached at the tile you type.
- **`g_Tiles_AnimReset()` / `g_Tiles_Animate()` / `g_Tiles_AnimSetActive()`**,
  generated for a tileset with animations attached and *Export ready-made C*
  on. A step writes VRAM only when a pose changes; it copies colours only when
  the poses differ in colour (so per-third recolouring survives), writes only
  its own bank for a bank's own tiles, and handles SCREEN 1's single pattern
  table. Each write path is built against the real MSXgl in the test suite.
- **Animated meta-tiles, through an animation.** The meta editor's *Animated
  tiles* section points cells at an attached animation, in every frame. Every
  copy of the meta then animates with the tileset's `_Animate()` — baked
  placements included — at no cost per copy; the meta's own frames still
  animate each copy separately. Booted in openMSX, a live and a baked placement
  both show the animation's tiles while their patterns change.
- **`demo_msx1` uses it.** The coin spin is `res/coin.anim-tiles.json` attached
  at tile 6; `SpinCoins()` and its timers are gone, the four pose tiles are
  freed (68 → 64), and `T_TRANS` is read from a `trans` block instead of the
  literal 39. Booted in openMSX, the coin's VRAM and the screen are identical
  to the old build, frame for frame.

#### Fixed

- **A map's header kept a meta-tile's old size or frame count** when only the
  meta had changed: the export skip compared the map's own file and nothing
  else. It now checks every file a resource mirrors.
- **Painting could adopt an animated tile as still art**, and the map's *Edit
  tile* mode could rewrite one in place (lost at the next export). Every
  allocator now skips animation windows, and painting over an animated cell
  gives it a still tile of its own, saying so.

### Fixed

- **The agent guide's tile-animation example copied the pattern but not the
  colours.** In SCREEN 2/4 a tile's colours live in their own table, so a pose
  in different colours showed its shape in the previous pose's colours. The
  example now copies both (`VDP_LoadColor_GM2`, and `VDP_LoadBankColor_GM2` on a
  banked tileset), says when the colour copy can be skipped and what it
  overwrites, and covers SCREEN 1, which has one pattern table and no per-tile
  colours. New projects pick this up in their generated `CLAUDE.md`/`AGENTS.md`;
  `demo_msx1` notes why its own coin spin copies patterns only.

## [0.1.2] - 2026-10-13

### Painting a tiled screen

A SCREEN 1/2/4 screen — a tileset plus a map — can now be painted in pixels,
not only stamped in cells: touching up an imported picture, editing part of
a hand-built map, or drawing one from scratch. No new document type and no
change to the export: a painted screen is still a `*.tiles.json` and a
`*.map.json`, emitted exactly as before.

#### Added

- **Paint mode in the map editor.** A *Tiles | Paint* toggle switches the
  map canvas to the tile editor's tools — pencil, line, rect, fill, spray —
  at dot resolution, left button for the row's ink and right for its paper.
  One drag is one undo step. Offered wherever the map draws from a pattern
  tileset; bitmap maps keep the screen editor.
- **Two ways to write, chosen per stroke.** *Fork tile* gives the stroke its
  own tiles (found-or-created in the tileset, one per changed cell) and
  leaves every other cell showing the old tile alone. *Edit tile* rewrites
  the tile in place, costs nothing and never runs out of tiles.
- **Bank-aware painting.** On a banked tileset a stroke reads from and
  allocates into the bank its row is drawn in, never the shared meta-tile
  region; a full bank refuses the whole stroke and names the bank. The
  sidebar shows the same budget readout the tile editor does.
- **New tiled screen…** (File menu, Resources panel) scaffolds a SCREEN 2
  tileset with tile 0 reserved and a 32×24 map over it, and opens the map
  ready to paint.
- **Switch to banked, once, at the 256-tile ceiling.** When a fork stroke on
  an unbanked 32×24 screen finds no slot left, the editor offers to repack
  the screen into three banks of 256. It refuses — and says why — on a map
  that is not 32×24, one with more than one layer, one that places
  meta-tiles, or a SCREEN 1 tileset. Declining is remembered for the session.
- **Remove unused tiles, and Recalculate.** The paint sidebar's *Tiles*
  section deletes the tiles nothing in the project draws with (every map and
  meta-tile over the tileset is checked, open or closed) and, with
  *Recalculate tiles*, merges tiles that draw the same pixels. Nothing on
  screen changes; other files drawn with the tileset are renumbered to match.
  On a banked screen the one button is *Rebuild banks*, which repacks the
  three banks from what the screen shows.
- **Import image… onto a tiled screen.** Converts a picture to the tileset's
  mode and places it on the active layer, reusing tiles the tileset already
  has. When it does not fit, it frees the tiles only the replaced cells used,
  and failing that offers to switch a 32×24 screen to banked.

#### Two things worth knowing before you use them

- **An *Edit tile* stroke changes that tile everywhere.** Every cell of
  every map and meta-tile drawn with the tileset that references the tile
  shows the new art — that is what makes "recolour every brick at once"
  possible, and it is also why *Fork tile* exists. Undo is as wide-reaching
  as the stroke was, and it is careful: a tile another editor has changed
  since is left alone rather than overwritten, and the status line says how
  many were skipped.
- **Switching to banked renumbers the tileset.** Every tile gets a new
  number, the tileset's named blocks and tile flags are cleared, and any
  *other* map or meta-tile drawn with that tileset shows wrong art until it
  is repainted — their files are not touched and nothing renumbers them for
  you. The stroke that hit the limit is not kept; draw it again afterwards.
  The prompt says all of this before you accept, and a tile-editor tab open
  on the same tileset starts its undo history over at that point so it
  cannot undo the switch out from under the map.
- **Removing or merging tiles restarts the map's undo history.** It
  renumbers the tileset, and the files that followed the renumbering cannot
  be taken back with it. The editor asks first. An image import is still an
  ordinary undo step, even when it had to free tiles to fit.

### SCREEN 2/4 tile banks

SCREEN 2 and SCREEN 4 have three 256-tile pattern banks, not one — a tileset
can now give each bank its own art at some of its indices, so a name-table
byte means different art in different thirds of the screen and a full
256×192 picture can use up to 768 distinct tiles instead of 256.

#### Added

- **Per-bank overrides on `*.tiles.json`.** The tile editor's new **Banks**
  panel is a tab per bank plus a budget readout ("bank 1: 180 + 48 shared =
  228 / 256") that spells out the arithmetic — a bank's own overrides and the
  shared meta-tile reservation both eat the same 256-tile ceiling — before a
  stroke hits it.
- **Importing a full 256×192 screen** now fills all three banks (deduping
  within each one, the way the unbanked path already dedupes within its
  single bank) and reports which bank, if any, ran out of room.
- **Export** adds `_Bank<n>_Patterns`/`_Bank<n>_Colors` for each bank that
  overrides anything (a bank with no art of its own emits no table),
  `_Shared_Patterns`/`_Shared_Colors` for the meta-tile region, and, with
  *Export ready-made C* on, a generated `_Load()`. **A banked tileset must
  never be loaded with `VDP_LoadPattern_GM2`/`VDP_LoadColor_GM2`** — those
  mirror into all three banks and are only correct for a tileset that isn't
  banked; call `_Load()` where it exists, or the same per-bank
  `VDP_LoadBankPattern_GM2`/`VDP_LoadBankColor_GM2` calls by hand where
  helpers are off.
- **A map against a banked tileset must be exactly 24 rows tall** (width is
  free); export refuses a taller one rather than drawing a bottom strip with
  no bank to read from.

#### Changed

- **A banked tileset's common tiles never renumber.** Deleting or reordering
  a common tile, and reserving tile 0 for meta-tile transparency, are refused
  once any bank has an override — a bank's own art is indexed by hardware
  position and does not follow a common-range renumber — and the meta
  editor's Compact reclaims only shared orphans there. This is the one
  restriction users of the feature will actually hit.
- **Known gap: software sprites and banked tilesets can collide.** A software
  sprite in SCREEN 1/2/4 reserves patterns 192–255 in every bank (its loader
  also uses `VDP_LoadPattern_GM2`, which mirrors). The shared meta-tile
  region is allocated from 255 down, so any banked tileset that has one
  overlaps that reservation the moment it's non-empty; a bank's own overrides
  collide too once they pass index 192. The budget readout does not warn
  about this yet, and there is no export-time validation for it — projects
  mixing the two should keep bank art and the shared region under index 192
  until that lands.

**Every tileset created before this release is untouched**: banking is
opt-in per index from the editor, `bankTiles` stays empty and export keeps
emitting exactly the tables it always did until a bank gets its first
override. Most projects will never see a bank at all.

### Fixed

- **Reserving tile 0 on a full tileset no longer loses a tile.** Shifting a
  256-tile bank up by one dropped the last tile's art and merged the two highest
  indices onto one. It now refuses and says why, as the bitmap path already did.
  `demo_msx1/res/intro.tiles.json` is a real 256-tile bank, so this was
  reachable.
- **A newly reserved tile 0 is blank.** The migration prepended a copy of the art
  it displaced, so until the next reload the in-memory bank held art in the index
  the canvas and the emitted `_Draw` both skip. Exported data was never affected —
  the export path normalizes on read.
- **Importing an image now keeps the picture, not just the tiles.** The
  conversion always computed which tile goes in which cell, then discarded it,
  so a SCREEN 1/2/4 import produced a tileset that could not be rearranged back
  into the image. Both import routes — the Import-image dialog and the tile
  editor's own import — now write a `.map.json` beside the tileset. Neither
  clobbers an existing one without saying so: the tile editor's import, a
  side effect of editing an already-open file, never overwrites one; the
  dialog's explicit "save as" asks first, since refusing outright would block
  the normal import-adjust-reimport workflow. A picture needing more than 256
  unique cells says how many it could not place.

### Any text file opens

- **Text is the editor's default, not an allowlist.** Shell scripts, batch
  files, `.txt`, `.yml`, `.ini`, `.gitignore`, `Makefile`, files with no
  extension — all of these used to land on "No editor registered for this file
  type yet", because the text editor was registered against seven hardcoded
  extensions. A specific editor still wins where one exists; everything that is
  not a known binary kind now opens as text.
- Only genuinely binary types (`.rom`, `.png`, `.wav`, `.exe`, archives, fonts)
  get nothing, and they say so instead of showing mojibake.
- Syntax highlighting added for shell, batch, PowerShell, YAML, TOML/INI, XML,
  HTML, CSS, JS/TS, Python and SQL. Missing from that list is not a gate — an
  unknown extension is `plaintext` and still opens.

### Application preferences

- **Preferences dialog** (File → Preferences…) for the editor and terminal font
  family and size. Changes apply to open editors and live terminals
  immediately, and persist with the rest of the application state.
- Font families are read from the system (`fc-list`, `system_profiler`,
  PowerShell). The control is a text field with those as suggestions, so a
  machine that cannot enumerate them is still fully usable — and a family blank
  means the theme's own rather than a pinned name that may not exist on the next
  machine.
- Built around a section list rather than one long form, so a future page of
  options is one entry plus one group on `Preferences`.
- Preferences are stored with the application (`state.json` in the user data
  directory), not with the project, so they follow the machine rather than the
  code. **Save** and **Cancel** say which is which: edits preview live and are
  written as you make them, and Cancel — like Escape or clicking away — puts
  back what you had when you opened the dialog.

### Editors follow files changed outside the app

- An open editor now picks up edits made by something else — an agent working in
  the project, a `git checkout`, another tool. Wired for Monaco buffers and the
  shared tileset store.
- The app's own saves come back through the same watcher, so each document
  compares the incoming text against what it holds; identical means it was us.
  A content check rather than suppressing events around a save, which would be a
  race an agent writing mid-save falls straight through.
- **Unsaved work is never discarded.** A dirty buffer declines the reload and its
  tab dot turns red: the file and the buffer have diverged, and only the user can
  say which wins. Saving resolves it.
- Every resource editor is now covered — maps, meta-tiles, sprites, software
  sprites, screens, SFX, and both tileset kinds — not just text buffers. Each
  reuses its own `load()`, so a reloaded file gets the same fix-ups it would on
  open: a map re-reads its tileset, a screen its source image.

### Meta-tiles as authored objects

Design approved 2026-08-24 —
[`docs/superpowers/specs/2026-08-24-meta-tiles-design.md`](docs/superpowers/specs/2026-08-24-meta-tiles-design.md).
Stage 1 covers the pattern-mode tiled screens (SCREEN 1 / 2 / 4) and the map
editor; bitmap and multicolour modes follow in stage 2.

#### Added

- **One meta-tile per file.** `*.meta-tiles.json` is now a single meta-tile with
  its own size in tiles, its own animation frames, and its own eight gameplay
  flag bits — rather than a set of identically-sized metas.
- **Direct pixel editing** in the meta-tile editor: pencil, line, rectangle,
  fill, spray (a deterministic Bayer dither with a density slider), erase and
  colour picker, over the fixed MSX1 palette or the tileset's SCREEN 4 palette.
- **Animation with onion skin** — a frame filmstrip, playback, and a
  previous-frame ghost, in the manner of the sprite editor.
- **Meta-tile placements on maps.** A map records hand-painted tiles *and*
  placed meta-tiles. Placements are live references by default, so editing a
  meta updates every map that placed it; a per-placement **Bake** flag writes
  frame 0 into the tile grid instead, for static scenery that should cost
  nothing at runtime.
- **A split map sidebar** — tiles from the tileset above, meta-tiles below.
- **`reserveTile0`**, an opt-in flag on `*.tiles.json`. When set, tile 0 is
  locked blank, renders as a checkerboard, and is skipped when a meta is drawn,
  which is what makes meta-tile transparency possible. Off for every existing
  tileset, so no project changes behaviour without being migrated deliberately.
- **Exported C for both** — a meta's frame table with `_META_W` / `_META_H` /
  `_CELLS` / `_FRAMES` / `_FLAGS` and an opt-in `_Draw(x, y, frame)`; a map's
  placement table with `_METAS`, `_PLACEMENTS`, a `#define` per meta and its
  mirrored flags, and an opt-in `_DrawPlacements(frames)`. Both write each row
  as runs of non-transparent cells through MSXgl's own `VDP_WriteLayout_GM2`,
  because a transparent cell is a *skipped* write.
- **`fillPoints` takes a width and height**, so the meta canvas can flood a
  picture rather than a single 8×8 cell. Defaults to today's behaviour.

### Meta-tiles in bitmap and multicolour modes (stage 2)

#### Added

- **Bitmap meta-tiles are painted and placed like pattern ones.** A
  `*.meta-btiles.json` over a `*.btiles.json` gets the same canvas, frames,
  onion skin and map placement. No pixel is ever dropped — a bitmap mode has no
  per-row colour limit — and the cell grid follows the tileset's own tile size
  rather than a fixed 8×8.
- **Two kinds of transparency, which compose.** A cell holding tile 0 is not
  blitted (`reserveTile0` now exists on `*.btiles.json` too); and where the
  tileset nominates **colour 0** as transparent, cells blit through `LMMM` with
  `VDP_OP_TIMP` so colour-0 pixels inside a cell show through as well. Only
  colour 0 — the V9938 hardwires TIMP to it — and any other index gets an opaque
  `HMMM` with a header comment explaining why.
- **`MetaRef.masked`**, mirrored onto the map so its placement runtime can pick
  the blit per meta; one map may place both kinds.

#### Changed

- SCREEN 3 splits by tile size. Its 2×2 form is a name-table map, so meta-tiles
  place there through the pattern path unchanged. Any other sc3 tile size blits
  and an MSX1 has no command engine, so placements on those maps are reported in
  the Problems panel instead of exported as V9938 calls that link and do nothing.

### Tile editor

#### Changed

- **Left click paints the row's ink with the selected colour, right click its
  paper** — the same model as the meta-tile editor. The buttons used to assign a
  pixel to whichever colours the row *already* held, ignoring the palette
  entirely, so choosing a colour and drawing appeared to do nothing. A role
  always has somewhere to go, so a third colour now replaces one of the two
  rather than raising a conflict popover per pixel.

#### Fixed

- **Deleting a multi-tile selection** removes every tile in it, behind a single
  confirmation and as one undo step. It deleted only the active tile before, one
  prompt at a time. Removal is ordered highest-first and the per-step mappings
  compose into one, because each removal renumbers the tiles above it — so the
  maps and blocks drawn with the tileset replay a single renumbering rather than
  one per tile.

## Stage 1

#### Changed

- A stroke resolves against the tileset **once, on release**, rather than per
  pointer sample — a drag no longer mints a tile for every intermediate shape it
  passed through — and counts as one undo step.
- **Saving reclaims** the tiles the session created and stopped using, so
  experiments do not reach the file. The Compact button does it on demand.
- Painting a meta-tile now writes tiles into the referenced `*.tiles.json`
  **copy-on-write**: the edited pattern is deduplicated against the bank and
  appended only if new. Existing tiles are never modified in place and existing
  indices never shift, so painting a meta cannot corrupt a map. A manual
  **Compact unused tiles** command reclaims tiles left orphaned by undo.
- The tileset is held in a single Pinia store keyed by path, shared by the tile
  editor and every meta-tile editor, so the same `*.tiles.json` open in two tabs
  is one document rather than two copies that overwrite each other.
- SCREEN 1 meta-tiles constrain the palette to the two colours in force for the
  current tile's group, with an explicit command to change that group's pair.

#### Removed

- The meta-tile **set** model, one release old and unused by any project: a map
  is no longer "all tiles or all metas". `MapDoc.meta` and the meta-map
  expansion helpers (`_ExpandRow`, `_ExpandToRAM`, the meta `_DrawView` and
  `_DrawRow`) are gone, replaced by the placement table above.

## [0.1.1]

Initial versions. Changes before this changelog existed are in the git history.
