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

## Display area

Some games leave part of the screen empty. In Xenon 2 that is 24 lines below the levels, and 12 lines above and below on other screens. `app/area.js` counts the empty borders over many pictures (`Borders`): a real bar is always just as high, while a dark corner of a level is not. The Studio does this while it replays the official sheets, or in the background for a project that has recordings already. The result goes into the remaster as [`area`](pack-format.md#area). In the player, `Area` checks every picture. It moves to another area after 3 frames, and leaves the whole picture after 12.

## Slowdown

When a lot goes on, some games need more time than there is between two moves, and slow down. A remaster can ask for a faster main processor ([`cpu`](pack-format.md)). The core has this built in (`M68K_OVERCLOCK_SHIFT` in `core/build.sh`): every instruction takes less time, while the picture, the sound and the other processor keep theirs. At speed 1 it is the same emulator, to the byte.

- **In the player.** `Engine.speed` decides, and the worker gets it with every frame: `cpu` of the first remaster in HD and Compare, 1 in Classic. A reset or a saved game doesn't change it.
- **The sign.** While the speed is above 1, `CPU 1.4x` stands beside the volume (`1.4x` in the bar on a phone).
- **In recordings.** A piece that was played at another speed says so (`clock`), and is replayed at that speed, also in starters. Exploring by itself always happens at speed 1, and so does playing in the Studio, unless somebody tries out a speed under Finish.
- **Finding the speed.** `app/studio/pace.js` plays about 160 moments of the recordings again, 90 frames each, at speed 1 and 2, and counts how often sprites move. Where they move more often at 2, the processor was holding the game back. For those it tries every speed, and suggests the lowest one that brings 95% of the gain. A game that gets faster nearly everywhere may have no pace of its own, and then there is only a warning.
- **The catch.** A slow moment on the console is also an easier one. Without the slowdown it is as fast as the rest of the game.

## Smooth pixels

Whatever has no painted art yet is enlarged with clean lines instead of blocks, so a half-finished remaster still looks like one thing. Games without a remaster get the same in HD.

- **First at its own size.** The layers A, B and the window go into one small texture, all original sprites into another. That costs next to nothing, and saves looking up tiles again and again.
- **Then the lines.** For every pixel on the screen, `redraw` in `compositor.js` looks at the 5 by 5 original pixels around it. Where the colours show that a line runs across a corner, that corner gets the colour from the other side, along a line of 45 degrees or a flatter or steeper one. Colours that are nearly the same flow into each other. Spots where all nine nearest pixels are equal are skipped.
- **It fits in.** This happens while drawing, not to the finished picture. So smooth motion, line scrolling, priorities and HD art on top work as before, and it needs no preparation per game. A sprite also looks at the sprites next to it, because large things are made of several.
- **Only where it matters.** Before the picture is drawn, every pixel of the layers gets a mark that tells whether it looks like all of its neighbours. Most do, and those are copied as they are.
- **Classic never does this.** For slow devices, see [Slow devices](#slow-devices).

## Smooth motion

Many games move things every second or third frame only. Xenon 2 does it every third: a bullet stands still for three frames and then jumps 9 pixels. In HD such things glide (`app/motion.js`).

- **Looking ahead.** Once a frame is on its way to the page, the worker copies the machine (`mark`), plays 6 frames with the buttons that are pressed now, notes where every sprite and every line of both layers goes, and puts the machine back (`recall`). Nothing of that reaches the game, its sound or the recording. It takes about 5 ms, and is done again when the next moves are no longer in sight, or when other buttons are pressed.
- **On its way.** For each sprite and layer, `Motion` knows how long ago it moved and when and where it moves next, so it is drawn that far along. When the next frame shows it at its new place, it is already there. The controls get no delay, because the game itself isn't held back.
- **Who is who.** Things that look the same are easily mixed up: the balls of a worm in Xenon 2 are 4 pixels apart and move 5, so each lands next to the old place of another one. So `match` lines up the whole lists of two frames: sprites keep their order, go on the way and in the rhythm they went, and rarely appear or vanish in the middle of the screen. For games that shuffle their sprites on every frame it takes the nearest ones. Something that appears, or moves more than 32 pixels, is not smoothed.
- **Poses.** They change as in the original. When a new pose has another size or hangs at another place, the move after it tells whether the thing really turned. An object goes as one, the way most of it goes by size, and small parts that ride on something much larger, like flickering flames under a ship, go exactly along with it.
- **Drawing.** Sprites and HD pictures are shifted, effects follow the smoothed place, and each line of a layer is read a bit further on. At the edge of the screen that repeats a line for one or two frames.
- **Off by itself.** Games that move everything on every frame need none of this, and then it looks ahead only now and then. Some games scroll over a few pixels only and then draw their map one block further: 15 back means 1 on (`real`). When looking ahead takes too long (a median above 10 ms), it looks 4 frames ahead instead of 6, and then 3. Nearly everything still moves the same. A paused picture and Classic show everything in its exact place.

## Slow devices

The detail follows the size of the game on the screen: `fit` in `app/engine.js` never draws more pixels than the screen shows, and does it again when the window changes. When the device still can't keep up, `app/pace.js` changes one thing at a time:

1. Less detail: 4 pixels for one of the game, then 3.
2. The light version of the atmosphere: fewer small stars, no glitter, softer clouds.
3. Detail 2.
4. Only when it stays below about 34 pictures a second: smooth pixels, the atmosphere and smooth motion go off, in this order.

- **What the player switched on again stays on**, also on the next visit.
- **A test comes first.** Before every change it leaves the drawing out for twelve frames. If it is just as slow without it, the drawing isn't the reason: a screen or a battery saver that does 30 pictures a second, or a computer that is busy. Then nothing changes, and it takes longer every time before it tests again.
- **Loading doesn't count.** After starting, a new stage, another size of the window or a change, it waits before it judges again.

## Known limits

- Games that draw characters into the background instead of using sprites can't have them replaced as objects.
- Interlaced screens (for example the two-player mode of Sonic 2) and 8-bit games show the original picture.
- There is room for four copies of the tile memory per frame. When a game changes it more often, the last copy also takes changes to tile rows that weren't drawn yet, such as graphics for the next level. Only when a row is drawn, changed and drawn again after that does the frame show the original.
- Shadow and highlight effects apply to HD art, but HD art can't create them.
- HD objects ignore the console's limit on sprites per line, so they don't flicker.

## Effects

`app/hd/effects.js` follows the sprites that have an effect from frame to frame. Many games make sprites flicker, so one only counts as gone after four frames without it. Every particle is worked out from the frame it started at and a seed, without a simulation that has to keep running. `compositor.js` draws them in the same pass as the sprites, in the order of the hardware, with shapes made by the shader. The settings are in [the pack format](pack-format.md#effects).

A flame is a single shape instead of many particles, so it can't drift apart. It looks for the larger object that it sits on and keeps its place there (`ride`). Games make flames hop a few pixels to let them flicker, and that is evened out: the shader does the flickering. A flame that the game flips, for example when a ship brakes, goes out at one place and starts at the other.

In the Studio (`app/studio/effectpanel.js`), an effect remembers its frames by what is on them, so it stays with them when frames move to another object. To show an effect, the worker replays a recording up to a moment, keeps a snapshot of the console, and goes back to that snapshot again and again. New settings go straight to the matcher (`retune`), without loading any art.

## Atmosphere

`app/hd/atmosphere.js` holds both halves: the class that works out the state for a frame, and the shader code that draws it (`AIR_FS`). `compositor.js` has the empty background, the far layer, the near layer and the sprites as separate colours for every pixel, and hands them to `air()` before it puts them together. So the sky ends up behind the layers, fog between them, and enemies and shots stay on top of nearly everything. Only front fog touches sprites, and only a little.

- It knows nothing about a game. How fast the sky passes follows from the scroll registers of the far layer, smoothed, because games scroll in steps. When a game fades its colours, the atmosphere fades by the same amount.
- Clouds come from one texture that repeats without a seam, made once on the graphics chip.
- The shadow is the shape of the near layer at the size of the game, blurred in two passes.
- Light is added up on a grid of 40 by 30 from the particles of the effects, and blurred. That takes a small part of a millisecond.
- Lightning lights up its surroundings once per bolt and evenly, at least a second apart. Only the thin line flickers. Please keep it that way: fast flashes over a large area can cause seizures.
- Remasters without an atmosphere use a shader without any of this. Phones get a lighter version, and so do computers that can't keep up. If that isn't enough, it goes off by itself (see [Slow devices](#slow-devices)), except in the Studio.
- What is soft by nature (clouds, fog, beams, shadow and light) is drawn at half the detail first (`VEIL_FS`), and laid over the sharp picture. Stars, lightning, specks and glitter are sharp.
- Lines that are black from side to side count as empty, also when the game drew black blocks there, such as a score bar without a score (`blank`).

## Phones

Devices with a touch screen as their main input get the player only, in dark colours (`@media (pointer: coarse)` in `style.css`, `phone` in `main.js`). Opening a game shows the player (`enter` in `main.js`), which covers the page by itself and so works in browsers without a full screen of their own. The controller is drawn in `index.html` and read in `input.js`. X Y Z show when the ROM's header says that it supports the pad with six buttons, or when somebody switches them on.
