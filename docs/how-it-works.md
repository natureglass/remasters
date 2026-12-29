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

## Smooth motion

Many games move things every second or third frame only. Xenon 2 does it every third: a bullet stands still for three frames and then jumps 9 pixels. In HD such things glide (`app/motion.js`).

- **Looking ahead.** Once a frame is on its way to the page, the worker copies the machine (`mark`), plays 6 frames with the buttons that are pressed now, notes where every sprite and every line of both layers goes, and puts the machine back (`recall`). Nothing of that reaches the game, its sound or the recording. It takes about 5 ms, and is done again when the next moves are no longer in sight, or when other buttons are pressed.
- **On its way.** For each sprite and layer, `Motion` knows how long ago it moved and when and where it moves next, so it is drawn that far along. When the next frame shows it at its new place, it is already there. The controls get no delay, because the game itself isn't held back.
- **Who is who.** Sprites are followed from frame to frame by size, place, order and the way they moved before. An object goes as one, the way most of its sprites go. Something that appears, or moves more than 32 pixels, is not smoothed. Poses change as in the original.
- **Drawing.** Sprites and HD pictures are shifted, effects follow the smoothed place, and each line of a layer is read a bit further on. At the edge of the screen that repeats a line for one or two frames.
- **Off by itself.** Games that move everything on every frame need none of this, and then it looks ahead only now and then. On a device that is too slow it switches itself off. A paused picture and Classic show everything in its exact place.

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
