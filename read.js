// 한자읽기: 앱이 단어를 골라 하나씩 띄운다. 아이가 음과 뜻을 고르면 AI가 한 번 읽고, 같이 따라 읽은 뒤 "다 읽었어요"로 넘어간다.
// 한 번에 단어의 절반을 한다. 같은 날 두 아이에게는 서로 다른 절반이 나오고, 다음 주에는 바뀐다. 지난번에 틀린 단어는 자기 절반이 아니어도 다시 넣는다.
// 틀린 단어는 끝에 한 번 더 묻는다. 틀렸다고 △를 붙이지는 않는다.
// 차례: 요일별 한자 → 틀린 단어 다시 → 복습할 글자 → 새 한자 → △ 10번 쓰기 → 한자쓰기. 새 한자는 오늘 쓸 글자의 앞에서 배운 것까지만 나온다
// 기록 reads['아이/종이']: set 이번에 고른 단어 번호(없으면 다음에 새로 고름), i set에서 다음 차례, redo 끝에 다시 물을 단어 번호, seen·miss { 단어: 나온·틀린 횟수 }, log 끝낸 기록, day 마지막으로 끝낸 날
// items: { 단어 번호: { o: ○, told, t: [△ 글자 자리], p: △를 누를 때 묻던 것(e 음, h 뜻), e: 잘못 고른 음, h: [글자 자리, 잘못 고른 뜻], bad: [틀린 글자 자리], again: 끝에 다시 물었을 때 'O'|'X' } }. heard와 mom은 버전 5까지의 기록
const SHEETS = { WED: '수요일', THU: '목요일', SAT: '토요일', NEW: '새 한자' };
const reads = {};
const Read = (() => {
  // rev: 복습하는 중이면 { left: 남은 글자, card: 글자, word: 단어(글자를 맞힌 뒤) }. sheet가 null이면 복습만 한다
  const v = { sheet: null, phase: 'ready', hint: '', told: [], pick: [], q: null, got: [], bad: [], spoken: false, rev: null, at: 0, gap: 300 };
  let turn = 0, lock = null;   // turn이 바뀌면 앞에서 부른 소리의 뒷일은 버린다
  const rec = (sheet = v.sheet, kid = S.kid) => reads[kid + '/' + sheet];
  const save = (sheet = v.sheet, kid = S.kid) => Store.set(`read/${kid}/${sheet}`, rec(sheet, kid)).catch(failed);
  const list = (sheet = v.sheet) => S.sheets[sheet];
  const again = r => r.i >= r.set.length && r.redo.length > 0;   // 틀린 단어를 다시 묻는 중
  const index = r => again(r) ? r.redo[0] : r.set[r.i];
  const item = r => r.items[index(r)] ||= {};
  const now = () => v.rev ? v.rev.word || v.rev.card : list()[index(rec())];
  const hunum = l => `${l[0][0]} ${l[1]}`.trim();
  // 파란색은 한자쓰기에서 배우고 나면 검은색, 빨간색은 둘째에게만
  const learned = (ch, kid = S.kid) => S.chars.some(c => c.ch === ch && works[kid + '/' + c.id]?.st === 'end');
  const color = (w, j, kid = S.kid) => w.f[j] === 'B' && !learned([...w.w][j], kid) ? 'blue' : w.f[j] === 'R' && kid === 1 ? 'red' : '';
  function talk(text, done) {
    const me = turn; let over = false;
    const end = () => { if (over) return; over = true; clearTimeout(timer); if (me === turn) done(); };
    const timer = setTimeout(end, 3000 + text.length * 500);   // 소리가 끝났다는 알림이 안 올 때만 쓴다. 느리게 읽으므로(rate 0.735) 넉넉히
    if (!window.speechSynthesis) return void setTimeout(end, 500);
    speechSynthesis.cancel();
    const u = talk.last = new SpeechSynthesisUtterance(text); u.lang = 'ko-KR'; u.rate = 0.735; u.onend = end; u.onerror = () => setTimeout(end, 1200); speechSynthesis.speak(u);
  }
  const go = (phase, top) => { v.phase = phase; v.at = Date.now(); render(top); };
  const clear = () => { turn++; Object.assign(v, { hint: '', told: [], pick: [], q: null, got: [], bad: [], spoken: false }); };
  // sheet가 null이면 복습만
  function open(sheet) {
    halt(); clear(); Object.assign(v, { sheet, phase: 'ready' });
    if (sheet === 'NEW' && rec().set) { const r = rec(), p = new Set(pool('NEW')); if (r.set.some(i => !p.has(i))) { if (Object.keys(r.items).length) r.log.unshift({ at: Date.now(), items: r.items }); r.set = null; } }   // 버전 8까지는 안 배운 것도 골랐다
    if (sheet && !rec().set) { Object.assign(rec(), { set: choose(sheet), i: 0, redo: [], items: {} }); save(); } view.page = 'read'; render(true);
  }
  function start() {
    try { navigator.wakeLock?.request('screen').then(l => { lock = l; }, () => {}); } catch (e) { /* 없어도 된다 */ }
    if (v.sheet && v.sheet !== 'NEW') v.rev = null; else review(); step();
  }
  const review = () => { const due = Quiz.due(); v.rev = due.length ? { left: due, card: null, word: null } : null; return !!v.rev; };
  const rest = () => { lock?.release?.().catch(() => {}); lock = null; };
  function halt() { turn++; window.speechSynthesis?.cancel(); rest(); v.rev = null; if (v.phase === 'end') return; v.phase = 'ready'; if (v.sheet && !rec()?.set) v.sheet = null; }   // 다 읽고 복습하다가 멈추면 복습만 남는다
  // 몇 번째 차례인지. 두 아이가 패드를 따로 쓰므로 날짜만으로 정한다. 요일별은 주마다, 새 한자는 수·목·토마다 1씩 는다
  function turnNo(sheet, day = today()) {
    const [y, m, d] = day.split('-').map(Number), n = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(2026, 11, 28)) / 864e5), week = Math.floor(n / 7), at = n - week * 7;   // 2026-12-28은 월요일
    return sheet === 'NEW' ? week * 3 + (at < 3 ? 0 : at < 5 ? 1 : 2) : week;
  }
  // 이번 차례에 그 아이가 맡는 절반. 두 번 나오는 단어도 한쪽에만 들어가게 단어마다 번호를 매긴다
  function half(sheet, kid = S.kid, no = turnNo(sheet)) {
    const at = new Map(); list(sheet).forEach(w => { if (!at.has(w.w)) at.set(w.w, at.size); });
    return pool(sheet, kid).filter(i => (at.get(list(sheet)[i].w) + no + kid) % 2 === 0);
  }
  const MOST = 41;   // 새 한자를 한 번에 가장 많이 고르는 수
  const amount = (sheet, kid = S.kid, no) => { const n = half(sheet, kid, no).length; return sheet === 'NEW' ? Math.min(MOST, n) : n; };
  function choose(sheet, kid = S.kid, no = turnNo(sheet)) {
    const L = list(sheet), r = rec(sheet, kid), mine = half(sheet, kid, no), need = amount(sheet, kid, no), luck = L.map(() => Math.random()), miss = i => r.miss[L[i].w] || 0, bad = i => miss(i) * 2 + Quiz.wrongs(L[i], kid);
    const back = pool(sheet, kid).filter(i => miss(i) && !mine.includes(i)).sort((a, b) => miss(b) - miss(a) || luck[a] - luck[b]).slice(0, Math.floor(need / 3));   // 다른 절반에서 틀렸던 단어
    const rest = mine.sort((a, b) => !!bad(b) - !!bad(a) || (r.seen[L[a].w] || 0) - (r.seen[L[b].w] || 0) || luck[a] - luck[b]);
    return [...back, ...rest.slice(0, need - back.length)].sort((a, b) => a - b);
  }
  // 고를 수 있는 단어 번호. 새 한자의 단어는 한자쓰기 차례대로 있다. 오늘 쓸 첫 글자의 단어가 시작되는 자리 앞까지만, 아직 안 쓴 글자가 든 단어는 빼고
  function pool(sheet, kid = S.kid) {
    const L = list(sheet), all = L.map((_, i) => i); if (sheet !== 'NEW' || !S.chars.length) return all;
    const has = (i, c) => L[i].w.includes(c.ch), not = S.chars.filter(c => { const w = works[kid + '/' + c.id]; return w?.st !== 'end' || dayKey(w.at) >= today(); });
    let at = -1; const from = S.chars.map((c, n) => { const i = all.find(i => i > at && has(i, c) && !(n && has(i, S.chars[n - 1]))); if (i !== undefined) at = i; return i; });   // 앞 글자의 단어에 섞여 나온 것은 시작이 아니다
    let end = at + 1; while (at >= 0 && end < L.length && has(end, S.chars.at(-1))) end++;
    const stop = not.length ? from.slice(S.chars.indexOf(not[0])).find(i => i !== undefined) ?? end : end;
    return all.slice(0, stop).filter(i => !not.some(c => has(i, c)));
  }
  const quiz = () => { v.q = Quiz.eum(now()); go('eum', true); };
  function step() {
    clear();
    if (v.rev?.left.length) { Object.assign(v.rev, { card: Quiz.card(v.rev.left[0]), word: null }); return quiz(); }
    if (v.rev) { v.rev = null; if (v.sheet && rec().set) say('복습을 마쳤어요. 이제 읽어요.'); }
    if (!v.sheet || !rec().set) { rest(); return go('end', true); }
    const r = rec();
    if (r.i >= r.set.length && !r.redo.length) return finish();
    quiz();
  }
  function next() { const r = rec(); if (again(r)) { item(r).again ||= 'O'; r.redo.shift(); } else r.i++; save(); step(); }

  /* ---------- 고르기 ---------- */
  const target = () => [...v.rev.word.w].indexOf(v.rev.card.w);   // 복습하는 글자가 단어의 몇 번째인지
  // 방금 알려 준 글자와 끝에 다시 묻는 단어는 아는 것으로 세지 않는다
  function note(w, j, part, right) { if (!v.told.includes(j) && !(v.sheet && !v.rev && again(rec()))) Quiz.note([...w.w][j], w.l[j][1], part, right); }
  function tile(n) {
    if (Date.now() - v.at < v.gap) return;   // 앞 화면을 누르다가 이어 눌린 것
    const w = now(), t = v.q.tiles[n];
    if (v.phase === 'hun') { const right = t === v.q.right; note(w, v.q.j, 'h', right); return right ? good() : wrong([v.q.j], 'h', t); }
    v.got.push(t); if (v.got.length < v.q.right.length) return render();
    const bad = v.q.right.flatMap((e, j) => e === v.got[j] ? [] : [j]);
    v.q.right.forEach((_, j) => note(w, j, 'e', !bad.includes(j)));
    if (bad.length) return wrong(bad, 'e', v.got.join(''));
    const j = v.rev ? (v.rev.word ? -1 : 0) : Quiz.which(w, v.told); if (j < 0) return good();
    v.q = Quiz.hun(w, j); go('hun');
  }
  function good() {
    if (v.rev && !v.rev.word && (v.rev.word = Quiz.word(v.rev.left[0]))) { say('맞아요!'); clear(); return quiz(); }   // 복습: 글자 다음에 그 글자가 든 단어
    together('good');
  }
  function wrong(bad, kind, chosen) {
    v.bad = bad;
    if (v.rev) { if (!v.rev.word || bad.includes(target())) Quiz.again(v.rev.left[0]); }
    else { const r = rec(), x = item(r); if (again(r)) x.again = 'X'; else { Object.assign(x, { bad }, kind === 'e' ? { e: chosen } : { h: [bad[0], chosen] }); if (!r.redo.includes(index(r))) r.redo.push(index(r)); } save(); }
    v.q = { ...v.q, chosen }; together('wrong');
  }
  // AI가 한 번 읽고 같이 따라 읽는다. AI가 다 읽어야 넘어갈 수 있다
  function together(phase) {
    turn++; v.spoken = false; go(phase, true); const w = now();
    talk([...w.l.map(hunum), w.r].filter(Boolean).join(', '), () => { v.spoken = true; render(); });
  }
  function seen() {   // 다 읽었어요
    turn++; window.speechSynthesis?.cancel();
    if (!v.rev) return next();
    if (v.rev.word ? !v.bad.includes(target()) : !v.bad.length) Quiz.passed(v.rev.left[0]);
    Quiz.count(); v.rev.left.shift(); step();
  }

  /* ---------- 모를 때 ---------- */
  // 안 배운 글자(요일별의 파란 글자, 새 한자는 모두)의 뜻과 음을 알려 주고 ○를 남긴다
  const untold = () => v.rev ? [] : now().l.map((_, j) => j).filter(j => !v.told.includes(j) && (v.sheet === 'NEW' || color(now(), j) === 'blue'));
  function ask() {
    const w = now(), x = item(rec()), js = untold(); if (!js.length) return;
    v.told.push(...js); x.o = x.told = true; save(); turn++; render(); talk(js.map(j => hunum(w.l[j])).join(', '), () => {});
  }
  // "모르겠어요": 어느 글자인지 고르면 △를 남기고 답을 보여 준다. 쓰기는 다 읽은 뒤에 한다. 복습에서는 답을 보여 주고 다음 날 다시 묻는다
  function give() {
    const w = now(), part = v.phase === 'hun' ? 'h' : 'e'; turn++;
    if (v.rev) { const j = v.rev.word ? target() : 0; note(w, j, part, false); return wrong([j], part, ''); }
    const one = new Set(w.w).size === 1; v.pick = one ? [0] : []; v.part = part;
    if (one) return mark3(); v.back = v.phase; go('pick');
  }
  const toggle = j => { v.pick = v.pick.includes(j) ? v.pick.filter(x => x !== j) : [...v.pick, j]; render(); };
  function mark3() {
    const r = rec(), w = now(), x = item(r), js = [...v.pick].sort(); if (!js.length) return;
    js.forEach(j => { note(w, j, v.part, false); Quiz.again([...w.w][j] + w.l[j][1]); });   // 10번 쓴 뒤 복습에도 나온다
    x.t = js; x.p = v.part; if (again(r)) x.again = 'X'; js.forEach(j => addDrill([...w.w][j], w.l[j][0][0], w.l[j][1], v.sheet));
    v.bad = js; v.hint = '△ 표시했어요. 다 읽고 나서 10번 써요.'; save(); together('wrong');
  }
  // 요일별을 끝내면 이어서 복습한다
  function finish() {
    settle(v.sheet);
    if (v.sheet !== 'NEW' && review()) { say('다 읽었어요! 이제 복습할 글자를 해요.'); return step(); }
    v.phase = 'end'; halt(); go('end', true);
  }
  function settle(sheet, kid = S.kid) {
    const r = rec(sheet, kid);
    r.set.forEach(i => { const w = list(sheet)[i].w, x = r.items[i]; r.seen[w] = (r.seen[w] || 0) + 1; r.miss[w] = Math.max(0, (r.miss[w] || 0) + (x?.bad || x?.t ? 1 : -1) + (x?.again === 'X' ? 1 : 0)); if (!r.miss[w]) delete r.miss[w]; });
    r.log.unshift({ at: Date.now(), items: r.items }); r.log.length = Math.min(r.log.length, 20);
    Object.assign(r, { i: 0, items: {}, redo: [], set: null, day: today() });
    save(sheet, kid);
  }
  const doneToday = kid => ['WED', 'THU', 'SAT'].some(k => rec(k, kid)?.day === today());

  /* ---------- 화면 ---------- */
  function ending() {
    const fresh = newLeft() ? '<p>이제 새 한자를 읽어요.</p><button class="main" data-sheet="NEW">새 한자 읽기</button>' : '';
    if (!v.sheet) return `<p class="done">오늘 복습을 다 했어요!</p>${fresh || '<button class="main" data-act="home">처음으로</button>'}`;
    const c = todays().find(x => !isEnd(x)), d = drillsLeft(), log = rec().log[0], n = log ? Object.values(log.items).filter(x => x.bad).length : 0;
    const top = `<p class="done">${SHEETS[v.sheet]} 한자를 다 읽었어요!</p>${n ? `<p>틀린 ${n}단어도 다시 봤어요.</p>` : ''}`;
    if (fresh) return top + fresh;
    if (d.length) return `${top}<p class="big" lang="ko">${d.map(x => x.ch).join(' ')}</p><p>△ 표시한 글자를 10번씩 써요.</p><button class="main" data-drill="${d[0].id}">쓰러 가기</button>`;
    return top + (c && canWrite() ? `<p class="giant" lang="ko">${c.ch}</p><button class="main" data-open="${c.id}">이어서 한자쓰기</button>` : '<button class="main" data-act="home">끝내기</button>');
  }
  const newLeft = () => !!S.sheets.NEW && doneToday(S.kid) && rec('NEW').day !== today();   // 요일별을 끝냈고 새 한자가 남음
  function ready() {
    const n = v.sheet && v.sheet !== 'NEW' ? 0 : Quiz.due().length, r = v.sheet && rec(), first = n ? `<p>먼저 배운 글자 <b>${n}개</b>를 복습해요.</p>` : '';
    if (!v.sheet) return `<h1>복습하기</h1>${first || '<p>오늘 복습할 글자가 없어요.</p>'}${n ? '<button class="main" data-read="start">시작</button>' : ''}`;
    return `<h1>${SHEETS[v.sheet]} 한자읽기</h1>${first}<p>${again(r) ? `다시 볼 단어 ${r.redo.length}개가 남았어요.` : r.i ? `${r.i}개까지 했어요. 이어서 해요.` : `이번에는 <b>${r.set.length}단어</b>를 골랐어요.`}</p>
      <p>한자를 보고 음과 뜻을 골라요.<br>AI가 한 번 읽으면 같이 따라 읽어요.</p><button class="main" data-read="start">시작</button>`;
  }
  function page() {
    const r = v.sheet && rec(), kid = esc(S.names[S.kid]), where = v.rev ? `복습 ${v.rev.left.length}개 남음` : !v.sheet ? '복습' : v.phase !== 'end' && again(r) ? `다시 볼 단어 ${r.redo.length}개 남음` : `${SHEETS[v.sheet]} ${v.phase === 'end' ? '' : `${Math.min(r.i + 1, r.set.length)} / ${r.set.length}`}`;
    const bar = `<div class="bar"><b class="me">${kid}</b><button class="back" data-act="home">${v.phase === 'end' ? '처음으로' : '그만하기'}</button><span class="count">${where}</span></div>`;
    if (v.phase === 'end' || v.phase === 'ready') return `<div class="paper">${bar}<section class="look">${v.phase === 'end' ? ending() : ready()}</section></div>`;
    const w = now(), cs = [...w.w], q = v.q, btn = (k, t, c = 'sub', off = false) => `<button class="${c}" data-read="${k}" ${off ? 'disabled' : ''}>${t}</button>`;
    const face = (under, hot = []) => `<div class="say less">${cs.map((ch, j) => `<div${hot.includes(j) ? ' class="hot"' : ''}><span class="${color(w, j)}" lang="ko">${ch}</span><b>${under(j)}</b></div>`).join('')}</div>`;
    const wrap = (who, body) => `<div class="paper">${bar}<section class="turn"><p class="whose">${v.rev ? '복습: ' : ''}${who}</p>${body}</section></div>`;
    const tiles = cls => `<div class="tiles ${cls}">${q.tiles.map((t, n) => `<button data-read="t${n}">${esc(t)}</button>`).join('')}</div>`, told = j => v.told.includes(j) ? `<small>${esc(hunum(w.l[j]))}</small>` : '';
    // 글자판은 한자 옆에: 첫째는 왼쪽, 둘째는 오른쪽. 모를 때 누르는 단추는 잘못 누르지 않게 글자판에서 떨어진 한자 아래에 둔다
    const beside = (word, pad) => `<div class="beside${S.kid === 0 ? ' left' : ''}"><div>${word}<div class="line mid">${help}</div></div><div class="pad">${pad}</div></div>`;
    const help = `${untold().length ? btn('ask', v.sheet === 'NEW' ? '안 배웠어요' : '파란 글자 알려 줘요') : ''}${btn('give', '모르겠어요', 'link')}`;
    if (v.phase === 'pick') return wrap('모르는 글자를 눌러요', `<div class="say">${cs.map((ch, j) => `<button data-read="c${j}" aria-pressed="${v.pick.includes(j)}"><span class="${color(w, j)}" lang="ko">${ch}</span></button>`).join('')}</div><div class="line mid">${btn('mark3', '골랐어요', 'main', !v.pick.length)}${btn('back', '다시 해 볼래요', 'link')}</div>`);
    if (v.phase === 'eum') return wrap(cs.length > 1 ? '음을 차례대로 눌러요' : '음을 눌러요', beside(face(j => `<i class="slot">${esc(v.got[j] || '')}</i>${told(j)}`, [v.got.length]), `${tiles('')}<div class="line mid">${btn('undo', '지우기', 'sub', !v.got.length)}</div>`));
    if (v.phase === 'hun') return wrap(`<span lang="ko">${cs[q.j]}</span>의 뜻을 눌러요`, beside(face(told, [q.j]), tiles('two')));
    const bad = v.phase === 'wrong';
    return wrap(v.spoken ? '같이 따라 읽어요' : bad ? '바른 답이에요. AI가 읽어요' : '맞아요! AI가 읽어요', `${face(j => esc(hunum(w.l[j])), v.bad)}<p class="whole">${esc(w.r)}</p>${bad && q.chosen ? `<p class="hint">고른 것: ${esc(q.chosen)}</p>` : ''}${v.hint ? `<p class="hint" role="status">${esc(v.hint)}</p>` : ''}<div class="line mid">${btn('seen', '다 읽었어요', 'main', !v.spoken)}${btn('replay', '다시 듣기', 'link', !v.spoken)}</div>`);
  }
  const ACT = { start, ask, give, mark3, seen, replay: () => together(v.phase), back: () => { v.pick = []; go(v.back); }, undo: () => { v.got.pop(); render(); } };
  const act = k => /^c\d+$/.test(k) ? toggle(+k.slice(1)) : /^t\d+$/.test(k) ? tile(+k.slice(1)) : ACT[k]();
  // 처음 화면의 읽기 단추
  const DAY = ['', '', '', 'WED', 'THU', '', 'SAT'];
  const isDay = () => !!DAY[new Date().getDay()];
  const pick = (k, off) => { const r = rec(k), n = r.set?.length; return `<button class="pick sheet" data-sheet="${k}" ${off ? 'disabled' : ''} ${DAY[new Date().getDay()] === k ? 'data-now' : ''}><b>${SHEETS[k]}</b><span>${n && r.i >= n ? `다시 볼 단어 ${r.redo.length}개 남음` : r.i ? `이어서 ${r.i} / ${n}` : r.day === today() ? '오늘 다 읽음' : off ? '요일별 다음에' : `${amount(k)}단어`}</span></button>`; };
  const picks = () => `<div class="sheets">${['WED', 'THU', 'SAT'].filter(k => S.sheets[k]).map(k => pick(k)).join('')}</div>${reviewPick()}${S.sheets.NEW ? `<div class="sheets">${pick('NEW', !canWrite())}</div>` : ''}${isDay() ? '' : '<p class="msg">한자는 수요일, 목요일, 토요일에 해요. 빠진 날 것은 오늘 해도 돼요.</p>'}`;
  // 부모님 메뉴: ○와 엄마가 확인할 것
  function report() {
    const out = Object.keys(SHEETS).filter(k => S.sheets[k]).map(k => { const r = rec(k), runs = [{ items: r.items, name: '읽는 중', no: -1 }, ...r.log.slice(0, 3).map((g, no) => ({ items: g.items, name: dayKey(g.at).slice(5).replace('-', '월 ') + '일', no }))];
      return runs.map(g => Object.entries(g.items).filter(([, x]) => x.o || x.mom || x.t || x.bad).map(([i, x]) => { const w = list(k)[i]; if (!w) return '';
        return `<li><p><b class="mid" lang="ko">${w.w}</b> ${w.l.map(l => esc(hunum(l))).join(', ')}${x.o ? ` <mark>○ ${x.told ? '알려 줌' : '모름'}</mark>` : ''}${x.t ? ` <mark>△ ${x.t.map(j => [...w.w][j]).join(' ')}</mark>` : ''} <small>${SHEETS[k]} ${g.name}</small></p>
          ${x.e ? `<p>고른 음: <b>${esc(x.e)}</b> (바른 음: ${esc(Quiz.syllables(w).join(''))})</p>` : ''}${x.h ? `<p>고른 뜻: <b lang="ko">${[...w.w][x.h[0]]}</b> ${esc(x.h[1])} (바른 뜻: ${esc(w.l[x.h[0]][0][0])})</p>` : ''}${x.again ? `<p>끝에 다시: ${x.again === 'O' ? '맞음' : '또 틀림'}</p>` : ''}<button class="link" data-erase="${k}|${g.no}|${i}">실수예요, 지우기</button>${x.heard?.length ? `<p>앱이 들은 말: ${x.heard.map(esc).join(' / ')}</p>` : ''}${x.mom ? `<div class="line">${[['O', '맞게 읽음'], ['X', '틀림']].map(([m, t]) => `<button class="sub" data-mark="${k}|${g.no}|${i}|${m}" aria-pressed="${x.mom === m}">${t}</button>`).join('')}</div>` : ''}</li>`; }).join('')).join(''); }).join('');
    return out ? `<ol class="rec">${out}</ol>` : '<p>아직 표시한 것이 없습니다.</p>';
  }
  // 실수로 누른 단어 하나를 지운다: 틀린 수, 틀려서 생긴 복습, 다시 물을 차례, 아직 안 쓴 △까지
  async function erase(d) {
    const [k, no, i] = d.split('|'), kid = S.kid, r = rec(k), run = +no < 0 ? r : r.log[no], x = run?.items[i], w = list(k)[i]; if (!x) return;
    const a = await window.ask(`<h2><span lang="ko">${w.w}</span> ${esc(w.r)}</h2><p>이 단어에서 틀린 기록을 지울까요? 이 단어 때문에 생긴 복습과 아직 쓰지 않은 △ 글자도 없어집니다.</p>`, '지우기');
    if (!a.ok || run.items[i] !== x) return;
    const noted = x.bad || x.t || [], part = x.h ? 'h' : x.e ? 'e' : x.p || 'e', told = j => x.told && (k === 'NEW' || color(w, j, kid) === 'blue');
    new Set([...noted, ...(x.t || [])]).forEach(j => Quiz.undo([...w.w][j] + w.l[j][1], noted.includes(j) && !told(j) ? part : null, kid));
    if (x.t) { const chs = x.t.map(j => [...w.w][j]); drills[kid] = drills[kid].filter(y => !(y.sheet === k && chs.includes(y.ch) && untouched(y, kid))); saveDrills(kid); }
    delete run.items[i];
    if (run === r) { r.redo = r.redo.filter(n => n !== +i); if (r.set && r.i >= r.set.length && !r.redo.length) settle(k, kid); }
    else { const n = (r.miss[w.w] || 0) - (x.bad || x.t ? 1 : 0) - (x.again === 'X' ? 1 : 0); if (n > 0) r.miss[w.w] = n; else delete r.miss[w.w]; }
    save(k, kid); render(); say('지웠습니다.');
  }
  function mark(d) { const [k, no, i, m] = d.split('|'), r = rec(k), x = (+no < 0 ? r.items : r.log[no].items)[i]; x.mom = x.mom === m ? '?' : m; save(k); render(); }
  // 버전 5까지는 모든 단어를 차례로 읽었다. 그 기록은 log로 옮기고, 읽은 단어는 나온 것으로 센다
  function renew(r, L) {
    r.redo ||= []; if (r.seen) { if (r.set && (r.set.some(i => i >= L.length) || r.i > r.set.length || (r.i === r.set.length && !r.redo.length))) Object.assign(r, { set: null, i: 0, redo: [], items: {} }); return r; }
    Object.assign(r, { seen: {}, miss: {}, set: null }); L.slice(0, r.i).forEach(w => { r.seen[w.w] = 1; });
    [r.items, r.log[0]?.items].forEach(x => Object.entries(x || {}).forEach(([i, y]) => { if (L[i] && (y.o || y.t || y.mom === 'X')) r.miss[L[i].w] = 1; }));
    if (Object.keys(r.items).length) r.log.unshift({ at: Date.now(), items: r.items });
    return Object.assign(r, { i: 0, items: {}, redo: [] });
  }
  // 부모님 메뉴의 "읽기 기록 지우기". 한자쓰기, 시험, 쓰기 시작한 △ 글자는 그대로 둔다
  const untouched = (d, kid) => { const w = work(d.id, kid); return w.st !== 'end' && !Object.values(w.fields).some(x => x.s.length || x.ok || x.tries.length); };
  async function wipe() {
    const kid = S.kid;
    const a = await window.ask(`<h2>${esc(S.names[kid])}의 읽기 기록을 모두 지울까요?</h2><p><b>지우는 것:</b> 수·목·토요일과 새 한자의 읽기, 읽을 줄 아는 글자와 헷갈리는 글자, 복습 날짜, 아직 쓰지 않은 △ 글자</p><p><b>남는 것:</b> 한자쓰기, 시험, 이미 쓴 △ 글자</p><p>오늘 읽기를 끝낸 것도 지워져서, 한자쓰기는 다시 읽어야 열립니다. 지우면 되돌릴 수 없습니다.</p>`, '지우기');
    if (!a.ok) return;   // window.ask: 이 파일의 ask와 다른, 묻는 창
    halt(); Object.keys(S.sheets).forEach(k => { reads[kid + '/' + k] = { i: 0, items: {}, redo: [], set: null, seen: {}, miss: {}, log: [], day: '' }; save(k, kid); });
    drills[kid] = drills[kid].filter(d => !untouched(d, kid)); saveDrills(kid); Quiz.wipe(kid); render(); say('읽기 기록을 지웠습니다.');
  }
  const load = () => Promise.all([Quiz.load(), Exam.load(), ...S.names.flatMap((_, kid) => Object.keys(S.sheets).map(async k => { const key = kid + '/' + k; reads[key] = renew(reads[key] || await Store.get(`read/${kid}/${k}`) || { i: 0, items: {}, log: [], day: '' }, list(k)); }))]);
  return { wipe, half, turnNo, erase, pool, pick, open, page, picks, report, mark, load, halt, doneToday, color, act, v, rec, step, now, choose, amount, renew };})();
