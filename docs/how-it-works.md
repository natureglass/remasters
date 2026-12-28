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

## Known limits

- Games that draw characters into the background instead of using sprites can't have them replaced as objects.
- Interlaced screens (for example the two-player mode of Sonic 2) and 8-bit games show the original picture.
- If a game rewrites tile memory more than four times within one frame, that frame shows the original.
- Shadow and highlight effects apply to HD art, but HD art can't create them.
- HD objects ignore the console's limit on sprites per line, so they don't flicker.

## Phones

Devices with a touch screen as their main input get the player only, in dark colours (`@media (pointer: coarse)` in `style.css`, `phone` in `main.js`). Opening a game shows the player (`enter` in `main.js`), which covers the page by itself and so works in browsers without a full screen of their own. The controller is drawn in `index.html` and read in `input.js`. X Y Z show when the ROM's header says that it supports the pad with six buttons, or when somebody switches them on.
