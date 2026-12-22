// Hand-drawn pixel sprites and a deterministic skyline. Independent of the simulation.
(() => {
  const view = document.getElementById('view');
  let state = 731;
  const rand = n => {
    state = (state * 16807) % 2147483647;
    return Math.floor(state / 2147483647 * n);
  };
  const rect = (x, y, w, h, fill) =>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`;
  let art = `<defs><linearGradient id="sky" x2="0" y2="1">
    <stop stop-color="#201e49"/><stop offset=".55" stop-color="#684396"/>
    <stop offset="1" stop-color="#ff9d96"/></linearGradient></defs>`;
  art += rect(0, 0, 800, 145, 'url(#sky)');
  for (let i = 0; i < 92; i++) {
    const x = rand(800), y = rand(95);
    art += rect(x, y, 2, 2, '#fff9');
    if (i % 11 === 0) art += rect(x - 2,y,6,2,'#fffb') + rect(x,y - 2,2,6,'#fffb');
  }
  art += '<circle cx="599" cy="72" r="51" fill="#ffb9a719"/><circle cx="599" cy="72" r="42" fill="#ffb9a722"/>';
  for (let y = -34; y < 35; y += 2) {
    const dx = Math.round(Math.sqrt(35*35-y*y));
    if (y < 0 || y%8 < 5) art += rect(599-dx,72+y,2*dx,2,y<0?'#ffe4b8':'#ffaf9e');
  }
  for (const [base, color, lit] of [[105, '#493677', '#b591d5'],[126, '#28244f', '#fa9dad'],[140, '#191933', '#8884d7']]) {
    for (let x = -2; x < 800;) {
      const w = 12 + 4*rand(8);
      const y = base - rand(50) - (x < 360 || x > 670 ? rand(28) : 0);
      art += rect(x,y,w,150-y,color);
      if (rand(3) === 1) art += rect(x+3,y-5,7,5,color)+rect(x+6,y-15,2,12,color)+rect(x+6,y-15,2,2,'#ff92ac');
      for (let px=x+4; px<x+w-3; px+=6)
        for (let py=y+6; py<134; py+=7) if (!rand(4)) art += rect(px,py,3,3,lit);
      x += w+rand(3);
    }
  }
  art += rect(0,123,800,3,'#9972ae')+rect(0,128,800,142,'#161526');
  for (let x=0;x<800;x+=42) art += rect(x,124,23,2,'#ffd6ba');
  for (let y of [130,198]) {
    art += rect(0,y,800,60,'#25243a')+rect(0,y+54,800,6,'#32304b');
    for (let x=0;x<800;x+=40) art += rect(x,y+54,20,2,'#716c91');
  }
  view.innerHTML = art;
  function sprite(id, accent) {
    const pixels = [
      '        XX     ',
      '        W      ',
      '    XXXXXXXX   ',
      '   XWWWWWWWWX  ',
      '   XXDDDDDDDX  ',
      '   XXDDWDDWDX  ',
      '   XXDDWDDWDX  ',
      '    XXXXXXXX   ',
      ' W    LLL    X ',
      '  XXXWWWWXXXX  ',
      '     XXXX      ',
      '  XXX    XXX   ',
      ' XX        XX  '
    ];
    const colors = {X:accent,W:'#fff',D:'#161529',L:'#7f779e'};
    let body = '';
    pixels.forEach((row,y)=>[...row].forEach((c,x)=>{
      if(colors[c]) body += rect(x,y,1,1,colors[c]);
    }));
    document.getElementById(id).innerHTML =
      '<svg viewBox="0 0 15 14" shape-rendering="crispEdges" aria-hidden="true">'+body+'</svg>';
  }
  sprite('robotA','#c3a5ff');
  sprite('robotB','#98f985');
})();
