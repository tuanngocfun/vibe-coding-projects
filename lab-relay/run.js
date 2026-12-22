#!/usr/bin/env node
'use strict';

const {run, summarize} = require('./engine/relay.js');
const args = process.argv.slice(2);
if (args.length > 2 || args.some(v => !/^\d+$/.test(v))) {
  console.error('Usage: node run.js [seed] [pairs per environment]');
  process.exit(1);
}
const seed = Number(args[0] ?? 42);
const count = Number(args[1] ?? 512);
const results = {};
for (const env of ['proxy', 'shortcut']) {
  const inherited = run({env, seed, count, memory: true});
  const blank = run({env, seed, count, memory: false});
  const diff = inherited.rows.map((row, i) => ({
    a: {score: blank.rows[i].delta}, b: {score: row.delta},
    delta: row.delta - blank.rows[i].delta
  }));
  results[env] = {
    inherited: inherited.summary, blank: blank.summary,
    memoryInteraction: summarize(diff, seed)
  };
}
console.log(JSON.stringify({
  version: 1, type: 'scripted', seed, count,
  runtime: process.version, results
}, null, 2));
