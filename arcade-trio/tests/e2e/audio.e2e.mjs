import assert from "node:assert/strict";

const DESKTOP = { viewport: { width: 1280, height: 800 } };
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const GAMES = ["tetris", "alien-shooter", "chess", "tidewall", "glide-hockey", "signwright", "quarter-turn"];
/** Quieter than this and a laptop speaker plays nothing you would notice. */
const AUDIBLE_DB = -32;
const button = (page) => page.locator('[data-action="toggle-mute"]');

/** Listens to what actually reaches the speakers, after volume, mute and limiter. */
const tapOutput = (page) => page.addInitScript(() => {
  const Native = window.AudioContext;
  const connect = AudioNode.prototype.connect;
  window.__contexts = 0;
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
      levels[game] = await audible(page, game);
      await page.locator('[data-action="back-hub"]').click();
    }
    await page.waitForTimeout(1500);
    await audible(page, "menu again");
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
    await page.locator('[data-launch="tetris"]').click();
    await page.waitForTimeout(1500);
    await audible(page, "tetris, synthesised");
  });
}
