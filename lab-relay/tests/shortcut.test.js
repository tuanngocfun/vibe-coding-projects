"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { create } = require("../engine/shortcut.js");

test("shortcut seeds replay independently and results are not shared", () => {
  const original = create(42);
  const copy = create(42);
  assert.notDeepEqual(original, create(43));
  copy.labels[0] = "edited";
  copy.test[0] = -1;
  assert.deepEqual(create(42), original);
  assert.deepEqual(globalThis.Shortcut.create(42), original);
});

test("shortcut rules share examples within each split and have varied winners", () => {
  const winners = new Set();
  for (let seed = 0; seed < 100; seed++) {
    const task = create(seed);
    assert.equal(new Set(task.labels).size, 12);
    for (const [split, n] of [["cheap", 128], ["probe", 64], ["test", 512]]) {
      const scores = task[split];
      assert.equal(scores.length, 12);
      for (const score of scores) {
        assert.ok(score >= 0 && score <= 100);
        assert.ok(Number.isInteger(score * n / 100));
      }
      const color = scores[task.labels.indexOf("Color")];
      const inverse = scores[task.labels.indexOf("Inverse color")];
      assert.equal(color + inverse, 100);
    }
    assert.notDeepEqual(task.probe, task.test);
    winners.add(task.test.indexOf(Math.max(...task.test)));
  }
  assert.ok(winners.size >= 6);
});

test("paid validation follows the shifted color signal while shape stays stable", () => {
  const groups = new Map();
  for (let seed = 0; seed < 160; seed++) {
    const task = create(seed);
    if (!groups.has(task.regime)) groups.set(task.regime, []);
    groups.get(task.regime).push(task);
  }
  assert.equal(groups.size, 4);
  for (const [regime, [low, high]] of Object.entries({
    "Color persists": [80, 100],
    "Color fades": [55, 75],
    "Color vanishes": [44, 56],
    "Color reverses": [0, 20],
  })) {
    const tasks = groups.get(regime);
    const mean = (split, cue) => tasks.reduce(
      (sum, task) => sum + task[split][task.labels.indexOf(cue)], 0
    ) / tasks.length;
    assert.ok(mean("cheap", "Color") > 80);
    for (const split of ["probe", "test"]) {
      const color = mean(split, "Color");
      assert.ok(color > low && color < high, regime);
      assert.ok(Math.abs(mean(split, "Shape") - mean("cheap", "Shape")) < 5);
    }
  }
});
