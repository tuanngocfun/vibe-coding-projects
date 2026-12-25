import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { QUARTER_SCRIPTS, SIGN_SCRIPTS } from "../../public/js/demoScripts.js";
import { formatStatsBadge } from "../../public/js/hub.js";
import { THEMES } from "../../public/js/music.js";
import { TOKENS } from "../../public/js/tokens.js";
import { LEVELS as SIGNS } from "../../public/games/signwright/signwrightLevels.js";
import { SignwrightEngine } from "../../public/games/signwright/signwrightEngine.js";
import { QuarterEngine } from "../../public/games/quarter-turn/quarterEngine.js";
import { LEVELS as BUILDINGS } from "../../public/games/quarter-turn/quarterLevels.js";

const PUBLIC = new URL("../../public/", import.meta.url);
const app = readFileSync(new URL("js/app.js", PUBLIC), "utf8");
const games = [...new Set([...app.matchAll(/^    id: "([^"]+)"/gm)].map((match) => match[1]))];

test("the hub counts only levels that still exist", () => {
  const retired = Object.fromEntries(Array.from({ length: 14 }, (_, i) => [`retired-${i}`, 5]));
  const stats = { signwright: { ...retired, [SIGNS[0].id]: 5 }, quarterTurn: { ...retired } };
  assert.match(formatStatsBadge("signwright", stats), new RegExp(`>1</strong> of ${SIGNS.length} `));
  assert.match(formatStatsBadge("quarter-turn", stats), new RegExp(`>0</strong> of ${BUILDINGS.length} `));
});

test("recorded cabinet demos still win their levels", () => {
  for (const [levels, scripts, Engine, act] of [[SIGNS, SIGN_SCRIPTS, SignwrightEngine, "move"], [BUILDINGS, QUARTER_SCRIPTS, QuarterEngine, "act"]]) {
    for (const [id, script] of Object.entries(scripts)) {
      const engine = new Engine(levels.find((level) => level.id === id));
      for (const action of script.split(" ")) assert.equal(engine[act](action).moved, true, id);
      assert.equal(engine.won, true, id);
    }
  }
});

test("every awarded token exists, and every token can be awarded", () => {
  let source = "";
  for (const entry of readdirSync(new URL("games/", PUBLIC), { recursive: true })) {
    if (entry.endsWith("View.js")) source += readFileSync(new URL(`games/${entry}`, PUBLIC), "utf8");
  }
  const awarded = new Set([...source.matchAll(/award\(\s*"([^"]+)"/g)].map((match) => match[1]));
  const known = new Set(TOKENS.map((token) => token.id));
  for (const id of awarded) assert.ok(known.has(id), `${id} is awarded but not defined`);
  for (const id of known) assert.ok(source.includes(`"${id}"`), `${id} can never be earned`);
  for (const token of TOKENS) assert.ok(games.includes(token.game), token.id);
});

test("every game names a theme that exists, with a playable melody", () => {
  const themes = [...app.matchAll(/^    music: "([^"]+)"/gm)].map((match) => match[1]);
  assert.equal(themes.length, 7);
  for (const name of themes) {
    const theme = THEMES[name];
    assert.ok(theme, `${name} has no theme`);
    for (const voice of theme.voices) {
      const beats = voice.notes.filter((note) => note !== null);
      assert.ok(beats.length > 0);
      if (voice.type !== "noise") assert.ok(beats.every((note) => note >= 30 && note <= 100), name);
    }
  }
});
