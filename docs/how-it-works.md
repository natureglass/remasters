# How it works

```
ROM -> emulator (worker) -> capture of every line -> matcher -> Three.js
                    \-> original picture ------------------------> classic view
```

1. `core/` is Genesis Plus GX, compiled to WebAssembly. For each line, `core/capture.inc` stores what the video chip used: tiles, scroll, sprites that were really drawn, palette and tile memory.
2. `app/hd/compositor.js` redraws the picture from that alone. Without a pack the result is identical to the emulator's, pixel for pixel. `npm test` and `tests/browser.py` prove it, on a real game and on `tests/stress`, a ROM that throws random scrolling, windows, shadows and mid-frame changes at it.
3. `app/hd/matcher.js` recognises objects, areas and tiles in the capture and tells the compositor which HD art to use instead.
4. The classic view is the emulator's own picture. Both views come from the same running game, so switching can't change anything.

The Studio (`app/studio/`) goes through everything that was played or explored (see [starters.md](starters.md)), works out which sprites belong together (they appear and move together), which frames follow each other, and stitches the backgrounds. `scan.js` does the analysis, `project.js` the sheets and packs, `ui.js` the panels.

`core.js` can save a moment exactly (`snap` and `restore`). An ordinary save state can't: the game goes on almost the same, but not quite. Without sound (`silent`) it runs half as fast again, and the game can't tell. `npm test` proves both.

## Backgrounds that are ready in time

Backgrounds are too large to keep all of them in graphics memory, and loading one takes up to a third of a second plus the download. A game shows a new stage only a few frames after the first sign of it. So the player works ahead:

- All pictures of a remaster are downloaded right after it opens and kept as they are, compressed.
- `app/hd/ahead.js` decides which backgrounds should be in graphics memory: small screens always, then what came next before on this device, other parts of the same level (their tiles are already in the console's memory), the next ones in the pack, and what was there last.
- `compositor.js` cuts backgrounds into squares of 341 pixels, 36 to a page of 2048 x 2048. A page takes 16 MB. Computers use up to 16 pages for backgrounds, phones 6.
- When a background is still late, the original shows and the art blends in over 9 frames.

## Known limits

- Games that draw characters into the background instead of using sprites can't have them replaced as objects.
- Interlaced screens (for example the two-player mode of Sonic 2) and 8-bit games show the original picture.
- There is room for four copies of the tile memory per frame. When a game changes it more often, the last copy also takes changes to tile rows that weren't drawn yet, such as graphics for the next level. Only when a row is drawn, changed and drawn again after that does the frame show the original.
- Shadow and highlight effects apply to HD art, but HD art can't create them.
- HD objects ignore the console's limit on sprites per line, so they don't flicker.

## Effects

`app/hd/effects.js` follows the sprites that have an effect from frame to frame. Many games make sprites flicker, so one only counts as gone after four frames without it. Every particle is worked out from the frame it started at and a seed, without a simulation that has to keep running. `compositor.js` draws them in the same pass as the sprites, in the order of the hardware, with shapes made by the shader. The settings are in [the pack format](pack-format.md#effects).

In the Studio (`app/studio/effectpanel.js`), an effect remembers its frames by what is on them, so it stays with them when frames move to another object. To show an effect, the worker replays a recording up to a moment, keeps a snapshot of the console, and goes back to that snapshot again and again. New settings go straight to the matcher (`retune`), without loading any art.

## Phones

Devices with a touch screen as their main input get the player only, in dark colours (`@media (pointer: coarse)` in `style.css`, `phone` in `main.js`). Opening a game shows the player (`enter` in `main.js`), which covers the page by itself and so works in browsers without a full screen of their own. The controller is drawn in `index.html` and read in `input.js`. X Y Z show when the ROM's header says that it supports the pad with six buttons, or when somebody switches them on.
