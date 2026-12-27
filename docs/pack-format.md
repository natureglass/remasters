# Pack format, version 1

A remaster is a zip with a `pack.json` and its pictures and music. The Studio writes it for you; this page is for people who want to build their own tools. `checkPack` in `app/hd/pack.js` is the exact definition.

A pack only changes what you see and hear. It can't contain scripts, and it never contains original graphics: the game's art is recognised by fingerprints.

```json
{
  "format": 1,
  "id": "my-game-my-remaster", "name": "My remaster", "version": "1.0.0",
  "game": "MY GAME", "author": "Me", "licence": "CC BY 4.0", "style": "Faithful", "credits": "",
  "scale": 4,
  "coverage": 42,
  "roms": [{ "label": "Europe, Rev A", "sha256": "64 hex digits" }],
  "objects": [], "scenes": [], "tiles": {}, "music": []
}
```

- **scale**: how many HD pixels stand for one game pixel, 1 to 8.
- **roms**: the versions it was made for. The hash is taken after bringing the dump to one layout (no header, not interleaved, not byte-swapped). On another revision the art still works, but rules that read memory are off.
- Files live in `img/` (PNG or WebP) and `music/` (OGG, MP3, M4A or WAV).

## objects

```json
{
  "id": "hero", "name": "Hero",
  "frames": [{
    "pieces": [["a91f0c2be4417d05", 4, 4, 0, 0, 0]],
    "size": [48, 48], "at": [-8, -8],
    "colors": [null, "a02233", "..."],
    "hd": [["img/hero.webp", 0, 0, 256, 256]],
    "ticks": 6, "loop": false
  }]
}
```

- **pieces**: the hardware sprites that make up this frame: fingerprint, width and height in tiles, x and y in the frame, flips (1 horizontal, 2 vertical). All must be present, except those that would be off the screen. Mirrored frames are recognised by themselves.
- **size**: of the original frame, in game pixels. **at**: where the top left of the HD picture goes. Negative values give room for glow and flowing hair.
- **colors**: the 16 palette colours the art was made for, `null` when unused. When the game fades, flashes or tints the palette, the same change is applied to the HD art. Two frames with the same pieces and other colors are variants; the nearest one is used.
- **hd**: one or more pictures: file, x, y, width, height. Several are spread over **ticks** game frames. If the game moves on earlier, the picture does too. With **loop** they repeat.

## scenes

A whole area as one picture. `map` has `w * h` entries, each `tile * 4 + flips` pointing into `tiles`, `-1` for places that were never seen and `-2` for places that change during the game. The player finds the screen on this map by comparing tiles, so no level data is needed. `plane` is `A` (near), `B` (far) or `W` (fixed panel). `colors` has all four palettes. `scale` may be lower than the pack's for very large areas.

## tiles

Single 8 by 8 pieces, for text and animated spots: `list` holds fingerprint, x and y on the sheet, and an index into `colors`. On a `-2` spot they are drawn over the scene's picture.

## music

```json
{ "name": "Level 1", "file": "music/level1.ogg", "when": { "ram": "F600", "size": 1, "op": "==", "value": 5 }, "mute": ["fm1", "fm2"], "volume": 1, "loop": true }
```

`when` compares a byte or a big-endian word in the console's 64 KB of work memory. Several rules can be given as a list; all must hold. Objects and scenes accept `when` too. Channels: `fm1` to `fm6`, `psg1` to `psg3`, `noise`.

## Fingerprints

See `hash_tile` in `core/capture.inc` for one tile and `blockHash` in `app/capture.js` for a sprite. They depend on the pixels only, not on where the game keeps them, so compressed and streamed graphics work.
