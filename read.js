// 한자읽기: AI와 한 단어씩 번갈아 읽는다. 틀렸다고 판단하지 않고, 다르게 들리면 한 번 더 듣고 엄마가 볼 목록에 남긴다.
// 기록 reads['아이/종이']: i 다음 단어, first 먼저 읽는 쪽(ai|kid), items: { 단어 번호: { o: ○, told, asked, again, heard, mom: '?'|'O'|'X', t: [△ 글자 자리] } }, log: 끝낸 기록, day: 마지막으로 끝낸 날
const SHEETS = { WED: '수요일', THU: '목요일', SAT: '토요일', NEW: '새 한자' };
const reads = {};
const Read = (() => {
  const QUIET = 2500;   // 말이 끝나고 이만큼 조용하면 다 읽은 것으로 본다
  const v = { sheet: null, phase: 'ready', hint: '', told: [], pick: [], still: 0, noMic: false };
  let turn = 0, lock = null;   // turn이 바뀌면 앞에서 부른 소리와 듣기의 뒷일은 버린다
  const rec = (sheet = v.sheet, kid = S.kid) => reads[kid + '/' + sheet];
  const save = (sheet = v.sheet, kid = S.kid) => Store.set(`read/${kid}/${sheet}`, rec(sheet, kid)).catch(failed);
  const list = (sheet = v.sheet) => S.sheets[sheet];
  const aiTurn = r => (r.i % 2 === 0) === (r.first === 'ai');
  const item = r => r.items[r.i] ||= { heard: [] };
  const hunum = l => `${l[0][0]} ${l[1]}`;
  // 파란색은 한자쓰기에서 배우고 나면 검은색, 빨간색은 둘째에게만
  const learned = (ch, kid = S.kid) => S.chars.some(c => c.ch === ch && works[kid + '/' + c.id]?.st === 'end');
  const color = (w, j, kid = S.kid) => w.f[j] === 'B' && !learned([...w.w][j], kid) ? 'blue' : w.f[j] === 'R' && kid === 1 ? 'red' : '';

  function talk(text, done) {
    const me = turn; let over = false;
    const end = () => { if (over) return; over = true; clearTimeout(timer); if (me === turn) done(); };
    const timer = setTimeout(end, 2000 + text.length * 350);
    if (!window.speechSynthesis) return;
    speechSynthesis.cancel();
    const u = talk.last = new SpeechSynthesisUtterance(text); u.lang = 'ko-KR'; u.rate = 1.05; u.onend = end; u.onerror = () => setTimeout(end, 1200); speechSynthesis.speak(u);
  }
  function open(sheet) { Object.assign(v, { sheet, phase: 'ready', hint: '', told: [], still: 0 }); view.page = 'read'; render(true); }
  function start() { v.noMic = !Voice.can(); try { navigator.wakeLock?.request('screen').then(l => { lock = l; }, () => {}); } catch (e) { /* 없어도 된다 */ } step(); }
  function halt() { turn++; Voice.drop(); window.speechSynthesis?.cancel(); lock?.release?.().catch(() => {}); lock = null; if (v.phase !== 'end') v.phase = 'ready'; }
  function step() {
    const r = rec(), w = list()[r.i]; turn++; Object.assign(v, { hint: '', told: [], pick: [], still: 0 });
    if (!w) return finish();
    if (!aiTurn(r)) return listen();
    v.phase = 'ai'; render(true);
    talk([...w.l.map(hunum), w.r].filter(Boolean).join(', '), next);
  }
  function next() { const r = rec(); if (r.items[r.i] && !Object.keys(r.items[r.i]).some(k => k !== 'heard')) delete r.items[r.i]; r.i++; save(); step(); }
  function listen() {
    const me = ++turn;
    if (v.noMic) { v.phase = 'wait'; return render(true); }
    v.phase = 'listen'; render(true);
    Voice.listen(t => Hear.asks(t) || Hear.check(t, list()[rec().i]).ok, (t, bad) => {
      if (me !== turn) return;
      if (bad) { Object.assign(v, { noMic: true, phase: 'wait', hint: '마이크로 듣지 못해요. 소리 내어 읽고 "읽었어요"를 눌러요.' }); return render(); }
      if (!t) { if (++v.still < 3) return listen(); v.phase = 'wait'; v.hint = '준비되면 "읽기"를 눌러요.'; return render(); }   // 머뭇거리면 기다린다
      heard(t);
    }, QUIET);
  }
  function heard(t) {
    const r = rec(), w = list()[r.i], ok = Hear.check(t, w).ok;
    if (ok) return next();
    if (Hear.gives(t)) return give();
    if (Hear.asks(t)) return ask();
    const x = item(r); x.heard.push(t.slice(0, 80));
    if (x.again) { x.mom = '?'; return next(); }
    x.again = true; say2('한 번 더 들려줘요.');
  }
  const say2 = text => { turn++; v.hint = text; v.phase = 'tell'; save(); render(); talk(text, listen); };
  // 요일별: 파란 글자만 알려 준다. 다른 글자는 한 번 더 읽게 하고, 그래도 모르면 ○만 남기고 넘어간다. 새 한자: 모두 알려 준다. 어느 쪽이든 ○를 남긴다.
  function ask() {
    const r = rec(), w = list()[r.i], x = item(r), tell = w.l.map((_, j) => j).filter(j => !v.told.includes(j) && (v.sheet === 'NEW' || color(w, j) === 'blue'));
    Voice.drop();
    if (tell.length) { v.told.push(...tell); x.o = x.told = true; return say2(tell.map(j => hunum(w.l[j])).join(', ')); }
    if (x.asked) { x.o = true; return next(); }
    x.asked = true; say2('한 번 더 읽어 봐요.');
  }
  // "모르겠어": 어느 글자인지 고르면 △를 남기고 뜻과 음을 알려 준 뒤 넘어간다. 쓰기는 다 읽은 뒤에 한다
  function give() {
    const w = list()[rec().i], one = new Set(w.w).size === 1; turn++; Voice.drop(); v.pick = one ? [0] : []; v.hint = '';
    if (one) return mark3(); v.phase = 'pick'; render();
  }
  const toggle = j => { v.pick = v.pick.includes(j) ? v.pick.filter(x => x !== j) : [...v.pick, j]; render(); };
  function mark3() {
    const r = rec(), w = list()[r.i], x = item(r), js = [...v.pick].sort(); if (!js.length) return;
    x.t = js; js.forEach(j => addDrill([...w.w][j], w.l[j][0][0], w.l[j][1], v.sheet)); v.told = [...new Set([...v.told, ...js])];
    turn++; v.hint = '△ 표시했어요. 다 읽고 나서 10번 써요.'; v.phase = 'tell'; save(); render(); talk(js.map(j => hunum(w.l[j])).join(', '), next);
  }
  function finish() {
    const r = rec(); r.log.unshift({ at: Date.now(), first: r.first, items: r.items }); r.log.length = Math.min(r.log.length, 20);
    Object.assign(r, { i: 0, items: {}, first: r.first === 'ai' ? 'kid' : 'ai', day: today() });
    save(); halt(); v.phase = 'end'; render(true);
  }
  const doneToday = kid => ['WED', 'THU', 'SAT'].some(k => rec(k, kid)?.day === today());

  function page() {
    const r = rec(), all = list(), w = all[r.i], kid = esc(S.names[S.kid]);
    const bar = `<div class="bar"><b class="me">${kid}</b><button class="back" data-act="home">${v.phase === 'end' ? '처음으로' : '그만하기'}</button><span class="count">${SHEETS[v.sheet]} ${v.phase === 'end' ? all.length : r.i} / ${all.length}</span></div>`;
    if (v.phase === 'end') { const c = todays().find(x => !isEnd(x)), d = drillsLeft(); if (d.length) return `<div class="paper">${bar}<section class="look"><p class="done">${SHEETS[v.sheet]} 한자를 다 읽었어요!</p><p class="big" lang="ko">${d.map(x => x.ch).join(' ')}</p><p>△ 표시한 글자를 10번씩 써요.</p><button class="main" data-drill="${d[0].id}">쓰러 가기</button></section></div>`; return `<div class="paper">${bar}<section class="look"><p class="done">${SHEETS[v.sheet]} 한자를 다 읽었어요!</p>${c && canWrite() ? `<p class="giant" lang="ko">${c.ch}</p><button class="main" data-open="${c.id}">이어서 한자쓰기</button>` : '<button class="main" data-act="home">끝내기</button>'}</section></div>`; }
    if (v.phase === 'ready') return `<div class="paper">${bar}<section class="look"><h1>${SHEETS[v.sheet]} 한자읽기</h1><p>${r.i ? `${r.i}개까지 읽었어요. 이어서 읽어요.` : `이번에는 <b>${r.first === 'ai' ? 'AI' : kid}</b>가 먼저 읽어요.`}</p><p>AI와 한 단어씩 번갈아 읽어요.<br>글자마다 뜻과 음을 읽고, 단어를 읽어요.</p><button class="main" data-read="start">시작</button></section></div>`;
    const ai = v.phase === 'ai', chars = [...w.w];
    if (v.phase === 'pick') return `<div class="paper">${bar}<section class="turn kid"><p class="whose">모르는 글자를 눌러요</p><div class="say">${chars.map((ch, j) => `<button data-read="c${j}" aria-pressed="${v.pick.includes(j)}"><span class="${color(w, j)}" lang="ko">${ch}</span></button>`).join('')}</div>
      <div class="line mid"><button class="main" data-read="mark3" ${v.pick.length ? '' : 'disabled'}>골랐어요</button><button class="link" data-read="listen">다시 읽어 볼래요</button></div></section></div>`;
    return `<div class="paper">${bar}<section class="turn ${ai ? 'ai' : 'kid'}"><p class="whose">${ai ? 'AI가 읽어요' : `${kid} 차례예요`}</p>
      <div class="say">${chars.map((ch, j) => `<div><span class="${color(w, j)}" lang="ko">${ch}</span><b>${ai || v.told.includes(j) ? esc(hunum(w.l[j])) : ''}</b></div>`).join('')}</div>
      <p class="whole">${ai && w.r ? esc(w.r) : w.r ? '' : '뜻과 음만 읽어요'}</p>
      <p class="hint" role="status">${v.phase === 'listen' ? esc(v.hint) || '듣고 있어요…' : esc(v.hint)}</p>
      ${ai ? '' : `<div class="line mid">${v.phase === 'listen' ? '<button class="main" data-read="stop">다 읽었어요</button>' : v.phase === 'wait' ? (v.noMic ? '<button class="main" data-read="next">읽었어요</button>' : '<button class="main" data-read="listen">읽기</button>') : ''}
        <button class="sub" data-read="ask" ${v.phase === 'tell' ? 'disabled' : ''}>${v.sheet === 'NEW' ? '안 배웠어요' : '알려 줘요'}</button><button class="sub" data-read="give" ${v.phase === 'tell' ? 'disabled' : ''}>모르겠어요</button>${v.noMic && Voice.can() ? '<button class="link" data-read="mic">마이크 다시 켜기</button>' : ''}</div>`}</section></div>`;
  }
  const ACT = { start, listen, ask, give, mark3, stop: () => Voice.stop(), next: () => next(), mic: () => { v.noMic = false; listen(); } };

  // 처음 화면의 읽기 단추
  const now = ['', '', '', 'WED', 'THU', '', 'SAT'];
  const picks = () => `<div class="sheets">${Object.keys(SHEETS).filter(k => S.sheets[k]).map(k => { const r = rec(k), n = list(k).length; return `<button class="pick sheet" data-sheet="${k}" ${now[new Date().getDay()] === k ? 'data-now' : ''}><b>${SHEETS[k]}</b><span>${r.i ? `이어서 ${r.i} / ${n}` : r.day === today() ? '오늘 다 읽음' : `${n}단어`}</span></button>`; }).join('')}</div>`;

  // 부모님 메뉴: ○와 엄마가 확인할 것
  function report() {
    const out = Object.keys(SHEETS).filter(k => S.sheets[k]).map(k => { const r = rec(k), runs = [{ items: r.items, name: '읽는 중', no: -1 }, ...r.log.slice(0, 3).map((g, no) => ({ items: g.items, name: dayKey(g.at).slice(5).replace('-', '월 ') + '일', no }))];
      return runs.map(g => Object.entries(g.items).filter(([, x]) => x.o || x.mom || x.t).map(([i, x]) => { const w = list(k)[i]; if (!w) return '';
        return `<li><p><b class="mid" lang="ko">${w.w}</b> ${w.l.map(l => esc(hunum(l))).join(', ')}${x.o ? ` <mark>○ ${x.told ? '알려 줌' : '모름'}</mark>` : ''}${x.t ? ` <mark>△ ${x.t.map(j => [...w.w][j]).join(' ')}</mark>` : ''} <small>${SHEETS[k]} ${g.name}</small></p>
          ${x.heard.length ? `<p>앱이 들은 말: ${x.heard.map(esc).join(' / ')}</p>` : ''}${x.mom ? `<div class="line">${[['O', '맞게 읽음'], ['X', '틀림']].map(([m, t]) => `<button class="sub" data-mark="${k}|${g.no}|${i}|${m}" aria-pressed="${x.mom === m}">${t}</button>`).join('')}</div>` : ''}</li>`; }).join('')).join(''); }).join('');
    return out ? `<ol class="rec">${out}</ol>` : '<p>아직 표시한 것이 없습니다.</p>';
  }
  function mark(d) { const [k, no, i, m] = d.split('|'), r = rec(k), x = (+no < 0 ? r.items : r.log[no].items)[i]; x.mom = x.mom === m ? '?' : m; save(k); render(); }
  const load = () => Promise.all(S.names.flatMap((_, kid) => Object.keys(S.sheets).map(async k => { reads[kid + '/' + k] ||= await Store.get(`read/${kid}/${k}`) || { i: 0, first: 'ai', items: {}, log: [], day: '' }; const r = rec(k, kid); if (r.i >= list(k).length) r.i = 0; })));
  return { open, page, picks, report, mark, load, halt, doneToday, color, act: k => /^c\d+$/.test(k) ? toggle(+k.slice(1)) : ACT[k](), v, rec, heard, step };
})();
