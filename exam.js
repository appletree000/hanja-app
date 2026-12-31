// 시험: 2027년 1월 3일부터 4주마다 일요일에 40문제를 본다. 그사이 한자쓰기로 배운 새 글자(수·목·토에 두 글자씩, 24개)가 모두 나온다. 한자를 보고 뜻과 음을 쓴다.
// exams[아이] = [{ day 시험 날, at, ids: 새 글자 번호, items: [{ ch, eum, huns, eums, fresh }], fields: { '문제-m|e': { s 획, ok: true|false|'mom', why } }, st: 'write'|'end', page, end, demo }]
const exams = [];
const Exam = (() => {
  const FIRST = '2027-01-03', EVERY = 28, FRESH = 24, TOTAL = 40, PER = 4, BATCH = 20;   // 새 글자, 모두 몇 문제, 한 화면의 문제, AI에 한 번에 보내는 칸
  let now = null, busy = false, stuck = '', timer = 0;
  const PART = { m: ['뜻', 2], e: ['음', 1.2] };
  const save = (kid = S.kid, x = now) => x?.demo ? null : Store.set('exam/' + kid, exams[kid]).catch(failed);
  const load = () => Promise.all(S.names.map(async (_, kid) => { exams[kid] ||= await Store.get('exam/' + kid) || []; }));
  const slot = key => now && now.st === 'write' && !busy ? (now.fields[key] ||= { s: [], ok: null }) : null;
  const changed = () => { const kid = S.kid, x = now; clearTimeout(timer); timer = setTimeout(save, 300, kid, x); left(); };

  /* ---------- 언제, 무엇을 ---------- */
  const mixed = a => a.map(x => [Math.random(), x]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  // 다음 시험 날, 그리고 오늘까지 온 마지막 시험 날(아직 없으면 '')
  const next = (day = today()) => { let d = FIRST; while (d <= day) d = Quiz.addDays(d, EVERY); return d; };
  const last = (day = today()) => day < FIRST ? '' : Quiz.addDays(next(day), -EVERY);
  const shown = day => `${+day.slice(5, 7)}월 ${+day.slice(8)}일`;
  // 아직 시험에 나오지 않은, 쓰기를 끝낸 글자. 먼저 배운 것부터
  function fresh(kid = S.kid) { const did = new Set((exams[kid] || []).flatMap(x => x.ids)); return S.chars.filter(c => works[kid + '/' + c.id]?.st === 'end' && !did.has(c.id)).sort((a, b) => works[kid + '/' + a.id].at - works[kid + '/' + b.id].at); }
  const open = (kid = S.kid) => (exams[kid] || []).find(x => x.st === 'write');
  // 시험 날이 되었고 그날 시험을 아직 안 봤으면 볼 때까지 열어 둔다
  const ready = (kid = S.kid) => !!open(kid) || (!!last() && !(exams[kid] || []).some(x => x.day === last()));
  function item(ch, eum, isNew) { const a = Quiz.all(ch), c = S.chars.find(x => x.ch === ch), l = Quiz.letter(ch, eum); return { ch, eum, fresh: isNew, huns: [...new Set([...(isNew ? [c.hun] : []), ...(l?.[0] || []), ...(c ? [c.hun, c.mean] : []), ...(a?.l.flatMap(x => x[0]) || [])])], eums: [...new Set([eum, ...(a?.eums || [])])] }; }
  // 새 글자 모두에, 요일별에서 틀린 글자를 먼저 더하고 나머지는 배운 글자에서 고른다
  function make(L, demo) {
    const have = new Set(L.map(c => c.ch)), more = [], add = (ch, eum) => { if (more.length < TOTAL - L.length && !have.has(ch)) { have.add(ch); more.push(item(ch, eum, false)); } };
    Quiz.hard().forEach(key => add(Quiz.chOf(key), Quiz.eumOf(key)));
    mixed(['WED', 'THU', 'SAT'].flatMap(k => S.sheets[k] || []).flatMap(w => [...w.w].map((ch, j) => [ch, w.l[j][1]]))).forEach(([ch, eum]) => knows(ch) && add(ch, eum));
    return { day: demo ? '' : last(), at: Date.now(), ids: L.map(c => c.id), items: mixed([...L.map(c => item(c.ch, c.eum, true)), ...more]), fields: {}, st: 'write', page: -1, end: 0, ...(demo ? { demo } : {}) };
  }
  function begin(demo) {
    if (demo) now = make(S.chars.slice(0, FRESH), true);
    else { now = open(); if (!now) { if (!ready()) return; now = make(fresh().slice(0, TOTAL)); exams[S.kid].push(now); save(); } }
    stuck = ''; Ink.forget(); Object.assign(view, { page: 'exam', parent: false }); render(true);
  }
  // 처음 화면
  function card() {
    const old = exams[S.kid]?.filter(x => x.st === 'end').at(-1), go = ready();
    return `<section class="now"><h2>3. 시험</h2>${go ? `<button class="review" data-exam="begin"><b>한자 시험 ${TOTAL}문제</b><span>${open() ? '이어서 하기' : '시작하기'}</span></button>` : `<p class="msg">다음 시험은 <b>${shown(next())} 일요일</b>이에요. 새로 배운 글자가 모두 나와요. 지금 <b>${fresh().length}개</b>예요.</p>`}${old ? `<p>지난 시험: <b>${score(old).good} / ${old.items.length}</b> <button class="link" data-exam="last">다시 보기</button></p>` : ''}</section>`;
  }

  /* ---------- 채점 ---------- */
  const f = (x, i, k) => x.fields[`${i}-${k}`] || { s: [], ok: null };
  const state = (x, i) => { const a = ['m', 'e'].map(k => f(x, i, k).ok); return a.includes(false) ? 'X' : a.every(o => o === true) ? 'O' : '?'; };
  function score(x) { const all = x.items.map((_, i) => state(x, i)); return { good: all.filter(s => s === 'O').length, mom: all.filter(s => s === '?').length }; }
  const pages = () => Math.ceil(now.items.length / PER);
  const blanks = () => now.items.flatMap((_, i) => ['m', 'e'].filter(k => !f(now, i, k).s.length));
  function left() { const el = $('#left'); if (el && now) { const n = blanks().length; el.textContent = n ? `빈 칸 ${n}개` : '모두 채웠어요.'; } }
  async function submit() {
    Ink.finish(); if (busy) return;
    const x = now, kid = S.kid, n = blanks().length, a = await ask(`<h2>시험지를 낼까요?</h2><p>${n ? `빈 칸이 ${n}개 있어요. 빈 칸은 틀린 것으로 해요.` : '모두 썼어요. 내고 나면 고칠 수 없어요.'}</p>`, '낼래요', '더 볼래요');
    if (a.ok && now === x) await grade(x, kid);
  }
  async function grade(x, kid) {
    const list = x.items.flatMap((q, i) => ['m', 'e'].map(k => { const key = `${i}-${k}`; return { key, k, box: x.fields[key] ||= { s: [], ok: null }, want: k === 'm' ? Quiz.forms(q.huns) : q.eums }; })).filter(z => z.box.ok === null);
    list.filter(z => !z.box.s.length).forEach(z => { z.box.ok = false; z.box.why = '쓰지 않음'; });
    const rest = list.filter(z => z.box.s.length); clearTimeout(timer);
    if (!S.key) rest.forEach(z => { z.box.ok = 'mom'; });
    else {
      busy = true; stuck = ''; if (now === x) render(true);
      try { for (let i = 0; i < rest.length; i += BATCH) {   // 나누어 보내고, 채점한 것은 바로 남긴다
        const part = rest.slice(i, i + BATCH), res = await Grader.read(S.key, part.map(z => ({ id: z.key, kind: '한글', want: z.want, image: Ink.image(z.box.s, PART[z.k][1]) })));
        part.forEach(z => { const g = res[z.key]; z.box.ok = g.r === 'O' ? true : g.r === '?' ? 'mom' : false; if (g.r === 'X') z.box.why = g.read ? `"${g.read}"로 보임` : '읽지 못함'; }); await save(kid, x);
      } } catch (e) { console.error('exam', e.code || e, e.detail || ''); busy = false; stuck = ERRORS[e.code] || '채점하지 못했어요. 다시 눌러 주세요.'; await save(kid, x); if (now === x) render(true); return; }
      busy = false;
    }
    await close(x, kid);
  }
  async function close(x, kid) {
    x.st = 'end'; x.end = Date.now();
    if (!x.demo) x.items.forEach((q, i) => ['m', 'e'].forEach(k => { const ok = f(x, i, k).ok; if (ok !== 'mom') result(q, k, ok, kid); }));
    await save(kid, x); if (now === x && view.page === 'exam') render(true);
  }
  // 틀린 글자는 다음 날부터 복습에 나온다
  function result(q, k, ok, kid) { Quiz.note(q.ch, q.eum, k === 'm' ? 'h' : 'e', ok, kid); if (!ok) Quiz.again(q.ch + q.eum, kid); }
  function skip() { now.items.forEach((_, i) => ['m', 'e'].forEach(k => { const b = now.fields[`${i}-${k}`]; if (b?.ok === null) { b.ok = b.s.length ? 'mom' : false; } })); stuck = ''; return close(now, S.kid); }
  // 엄마가 맞고 틀림을 정한다
  function mark(d) { const [no, key, m] = d.split('|'), x = exams[S.kid][no], b = x.fields[key], ok = m === 'O'; if (b.ok === ok) return; b.ok = ok; const [i, k] = key.split('-'); result(x.items[i], k, ok, S.kid); save(S.kid, x); render(); }

  /* ---------- 화면 ---------- */
  const pic = b => b.s.length ? Ink.svg(b.s, { label: '쓴 글씨' }) : '<span class="none">빈 칸</span>';
  const answer = q => `${q.huns[0]} ${q.eum}`;
  function result1(x) {
    const s = score(x), bad = x.items.map((q, i) => [q, i]).filter(([, i]) => state(x, i) === 'X');
    return `<section class="look"><p class="done">시험이 끝났어요!</p><p class="points"><b>${s.good}</b> / ${x.items.length}</p>${s.mom ? `<p>엄마가 확인할 것이 ${s.mom}문제 있어요.</p>` : ''}${x.demo ? '<p>연습이라 기록에 남지 않아요.</p>' : ''}
      ${bad.length ? `<h1>다시 볼 글자</h1><div class="again">${bad.map(([q]) => `<figure><span class="big" lang="ko">${q.ch}</span><figcaption>${esc(answer(q))}</figcaption></figure>`).join('')}</div>${x.demo ? '' : '<p>내일부터 복습에 나와요.</p>'}` : ''}<button class="main" data-act="home">처음으로</button></section>`;
  }
  function page() {
    const x = now, bar = (mid, tail = '') => `<div class="bar"><b class="me">${esc(S.names[S.kid])}</b><button class="back" data-act="home">${x.st === 'end' ? '처음으로' : '그만하기'}</button>${mid}${tail}</div>`;
    if (x.st === 'end') return `<div class="paper">${bar('')}${result1(x)}</div>`;
    if (busy) return `<div class="paper">${bar('')}<section class="look"><h1>채점하고 있어요…</h1><p>1분쯤 걸려요. 화면을 끄지 말고 기다려요.</p></section></div>`;
    if (x.page < 0) return `<div class="paper">${bar('')}<section class="look"><h1>한자 시험</h1><p>모두 <b>${x.items.length}문제</b>예요. 한자를 보고 뜻과 음을 써요.<br>모르는 것은 비워 두고 넘어가도 돼요.<br>그만두어도 쓴 것은 남아 있어요.</p><button class="main" data-exam="next">시작</button></section></div>`;
    const from = x.page * PER, end = x.page === pages() - 1;
    return `<div class="paper">${bar(`<span class="count">${from + 1}~${Math.min(from + PER, x.items.length)}번 / ${x.items.length}</span>`, Ink.bar())}${stuck ? `<div class="stuck" role="alert"><p>${esc(stuck)}</p><button class="sub" data-exam="skip">채점하지 않고 엄마에게 보이기</button></div>` : ''}
      <ol class="exam">${x.items.slice(from, from + PER).map((q, n) => { const i = from + n; return `<li><b class="no">${i + 1}</b><span class="big" lang="ko">${q.ch}</span>${Object.entries(PART).map(([k, [name, wide]]) => `<div class="cell ${k}">${Ink.html(`${i}-${k}`, `${i + 1}번 ${name} 쓰는 칸`, f(x, i, k).ok !== null, wide, true)}<p class="cap">${name}</p></div>`).join('')}</li>`; }).join('')}</ol>
      <div class="line turnpage"><b id="left"></b>${x.page ? '<button class="sub" data-exam="prev">이전</button>' : ''}<button class="main" data-exam="${end ? 'submit' : 'next'}">${end ? '다 썼어요' : '다음'}</button></div></div>`;
  }
  // 부모님 메뉴
  function report() {
    const done = (exams[S.kid] || []).map((x, no) => [x, no]).filter(([x]) => x.st === 'end').reverse();
    const body = done.slice(0, 3).map(([x, no]) => { const s = score(x); return `<p><b>${shown(dayKey(x.end))}</b> ${s.good} / ${x.items.length}${s.mom ? ` <mark>엄마가 확인할 것 ${s.mom}문제</mark>` : ''}</p><ol class="rec">${x.items.map((q, i) => state(x, i) === 'O' ? '' : `<li><p><b class="mid" lang="ko">${q.ch}</b> ${esc(answer(q))}${q.fresh ? '' : ' <small>요일별</small>'}</p><div class="tried">${['m', 'e'].filter(k => f(x, i, k).ok !== true).map(k => { const b = f(x, i, k); return `<figure>${pic(b)}<figcaption>${PART[k][0]}: ${esc(b.why || (b.ok === 'mom' ? '확인해 주세요' : '틀림'))}</figcaption><div class="line">${[['O', '맞음'], ['X', '틀림']].map(([m, t]) => `<button class="sub" data-exammark="${no}|${i}-${k}|${m}" aria-pressed="${b.ok === (m === 'O')}">${t}</button>`).join('')}</div></figure>`; }).join('')}</div></li>`).join('')}</ol>`; }).join('');
    return `${body || '<p>아직 본 시험이 없습니다.</p>'}<button class="sub" data-exam="demo">시험 연습해 보기(기록에 남지 않음)</button>`;
  }
  const move = d => { Ink.finish(); Ink.forget(); clearTimeout(timer); now.page += d; save(); render(true); };
  const ACT = { begin: () => begin(false), demo: () => begin(true), last: () => { now = exams[S.kid].filter(x => x.st === 'end').at(-1); view.page = 'exam'; render(true); }, next: () => move(1), prev: () => move(-1), submit, skip };
  // 그만둘 때 쓰던 것을 바로 남긴다
  function halt() { if (view.page === 'exam' && now?.st === 'write') { clearTimeout(timer); save(); } }
  return { load, card, page, report, slot, changed, left, halt, mark, act: k => ACT[k](), begin, fresh, next, last, ready, score, grade, get now() { return now; } };
})();
