import assert from "node:assert/strict";

const DESKTOP = { viewport: { width: 1280, height: 800 } };
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const GAMES = ["tetris", "alien-shooter", "chess", "tidewall", "glide-hockey", "signwright", "quarter-turn"];
const THEME = { tetris: "tetris", "alien-shooter": "alien", chess: "chess", tidewall: "tidewall", "glide-hockey": "hockey", signwright: "signwright", "quarter-turn": "quarter" };
/** Quieter than this and a laptop speaker plays nothing you would notice. */
const AUDIBLE_DB = -32;
const button = (page) => page.locator('[data-action="toggle-mute"]');

/** Listens to what actually reaches the speakers, after volume, mute and limiter. */
const tapOutput = (page) => page.addInitScript(() => {
  const Native = window.AudioContext;
  const connect = AudioNode.prototype.connect;
  window.__contexts = 0;
  // What is making the sound: looping song files, or the synth's oscillators.
  window.__loops = new Set();
  window.__oscillators = 0;
  const { start, stop } = AudioBufferSourceNode.prototype;
  AudioBufferSourceNode.prototype.start = function counted(...args) {
    if (this.loop) window.__loops.add(this);
    return start.apply(this, args);
  };
  AudioBufferSourceNode.prototype.stop = function counted(...args) {
    window.__loops.delete(this);
    return stop.apply(this, args);
  };
  // Follow each file from its response to its decoded buffer.
  const origin = new WeakMap();
  const { arrayBuffer } = Response.prototype;
  Response.prototype.arrayBuffer = async function traced() {
    const bytes = await arrayBuffer.call(this);
    origin.set(bytes, new URL(this.url).pathname);
    return bytes;
  };
  const decode = BaseAudioContext.prototype.decodeAudioData;
  BaseAudioContext.prototype.decodeAudioData = async function traced(bytes) {
    const file = origin.get(bytes);
    const buffer = await decode.call(this, bytes);
    buffer.file = file;
    return buffer;
  };
  const startOscillator = OscillatorNode.prototype.start;
  OscillatorNode.prototype.start = function counted(...args) {
    window.__oscillators += 1;
    return startOscillator.apply(this, args);
  };
  window.AudioContext = class extends Native {
    constructor(...args) {
      super(...args);
      window.__contexts += 1;
      const meter = super.createAnalyser();
      meter.fftSize = 32768;
      window.__audio = this;
      window.__level = () => {
        const samples = new Float32Array(meter.fftSize);
        meter.getFloatTimeDomainData(samples);
        const power = samples.reduce((sum, x) => sum + x * x, 0) / samples.length;
        return Math.max(-120, 10 * Math.log10(power + 1e-12));
      };
      const speakers = super.destination;
      AudioNode.prototype.connect = function tapped(target, ...rest) {
        if (target === speakers) connect.call(this, meter);
        return connect.call(this, target, ...rest);
      };
    }
  };
});

const level = (page) => page.evaluate(() => window.__level?.() ?? -120);

async function waitForLevel(page, label, wanted) {
  const deadline = Date.now() + 8000;
  let now;
  do {
    now = await level(page);
    if (wanted(now)) return now;
    await page.waitForTimeout(100);
  } while (Date.now() < deadline);
  assert.fail(`${label}: output is at ${now.toFixed(1)} dB`);
}

/** The song files now looping, by theme: "/audio/music/chess-high.mp3" is "chess". */
const songs = (page) => page.evaluate(() => [...window.__loops].map((source) => source.buffer.file.match(/music\/(\w+)-/)[1]));

/** The music holds up over several moments, not just one lucky one. */
async function staysAudible(page, label) {
  const heard = [];
  for (let i = 0; i < 4; i += 1) {
    heard.push(await level(page));
    await page.waitForTimeout(700);
  }
  assert.ok(heard.every((db) => db > AUDIBLE_DB - 6), `${label}: ${heard.map((db) => db.toFixed(0)).join(", ")} dB`);
  return heard.reduce((sum, db) => sum + db, 0) / heard.length;
}

const audible = (page, label) => waitForLevel(page, label, (db) => db > AUDIBLE_DB);
const silent = (page, label) => waitForLevel(page, label, (db) => db < -90);

export async function runAudioE2E({ baseUrl, runWithErrorGuards }) {
  await runWithErrorGuards("Sound: the menu and all seven games are audible after one click", DESKTOP, async (page) => {
    await tapOutput(page);
    await page.goto(baseUrl, { waitUntil: "networkidle" });
    assert.ok((await level(page)) < -90, "nothing plays before a gesture");
    assert.match(await button(page).textContent(), /Tap for sound/);
    await page.mouse.click(4, 4);
    const levels = { menu: await audible(page, "menu") };
    assert.match(await button(page).textContent(), /Sound On/);
    for (const game of GAMES) {
      await page.locator(`[data-launch="${game}"]`).click();
      await page.locator(`[data-active-game="${game}"]`).waitFor();
      // Past the launch cue and the menu's fade, so this hears the game's own music.
      await page.waitForTimeout(2600);
      await audible(page, game);
      levels[game] = await staysAudible(page, game);
      const playing = await songs(page);
      assert.deepEqual([...new Set(playing)], [THEME[game]], `${game} plays its own song and nothing else`);
      assert.equal(playing.length, game === "signwright" ? 1 : 2, `${game}: one source per layer`);
      await page.locator('[data-action="back-hub"]').click();
    }
    await page.waitForTimeout(1500);
    await audible(page, "menu again");
    assert.deepEqual(await songs(page), ["hub"]);
    assert.equal(await page.evaluate(() => window.__oscillators), 0, "nothing fell back to the synth");
    assert.equal(await page.evaluate(() => window.__contexts), 1, "one audio context for the whole visit");
    console.log(`  [Sound] ${Object.entries(levels).map(([name, db]) => `${name} ${db.toFixed(0)}`).join(", ")} dB`);
  });

  await runWithErrorGuards("Sound: the first tap on the sound button starts it, the next one mutes", PHONE, async (page) => {
    await tapOutput(page);
    await page.goto(baseUrl, { waitUntil: "networkidle" });
    assert.ok(await button(page).locator(".mute-label").isVisible(), "a phone says why it is quiet");
    await button(page).tap();
    await audible(page, "after the first tap");
    assert.equal(await button(page).getAttribute("data-sound"), "on");
    await button(page).tap();
    assert.equal(await button(page).getAttribute("data-sound"), "muted");
    await silent(page, "muted");
    await page.reload({ waitUntil: "networkidle" });
    assert.equal(await button(page).getAttribute("data-sound"), "muted", "mute survives a reload");
    await button(page).tap();
    await audible(page, "unmuted");
  });

  await runWithErrorGuards("Sound: no way of pressing \"Tap for sound\" mutes it", DESKTOP, async (_, context) => {
    const saved = (page) => page.evaluate(() => localStorage.getItem("arcade-trio:muted"));
    const ways = {
      // Assistive technology and scripts: a click with no press before it.
      "click only": (page) => button(page).evaluate((el) => el.click()),
      // In one step, because a scripted press counts as a real gesture and would start the sound.
      "click only, after an unrelated press": (page) => button(page).evaluate((el) => {
        document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        el.click();
      }),
      mouse: (page) => button(page).click(),
      Enter: (page) => button(page).press("Enter"),
      Space: (page) => button(page).press("Space")
    };
    for (const [name, press] of Object.entries(ways)) {
      const page = await context.newPage();
      await tapOutput(page);
      await page.goto(baseUrl, { waitUntil: "networkidle" });
      assert.equal(await button(page).getAttribute("data-sound"), "locked", name);
      await press(page);
      assert.notEqual(await button(page).getAttribute("data-sound"), "muted", name);
      assert.notEqual(await saved(page), "1", `${name}: must not save a mute`);
      if (!name.startsWith("click only")) await audible(page, name);
      // Once sound is on, the same press mutes, whatever came before it.
      await page.mouse.click(4, 4);
      await page.locator('[data-action="toggle-mute"][data-sound="on"]').waitFor();
      await press(page);
      assert.equal(await button(page).getAttribute("data-sound"), "muted", `${name}, second press`);
      assert.equal(await saved(page), "1", name);
      await press(page);
      await page.locator('[data-action="toggle-mute"][data-sound="on"]').waitFor();
      assert.equal(await saved(page), "0", name);
      await page.close();
    }
  });

  await runWithErrorGuards("Sound: hashed audio is cached for a year, the credits are not", DESKTOP, async (page) => {
    await page.goto(baseUrl);
    const { SONGS, EFFECTS } = await page.evaluate(() => import("/js/audioManifest.js").then((m) => ({ ...m })));
    const cache = async (url) => (await page.request.get(baseUrl + url)).headers()["cache-control"] ?? "";
    for (const url of [SONGS.hub.base, EFFECTS.ui.click[0]]) assert.match(await cache(url), /max-age=31536000, immutable/, url);
    assert.doesNotMatch(await cache("/audio/CREDITS.txt"), /immutable|max-age=[1-9]/);
  });

  await runWithErrorGuards("Sound: a deep link starts on the first key, without a burst of queued effects", DESKTOP, async (page) => {
    await tapOutput(page);
    await page.goto(`${baseUrl}/play/tidewall`, { waitUntil: "networkidle" });
    await page.waitForTimeout(500);
    await page.evaluate(() => {
      window.__started = 0;
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function counted(...args) {
        if (!this.loop) window.__started += 1;
        return start.apply(this, args);
      };
    });
    await page.keyboard.press("Shift");
    await audible(page, "tidewall");
    assert.ok((await page.evaluate(() => window.__started)) <= 1);
  });

  await runWithErrorGuards("Sound: missing files fall back to the synthesised score", DESKTOP, async (page) => {
    await tapOutput(page);
    await page.route("**/audio/**", (route) => route.fulfill({ status: 200, contentType: "audio/mpeg", body: "not audio" }));
    await page.goto(baseUrl, { waitUntil: "networkidle" });
    await page.mouse.click(4, 4);
    await audible(page, "menu, synthesised");
    assert.deepEqual(await songs(page), []);
    assert.ok(await page.evaluate(() => window.__oscillators) > 0);
    await page.locator('[data-launch="tetris"]').click();
    await page.waitForTimeout(1500);
    await audible(page, "tetris, synthesised");
  });
}
