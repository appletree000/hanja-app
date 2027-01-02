const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const VERSION = 'hanja-app-10';   // 앱을 새로 올릴 때 sw.js의 이름과 함께 올린다
const CELLS = 12, DAILY = 2, HELP = 2, DRILL = 10;   // 글자마다 쓰는 칸, 하루에 하는 글자, 엄마에게 넘길 수 있게 되는 틀린 횟수

// 다른 앱과 같은 주소에 올려도 섞이지 않게 저장 이름을 다르게 한다.
const Store = (() => {
  const open = new Promise((ok, no) => { const r = indexedDB.open('hanja-app', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const run = async (mode, f) => { const db = await open; return new Promise((ok, no) => { const t = db.transaction('kv', mode), q = f(t.objectStore('kv')); t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => no(t.error); }); };
  return { get: k => run('readonly', s => s.get(k)), set: (k, v) => run('readwrite', s => s.put(v, k)) };
})();

const S = { key: '', use: {}, pin: '', kid: 0, names: ['첫째', '둘째'], early: {}, open: {}, sheets: {}, chars: [], near: {} };   // early: 오늘 더 열어 준 횟수 { day, n }, open: 읽기 전에 쓰기를 열어 준 날
// 기록은 works['아이/글자 번호']. st: look 글자 보기, write 쓰기, read 어휘(소리 내어 읽고 음 쓰기), check 확인, end 끝남
// cells: 칸마다 { s: 획, ok: true 맞음 | 'mom' 엄마에게 보임, tries: 틀린 것 [{ s, kind, why, at, right }] }
// fields: 어휘와 확인 칸마다 cells와 같은 모양. 이름은 어휘가 'w-번호', 확인이 '단어-글자-종류'(h 한자, m 훈, e 음). peek: 한자를 보고 씀
// words: 어휘마다 { told: 음을 알려 줌, seen: { 글자 자리: { at 처음 누른 때, old: 요일별에서 이미 배운 글자, wait: 힌트만 보고 아직 뜻과 음은 안 봄 } } }. ok와 heard는 마이크로 읽던 버전 1의 기록
const works = {};
const view = { page: 'home', id: null, parent: false, look: null, busy: false, stuck: '' };
const newWork = () => ({ st: 'look', cells: Array.from({ length: CELLS }, () => ({ s: [], ok: false, tries: [] })), words: {}, fields: {}, at: 0 });
const work = (id = view.id, kid = S.kid) => works[kid + '/' + id];
const char = (id = view.id, kid = S.kid) => S.chars.find(c => c.id === id) || drills[kid]?.find(d => d.id === id);
// △ 글자 10번 쓰기: drills[아이] = [{ id: 'd시각', ch, hun, eum, sheet, at }]. 쓴 것은 works['아이/id']에 st 'drill' → 'end', fields 'd-번호'
const drills = [];
const saveDrills = kid => Store.set('drills/' + kid, drills[kid]).catch(failed);
const drillsLeft = (kid = S.kid) => (drills[kid] || []).filter(d => work(d.id, kid).st !== 'end');
function addDrill(ch, hun, eum, sheet) {   // 아직 다 쓰지 않은 같은 글자가 있으면 또 만들지 않는다
  const kid = S.kid; if (drillsLeft(kid).some(d => d.ch === ch)) return;
  let at = Date.now(); while (drills[kid].some(d => d.at === at)) at++;
  const d = { id: 'd' + at, ch, hun, eum, sheet, at }; drills[kid].push(d); works[kid + '/' + d.id] = newDrill(); saveDrills(kid); saveWork(d.id, kid);
}
const newDrill = () => ({ st: 'drill', cells: [], words: {}, fields: {}, at: 0 });
const drillOf = c => Array.from({ length: DRILL }, (_, i) => ({ key: `d-${i}`, k: 'h', name: `${i + 1}번`, wide: 1, c: c.ch, want: [c.ch] }));
const model = c => c.strokes ? c : S.chars.find(x => x.ch === c.ch);   // 바른 획을 아는 글자
const fieldOf = (w, key) => (w.fields ||= {})[key] ||= { s: [], ok: false, tries: [] };
const KINDS = { h: ['한자', 1], m: ['훈', 1.7], e: ['음', 1] };
// 칸 목록: { key, k 종류, name, wide 가로가 세로의 몇 배, c 한자, want 맞는 답 }
const fieldsOf = c => c.check.flatMap((v, i) => v.letters.flatMap((l, j) => Object.entries(KINDS).map(([k, [name, wide]]) => ({ key: `${i}-${j}-${k}`, k, name, wide, c: l.c, want: k === 'h' ? [l.c] : k === 'm' ? l.hun : [l.eum] }))));
const wordsOf = c => c.words.map((v, i) => ({ key: `w-${i}`, k: 'w', name: '음', wide: v.r.length, c: v.w, want: [v.r] }));
const listOf = (c, w) => w.st === 'drill' ? drillOf(c) : w.st === 'read' ? wordsOf(c) : fieldsOf(c);   // 지금 화면의 칸
// 어휘에서 오늘 글자가 아닌 한자의 뜻과 음. 읽기 자료에서 찾고, 음이 여럿이면 이 단어의 음과 같은 것을 먼저 쓴다
function meaning(ch, eum) {
  const all = Object.values(S.sheets).flat().flatMap(x => [...x.w].flatMap((k, j) => k === ch ? [x.l[j]] : [])), l = all.find(x => x[1] === eum) || all.find(x => Quiz.same(x[1], eum)) || all[0], c = S.chars.find(x => x.ch === ch);
  return l ? `${l[0][0]} ${l[1]}` : c ? `${c.hun} ${c.eum}` : '';
}
// 이미 배운 글자: 요일별 읽기에 그 아이의 검은 글씨로 나오거나, 한자쓰기를 끝낸 글자
const knows = ch => S.chars.some(c => c.ch === ch && isEnd(c)) || ['WED', 'THU', 'SAT'].some(k => S.sheets[k]?.some(x => [...x.w].some((y, j) => y === ch && !Read.color(x, j))));
// 배운 글자의 힌트: 그 글자가 나오는 요일별 단어 하나(읽는 법은 보이지 않는다). 모두 배운 글자로 된 두 글자 단어를 먼저 고른다
function hintWord(ch, eum, not) {
  const all = ['WED', 'THU', 'SAT'].flatMap(k => S.sheets[k] || []).filter(x => x.r && x.w !== not && [...x.w].some((y, j) => y === ch && Quiz.same(x.l[j][1], eum) && !Read.color(x, j)));
  const plain = x => [...x.w].every((_, j) => !Read.color(x, j));
  return (all.find(x => plain(x) && [...x.w].length === 2) || all.find(plain) || all[0])?.w || '';
}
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
const saveSet = () => { const { chars, sheets, near, ...rest } = S; return Store.set('set', rest).catch(failed); };
const loadWorks = () => Promise.all(S.names.flatMap((_, kid) => [...S.chars.map(async c => { works[kid + '/' + c.id] ||= await Store.get(`work/${kid}/${c.id}`) || newWork(); }),
  (async () => { drills[kid] ||= await Store.get('drills/' + kid) || []; for (const d of drills[kid]) works[kid + '/' + d.id] ||= await Store.get(`work/${kid}/${d.id}`) || newDrill(); })()]));
function say(text) { const el = $('#say'); el.textContent = text; el.classList.add('on'); clearTimeout(say.t); say.t = setTimeout(() => el.classList.remove('on'), 4000); }
let timer;
Ink.setup(key => view.page === 'exam' ? Exam.slot(key) : view.id === null || view.busy ? null : key.includes('-') ? fieldOf(work(), key) : work().cells[key], () => { if (view.page === 'exam') return Exam.changed(); const id = view.id, kid = S.kid; clearTimeout(timer); timer = setTimeout(saveWork, 300, id, kid); progress(); });

/* ---------- 처음 화면 ---------- */
function home() {
  const list = todays(), left = list.filter(c => !isEnd(c));
  const lock = !canWrite();
  return `<div class="home"><h1>한자앱</h1>
    <div class="kids" role="group" aria-label="이름 고르기">${S.names.map((n, i) => `<button class="sub" data-kid="${i}" aria-pressed="${i === S.kid}">${esc(n)}</button>`).join('')}</div>
    ${!S.chars.length ? '<p>부모님 메뉴에서 한자 자료 파일을 넣어 주세요.</p>' : `${Object.keys(S.sheets).length ? `<section class="now"><h2>1. 한자읽기</h2>${Read.picks()}${drillPicks()}</section>` : ''}
      <section class="now"><h2>2. 한자쓰기</h2><p class="msg">${lock ? '요일별 한자를 다 읽으면 열려요.' : left.length ? '오늘 할 글자' : list.length ? '오늘 할 것을 다 했어요!' : '넣어 둔 글자를 모두 끝냈어요!'}</p>
      <div class="picks">${list.map(c => `<button class="pick" data-open="${c.id}" ${lock ? 'disabled' : ''}><span class="big" lang="ko">${c.ch}</span><b>${esc(c.hun)} ${esc(c.eum)}</b><span>${{ look: '시작하기', write: '이어서 쓰기', read: '이어서 어휘 하기', check: '이어서 확인하기', end: '끝남' }[work(c.id).st]}</span></button>`).join('')}</div></section>${Object.keys(S.sheets).length ? Exam.card() : ''}`}
    ${Sync.line()}<details class="parent" ${view.parent ? 'open' : ''}><summary>부모님 메뉴</summary>${view.parent ? parent() : ''}</details></div>`;
}

const reviewPick = () => { const n = Quiz.due().length; return n ? `<button class="review" data-act="review"><b>복습할 글자 ${n}개</b><span>복습하기</span></button>` : ''; };
const drillPicks = () => { const L = drillsLeft(); return L.length ? `<div class="drills"><h3><span class="tri">△</span> 10번씩 쓸 글자</h3><div class="picks">${L.map(d => `<button class="pick" data-drill="${d.id}"><span class="big" lang="ko">${d.ch}</span><b>${esc(d.hun)} ${esc(d.eum)}</b><span>${Object.values(work(d.id).fields).some(x => x.s.length || x.ok) ? '이어서 쓰기' : '쓰기'}</span></button>`).join('')}</div></div>` : ''; };

/* ---------- 부모님 메뉴 ---------- */
function drillReport() {
  return [...drills[S.kid]].reverse().slice(0, 30).map(d => { const w = work(d.id), f = Object.values(w.fields), bad = f.flatMap(x => x.tries), mom = f.filter(x => x.ok === 'mom'), pic = (s, t) => `<figure>${Ink.svg(s, { label: '쓴 글씨' })}<figcaption>${esc(t)}</figcaption></figure>`;
    return `<li><p><b class="mid" lang="ko">${d.ch}</b> ${esc(d.hun)} ${esc(d.eum)} <small>${SHEETS[d.sheet]} ${dayKey(d.at).slice(5).replace('-', '월 ')}일</small> ${w.st === 'end' ? '다 씀' : `<mark>${f.filter(x => x.ok).length} / ${DRILL}칸</mark>`}${mom.length ? ` <mark>엄마가 확인할 것 ${mom.length}칸</mark>` : ''}</p>${bad.length || mom.length ? `<div class="tried">${bad.map(t => pic(t.s, t.why)).join('')}${mom.map(x => pic(x.s, '채점 안 함')).join('')}</div>` : ''}</li>`; }).join('');
}
function parent() {
  const kid = esc(S.names[S.kid]), did = S.chars.filter(isEnd), c = char(view.look) || S.chars[0], w = c && work(c.id);
  return `${Object.keys(S.sheets).length ? `<h2>${kid}: 시험</h2>${Exam.report()}<h2>${kid}: 읽을 줄 아는지</h2>${Quiz.report()}<h2>${kid}: 읽기에서 틀린 것과 모른 것</h2>${Read.report()}<button class="link" data-act="wiperead">${kid}의 읽기 기록 모두 지우기</button>` : ''}${drills[S.kid]?.length ? `<h2>${kid}: △ 10번 쓰기</h2><ol class="rec">${drillReport()}</ol>` : ''}<h2>${kid}: 배운 글자</h2><p>${did.length ? `<span class="big" lang="ko">${did.map(x => x.ch).join(' ')}</span><br>요일별 읽기에서 파란색이 검은색으로 바뀝니다.` : '아직 끝낸 글자가 없습니다.'}</p>
    ${c ? `<h2>${kid}: 글자별 쓰기 기록</h2><label class="line">글자 <select id="look">${S.chars.map(x => `<option value="${x.id}" ${x === c ? 'selected' : ''}>${x.ch} ${esc(x.hun)} ${esc(x.eum)}</option>`).join('')}</select></label>${record(c, w)}
    <h2>${kid}: 쓰기 열기</h2><div class="line">${canWrite() ? '' : '<button class="sub" data-act="unlock">읽기 전에 쓰기 열기(오늘만)</button>'}<button class="sub" data-act="early">오늘 두 글자 더 열기</button></div>` : ''}
    <h2>어휘와 확인 칸 채점 연결 (API 키)</h2><p>${S.key ? '키가 저장되어 있습니다. 새 키를 넣으면 바뀝니다.' : '아직 키가 없습니다. 키가 없으면 어휘와 확인 칸의 글씨는 채점하지 않고, 엄마가 볼 수 있게 남겨 둡니다.'} 키는 이 기기에만 저장됩니다.</p>
    <form id="keyform" class="line"><input id="key" type="password" autocomplete="off" placeholder="sk-ant-..." aria-label="API 키"><button class="sub">확인하고 저장</button></form><p id="keymsg" role="status"></p>${S.use[today().slice(0, 7)] ? `<p>이번 달 채점 요금: 약 ${S.use[today().slice(0, 7)].toFixed(2)}달러</p>` : ''}
    <h2>한자 자료</h2><p>읽기 ${Object.values(S.sheets).reduce((n, x) => n + x.length, 0)}단어, 쓰기 ${S.chars.length}글자가 들어 있습니다. 새 파일을 넣어도 기록은 그대로입니다.</p><button class="sub" data-act="pick">자료 파일 넣기</button>
    ${Sync.menu()}
    <h2>비밀번호</h2><button class="sub" data-act="pin">비밀번호 바꾸기</button><p class="ver">앱 버전 ${VERSION.split('-').pop()}</p>`;
}
function record(c, w) {
  const bad = w.cells.flatMap((x, i) => x.tries.map((t, k) => `<li>${pairs(c, t)}<p><b>${i + 1}번 칸</b> ${esc(t.why)}${x.ok === 'mom' && k === x.tries.length - 1 ? ' <mark>아이가 맞게 썼다고 했어요</mark>' : ''}</p></li>`));
  const said = c.words.map((v, i) => { const r = w.words[i]; const seen = Object.entries(r?.seen || {}).map(([j, x]) => ` <mark>${x.wait ? '배운 글자, 힌트만 봄' : x.old ? '다시 볼 글자' : '뜻과 음을 봄'}: ${[...v.w][j]} ${esc(meaning([...v.w][j], v.r[j]))}</mark>`).join(''); return r && (r.ok === 'mom' || r.told || seen || r.heard.length) ? `<li><p><b lang="ko">${v.w}</b> ${esc(v.r)}${r.told ? ' <mark>○ 음을 알려 줌</mark>' : ''}${seen}${r.ok === 'mom' ? ' <mark>엄마가 확인할 것</mark>' : ''}</p>${r.heard.length ? `<p>앱이 들은 말: ${r.heard.map(esc).join(' / ')}</p>` : ''}</li>` : ''; }).join('');
  const wrote = [...wordsOf(c), ...fieldsOf(c)].map(f => { const x = w.fields?.[f.key]; if (!x || !(x.tries.length || x.ok === 'mom')) return '';
    return `<li><p><b lang="ko">${f.c}</b>의 ${f.name} (정답: ${f.want.map(esc).join(', ')})${x.ok === 'mom' ? ' <mark>엄마가 확인할 것</mark>' : ''}</p><div class="tried">${[...x.tries, ...(x.ok === 'mom' ? [{ s: x.s, why: '마지막에 쓴 것' }] : [])].map(t => `<figure>${Ink.svg(t.s, { label: '쓴 글씨' })}<figcaption>${esc(t.why)}</figcaption></figure>`).join('')}</div></li>`; }).join('');
  return `<p>${{ look: '아직 시작하지 않았습니다.', write: '쓰는 중입니다.', read: '어휘를 하는 중입니다.', check: '확인 칸을 쓰는 중입니다.', end: '끝냈습니다.' }[w.st]} 다시 쓴 칸 ${w.cells.filter(x => x.tries.length).length}개${w.peek ? ' · 확인에서 한자를 보고 씀' : ''}</p>
    <ol class="rec">${bad.join('')}${said}${wrote}</ol>${w.st === 'look' ? '' : `<button class="link" data-wipe="${c.id}">이 글자 기록 지우고 처음부터 하기</button>`}`;
}
// 틀리게 쓴 것과 바른 획을 나란히
const pairs = (c, t) => `<div class="pair"><figure>${Ink.svg(t.s, { hot: t.at, label: '틀리게 쓴 글자' })}<figcaption>쓴 것</figcaption></figure><figure>${Ink.svg(c.strokes, { hot: t.right, dot: true, label: '바른 획' })}<figcaption>${t.right === null ? '바른 글자' : `바른 ${t.right + 1}번째 획`}</figcaption></figure></div>`;

/* ---------- 글자 ---------- */
const STEPS = [['look', '글자'], ['write', '쓰기'], ['read', '어휘'], ['check', '확인']];
function paper() {
  const c = char(), w = work(), body = { look, write, read, check: confirmPage, drill: drillPage, end }[w.st];
  return `<div class="paper"><div class="bar"><b class="me">${esc(S.names[S.kid])}</b><button class="back" data-act="home">처음으로</button>
    <ol class="steps">${c.sheet ? '<li aria-current="step">△ 10번 쓰기</li>' : STEPS.map(([k, n]) => `<li ${k === w.st ? 'aria-current="step"' : ''}>${n}</li>`).join('')}</ol>${w.st !== 'look' && w.st !== 'end' ? Ink.bar() + doneBtn('') : ''}</div>${body(c, w)}</div>`;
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
  const list = wordsOf(c), again = list.some(f => { const x = fieldOf(w, f.key); return x.tries.length && !x.ok; });
  return `<section class="read"><h1><span lang="ko">${c.ch}</span> ${esc(c.hun)} <b>${esc(c.eum)}</b> 어휘</h1><p class="msg">${again ? '빨간 칸만 다시 써요.' : '음과 뜻을 소리 내어 읽으면서, 칸에 음을 써요. 모르는 한자는 눌러 봐요.'} <b id="left"></b></p>${stuckBox()}
    ${c.words.map((v, i) => { const told = wordOf(w, i).told, x = fieldOf(w, list[i].key);
      return `<div class="word" id="w${i}"><div class="chs">${letters(c, w, v, i)}</div><div><p class="mean">${esc(v.m)}</p>${told ? `<p class="told">음: <b>${esc(v.r)}</b></p>` : ''}
        <div style="max-width:${v.r.length * 150}px">${field(c, w, list[i])}</div>${told || x.ok || x.tries.length >= HELP ? '' : `<button class="link" data-tell="${i}">알려 주세요</button>`}</div></div>`; }).join('')}${doneBtn('wide')}</section>`;
}
// 단어의 글자들. 오늘 글자가 아니면 눌러서 뜻과 음을 볼 수 있고, 본 글자에는 표시가 남는다
const letters = (c, w, v, i) => [...v.w].map((ch, j) => { const m = ch !== c.ch && meaning(ch, v.r[j]), seen = m && w.words[i]?.seen?.[j];
  if (seen?.wait) { const h = hintWord(ch, v.r[j], v.w); return `<button class="ch hinted" data-seen="${i}-${j}" aria-label="${ch} 뜻과 음 보기"><span lang="ko">${ch}</span>${h ? `<b lang="ko">${h}</b>` : ''}<i>떠올려 봐요</i></button>`; }
  return seen ? `<div class="ch seen"><span lang="ko">${ch}</span><b>${esc(m)}</b><i>${seen.old ? '다시 볼 글자' : '봤어요'}</i></div>` : m ? `<button class="ch" data-seen="${i}-${j}" aria-label="${ch} 뜻과 음 보기"><span lang="ko">${ch}</span></button>` : `<div class="ch"><span lang="ko">${ch}</span></div>`; }).join('');
function drillPage(c, w) {
  const all = drillOf(c), again = all.some(f => { const x = fieldOf(w, f.key); return x.tries.length && !x.ok; });
  return `<section class="write"><div class="head"><span class="big" lang="ko">${c.ch}</span><h1>${esc(c.hun)} <b>${esc(c.eum)}</b></h1></div>${model(c)?.order ? `<img class="order" src="${model(c).order}" alt="${c.ch} 획순">` : ''}
    <p class="msg">${again ? '빨간 칸만 다시 써요.' : `뜻과 음을 말하면서 ${DRILL}번 써요.`} <b id="left"></b></p>${stuckBox()}<div class="cells">${all.map(f => field(c, w, f)).join('')}</div>${doneBtn('wide')}</section>`;
}
const stuckBox = () => view.stuck ? `<div class="stuck" role="alert"><p>${esc(view.stuck)}</p><button class="sub" data-act="skip">채점하지 않고 엄마에게 보이기</button></div>` : '';
// 확인: 단어를 한자로 쓰고, 글자마다 옆에 훈과 음을 쓴다
function confirmPage(c, w) {
  const all = fieldsOf(c), again = all.some(f => { const x = fieldOf(w, f.key); return x.tries.length && !x.ok; });
  return `<section class="check"><h1>다음 단어를 쓰고, 옆에 훈과 음을 써요</h1><p class="msg">${again ? '빨간 칸만 다시 써요.' : '칸을 모두 채우고 "다 썼어요"를 눌러요.'} <b id="left"></b></p>
    ${stuckBox()}
    ${c.check.map((v, i) => `<div class="quiz"><div class="ask"><h2>${esc(v.r)}</h2><p>${esc(v.m)}</p>${view.peek === i ? `<p class="big" lang="ko">${v.w}</p>` : ''}<button class="link" data-peek="${i}">${view.peek === i ? '한자 가리기' : '한자 보기'}</button></div>
      ${v.letters.map((l, j) => `<div class="letter">${all.filter(f => f.key.startsWith(`${i}-${j}-`)).map(f => field(c, w, f)).join('')}</div>`).join('')}</div>`).join('')}${doneBtn('wide')}</section>`;
}
function field(c, w, { key, k, name, wide, c: ch, want }) {
  const x = fieldOf(w, key), t = x.tries[x.tries.length - 1], bad = t && !x.ok, late = bad && x.tries.length >= HELP;
  return `<div class="cell${bad ? ' bad' : x.ok ? ' ok' : ''}" id="f${key}">${bad ? `<p class="why">${esc(t.why)}</p>` : ''}${Ink.html(key, `${name} 쓰는 칸`, !!x.ok || view.busy, wide, k !== 'h')}
    <p class="cap">${name}${x.ok === true ? '<i>맞아요</i>' : x.ok ? '<i>엄마가 볼 거예요</i>' : ''}</p>
    ${bad && k === 'h' ? (t.kind ? pairs(model(c), t) : `<p class="answer">바른 글자 <b class="big" lang="ko">${ch}</b></p>`) : late ? `<p class="answer">답: <b>${esc(want[0])}</b></p>` : ''}${late ? `<button class="link" data-mine="${key}">맞게 쓴 것 같아요</button>` : ''}</div>`;
}
function end(c) {
  const d = drillsLeft()[0], next = canWrite() && todays().find(x => !isEnd(x));
  if (d && c.sheet) return `<section class="look"><p class="giant" lang="ko">${c.ch}</p><p class="done">10번 다 썼어요!</p><button class="main" data-drill="${d.id}">다음 글자 쓰기</button></section>`;
  return `<section class="look"><p class="giant" lang="ko">${c.ch}</p><h1>${esc(c.hun)}<b>${esc(c.eum)}</b></h1><p class="done">다 했어요!</p>${next ? `<button class="main" data-open="${next.id}">${c.sheet ? '이어서 한자쓰기' : '다음 글자 하기'}</button>` : '<button class="main" data-act="home">끝내기</button>'}</section>`;
}
function progress() {
  const el = $('#left'); if (!el) return; if (view.page === 'exam') return Exam.left();
  const w = work(), n = (w.st === 'write' ? w.cells : listOf(char(), w).map(f => fieldOf(w, f.key))).filter(x => !x.ok && !x.s.length).length; el.textContent = n ? `남은 칸 ${n}개` : '모두 채웠어요.';
}
function render(top) {
  const y = scrollY; $('#app').innerHTML = view.page === 'paper' ? paper() : view.page === 'read' ? Read.page() : view.page === 'exam' ? Exam.page() : home(); Ink.mount(); progress(); scrollTo(0, top ? 0 : y);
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
const ERRORS = { offline: '인터넷이 연결되지 않았어요. 쓴 것은 그대로 있으니 "다 썼어요"를 다시 눌러 주세요.', timeout: '시간이 너무 오래 걸려요. 잠시 뒤에 다시 눌러 주세요.', busy: '지금은 채점이 밀려 있어요. 잠시 뒤에 다시 눌러 주세요.', credit: '채점 요금이 모자라요. 부모님께 알려 주세요.', key: 'API 키를 확인해야 해요. 부모님께 알려 주세요.' };
async function grade() {
  Ink.finish(); if (view.busy) return;
  const id = view.id, kid = S.kid, c = char(), w = work(), todo = listOf(c, w).filter(f => !fieldOf(w, f.key).ok), empty = todo.find(f => !fieldOf(w, f.key).s.length);
  if (empty) { say('아직 비어 있는 칸이 있어요.'); return $('#f' + empty.key).scrollIntoView({ block: 'center' }); }
  Object.assign(view, { busy: true, stuck: '', peek: null }); Ink.forget(); clearTimeout(timer); render();
  const res = {}, here = () => view.page === 'paper' && view.id === id && S.kid === kid;
  try {
    // 오늘 배운 글자는 획순까지 앱이 보고, 나머지 글씨는 AI가 읽는다
    for (const f of todo) if (f.k === 'h' && f.c === c.ch && model(c)) { const r = Judge.check(fieldOf(w, f.key).s, model(c).strokes); res[f.key] = r.ok ? { r: 'O' } : { r: 'X', ...r }; }
    const rest = todo.filter(f => !res[f.key]);
    if (!S.key) rest.forEach(f => { res[f.key] = { r: '?' }; });
    else if (rest.length) Object.assign(res, await Grader.read(S.key, rest.map(f => ({ id: f.key, kind: f.k === 'h' ? '한자' : '한글', want: f.k === 'm' ? Quiz.forms(f.want) : f.want, image: Ink.image(fieldOf(w, f.key).s, f.wide) }))));
    for (const f of todo) { const x = fieldOf(w, f.key), g = res[f.key];
      if (g.r === 'O') x.ok = true; else if (g.r === '?') x.ok = 'mom';
      else { x.tries.push({ s: x.s, kind: g.kind, at: g.at, right: g.right, why: g.why || g.flaw || (g.read ? `"${g.read}"로 보여요.` : '글씨를 읽지 못했어요. 또박또박 써요.') }); x.s = []; } }
    view.busy = false; await finishCheck(id, kid, w);
  } catch (e) { console.error('grade', e.code || e, e.detail || ''); view.busy = false; if (here()) { view.stuck = ERRORS[e.code] || '채점하지 못했어요. 다시 눌러 주세요.'; render(true); } }
}
async function finishCheck(id = view.id, kid = S.kid, w = work()) {
  const c = char(id, kid), left = listOf(c, w).filter(f => !fieldOf(w, f.key).ok);
  if (!left.length) { if (w.st === 'read') w.st = 'check'; else { w.st = 'end'; w.at = Date.now(); } }
  await saveWork(id, kid);
  if (view.page !== 'paper' || view.id !== id || S.kid !== kid) return view.page === 'home' && render();
  render(!left.length);
  if (left.length) { say(`다시 쓸 칸이 ${left.length}개 있어요.`); $('#f' + left[0].key).scrollIntoView({ block: 'center' }); }
}
function skip() {   // 채점이 안 될 때: 채운 칸을 모두 엄마에게 넘긴다
  const w = work(), left = listOf(char(), w).map(f => fieldOf(w, f.key)).filter(x => !x.ok);
  if (left.some(x => !x.s.length)) return say('아직 비어 있는 칸이 있어요.');
  left.forEach(x => { x.ok = 'mom'; }); view.stuck = ''; Ink.forget(); return finishCheck();
}
Grader.onCost(n => { const m = today().slice(0, 7); S.use[m] = (S.use[m] || 0) + n; saveSet(); });
function goHome() { Ink.finish(); Exam.halt(); Ink.forget(); Read.halt(); view.page = 'home'; render(true); }

function ask(html, yes = '확인', no = '취소') {
  const d = $('#dlg');
  d.innerHTML = `<form method="dialog">${html}<button class="main" value="ok">${yes}</button><button class="link" value="" formnovalidate>${no}</button></form>`;
  d.returnValue = ''; d.showModal();
  return new Promise(ok => d.addEventListener('close', () => ok({ ok: d.returnValue === 'ok', text: d.querySelector('input')?.value.trim() || '' }), { once: true }));
}
const pinBox = type => `<input type="${type}" inputmode="numeric" maxlength="4" pattern="[0-9]{4}" required autocomplete="off" aria-label="비밀번호 숫자 네 자리">`;
async function newPin() { const a = await ask(`<h2>부모님 비밀번호 정하기</h2><p>숫자 네 자리를 넣어 주세요.</p>${pinBox('text')}`); if (!a.ok) return false; S.pin = a.text; await saveSet(); return true; }
async function enter() { if (!S.pin) return newPin(); const a = await ask(`<h2>부모님 비밀번호</h2>${pinBox('password')}`); if (a.ok && a.text !== S.pin) say('비밀번호가 달라요.'); return a.ok && a.text === S.pin; }

const ACTS = { wiperead: () => Read.wipe(), unlock: async () => { S.open[S.kid] = today(); await saveSet(); render(); say('오늘 쓰기를 열었습니다.'); }, home: goHome, review: () => { view.parent = false; Read.open(null); }, check, grade, skip, pick: () => $('#file').click(), write: async () => { work().st = 'write'; await saveWork(); render(true); }, pin: async () => { if (await newPin()) say('비밀번호를 바꿨습니다.'); },
  early: async () => { const e = S.early[S.kid]; S.early[S.kid] = { day: today(), n: (e?.day === today() ? e.n : 0) + 1 }; await saveSet(); render(); say('두 글자를 더 열었습니다.'); } };
document.addEventListener('click', async e => {
  if (e.target.closest('.parent>summary')) { e.preventDefault(); if (!view.parent && !await enter()) return; view.parent = !view.parent; return render(); }
  const d = e.target.closest('#app button')?.dataset; if (!d) return;
  if (d.act) return ACTS[d.act]();
  if (d.read) return Read.act(d.read);
  if (d.exam) return Exam.act(d.exam);
  if (d.exammark) return Exam.mark(d.exammark);
  if (d.sheet) { view.parent = false; return Read.open(d.sheet); }
  if (d.erase) return Read.erase(d.erase);
  if (d.forgive) return Quiz.forgive(d.forgive);
  if (d.mark) return Read.mark(d.mark);
  if (d.kid) { S.kid = +d.kid; view.parent = false; view.look = null; await saveSet(); return render(); }
  if (d.open) { if (view.busy) return say('앞에서 쓴 글씨를 확인하고 있어요. 잠시만 기다려요.'); Object.assign(view, { page: 'paper', id: +d.open, parent: false, stuck: '', peek: null }); Ink.forget(); return render(true); }
  if (d.drill) { if (view.busy) return say('앞에서 쓴 글씨를 확인하고 있어요. 잠시만 기다려요.'); Object.assign(view, { page: 'paper', id: d.drill, parent: false, stuck: '', peek: null }); Ink.forget(); return render(true); }
  if (d.mom) { const x = work().cells[d.mom]; x.s = x.tries[x.tries.length - 1].s; x.ok = 'mom'; Ink.forget(); return finishWrite(); }
  if (d.mine) { const x = fieldOf(work(), d.mine); x.s = x.tries[x.tries.length - 1].s; x.ok = 'mom'; Ink.forget(); return finishCheck(); }
  if (d.peek) { view.peek = view.peek === +d.peek ? null : +d.peek; work().peek = true; await saveWork(); return render(); }
  if (d.seen) { Ink.finish(); const [i, j] = d.seen.split('-'), ch = [...char().words[i].w][j], all = wordOf(work(), i).seen ||= {}, x = all[j];
    if (!x) { const old = knows(ch); all[j] = { at: Date.now(), old, ...(old ? { wait: true } : {}) }; if (old) say('배운 글자예요. 떠올려 봐요. 한 번 더 누르면 알려 줘요.'); }
    else if (!x.wait || Date.now() - x.at < 800) return;   // 실수로 두 번 눌린 것은 힌트에서 멈춘다
    else x.wait = false;
    await saveWork(); return render(); }
  if (d.tell) { wordOf(work(), d.tell).told = true; await saveWork(); return render(); }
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
document.addEventListener('visibilitychange', () => { if (document.hidden) { Ink.finish(); if (view.page === 'read' && Read.v.phase !== 'end') { Read.halt(); render(); } } else if (view.page === 'home' && !view.parent) render(); });

const img = v => v === undefined || /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(v), str = v => typeof v === 'string' && !!v;
const sheetOk = x => Array.isArray(x) && x.length > 0 && x.every(w => str(w.w) && typeof w.r === 'string' && typeof w.f === 'string' && Array.isArray(w.l) && w.l.length === [...w.w].length && w.l.every(l => Array.isArray(l[0]) && l[0].length > 0 && l[0].every(str) && str(l[1])));
const nearOk = n => n === undefined || (n && typeof n === 'object' && Object.values(n).every(x => Array.isArray(x) && x.every(str)));
const valid = d => nearOk(d?.near) && d?.sheets && Object.entries(d.sheets).every(([k, x]) => SHEETS[k] && sheetOk(x)) && d?.kind === 'hanja-app-set' && d.version === 1 && Array.isArray(d.names) && d.names.length > 0 && d.names.every(str) && Array.isArray(d.chars) && d.chars.length > 0 && d.chars.every(c => Number.isInteger(c.id) && [c.ch, c.mean, c.hun, c.eum, c.origin].every(str) && img(c.pic) && img(c.order)
  && Array.isArray(c.strokes) && c.strokes.length > 0 && c.strokes.every(p => Array.isArray(p) && p.length >= 4 && p.length % 2 === 0 && p.every(Number.isFinite)) && Array.isArray(c.words) && c.words.length > 0 && c.words.every(v => [v.w, v.r, v.m].every(str))
  && Array.isArray(c.check) && c.check.length > 0 && c.check.every(v => [v.w, v.r, v.m].every(str) && Array.isArray(v.letters) && v.letters.length > 0 && v.letters.every(l => str(l.c) && str(l.eum) && Array.isArray(l.hun) && l.hun.length > 0 && l.hun.every(str))));
const take = d => { S.names = d.names; S.chars = d.chars; S.sheets = d.sheets; S.near = d.near || {}; S.kid = Math.min(S.kid, d.names.length - 1); };
// auto: 저절로 받은 것. 아이가 이미 한 것이 빠져 있으면 넣지 않는다.
async function putFile(f, auto) {
  const d = JSON.parse(await f.text());
  if (!valid(d)) throw new Error('kind');
  if (auto) {
    const kids = S.names.map((_, i) => i), gone = [...S.chars.filter(c => !d.chars.some(x => x.id === c.id) && kids.some(k => work(c.id, k).st !== 'look')).map(c => c.ch), ...Object.keys(S.sheets).filter(k => !d.sheets[k] && kids.some(i => { const r = Read.rec(k, i); return r.i || r.log.length; })).map(k => SHEETS[k])];
    if (d.names.length < S.names.length || gone.length) throw Sync.wrong('gone', { gone: gone.length ? gone : ['기록'] });
  }
  try { await Store.set('data', d); } catch (e) { throw Sync.wrong('save', { cause: e }); }
  take(d); await loadWorks(); await Read.load(); await saveSet(); render();
  navigator.storage?.persist?.().catch(() => {});
  return d.chars.length;
}
$('#file').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try { say(`${await putFile(f)}글자를 넣었습니다.`); } catch (err) { if (err.code === 'save') failed(err); else say('한자앱 자료 파일이 아닙니다.'); }
});

(async () => {
  try {
    Object.assign(S, await Store.get('set'));
    const d = window.HANJA || await Store.get('data'); if (d) take(d);
    await loadWorks(); await Read.load();
    if (!window.HANJA) Sync.start({ name: 'hanja-app', files: ['한자앱_자료.json'], calm: () => view.page === 'home' && !view.busy, say, put: f => putFile(f, true) });
    render(true);
    if (location.protocol !== 'file:' && isSecureContext) navigator.serviceWorker?.register('sw.js').catch(() => {});
  } catch (e) { console.error(e); $('#app').textContent = '저장된 기록을 열지 못했어요. 브라우저를 닫았다가 다시 열어 주세요.'; }
})();
