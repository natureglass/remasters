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
- **area** (optional): the parts of the screen that the game uses, up to 8. See [below](#area).
- **cpu** (optional): how fast the main processor of the console runs in HD and Compare, from 1.1 to 2 in steps of 0.1. For games that slow down when a lot goes on. Without it, or with Less slowdown switched off by the player, the game runs as on the console. Classic always does. Only on the exact ROMs in `roms`, and only when this remaster is the first one that is on. See [how it works](how-it-works.md#slowdown).
- Files live in `img/` (PNG or WebP) and `music/` (OGG, MP3, M4A or WAV).

## area

```json
"area": [
  { "of": [320, 224], "show": [0, 0, 320, 200] },
  { "of": [320, 224], "show": [0, 12, 320, 200] }
]
```

For games that leave part of the screen empty. **of** is the size of the picture that this is about, and **show** the part that is used: x, y, width and height, in game pixels. The player takes the area whose outside is empty (one colour). When the game draws outside of all of them, the whole picture is shown, fitted into the same frame. With `"always": true` an area also stays then, for games that leave rubbish at an edge. The pixels keep their shape, so a lower area gives a wider screen. It counts for Classic and Compare as well while the remaster is on, and only for the exact ROMs in `roms`.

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

## effects

Particles that go with a sprite: they are drawn by the player and need no pictures.

```json
{ "object": ["fireball 1-4", "flash"], "effect": "explosion", "size": 1.2, "time": 50, "colors": ["fff6cf", "ff9126", "6d1d0b"], "hide": true }
```

- **object**: the id of an object, or a list. `"hero 1-4"` means its first four frames, `"hero 3"` only the third. Everything in one list counts as one event, so a flash that turns into a fireball gives a single explosion.
- **effect**: `explosion`, `trail`, `flame` or `glow`.
- **on**, for an explosion: `appear` (when the sprite shows up, the default) or `gone` (when it disappears, but not when it leaves the screen).
- **size**: 1 is about as large as the sprite. **time**: how long it lasts, in game frames. For a glow, how fast it pulses. **strength**: how bright a glow is, 0 to 2.
- **angle**, for a trail: which way it always leaves the sprite. For an engine, use a flame. 0 is up, 90 right, 180 down. Without it, the trail goes against the direction of flight. With `"smoke": false` it is only a flame. **rough**, for a trail: 1 is a wild fire (the default), 0 an even streak of light, which suits small things such as bullets.
- For a **flame**: **angle** (0 up, 90 right, 180 down; 180 without it) is the way it goes on the picture as it is in `pieces`. When the game flips the sprite, the flame is flipped along. **long** and **wide** are its size in pixels of the game, **rough** how much it flickers (0 to 1, 0.5 without it), and **bend** how much it leans back when its object moves (0 to 1, 0.15 without it; 0 is stiff). A trail stays behind in the air, a flame stays on its object.
- **x** and **y**: move the effect, in pixels of the game. Without them it comes from the middle of what is drawn in the sprite. To the right and down are positive, and a flipped sprite flips them too.
- **colors**: hot, middle and cool. **hide**: don't show the sprite itself.

An object that is only there for its effect needs no `hd` in its frames: the game's own sprite stays, or the art of a remaster further down when several are in use. Effects are drawn on the layer of their sprite, so scenery in front stays in front. They follow the frame counter of the game, so they stop when the game does. When there are more than the device can take, the oldest go first.

## scenes

List backgrounds in the order of the game. The player gets the next ones in the list ready before they are needed. The Studio does this by itself.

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
