# Remasters

Play your own Mega Drive (Genesis) games in the browser and switch between the original and an HD remaster at any moment, even mid-jump. Make remasters in the built-in Studio.

**[remasters.amidar.dev](https://remasters.amidar.dev)**

![Original on the left, HD on the right, from the same running game](demo/screenshot.png)

- **Your ROMs stay with you.** They are read on your device and never uploaded.
- **Remasters are data only:** pictures, music and a JSON file. No scripts, no original graphics.
- **Several remasters per game.** Pick one, or stack them so one fills the gaps of another.
- **A Studio that explores for you.** It plays the game by itself, finds characters, animations and levels, and shows how much of the game that is. Or play yourself: everything that comes by is collected.
- **Paint the parts that matter first.** Everything comes on square sheets, the most visible ones first, with ready prompts for image generators such as Nano Banana. Drop the results back in any order. Add in-between pictures for smoother animation, and new music.
- **Build on each other's work.** Share what you found as a starter, without any graphics, and the next person can begin painting at once.

Approved remasters live in [remasters-packs](https://github.com/natureglass/remasters-packs).

**New here?** The [guide](https://remasters.amidar.dev/guide.html) shows every step of making a remaster, from opening a game to sharing the result.

## Run it

There is nothing to build. Serve the folder with any web server:

```
python3 -m http.server
```

## Work on it

```
npm test                       # the main checks, needs only Node 22
python3 tests/browser.py       # the renderer in a real browser (pip install playwright)
python3 tests/walkthrough.py   # uses the site like a person would (also opencv-python)
sh core/build.sh               # rebuilds app/core.wasm (pip install ziglang==0.17.1)
sh tools/make_demo.sh          # rebuilds the demo remaster
```

[How it works](docs/how-it-works.md), [the pack format](docs/pack-format.md), [exploring, sheets and starters](docs/starters.md) and [putting it online](docs/publish.md).

## Licence

The code is MIT. The emulator core is not: Genesis Plus GX may not be sold or used commercially, and that carries over to the site as a whole. See [LICENSE](LICENSE).

Not connected to Sega. Only use games you have the right to play.
