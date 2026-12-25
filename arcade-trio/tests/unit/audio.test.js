import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, globSync, readFileSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { SOUND_NAMES } from "../../public/js/sound.js";
import { SONGS, EFFECTS } from "../../public/js/audioManifest.js";
import { THEMES } from "../../public/js/music.js";
import { highLayerGain } from "../../public/js/songs.js";

const root = new URL("../../", import.meta.url).pathname;
const publicFile = (url) => `${root}public${url.split("?")[0]}`;
const viewSources = globSync("public/{js,games}/**/*.js", { cwd: root }).map((file) => [file, readFileSync(root + file, "utf8")]);
const manifestUrls = [
  ...Object.values(SONGS).flatMap((song) => [song.base, song.high].filter(Boolean)),
  ...Object.values(EFFECTS).flatMap((bank) => Object.values(bank).flat())
];

test("every sound a view asks for exists", () => {
  const known = new Set(SOUND_NAMES);
  const asked = new Set();
  for (const [file, source] of viewSources) {
    for (const [, args] of source.matchAll(/(?:sound\??\.play|playSound|playSfx)\(([^)]*)\)/g)) {
      // Quoted names inside the call; comparisons such as mode === "duo" are not names.
      for (const [, name] of args.replace(/===\s*"[^"]*"/g, "").matchAll(/"([^"]+)"/g)) {
        assert.ok(known.has(name), `${file} plays unknown sound "${name}"`);
        asked.add(name);
      }
    }
  }
  assert.ok(asked.size > 20, `only found ${asked.size} names; has the call shape changed?`);
});

test("every designed effect is a sound the game can ask for", () => {
  for (const [bank, effects] of Object.entries(EFFECTS)) {
    assert.ok(bank === "ui" || SONGS[bank], `bank ${bank} belongs to no game`);
    for (const name of Object.keys(effects)) assert.ok(SOUND_NAMES.includes(name), `${bank}_${name}`);
  }
});

test("the menu and each game have a song and a synthesised stand-in", () => {
  assert.deepEqual(Object.keys(SONGS).sort(), Object.keys(THEMES).sort());
  assert.ok(SONGS.hub);
});

test("audio files exist, match their cache hash and stay within budget", () => {
  let total = 0;
  for (const url of manifestUrls) {
    const file = publicFile(url);
    assert.ok(existsSync(file), url);
    const digest = createHash("sha256").update(readFileSync(file)).digest("hex").slice(0, 10);
    assert.equal(url.split("?v=")[1], digest, `${url} is stale: run audio/build.py`);
    total += statSync(file).size;
  }
  assert.equal(globSync("public/audio/{music,sfx}/*", { cwd: root }).length, manifestUrls.length, "no orphaned files");
  assert.ok(total < 12e6, `${total} bytes`);
});

test("the tense layer is silent at rest, full under pressure and never jumps", () => {
  assert.equal(highLayerGain(0), 0);
  assert.equal(highLayerGain(1), 1);
  for (let x = 0; x < 1; x += 0.01) {
    const step = highLayerGain(x + 0.01) - highLayerGain(x);
    assert.ok(step >= 0 && step < 0.05);
  }
});
