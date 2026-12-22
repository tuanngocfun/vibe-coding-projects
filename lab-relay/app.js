'use strict';
const $ = id => document.getElementById(id);
const fixed = x => x.toFixed(2);
const signed = x => (x > 0 ? '+' : '') + fixed(x);
const nameOf = env => env === 'proxy' ? 'Proxy Trap' : 'Vanishing Shortcut';
let race, index, timer, speed = 1, puzzle, soloEnv;
let picks = [], choice = null, finished = false;

function page(id) {
  stop();
  document.querySelectorAll('main > section').forEach(section => section.hidden = section.id !== id);
  document.querySelectorAll('nav button').forEach(b => {
    if (b.dataset.page === id) b.setAttribute('aria-current','page');
    else b.removeAttribute('aria-current');
  });
  if (id === 'solo' && !puzzle) newPuzzle();
  window.scrollTo(0,0);
}
document.querySelectorAll('nav button').forEach(b => b.onclick = () => page(b.dataset.page));

function renderSummary() {
  const s = race.summary;
  $('meanA').textContent = fixed(s.a);
  $('meanB').textContent = fixed(s.b);
  $('delta').textContent = signed(s.delta);
  $('delta').className = s.delta > 0 ? 'b' : s.delta < 0 ? 'a' : '';
  $('ci').textContent = '95% interval  [' + s.interval.map(signed).join(', ') + ']';
  $('counts').innerHTML = `<span class="a">A wins ${s.losses}</span><span>${s.ties} ties</span><span class="b">B wins ${s.wins}</span>`;
  $('strip').replaceChildren();
  race.rows.forEach((row,i) => {
    const b = document.createElement('button');
    b.className = row.delta > 0 ? 'b' : row.delta < 0 ? 'a' : '';
    b.title = 'Pair '+(i+1)+' · B minus A '+signed(row.delta);
    b.setAttribute('aria-label',b.title);
    b.onclick = () => { show(i); stop(); };
    $('strip').append(b);
  });
  $('explain').textContent = s.interval[0] <= 0 && s.interval[1] >= 0
    ? 'The interval includes zero. This run leaves the advantage uncertain.'
    : 'The interval favors '+(s.delta > 0 ? 'B' : 'A')+' in this small scripted run. Check other seeds before drawing conclusions.';
}

function show(i) {
  index = i;
  const {task,a,b,delta} = race.rows[i];
  const d = task.data;
  $('round').textContent = 'Pair '+String(i+1).padStart(2,'0')+' / 16 · '+nameOf(race.env);
  $('regime').textContent = d.regime;
  $('verdict').textContent = delta === 0 ? 'Tie' : (delta > 0 ? 'B' : 'A')+' +'+fixed(Math.abs(delta));
  $('verdict').className = delta === 0 ? '' : delta > 0 ? 'b' : 'a';
  $('seek').value = i+1;
  $('prev').disabled = i === 0;
  $('next').disabled = i === race.count-1;
  [...$('strip').children].forEach((el,k) => el.classList.toggle('selected', i === k));
  $('brief').textContent = 'Each child tests four of 12 candidates and picks the highest validation score. Higher test scores win.';
  $('branches').replaceChildren();
  for (const [letter, arm] of [['A',a],['B',b]]) {
    $('current'+letter).textContent = fixed(arm.score);
    $('robot'+letter).style.left = arm.score+'%';
    const box = document.createElement('div');
    box.className = 'branch '+letter.toLowerCase();
    box.innerHTML = `<h2>${letter} · ${arm.policy}</h2>
      <p>Strategies tested &nbsp; ${arm.tuning.map(t => t.name).join(' / ')}</p>
      <p>Probes &nbsp; ${arm.picks.map(k => d.labels[k]).join(' · ')}</p>
      <p>Picked <strong>${d.labels[arm.choice]}</strong> &nbsp; Validation ${fixed(arm.validation)} → Test <strong>${fixed(arm.score)}</strong></p>`;
    $('branches').append(box);
  }
  const ranking = rows => rows.map(r => r.name+' '+fixed(r.score)).join(' · ');
  const top = editor => editor.queue.slice(0,3).join(' → ');
  const first = race.rows[i].first;
  $('lineage').innerHTML = `<div class="ancestor"><strong>Shared ancestor · E0 creates E1</strong>
    <p>${ranking(first.ranking)}</p><p>E1 priorities &nbsp; ${top(first)}</p></div>
    <div class="two">${[a,b].map((arm,k) => `<div class="branch ${k?'b':'a'}">
      <strong>E${k} edits E1 → child ${k?'B':'A'}</strong>
      <p>${ranking(arm.child.ranking)}</p><p>Next priorities &nbsp; ${top(arm.child)}</p>
      <h3>Child tunes the final policy</h3><p>${ranking(arm.tuning)}</p>
      <p>${arm.policy} probes early ranks ${Relay.policies[arm.policy].map(rank=>rank+1).join(', ')}.</p>
    </div>`).join('')}</div>`;
  $('matrix').innerHTML = '<table><thead><tr><th>Candidate</th><th>Early</th><th>Validation</th><th>Test</th><th>A</th><th>B</th></tr></thead><tbody>'+
    task.order.map(k => `<tr><td>${d.labels[k]}</td><td>${fixed(d.cheap[k])}</td><td>${fixed(d.probe[k])}</td><td>${fixed(d.test[k])}</td>`+
      [a,b].map(arm => '<td>'+(arm.choice===k ? 'Picked' : arm.picks.includes(k) ? 'Probe' : '—')+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
}

function stop() {
  clearInterval(timer);
  timer = null;
  $('stage').classList.remove('playing');
  $('play').textContent = index === 15 ? '▶ Replay' : '▶ Play';
}
function play() {
  if (timer) return stop();
  if (index === 15) show(0);
  $('stage').classList.add('playing');
  $('play').textContent = 'Ⅱ Pause';
  timer = setInterval(() => {
    show(index + 1);
    if (index === 15) stop();
  }, 1550 / speed);
}
function launch() {
  race = Relay.run({env:$('env').value, memory:$('memory').value === 'yes', seed:Number($('seed').value)});
  puzzle = null;
  $('dirty').hidden = true;
  renderSummary();
  show(0);
  stop();
}
const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];
$('shuffle').onclick = () => { $('seed').value = randomSeed(); launch(); };
$('config').oninput = () => $('dirty').hidden = false;
$('config').onsubmit = e => {e.preventDefault(); launch();};
$('play').onclick = play;
$('prev').onclick = () => {show(index-1); stop();};
$('next').onclick = () => {show(index+1); stop();};
$('seek').oninput = () => {show(Number($('seek').value)-1); stop();};
$('speed').onclick = () => {
  speed = speed === 1 ? 2 : speed === 2 ? 0.5 : 1;
  $('speed').textContent = speed+'×';
  if (timer) {stop(); play();}
};
$('export').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(race,null,2)],{type:'application/json'}));
  a.download = 'relay-'+race.env+'-'+race.seed+'-'+(race.memory?'notes':'blank')+'.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

function newPuzzle(row) {
  soloEnv = race.env;
  puzzle = row || Relay.run({env:soloEnv, memory:race.memory, seed:randomSeed(), count:1}).rows[0];
  picks = [];
  choice = null;
  finished = false;
  $('result').textContent = '';
  $('soloInfo').textContent = nameOf(soloEnv)+(row ? ' · Replay of pair '+(index+1) : ' · Fresh challenge');
  $('hint').textContent = soloEnv === 'proxy'
    ? 'Early leaders can stall. Try a mix of fast and slow starters.'
    : 'Color was useful during training. It may become misleading on new examples.';
  paintPuzzle();
}
function paintPuzzle() {
  const d = puzzle.task.data;
  $('remaining').textContent = finished ? d.regime : picks.length < 4
    ? (4-picks.length)+' probes left' : 'Choose one of your four candidates';
  $('commit').disabled = choice === null || finished;
  $('choices').replaceChildren();
  for (const k of puzzle.task.order) {
    const b = document.createElement('button');
    const tested = picks.includes(k);
    b.className = choice === k ? 'chosen' : tested ? 'tested' : '';
    b.disabled = finished || (picks.length < 4 ? tested : !tested);
    b.innerHTML = d.labels[k]+'<span>Early '+fixed(d.cheap[k])+'</span><span>'+
      (tested ? 'Probe '+fixed(d.probe[k]) : 'Unprobed')+'</span>'+
      (finished ? '<span>Test '+fixed(d.test[k])+'</span>' : '');
    b.onclick = () => {
      if (picks.length < 4) picks.push(k);
      else choice = k;
      paintPuzzle();
      const buttons = [...$('choices').children];
      const pos = puzzle.task.order.indexOf(k);
      const focus = buttons.slice(pos).concat(buttons.slice(0,pos)).find(el => !el.disabled);
      if (focus) focus.focus({preventScroll:true});
    };
    $('choices').append(b);
  }
}
$('commit').onclick = () => {
  finished = true;
  const score = puzzle.task.data.test[choice];
  const best = Math.max(puzzle.a.score,puzzle.b.score);
  $('result').textContent = (score > best ? 'You beat both editors!' : score === best ? 'You tied the leader.' : 'An editor finished ahead.')+
    ' Your test score '+fixed(score)+' · A '+fixed(puzzle.a.score)+' · B '+fixed(puzzle.b.score);
  paintPuzzle();
};
$('challenge').onclick = () => {newPuzzle(race.rows[index]); page('solo');};
$('fresh').onclick = () => newPuzzle();
launch();
