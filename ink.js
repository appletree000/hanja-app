// 한자 쓰는 칸. 획 하나는 [x, y, x, y, ...]이고 가로세로 SIZE인 칸 기준 좌표로 저장한다. 영듣쓰앱의 필기를 줄여서 가져왔다.
const Ink = (() => {
  const SIZE = 400, RES = 2, REACH = 12;
  const undo = [];
  let tool = 'pen', cur = null, frame = 0, penOnly = false, find = () => null, changed = () => {};
  try { penOnly = localStorage.getItem('hw-pen') === '1'; } catch (e) { /* 없어도 된다 */ }

  // wide: 가로가 세로의 몇 배인지. 1이 아니면 한글 칸이라 십자선을 긋지 않는다
  const html = (key, label, still, wide = 1, plain = false) => `<canvas class="ink${still ? ' still' : ''}" ${plain ? 'data-plain' : ''} style="aspect-ratio:${wide}" data-ink="${key}" width="${SIZE * RES * wide}" height="${SIZE * RES}" ${still ? 'role="img"' : ''} aria-label="${label}"></canvas>`;
  function paint(c, strokes, live) {
    const g = c.getContext('2d'), W = c.width / RES;
    g.setTransform(RES, 0, 0, RES, 0, 0); g.fillStyle = '#fff'; g.fillRect(0, 0, W, SIZE);
    if (!('plain' in c.dataset)) { g.setLineDash([8, 8]); g.strokeStyle = '#d5deea'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(SIZE / 2, 0); g.lineTo(SIZE / 2, SIZE); g.moveTo(0, SIZE / 2); g.lineTo(SIZE, SIZE / 2); g.stroke(); }
    g.setLineDash([]); g.lineCap = g.lineJoin = 'round'; g.strokeStyle = '#1b2a41'; g.lineWidth = 9;
    for (const p of live ? [...strokes, live] : strokes) {
      g.beginPath(); g.moveTo(p[0], p[1]);
      if (p.length === 2) g.lineTo(p[0] + .1, p[1]);
      for (let i = 2; i < p.length - 2; i += 2) g.quadraticCurveTo(p[i], p[i + 1], (p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2);
      if (p.length > 2) g.lineTo(p[p.length - 2], p[p.length - 1]);
      g.stroke();
    }
  }
  const draw = c => { const t = find(c.dataset.ink); if (t) paint(c, t.s, cur?.c === c ? cur.p : null); };
  const later = c => { frame ||= requestAnimationFrame(() => { frame = 0; draw(c); }); };
  const mount = () => { document.querySelectorAll('canvas.ink').forEach(draw); tools(); };

  const at = (c, e) => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * c.width / RES / r.width, (e.clientY - r.top) * SIZE / r.height].map(v => Math.round(v * 10) / 10); };
  function gap(x, y, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay, k = dx || dy ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy))) : 0;
    return Math.hypot(x - ax - k * dx, y - ay - k * dy);
  }
  function touches(p, x, y) {
    if (p.length === 2) return Math.hypot(x - p[0], y - p[1]) < REACH;
    for (let i = 0; i < p.length - 2; i += 2) if (gap(x, y, p[i], p[i + 1], p[i + 2], p[i + 3]) < REACH) return true;
    return false;
  }
  function wipe(x, y) {
    const [px, py] = cur.last, n = Math.ceil(Math.hypot(x - px, y - py) / REACH) || 1;
    for (let i = 1; i <= n; i++) cur.t.s = cur.t.s.filter(p => !touches(p, px + (x - px) * i / n, py + (y - py) * i / n));
    later(cur.c);
  }
  // 펜을 한 번이라도 쓴 기기에서는 손가락과 손바닥을 받지 않는다.
  function takes(e) {
    if (e.pointerType === 'pen' && !penOnly) { penOnly = true; try { localStorage.setItem('hw-pen', '1'); } catch (err) { /* 없어도 된다 */ } tools(); }
    return !(penOnly && e.pointerType === 'touch');
  }
  function start(e) {
    const c = e.target.closest?.('canvas.ink:not(.still)');
    if (!c || cur || e.button > 0 || !takes(e)) return;
    const t = find(c.dataset.ink); if (!t) return;
    e.preventDefault();
    const p = at(c, e);
    cur = { c, t, id: e.pointerId, before: t.s, last: p, p: tool === 'pen' ? [...p] : null };
    try { c.setPointerCapture(e.pointerId); } catch (err) { /* 없어도 된다 */ }
    if (cur.p) later(c); else wipe(...p);
  }
  function move(e) {
    if (!cur || e.pointerId !== cur.id) return;
    const all = e.getCoalescedEvents?.() || [];
    for (const ev of all.length ? all : [e]) {
      const [x, y] = at(cur.c, ev);
      if (!cur.p) wipe(x, y);
      else if (Math.hypot(x - cur.last[0], y - cur.last[1]) < 1.5) continue;
      else cur.p.push(x, y);
      cur.last = [x, y];
    }
    if (cur.p) later(cur.c);
  }
  function finish() {
    if (!cur) return;
    const { c, t, before, p } = cur; cur = null;
    if (p) t.s = [...t.s, p];
    later(c);
    if (t.s.length === before.length) return;
    undo.push([t, before]); if (undo.length > 100) undo.shift();
    tools(); changed();
  }
  const end = e => { if (cur && e.pointerId === cur.id) finish(); };
  const bar = () => '<div class="tools" role="toolbar" aria-label="쓰기 도구"><button data-tool="pen">연필</button><button data-tool="erase">지우개</button><button data-tool="undo">되돌리기</button></div>';
  function tools() {
    document.body.classList.toggle('penonly', penOnly);
    for (const b of document.querySelectorAll('[data-tool]')) if (b.dataset.tool === 'undo') b.disabled = !undo.length; else b.setAttribute('aria-pressed', b.dataset.tool === tool);
  }
  function press(name) {
    finish();
    if (name === 'undo') { const last = undo.pop(); if (last) { last[0].s = last[1]; changed(); mount(); } } else tool = name;
    tools();
  }
  document.addEventListener('pointerdown', start);
  document.addEventListener('pointermove', move);
  document.addEventListener('pointerup', end);
  document.addEventListener('pointercancel', end);
  // 펜으로 쓰는 동안에는 화면이 밀리지 않게 한다.
  document.addEventListener('touchstart', e => { if (e.target.closest?.('canvas.ink:not(.still)') && (cur || !penOnly || e.changedTouches[0]?.touchType === 'stylus')) e.preventDefault(); }, { passive: false });
  document.addEventListener('click', e => { const b = e.target.closest('[data-tool]'); if (b) press(b.dataset.tool); });

  // 채점에 보낼 그림(base64)
  function image(strokes, wide) { const c = document.createElement('canvas'); c.width = SIZE * RES * wide; c.height = SIZE * RES; c.dataset.plain = ''; paint(c, strokes); return c.toDataURL('image/png').split(',')[1]; }
  // 획을 그림으로. hot: 빨갛게 보일 획, numbers: 획 번호와 시작하는 점을 함께 보일지
  function svg(strokes, { hot = null, label = '', dot = false } = {}) {
    if (!strokes.length) return '';
    const xs = strokes.flatMap(p => p.filter((_, i) => i % 2 === 0)), ys = strokes.flatMap(p => p.filter((_, i) => i % 2)), x = Math.min(...xs), y = Math.min(...ys), d = Math.max(Math.max(...xs) - x, Math.max(...ys) - y, 1), m = d * .12;
    const line = (p, i) => `<path d="M${p[0]} ${p[1]}${p.length > 2 ? 'L' + p.slice(2).join(' ') : 'h.1'}" stroke="${i === hot ? '#c9302c' : '#1b2a41'}"/>`;
    return `<svg class="did" role="img" aria-label="${label}" viewBox="${x - m} ${y - m} ${d + 2 * m} ${d + 2 * m}"><g fill="none" stroke-width="${d * .045}" stroke-linecap="round" stroke-linejoin="round">${strokes.map(line).join('')}${hot === null ? '' : line(strokes[hot], hot)}</g>${dot && hot !== null ? `<circle cx="${strokes[hot][0]}" cy="${strokes[hot][1]}" r="${d * .06}" fill="#c9302c"/>` : ''}</svg>`;
  }
  return { html, bar, mount, svg, image, finish, forget: () => { undo.length = 0; tool = 'pen'; }, setup: (f, c) => { find = f; changed = c; } };
})();
