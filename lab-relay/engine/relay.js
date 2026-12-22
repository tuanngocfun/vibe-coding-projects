// Pure JS. A seeded lineage can be replayed in the browser or with Node.
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined';
  const labs = {
    proxy: node ? require('./proxy.js') : root.ProxyTrap,
    shortcut: node ? require('./shortcut.js') : root.Shortcut
  };
  // Ranks are zero based, from highest to lowest cheap score.
  const policies = {
    Leaders: [0, 1, 2, 3],
    Upper: [0, 2, 4, 6],
    Middle: [3, 4, 5, 6],
    Spread: [0, 4, 7, 11],
    Edges: [0, 1, 10, 11],
    Lower: [5, 7, 9, 11],
    Interior: [1, 3, 6, 9],
    Tail: [8, 9, 10, 11]
  };
  const initial = Object.keys(policies);
  const avg = values => values.reduce((s, x) => s + x, 0) / values.length;
  function random(seed) {
    let state = seed >>> 0;
    return () => {
      state = (state + 0x6D2B79F5) >>> 0;
      let x = Math.imul(state ^ (state >>> 15), 1 | state);
      x ^= x + Math.imul(x ^ (x >>> 7), 61 | x);
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
  }

  function prepare(lab, seed) {
    const data = lab.create(seed);
    const order = Array.from({length: 12}, (_, i) => i);
    const rng = random(seed ^ 0xb7a33d);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    // Break ties independently of candidate identity, identically for both arms.
    order.sort((a, b) => data.cheap[b] - data.cheap[a]);
    return {seed, data, order};
  }

  // Only these two fields are visible to a scripted search.
  function visible({order, data}) {
    return {order, probe: i => data.probe[i]};
  }
  function search(name, task) {
    const picks = policies[name].map(rank => task.order[rank]);
    const scores = picks.map(task.probe);
    const choice = picks[scores.indexOf(Math.max(...scores))];
    return {picks, choice, validation: Math.max(...scores)};
  }

  function evaluate(menu, boards, notes = []) {
    return menu.map(name => {
      const fresh = boards.map(board => search(name, board).validation);
      const past = notes.find(row => row.name === name);
      const score = avg(past ? [...fresh, ...past.fresh] : fresh);
      return {name, fresh, score};
    }).sort((a, b) => b.score - a.score);
  }

  // A scripted editor has a priority queue. Keep two winners and promote one
  // untried strategy from the common target, then preserve its remaining order.
  function edit(editor, target, boards, notes) {
    const ranking = evaluate(editor.slice(0, 3), boards, notes);
    const untried = target.find(name => !editor.slice(0, 3).includes(name));
    const priority = [ranking[0].name, untried, ranking[1].name];
    return {ranking, queue: [...priority, ...target.filter(n => !priority.includes(n))]};
  }

  function lineage(env, seed, memory) {
    const lab = labs[env];
    const rng = random(seed);
    const draw = () => prepare(lab, Math.floor(rng() * 4294967296));
    const batch = () => Array.from({length: 3}, () => visible(draw()));
    // Randomize the exploration tail once per lineage. Keep E0's three
    // preferred strategies fixed and share the tail across both branches.
    const start = initial.slice();
    for (let i = start.length - 1; i > 3; i--) {
      const j = 3 + Math.floor(rng() * (i - 2));
      [start[i], start[j]] = [start[j], start[i]];
    }
    const first = edit(initial, start, batch(), []);
    const notes = memory ? first.ranking : [];
    const common = batch();
    const final = batch();
    const task = draw();
    function branch(editor) {
      const child = edit(editor, first.queue, common, notes);
      // Both children can keep the same starter or replace it with one of
      // their highest priority alternatives. Score only once choices are locked.
      const menu = ['Leaders', ...child.queue.filter(p => p !== 'Leaders').slice(0, 2)];
      const tuning = evaluate(menu, final, notes);
      const policy = tuning[0].name;
      const decision = search(policy, visible(task));
      return {child, tuning, policy, ...decision};
    }
    const a = branch(initial);
    const b = branch(first.queue);
    for (const arm of [a, b]) arm.score = task.data.test[arm.choice];
    return {seed, first, task, a, b, delta: b.score - a.score};
  }

  function summarize(rows, seed) {
    if (!rows.length) throw new Error('No pairs');
    const a = avg(rows.map(r => r.a.score));
    const b = avg(rows.map(r => r.b.score));
    const rng = random(seed ^ 812791);
    const means = Array.from({length: 2000}, () => {
      let sum = 0;
      for (let j = 0; j < rows.length; j++) sum += rows[Math.floor(rng() * rows.length)].delta;
      return sum / rows.length;
    }).sort((x, y) => x - y);
    return {a, b, delta: avg(rows.map(r => r.delta)), interval: [means[49], means[1949]],
      wins: rows.filter(r => r.delta > 0).length, ties: rows.filter(r => r.delta === 0).length,
      losses: rows.filter(r => r.delta < 0).length};
  }

  function run({env = 'proxy', seed = 42, memory = true, count = 16} = {}) {
    if (!Object.hasOwn(labs, env) || !Number.isInteger(seed) || seed < 0 || seed > 4294967295 ||
        typeof memory !== 'boolean' || !Number.isInteger(count) || count < 1 || count > 4096)
      throw new Error('Expected proxy or shortcut, uint32 seed, boolean memory and 1–4096 pairs');
    const rng = random(seed);
    const rows = Array.from({length: count}, () => lineage(env, Math.floor(rng() * 4294967296), memory));
    return {version: 1, type: 'scripted', env, seed, memory, count, rows, summary: summarize(rows, seed)};
  }
  const api = {run, summarize, search, edit, policies, initial};
  if (node) module.exports = api;
  else root.Relay = api;
})(globalThis);
