# Audio

Everything you hear is made from the sources in this folder. `build.py` renders it into `public/audio/` and writes `public/js/audioManifest.js`; both are committed, so nobody needs these tools to run or deploy the site.

| File | What |
|---|---|
| `songs/*.music.js` | Eight original loops in [Walzer](https://github.com/DominikScholz/walzer) code: the menu and one per game |
| `effects.py` | Sixty effects (counting each game's own version of a sound), written as synthesis layers with no recordings; with their variants, 106 files |
| `build.py` | Renders, levels, checks for clipping, encodes, and writes the manifest and a listening page |

## Plan

Made before any sound, following the audio-planning step in [AI Prompts For Game Development](https://github.com/Glitch-Gaming-Platform/AI-Prompts-For-Game-Development): list what the mechanics, the interface and progression need, then fill only that list.

| Where | Song and key | Tense layer joins when | Material of the effects |
|---|---|---|---|
| Menu | After Hours, C minor, 84 bpm | none | cabinet buttons, coin, a cabinet waking |
| Tetris | Stacking Up, A minor, 124 | the stack climbs or the level rises | wooden blocks, marimba |
| Alien Shooter | Low Orbit, E Phrygian, 138 | the swarm closes in | electricity, debris |
| Chess | Long Think, D Dorian, 66 | the game goes on, or a check | boxwood on a board |
| Tidewall | Ahead of the Water, D minor, 112 | the tide nears the wall | clay, water, horn |
| Glide Hockey | Hot Puck, F minor, 112 | long rallies and close scores | hard plastic, brass |
| Signwright | Tube Bender, G Lydian, 92 | none, so there is time to think | glass tube, transformer |
| Quarter Turn | Lamplight, E minor, 72 | each lamp lit | stone, brass gears, struck glass |

Pitched effects are in the key of the song they play over. Sounds heard many times a minute are short, quiet and come in three or four variants.

## How it plays

- `public/js/sound.js` looks for an effect in the game's own bank, then in `ui`, then synthesises it.
- `public/js/songs.js` loops the song. Six of the eight have a second layer, started on the same sample and faded by intensity; the menu and Signwright have one layer. If a song is slow or cannot load, `public/js/music.js` plays a synthesised stand-in.
- A file that fails is asked for again after 5, 10, 20 seconds and so on, without reloading the others.
- Each song file holds the loop plus the first half second again, and loops from 0.2 s, so what an MP3 decoder adds at the ends is never heard.
- Files sit at -18 LUFS with both layers playing (the two single-layer songs about 4 dB lower) and the levels in `sound.js` bring them up, ahead of a limiter.

## Rebuild

```sh
git clone https://github.com/DominikScholz/walzer && (cd walzer && git checkout 45fb9de && npm ci)
python build.py --walzer ./walzer --sfx-skill PATH_TO_SOUND_EFFECTS_SKILL --ffmpeg ffmpeg --work /tmp/arcade-audio
```

`effects.py` uses the `sfxkit` module of the `sound-effects` agent skill. That skill is not part of this repository and has no public release to pin, so **the effects cannot be rebuilt from this repository alone**. The songs can.

The committed files were made with Walzer `45fb9de`, `sound-effects` 0.2.0, Python 3.11.15, NumPy 2.4.6, Node 26.15.1 and the ffmpeg 9.0.2 build from `imageio-ffmpeg`, on x86-64 Linux. A second complete build with those same tools on the same machine matched all 120 files byte for byte. Nobody has checked other versions or machines; expect the same sound there, not the same hashes. To compare, rebuild and run `git status`.

## Licences

Songs use only sounds bundled with Walzer under CC0, the Unlicense or MIT. The notices are in `public/audio/CREDITS.txt`, which ships with the site. Do not add `samples()` calls or drum machine banks: those packs publish no usable licence.
