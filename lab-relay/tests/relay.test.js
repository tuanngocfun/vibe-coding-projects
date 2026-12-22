'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Relay = require('../engine/relay.js');
const proxy = require('../engine/proxy.js');

test('notebook ablation keeps the instance, shared ancestor and seed unchanged', () => {
  for (const env of ['proxy', 'shortcut']) {
    const before = Relay.run({env});
    const blank = Relay.run({env, memory:false});
    assert.deepEqual(before, Relay.run({env}));
    before.rows.forEach((row,i) => {
      assert.deepEqual(row.first,blank.rows[i].first);
      assert.deepEqual(row.task,blank.rows[i].task);
      assert.equal(row.seed,blank.rows[i].seed);
    });
  }
});

test('each policy spends exactly four distinct probes and chooses by validation', () => {
  for (const name of Relay.initial) {
    const calls = [];
    const result = Relay.search(name, {
      order:Array.from({length:12},(_,i) => 11-i),
      probe(i) { calls.push(i); return i; }
    });
    assert.deepEqual(result.picks,calls);
    assert.equal(calls.length,4);
    assert.equal(new Set(calls).size,4);
    assert.equal(result.choice, Math.max(...calls));
  }
});

test('each child is given the same budget, a common starter and a complete queue', () => {
  const reached = new Set();
  for (const row of Relay.run({count:128}).rows) {
    for (const arm of [row.a,row.b]) {
      for (const ranking of [row.first.ranking,arm.child.ranking,arm.tuning]) {
        assert.equal(ranking.length,3);
        assert.equal(new Set(ranking.map(r=>r.name)).size,3);
        for (const r of ranking) assert.equal(r.fresh.length,3);
      }
      assert.deepEqual(new Set(arm.child.queue), new Set(Relay.initial));
      assert.ok(arm.tuning.some(t=>t.name==='Leaders'));
      arm.tuning.forEach(r=>reached.add(r.name));
      assert.equal(arm.score,row.task.data.test[arm.choice]);
    }
    assert.equal(row.delta, row.b.score-row.a.score);
  }
  assert.deepEqual(reached,new Set(Relay.initial));
});

test('changing only held-out and regime fields cannot influence choices or queues', t => {
  const original = proxy.create;
  const before = Relay.run();
  t.mock.method(proxy,'create', seed => ({
    ...original(seed), regime:'redacted', test:Array(12).fill(0)
  }));
  const after = Relay.run();
  assert.equal(after.summary.ties,after.count);
  for (const key of ['a','b']) before.rows.forEach((r,i) => {
    assert.deepEqual({...r[key],score:0},after.rows[i][key]);
  });
});

test('identical editors give identical children', () => {
  const board = {order:Array.from({length:12},(_,i)=>i),probe:i=>i};
  const call = () => Relay.edit(Relay.initial,Relay.initial,[board],[]);
  assert.deepEqual(call(),call());
});

test('bootstrap uses pairs and preserves a constant difference', () => {
  const rows = [20,90,35].map(score => ({a:{score},b:{score:score+3},delta:3}));
  assert.deepEqual(Relay.summarize(rows,10).interval,[3,3]);
});

test('rejects malformed seeds and unsupported settings', () => {
  for (const settings of [{env:'constructor'},{memory:1},{seed:2**32},{seed:-1},{count:0},{count:4097}])
    assert.throws(()=>Relay.run(settings));
});
