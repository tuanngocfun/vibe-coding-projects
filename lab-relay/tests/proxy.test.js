const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { create } = require("../engine/proxy.js");

test("Proxy Trap replays independently of previous runs and client mutations", () => {
  const first = create("relay-7");
  const second = create("relay-7");
  assert.notDeepEqual(first, create("relay-8"));
  second.test.fill(0);
  assert.deepEqual(create("relay-7"), first);
});

test("classic browser script and CommonJS agree", () => {
  const browser = {};
  const source = fs.readFileSync(require.resolve("../engine/proxy.js"), "utf8");
  vm.runInNewContext(source, browser);
  assert.equal(JSON.stringify(browser.ProxyTrap.create(23)), JSON.stringify(create(23)));
});

test("twelve distinct candidates have bounded scores and separate test measurements", () => {
  for (let seed = 0; seed < 100; seed++) {
    const { labels, cheap, probe, test } = create(seed);
    assert.equal(labels.length, 12);
    assert.equal(new Set(labels).size, 12);
    for (const scores of [cheap, probe, test]) {
      assert.equal(scores.length, 12);
      assert.ok(scores.every(value => Number.isFinite(value) && value >= 0 && value <= 100));
    }
    assert.notDeepEqual(probe, test);
    assert.ok(probe.every((value, i) => Math.abs(value - test[i]) <= 9));
  }
});

test("the top cheap candidates can win, lose or tie after full training", () => {
  const groups = {};
  for (let seed = 0; seed < 500; seed++) {
    const { regime, cheap, test } = create(seed);
    const order = cheap.map((_, i) => i).sort((a, b) => cheap[a] - cheap[b]);
    const mean = start => order.slice(start, start + 4).reduce((s, i) => s + test[i], 0) / 4;
    const group = groups[regime] ??= { count: 0, trend: 0, peak: 0 };
    group.count++;
    group.trend += mean(8) - mean(0);
    group.peak += mean(4) - (mean(8) + mean(0)) / 2;
  }
  const average = (name, metric) => groups[name][metric] / groups[name].count;
  assert.ok(average("Early signal holds", "trend") > 12);
  assert.ok(average("Late bloomers", "trend") < -12);
  assert.ok(average("Middle sweet spot", "peak") > 6);
  assert.ok(Math.abs(average("Shared plateau", "trend")) < 5);
});
