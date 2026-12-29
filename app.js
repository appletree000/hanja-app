const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const VERSION = 'hanja-app-1';   // 앱을 새로 올릴 때 sw.js의 이름과 함께 올린다
const CELLS = 12, DAILY = 2, HELP = 2;   // 글자마다 쓰는 칸, 하루에 하는 글자, 엄마에게 넘길 수 있게 되는 틀린 횟수

// 다른 앱과 같은 주소에 올려도 섞이지 않게 저장 이름을 다르게 한다.
const Store = (() => {
  const open = new Promise((ok, no) => { const r = indexedDB.open('hanja-app', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const run = async (mode, f) => { const db = await open; return new Promise((ok, no) => { const t = db.transaction('kv', mode), q = f(t.objectStore('kv')); t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => no(t.error); }); };
  return { get: k => run('readonly', s => s.get(k)), set: (k, v) => run('readwrite', s => s.put(v, k)) };
})();

const S = { key: '', use: {}, pin: '', kid: 0, names: ['첫째', '둘째'], early: {}, open: {}, sheets: {}, chars: [] };   // early: 오늘 더 열어 준 횟수 { day, n }, open: 읽기 전에 쓰기를 열어 준 날
// 기록은 works['아이/글자 번호']. st: look 글자 보기, write 쓰기, read 어휘 읽기, check 확인, end 끝남
// cells: 칸마다 { s: 획, ok: true 맞음 | 'mom' 엄마에게 보임, tries: 틀린 것 [{ s, kind, why, at, right }] }
// fields: 확인 칸마다 cells와 같은 모양. 이름은 '단어-글자-종류'(h 한자, m 훈, e 음). look: 한자를 보고 씀
// words: 어휘마다 { ok: true | 'mom', told: 음을 알려 줌, heard: 들은 말 }
const works = {};
const view = { page: 'home', id: null, parent: false, look: null, hearing: null, busy: false, stuck: '' };
const newWork = () => ({ st: 'look', cells: Array.from({ length: CELLS }, () => ({ s: [], ok: false, tries: [] })), words: {}, fields: {}, at: 0 });
const work = (id = view.id, kid = S.kid) => works[kid + '/' + id];
const char = (id = view.id) => S.chars.find(c => c.id === id);
const fieldOf = (w, key) => (w.fields ||= {})[key] ||= { s: [], ok: false, tries: [] };
const KINDS = { h: ['한자', 1], m: ['훈', 1.7], e: ['음', 1] };
// 확인 칸 목록: { key, k 종류, c 한자, want 맞는 답 }
const fieldsOf = c => c.check.flatMap((v, i) => v.letters.flatMap((l, j) => Object.keys(KINDS).map(k => ({ key: `${i}-${j}-${k}`, k, c: l.c, want: k === 'h' ? [l.c] : k === 'm' ? l.hun : [l.eum] }))));
const wordOf = (w, i) => w.words[i] ||= { ok: false, told: false, heard: [] };

const dayKey = at => { const d = new Date(at); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-'); };
const today = () => dayKey(Date.now());
const isEnd = c => work(c.id).st === 'end';
function todays() {   // 오늘 끝낸 글자와 이어서 할 글자
  const did = S.chars.filter(c => isEnd(c) && dayKey(work(c.id).at) === today()), e = S.early[S.kid], room = DAILY * (1 + (e?.day === today() ? e.n : 0)) - did.length;
  return [...did, ...S.chars.filter(c => !isEnd(c)).slice(0, Math.max(0, room))];
}

// 요일별 한자를 읽고 나서 쓴다
const canWrite = () => !Object.keys(S.sheets).length || Read.doneToday(S.kid) || S.open[S.kid] === today();
const failed = e => { console.error('save', e); say('저장하지 못했어요. 패드의 저장 공간을 확인해 주세요.'); };
const saveWork = (id = view.id, kid = S.kid) => Store.set(`work/${kid}/${id}`, works[kid + '/' + id]).catch(failed);
const saveSet = () => { const { chars, sheets, ...rest } = S; return Store.set('set', rest).catch(failed); };
const loadWorks = () => Promise.all(S.names.flatMap((_, kid) => S.chars.map(async c => { works[kid + '/' + c.id] ||= await Store.get(`work/${kid}/${c.id}`) || newWork(); })));
function say(text) { const el = $('#say'); el.textContent = text; el.classList.add('on'); clearTimeout(say.t); say.t = setTimeout(() => el.classList.remove('on'), 4000); }
let timer;
Ink.setup(key => view.id === null || view.busy ? null : key.includes('-') ? fieldOf(work(), key) : work().cells[key], () => { const id = view.id, kid = S.kid; clearTimeout(timer); timer = setTimeout(saveWork, 300, id, kid); progress(); });

/* ---------- 처음 화면 ---------- */
function home() {
  const list = todays(), left = list.filter(c => !isEnd(c));
  const lock = !canWrite();
  return `<div class="home"><h1>한자앱</h1>
    <div class="kids" role="group" aria-label="이름 고르기">${S.names.map((n, i) => `<button class="sub" data-kid="${i}" aria-pressed="${i === S.kid}">${esc(n)}</button>`).join('')}</div>
    ${!S.chars.length ? '<p>부모님 메뉴에서 한자 자료 파일을 넣어 주세요.</p>' : `${Object.keys(S.sheets).length ? `<section class="now"><h2>1. 한자읽기</h2>${Read.picks()}</section>` : ''}
      <section class="now"><h2>2. 한자쓰기</h2><p class="msg">${lock ? '요일별 한자를 다 읽으면 열려요.' : left.length ? '오늘 할 글자' : list.length ? '오늘 할 것을 다 했어요!' : '넣어 둔 글자를 모두 끝냈어요!'}</p>
      <div class="picks">${list.map(c => `<button class="pick" data-open="${c.id}" ${lock ? 'disabled' : ''}><span class="big" lang="ko">${c.ch}</span><b>${esc(c.hun)} ${esc(c.eum)}</b><span>${{ look: '시작하기', write: '이어서 쓰기', read: '이어서 읽기', check: '이어서 확인하기', end: '끝남' }[work(c.id).st]}</span></button>`).join('')}</div></section>`}
    <details class="parent" ${view.parent ? 'open' : ''}><summary>부모님 메뉴</summary>${view.parent ? parent() : ''}</details></div>`;
}

/* ---------- 부모님 메뉴 ---------- */
function parent() {
  const kid = esc(S.names[S.kid]), did = S.chars.filter(isEnd), c = char(view.look) || S.chars[0], w = c && work(c.id);
  return `${Object.keys(S.sheets).length ? `<h2>${kid}: 읽기에서 확인할 것</h2>${Read.report()}` : ''}<h2>${kid}: 배운 글자</h2><p>${did.length ? `<span class="big" lang="ko">${did.map(x => x.ch).join(' ')}</span><br>요일별 읽기에서 파란색이 검은색으로 바뀝니다.` : '아직 끝낸 글자가 없습니다.'}</p>
    ${c ? `<h2>${kid}: 글자별 쓰기 기록</h2><label class="line">글자 <select id="look">${S.chars.map(x => `<option value="${x.id}" ${x === c ? 'selected' : ''}>${x.ch} ${esc(x.hun)} ${esc(x.eum)}</option>`).join('')}</select></label>${record(c, w)}
    <h2>${kid}: 쓰기 열기</h2><div class="line">${canWrite() ? '' : '<button class="sub" data-act="unlock">읽기 전에 쓰기 열기(오늘만)</button>'}<button class="sub" data-act="early">오늘 두 글자 더 열기</button></div>` : ''}
    <h2>확인 칸 채점 연결 (API 키)</h2><p>${S.key ? '키가 저장되어 있습니다. 새 키를 넣으면 바뀝니다.' : '아직 키가 없습니다. 키가 없으면 확인 칸의 글씨는 채점하지 않고, 엄마가 볼 수 있게 남겨 둡니다.'} 키는 이 기기에만 저장됩니다.</p>
    <form id="keyform" class="line"><input id="key" type="password" autocomplete="off" placeholder="sk-ant-..." aria-label="API 키"><button class="sub">확인하고 저장</button></form><p id="keymsg" role="status"></p>${S.use[today().slice(0, 7)] ? `<p>이번 달 채점 요금: 약 ${S.use[today().slice(0, 7)].toFixed(2)}달러</p>` : ''}
    <h2>한자 자료</h2><p>읽기 ${Object.values(S.sheets).reduce((n, x) => n + x.length, 0)}단어, 쓰기 ${S.chars.length}글자가 들어 있습니다. 새 파일을 넣어도 기록은 그대로입니다.</p><button class="sub" data-act="pick">자료 파일 넣기</button>
    <h2>비밀번호</h2><button class="sub" data-act="pin">비밀번호 바꾸기</button><p class="ver">앱 버전 ${VERSION.split('-').pop()}</p>`;
}
function record(c, w) {
  const bad = w.cells.flatMap((x, i) => x.tries.map((t, k) => `<li>${pairs(c, t)}<p><b>${i + 1}번 칸</b> ${esc(t.why)}${x.ok === 'mom' && k === x.tries.length - 1 ? ' <mark>아이가 맞게 썼다고 했어요</mark>' : ''}</p></li>`));
  const said = c.words.map((v, i) => { const r = w.words[i]; return r && (r.ok === 'mom' || r.told || r.heard.length) ? `<li><p><b lang="ko">${v.w}</b> ${esc(v.r)}${r.told ? ' <mark>○ 음을 알려 줌</mark>' : ''}${r.ok === 'mom' ? ' <mark>엄마가 확인할 것</mark>' : ''}</p>${r.heard.length ? `<p>앱이 들은 말: ${r.heard.map(esc).join(' / ')}</p>` : ''}</li>` : ''; }).join('');
  const wrote = fieldsOf(c).map(f => { const x = w.fields?.[f.key]; if (!x || !(x.tries.length || x.ok === 'mom')) return '';
    return `<li><p><b lang="ko">${f.c}</b>의 ${KINDS[f.k][0]} (정답: ${f.want.map(esc).join(', ')})${x.ok === 'mom' ? ' <mark>엄마가 확인할 것</mark>' : ''}</p><div class="tried">${[...x.tries, ...(x.ok === 'mom' ? [{ s: x.s, why: '마지막에 쓴 것' }] : [])].map(t => `<figure>${Ink.svg(t.s, { label: '쓴 글씨' })}<figcaption>${esc(t.why)}</figcaption></figure>`).join('')}</div></li>`; }).join('');
  return `<p>${{ look: '아직 시작하지 않았습니다.', write: '쓰는 중입니다.', read: '어휘를 읽는 중입니다.', check: '확인 칸을 쓰는 중입니다.', end: '끝냈습니다.' }[w.st]} 다시 쓴 칸 ${w.cells.filter(x => x.tries.length).length}개${w.peek ? ' · 확인에서 한자를 보고 씀' : ''}</p>
    <ol class="rec">${bad.join('')}${said}${wrote}</ol>${w.st === 'look' ? '' : `<button class="link" data-wipe="${c.id}">이 글자 기록 지우고 처음부터 하기</button>`}`;
}
// 틀리게 쓴 것과 바른 획을 나란히
const pairs = (c, t) => `<div class="pair"><figure>${Ink.svg(t.s, { hot: t.at, label: '틀리게 쓴 글자' })}<figcaption>쓴 것</figcaption></figure><figure>${Ink.svg(c.strokes, { hot: t.right, dot: true, label: '바른 획' })}<figcaption>${t.right === null ? '바른 글자' : `바른 ${t.right + 1}번째 획`}</figcaption></figure></div>`;

/* ---------- 글자 ---------- */
const STEPS = [['look', '글자'], ['write', '쓰기'], ['read', '어휘'], ['check', '확인']];
function paper() {
  const c = char(), w = work(), body = { look, write, read, check: confirmPage, end }[w.st];
  return `<div class="paper"><div class="bar"><b class="me">${esc(S.names[S.kid])}</b><button class="back" data-act="home">처음으로</button>
    <ol class="steps">${STEPS.map(([k, n]) => `<li ${k === w.st ? 'aria-current="step"' : ''}>${n}</li>`).join('')}</ol>${w.st === 'write' || w.st === 'check' ? Ink.bar() + doneBtn('') : ''}</div>${body(c, w)}</div>`;
}
const doneBtn = cls => `<button class="main ${cls}" data-act="${work().st === 'write' ? 'check' : 'grade'}" ${view.busy ? 'disabled' : ''}>${view.busy ? '확인하고 있어요…' : '다 썼어요'}</button>`;
const look = c => `<section class="look"><p class="giant" lang="ko">${c.ch}</p>${c.pic ? `<img src="${c.pic}" alt="글자가 만들어진 그림">` : ''}
  <h1>${esc(c.mean)}<b>${esc(c.eum)}</b></h1><p>${esc(c.origin)}</p><button class="main" data-act="write">쓰러 가기</button></section>`;
function write(c, w) {
  const again = w.cells.some(x => x.tries.length && !x.ok);
  return `<section class="write"><div class="head"><span class="big" lang="ko">${c.ch}</span><h1>${esc(c.hun)} <b>${esc(c.eum)}</b></h1><span class="count">${c.strokes.length}획</span></div>
    ${c.order ? `<img class="order" src="${c.order}" alt="${c.ch} 획순">` : ''}
    <p class="msg">${again ? '빨간 칸만 다시 써요. 획순을 잘 보고 써요.' : `획순대로 ${CELLS}칸을 모두 채우고 "다 썼어요"를 눌러요.`} <b id="left"></b></p>
    <div class="cells">${w.cells.map((x, i) => cell(c, x, i)).join('')}</div>${doneBtn('wide')}</section>`;
}
function cell(c, x, i) {
  const t = x.tries[x.tries.length - 1], bad = t && !x.ok;
  return `<div class="cell${bad ? ' bad' : x.ok ? ' ok' : ''}" id="c${i}">${bad ? `<p class="why">${esc(t.why)}</p>` : ''}${Ink.html(i, `${i + 1}번 칸`, !!x.ok)}<p class="cap">${esc(c.hun)} <b>${esc(c.eum)}</b>${x.ok === true ? '<i>맞아요</i>' : x.ok ? '<i>엄마가 볼 거예요</i>' : ''}</p>
    ${bad ? pairs(c, t) + (x.tries.length >= HELP ? `<button class="link" data-mom="${i}">맞게 쓴 것 같아요</button>` : '') : ''}</div>`;
}
function read(c, w) {
  return `<section class="read"><h1><span lang="ko">${c.ch}</span> ${esc(c.hun)} <b>${esc(c.eum)}</b> 어휘</h1><p class="msg">한자의 음을 먼저 읽고, 이어서 뜻을 읽어요.${Voice.can() ? '' : ' 이 기기에서는 말을 알아들을 수 없어요. 엄마 앞에서 읽어요.'}</p>
    ${c.words.map((v, i) => { const r = wordOf(w, i), on = view.hearing === i;
      return `<div class="word${r.ok ? ' ok' : ''}" id="w${i}"><p class="big" lang="ko">${v.w}</p><div><p class="mean">${esc(v.m)}</p>${r.told ? `<p class="told">음: <b>${esc(v.r)}</b></p>` : ''}
        ${r.ok ? `<p class="good">${r.ok === true ? '통과!' : '엄마가 확인할 거예요.'}</p>` : `<p class="hint" role="status">${on ? '듣고 있어요…' : r.hint ? esc(r.hint) : ''}</p><div class="line">${Voice.can() ? `<button class="main" data-${on ? 'stop' : 'hear'}="${i}" ${view.hearing !== null && !on ? 'disabled' : ''}>${on ? '다 읽었어요' : '읽기'}</button>` : ''}
        ${r.told ? '' : `<button class="sub" data-tell="${i}">알려 주세요</button>`}${!Voice.can() || r.heard.length >= HELP || r.stuck ? `<button class="link" data-pass="${i}">읽었어요, 엄마가 확인할게요</button>` : ''}</div>`}</div></div>`; }).join('')}</section>`;
}
// 확인: 단어를 한자로 쓰고, 글자마다 옆에 훈과 음을 쓴다
function confirmPage(c, w) {
  const again = fieldsOf(c).some(f => { const x = fieldOf(w, f.key); return x.tries.length && !x.ok; });
  return `<section class="check"><h1>다음 단어를 쓰고, 옆에 훈과 음을 써요</h1><p class="msg">${again ? '빨간 칸만 다시 써요.' : '칸을 모두 채우고 "다 썼어요"를 눌러요.'} <b id="left"></b></p>
    ${view.stuck ? `<div class="stuck" role="alert"><p>${esc(view.stuck)}</p><button class="sub" data-act="skip">채점하지 않고 엄마에게 보이기</button></div>` : ''}
    ${c.check.map((v, i) => `<div class="quiz"><div class="ask"><h2>${esc(v.r)}</h2><p>${esc(v.m)}</p>${view.peek === i ? `<p class="big" lang="ko">${v.w}</p>` : ''}<button class="link" data-peek="${i}">${view.peek === i ? '한자 가리기' : '한자 보기'}</button></div>
      ${v.letters.map((l, j) => `<div class="letter">${Object.keys(KINDS).map(k => field(c, w, i, j, k, l)).join('')}</div>`).join('')}</div>`).join('')}${doneBtn('wide')}</section>`;
}
function field(c, w, i, j, k, l) {
  const key = `${i}-${j}-${k}`, x = fieldOf(w, key), t = x.tries[x.tries.length - 1], bad = t && !x.ok, name = KINDS[k][0], late = bad && x.tries.length >= HELP;
  return `<div class="cell${bad ? ' bad' : x.ok ? ' ok' : ''}" id="f${key}">${bad ? `<p class="why">${esc(t.why)}</p>` : ''}${Ink.html(key, `${name} 쓰는 칸`, !!x.ok || view.busy, KINDS[k][1], k !== 'h')}
    <p class="cap">${name}${x.ok === true ? '<i>맞아요</i>' : x.ok ? '<i>엄마가 볼 거예요</i>' : ''}</p>
    ${bad && k === 'h' ? (t.kind ? pairs(c, t) : `<p class="answer">바른 글자 <b class="big" lang="ko">${l.c}</b></p>`) : late ? `<p class="answer">답: <b>${esc(k === 'm' ? l.hun[0] : l.eum)}</b></p>` : ''}${late ? `<button class="link" data-mine="${key}">맞게 쓴 것 같아요</button>` : ''}</div>`;
}
function end(c) {
  const next = todays().find(x => !isEnd(x));
  return `<section class="look"><p class="giant" lang="ko">${c.ch}</p><h1>${esc(c.hun)}<b>${esc(c.eum)}</b></h1><p class="done">다 했어요!</p>${next ? `<button class="main" data-open="${next.id}">다음 글자 하기</button>` : '<button class="main" data-act="home">끝내기</button>'}</section>`;
}
function progress() {
  const el = $('#left'); if (!el) return;
  const w = work(), n = (w.st === 'check' ? fieldsOf(char()).map(f => fieldOf(w, f.key)) : w.cells).filter(x => !x.ok && !x.s.length).length; el.textContent = n ? `남은 칸 ${n}개` : '모두 채웠어요.';
}
function render(top) {
  const y = scrollY; $('#app').innerHTML = view.page === 'paper' ? paper() : view.page === 'read' ? Read.page() : home(); Ink.mount(); progress(); scrollTo(0, top ? 0 : y);
}

/* ---------- 진행 ---------- */
async function check() {
  Ink.finish();
  const c = char(), w = work(), todo = w.cells.filter(x => !x.ok), empty = w.cells.findIndex(x => !x.ok && !x.s.length);
  if (empty >= 0) { say('아직 비어 있는 칸이 있어요.'); return $('#c' + empty).scrollIntoView({ block: 'center' }); }
  for (const x of todo) { const { ok, ...r } = Judge.check(x.s, c.strokes); if (ok) x.ok = true; else { x.tries.push({ s: x.s, ...r }); x.s = []; } }
  Ink.forget(); clearTimeout(timer); await finishWrite();
}
async function finishWrite() {
  const w = work(), left = w.cells.findIndex(x => !x.ok);
  if (left < 0) w.st = 'read';
  await saveWork(); render(left < 0);
  if (left >= 0) { say(`다시 쓸 칸이 ${w.cells.filter(x => !x.ok).length}개 있어요.`); $('#c' + left).scrollIntoView({ block: 'center' }); } else say('모두 맞게 썼어요!');
}
async function finishRead() {
  const c = char(), w = work();
  if (c.words.every((_, i) => wordOf(w, i).ok)) w.st = 'check';
  await saveWork(); render(w.st === 'check');
}
const ERRORS = { offline: '인터넷이 연결되지 않았어요. 쓴 것은 그대로 있으니 "다 썼어요"를 다시 눌러 주세요.', timeout: '시간이 너무 오래 걸려요. 잠시 뒤에 다시 눌러 주세요.', busy: '지금은 채점이 밀려 있어요. 잠시 뒤에 다시 눌러 주세요.', credit: '채점 요금이 모자라요. 부모님께 알려 주세요.', key: 'API 키를 확인해야 해요. 부모님께 알려 주세요.' };
async function grade() {
  Ink.finish(); if (view.busy) return;
  const id = view.id, kid = S.kid, c = char(), w = work(), todo = fieldsOf(c).filter(f => !fieldOf(w, f.key).ok), empty = todo.find(f => !fieldOf(w, f.key).s.length);
  if (empty) { say('아직 비어 있는 칸이 있어요.'); return $('#f' + empty.key).scrollIntoView({ block: 'center' }); }
  Object.assign(view, { busy: true, stuck: '', peek: null }); Ink.forget(); clearTimeout(timer); render();
  const res = {}, here = () => view.page === 'paper' && view.id === id && S.kid === kid;
  try {
    // 오늘 배운 글자는 획순까지 앱이 보고, 나머지 글씨는 AI가 읽는다
    for (const f of todo) if (f.k === 'h' && f.c === c.ch) { const r = Judge.check(fieldOf(w, f.key).s, c.strokes); res[f.key] = r.ok ? { r: 'O' } : { r: 'X', ...r }; }
    const rest = todo.filter(f => !res[f.key]);
    if (!S.key) rest.forEach(f => { res[f.key] = { r: '?' }; });
    else if (rest.length) Object.assign(res, await Grader.read(S.key, rest.map(f => ({ id: f.key, kind: f.k === 'h' ? '한자' : '한글', want: f.want, image: Ink.image(fieldOf(w, f.key).s, KINDS[f.k][1]) }))));
    for (const f of todo) { const x = fieldOf(w, f.key), g = res[f.key];
      if (g.r === 'O') x.ok = true; else if (g.r === '?') x.ok = 'mom';
      else { x.tries.push({ s: x.s, kind: g.kind, at: g.at, right: g.right, why: g.why || g.flaw || (g.read ? `"${g.read}"로 보여요.` : '글씨를 읽지 못했어요. 또박또박 써요.') }); x.s = []; } }
    view.busy = false; await finishCheck(id, kid, w);
  } catch (e) { console.error('grade', e.code || e, e.detail || ''); view.busy = false; if (here()) { view.stuck = ERRORS[e.code] || '채점하지 못했어요. 다시 눌러 주세요.'; render(true); } }
}
async function finishCheck(id = view.id, kid = S.kid, w = work()) {
  const c = char(id), left = fieldsOf(c).filter(f => !fieldOf(w, f.key).ok);
  if (!left.length) { w.st = 'end'; w.at = Date.now(); }
  await saveWork(id, kid);
  if (view.page !== 'paper' || view.id !== id || S.kid !== kid) return view.page === 'home' && render();
  render(!left.length);
  if (left.length) { say(`다시 쓸 칸이 ${left.length}개 있어요.`); $('#f' + left[0].key).scrollIntoView({ block: 'center' }); }
}
function skip() {   // 채점이 안 될 때: 채운 칸을 모두 엄마에게 넘긴다
  const w = work(), left = fieldsOf(char()).map(f => fieldOf(w, f.key)).filter(x => !x.ok);
  if (left.some(x => !x.s.length)) return say('아직 비어 있는 칸이 있어요.');
  left.forEach(x => { x.ok = 'mom'; }); view.stuck = ''; Ink.forget(); return finishCheck();
}
Grader.onCost(n => { const m = today().slice(0, 7); S.use[m] = (S.use[m] || 0) + n; saveSet(); });
function hear(i) {
  const id = view.id, kid = S.kid, v = char().words[i], r = wordOf(work(), i);
  view.hearing = i; r.hint = ''; render();
  Voice.listen(t => Judge.heard(t, v).ok, async (t, bad) => {
    view.hearing = null;
    const h = Judge.heard(t, v);
    if (t) r.heard.push(t);
    if (h.ok) r.ok = true;
    else if (bad) { r.stuck = true; r.hint = bad === 'not-allowed' || bad === 'service-not-allowed' ? '마이크를 쓸 수 없어요. 부모님께 알려 주세요.' : '소리를 듣지 못했어요. 한 번 더 해 봐요.'; }
    else r.hint = !t ? '소리를 듣지 못했어요. 한 번 더 읽어요.' : !h.eum ? '한 번 더 들려줘요. 한자의 음부터 읽어요.' : '한 번 더 들려줘요. 음 다음에 뜻도 끝까지 읽어요.';
    if (view.page === 'paper' && view.id === id && S.kid === kid) await finishRead(); else await saveWork(id, kid);
  });
}
function goHome() { Ink.finish(); Ink.forget(); Voice.stop(); Read.halt(); view.page = 'home'; render(true); }

function ask(html, yes = '확인', no = '취소') {
  const d = $('#dlg');
  d.innerHTML = `<form method="dialog">${html}<button class="main" value="ok">${yes}</button><button class="link" value="" formnovalidate>${no}</button></form>`;
  d.returnValue = ''; d.showModal();
  return new Promise(ok => d.addEventListener('close', () => ok({ ok: d.returnValue === 'ok', text: d.querySelector('input')?.value.trim() || '' }), { once: true }));
}
const pinBox = type => `<input type="${type}" inputmode="numeric" maxlength="4" pattern="[0-9]{4}" required autocomplete="off" aria-label="비밀번호 숫자 네 자리">`;
async function newPin() { const a = await ask(`<h2>부모님 비밀번호 정하기</h2><p>숫자 네 자리를 넣어 주세요.</p>${pinBox('text')}`); if (!a.ok) return false; S.pin = a.text; await saveSet(); return true; }
async function enter() { if (!S.pin) return newPin(); const a = await ask(`<h2>부모님 비밀번호</h2>${pinBox('password')}`); if (a.ok && a.text !== S.pin) say('비밀번호가 달라요.'); return a.ok && a.text === S.pin; }

const ACTS = { unlock: async () => { S.open[S.kid] = today(); await saveSet(); render(); say('오늘 쓰기를 열었습니다.'); }, home: goHome, check, grade, skip, pick: () => $('#file').click(), write: async () => { work().st = 'write'; await saveWork(); render(true); }, pin: async () => { if (await newPin()) say('비밀번호를 바꿨습니다.'); },
  early: async () => { const e = S.early[S.kid]; S.early[S.kid] = { day: today(), n: (e?.day === today() ? e.n : 0) + 1 }; await saveSet(); render(); say('두 글자를 더 열었습니다.'); } };
document.addEventListener('click', async e => {
  if (e.target.closest('.parent>summary')) { e.preventDefault(); if (!view.parent && !await enter()) return; view.parent = !view.parent; return render(); }
  const d = e.target.closest('#app button')?.dataset; if (!d) return;
  if (d.act) return ACTS[d.act]();
  if (d.read) return Read.act(d.read);
  if (d.sheet) { view.parent = false; return Read.open(d.sheet); }
  if (d.mark) return Read.mark(d.mark);
  if (d.kid) { S.kid = +d.kid; view.parent = false; view.look = null; await saveSet(); return render(); }
  if (d.open) { if (view.busy) return say('앞에서 쓴 글씨를 확인하고 있어요. 잠시만 기다려요.'); Object.assign(view, { page: 'paper', id: +d.open, parent: false, stuck: '', peek: null }); Ink.forget(); return render(true); }
  if (d.mom) { const x = work().cells[d.mom]; x.s = x.tries[x.tries.length - 1].s; x.ok = 'mom'; Ink.forget(); return finishWrite(); }
  if (d.mine) { const x = fieldOf(work(), d.mine); x.s = x.tries[x.tries.length - 1].s; x.ok = 'mom'; Ink.forget(); return finishCheck(); }
  if (d.peek) { view.peek = view.peek === +d.peek ? null : +d.peek; work().peek = true; await saveWork(); return render(); }
  if (d.hear) return hear(+d.hear);
  if (d.stop) return Voice.stop();
  if (d.tell) { wordOf(work(), d.tell).told = true; await saveWork(); return render(); }
  if (d.pass) { wordOf(work(), d.pass).ok = 'mom'; return finishRead(); }
  if (d.wipe && confirm(`${char(+d.wipe).ch}의 기록을 지우고 처음부터 할까요? 되돌릴 수 없습니다.`)) { works[S.kid + '/' + d.wipe] = newWork(); await saveWork(d.wipe); render(); }
});
document.addEventListener('change', e => { if (e.target.id === 'look') { view.look = +e.target.value; render(); } });
document.addEventListener('submit', async e => {
  if (e.target.id !== 'keyform') return;
  e.preventDefault(); const key = $('#key').value.trim(), msg = $('#keymsg'); if (!key) return;
  msg.textContent = '확인하고 있습니다…';
  try { await Grader.checkKey(key); S.key = key; await saveSet(); render(); $('#keymsg').textContent = '연결되었습니다. 저장했습니다.'; }
  catch (err) { msg.textContent = err.code === 'offline' ? '인터넷이 연결되지 않았습니다.' : err.code === 'key' ? '키가 맞지 않습니다. 다시 확인해 주세요.' : '지금은 확인할 수 없습니다. 잠시 뒤에 다시 해 주세요.'; }
});
document.addEventListener('visibilitychange', () => { if (document.hidden) { Ink.finish(); Voice.stop(); if (view.page === 'read' && Read.v.phase !== 'end') { Read.halt(); render(); } } else if (view.page === 'home' && !view.parent) render(); });

const img = v => v === undefined || /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(v), str = v => typeof v === 'string' && !!v;
const sheetOk = x => Array.isArray(x) && x.length > 0 && x.every(w => str(w.w) && typeof w.r === 'string' && typeof w.f === 'string' && Array.isArray(w.l) && w.l.length === [...w.w].length && w.l.every(l => Array.isArray(l[0]) && l[0].length > 0 && l[0].every(str) && str(l[1])));
const valid = d => d?.sheets && Object.entries(d.sheets).every(([k, x]) => SHEETS[k] && sheetOk(x)) && d?.kind === 'hanja-app-set' && d.version === 1 && Array.isArray(d.names) && d.names.length > 0 && d.names.every(str) && Array.isArray(d.chars) && d.chars.length > 0 && d.chars.every(c => Number.isInteger(c.id) && [c.ch, c.mean, c.hun, c.eum, c.origin].every(str) && img(c.pic) && img(c.order)
  && Array.isArray(c.strokes) && c.strokes.length > 0 && c.strokes.every(p => Array.isArray(p) && p.length >= 4 && p.length % 2 === 0 && p.every(Number.isFinite)) && Array.isArray(c.words) && c.words.length > 0 && c.words.every(v => [v.w, v.r, v.m].every(str))
  && Array.isArray(c.check) && c.check.length > 0 && c.check.every(v => [v.w, v.r, v.m].every(str) && Array.isArray(v.letters) && v.letters.length > 0 && v.letters.every(l => str(l.c) && str(l.eum) && Array.isArray(l.hun) && l.hun.length > 0 && l.hun.every(str))));
const take = d => { S.names = d.names; S.chars = d.chars; S.sheets = d.sheets; S.kid = Math.min(S.kid, d.names.length - 1); };
$('#file').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = '';
  let d; try { d = JSON.parse(await f.text()); } catch (err) { /* 아래에서 안내 */ }
  if (!valid(d)) return say('한자앱 자료 파일이 아닙니다.');
  take(d); await Store.set('data', d).catch(failed); await loadWorks(); await Read.load(); await saveSet(); render(); say(`${d.chars.length}글자를 넣었습니다.`);
  navigator.storage?.persist?.().catch(() => {});
});

(async () => {
  try {
    Object.assign(S, await Store.get('set'));
    const d = window.HANJA || await Store.get('data'); if (d) take(d);
    await loadWorks(); await Read.load(); render(true);
    if (location.protocol !== 'file:' && isSecureContext) navigator.serviceWorker?.register('sw.js').catch(() => {});
  } catch (e) { console.error(e); $('#app').textContent = '저장된 기록을 열지 못했어요. 브라우저를 닫았다가 다시 열어 주세요.'; }
})();
