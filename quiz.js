// 읽을 줄 아는지 확인하는 문제와 복습 날짜. 아이가 단어를 보고 음과 뜻을 고른다.
// know[아이]['向향'] = { e: 음 [맞음, 틀림], h: 뜻 [맞음, 틀림], le, lh: 마지막에 맞았는지, rev: 복습 }
// rev: { s: 몇 번째 복습, due: 할 날(없으면 끝남), why: 'write' 한자쓰기를 끝냄 | 'miss' 읽기에서 틀림, from: 쓰기를 끝낸 때 }
const know = [];
const Quiz = (() => {
  const DAYS = [1, 3, 7, 14], TILES = 8, PER_DAY = 12;   // 배운 뒤 며칠째에 복습하는지, 음 보기 수, 하루에 복습하는 글자
  const mix = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const uniq = a => [...new Set(a)];
  const addDays = (key, n) => { const [y, m, d] = key.split('-').map(Number); return dayKey(new Date(y, m - 1, d + n, 12)); };
  // 두음 법칙으로 달라지는 음: 론 → 논, 리 → 이, 녀 → 여
  function shifts(e) { const c = e.charCodeAt(0) - 0xAC00, h = Math.floor(c / 588), at = n => String.fromCharCode(0xAC00 + n * 588 + c % 588); return h === 5 ? [at(2), at(11)] : h === 2 ? [at(11)] : []; }
  const same = (a, b) => a === b || shifts(a).includes(b) || shifts(b).includes(a);

  /* ---------- 자료에서 찾기 ---------- */
  let from = null, table = null;   // 글자마다 { ch, l: [[뜻들], 음]들, eums: 이 글자로 읽는 모든 음 }
  function chars() {
    if (from === S.sheets && table) return table;
    from = S.sheets; table = new Map();
    const put = (ch, l, r) => { const x = table.get(ch) || { ch, l: [], eums: new Set() }; table.set(ch, x); if (!x.l.some(y => y[1] === l[1])) x.l.push(l); [l[1], ...shifts(l[1]), r].forEach(e => e && x.eums.add(e)); };
    Object.values(S.sheets).flat().forEach(w => [...w.w].forEach((ch, j) => put(ch, w.l[j], w.r[j])));
    S.chars.forEach(c => put(c.ch, table.get(c.ch)?.l.find(l => l[1] === c.eum) || [[c.hun], c.eum]));
    return table;
  }
  const letter = (ch, eum) => { const x = chars().get(ch); return x && (x.l.find(l => l[1] === eum) || x.l.find(l => same(l[1], eum)) || x.l[0]); };
  const near = ch => (S.near?.[ch] || []).map(c => chars().get(c)).filter(Boolean);
  const syllables = w => w.r ? [...w.r] : w.l.map(l => l[1]);

  /* ---------- 문제 ---------- */
  // 음 보기: 이 단어의 음에, 헷갈리는 글자의 음을 먼저 섞는다. 이 단어의 글자가 다른 데서 가지는 음은 넣지 않는다
  function eum(w) {
    const right = uniq(syllables(w)), n = Math.max(TILES, right.length + 4), no = new Set(right);
    [...w.w].forEach(ch => chars().get(ch)?.eums.forEach(e => no.add(e)));
    const out = [], add = x => { const e = x.l[0][1]; if (right.length + out.length < n && !no.has(e)) { no.add(e); out.push(e); } };
    const sets = [...w.w].map(near); for (let i = 0; i < 6; i++) sets.forEach(s => s[i] && add(s[i]));
    mix(chars().values()).forEach(add);
    return { kind: 'eum', right: syllables(w), tiles: mix([...right, ...out]) };
  }
  // 뜻 보기: 아이들이 읽는 뜻(맨 앞의 것)만 보인다. 뜻이 같거나 비슷하게 시작하는 글자는 넣지 않는다
  const label = huns => huns[0];
  // 손으로 쓴 뜻은 끝만 다르면 맞은 것으로 본다: 생각할 = 생각, 넓을 = 넓다 = 넓은, 추울 = 춥다
  function forms(huns) {
    const code = c => c.charCodeAt(0) - 0xAC00, last = (s, n) => { const c = code(s.at(-1)); return s.slice(0, -1) + String.fromCharCode(0xAC00 + c - c % 28 + n); };   // n: 받침(4 ㄴ, 8 ㄹ, 17 ㅂ)
    return uniq(huns.flatMap(h => { h = h.replace(/ /g, ''); const b = h.slice(0, -1), out = [h]; if (code(h.at(-1)) % 28 !== 8 || h.length < 2 && h !== '클' && h !== '찰') return out;
      if (h.endsWith('할')) out.push(b, b + '하다', b + '한'); else if (h.endsWith('을')) out.push(b + '다', b + '은', b + '는'); else out.push(h + '다', last(h, 0) + '다', last(h, 4));
      if (h.endsWith('울') && b && code(b.at(-1)) % 28 === 0) out.push(last(b, 17) + '다'); return out.filter(Boolean); }));
  }
  const alike = (a, b) => a.some(x => b.some(y => x[0] === y[0]));
  function hun(w, j) {
    const [huns] = w.l[j], ch = [...w.w][j], out = [], add = x => { const h = x.l[0][0]; if (out.length < 3 && x.ch !== ch && ![huns, ...out].some(o => alike(o, h))) out.push(h); };
    near(ch).slice(0, 4).forEach(add);
    mix(chars().values()).forEach(add);
    return { kind: 'hun', j, right: label(huns), tiles: mix([label(huns), ...out.map(label)]) };
  }
  // 뜻을 물을 글자: 복습할 글자, 마지막에 뜻을 틀린 글자, 아직 묻지 않은 글자, 적게 물은 글자 차례. 방금 알려 준 글자는 묻지 않는다
  function which(w, told, kid = S.kid) {
    const js = [...w.w].map((_, j) => j).filter(j => !told.includes(j)); if (!js.length) return -1;
    const rank = j => { const k = know[kid]?.[[...w.w][j] + w.l[j][1]]; return !k ? 200 : (k.rev?.due ? 0 : k.lh === false ? 100 : k.h[0] + k.h[1] ? 300 : 200) + k.h[0] + k.h[1]; };
    return mix(js).sort((a, b) => rank(a) - rank(b))[0];
  }

  /* ---------- 기록과 복습 ---------- */
  const save = (kid = S.kid) => Store.set('know/' + kid, know[kid]).catch(failed);
  const entry = (key, kid = S.kid) => (know[kid] ||= {})[key] ||= { e: [0, 0], h: [0, 0] };
  // 배운 글자를 틀리면 다음 날부터 다시 복습한다. 아직 안 배운 글자는 기록만 한다
  function note(ch, e, part, right, kid = S.kid) {
    const k = entry(ch + e, kid); k[part][right ? 0 : 1]++; k['l' + part] = right;
    if (!right && knows(ch)) again(ch + e, kid);
    save(kid);
  }
  function again(key, kid = S.kid) { const k = entry(key, kid); k.rev = { ...(k.rev || { why: 'miss' }), s: 0, due: addDays(today(), 1) }; save(kid); }
  function passed(key, kid = S.kid) { const r = entry(key, kid).rev; r.s++; r.due = r.s < DAYS.length ? addDays(today(), DAYS[r.s] - DAYS[r.s - 1]) : ''; save(kid); }
  // 한자쓰기를 끝낸 글자를 복습에 넣는다. 처음부터 다시 쓴 글자는 날짜도 다시 센다
  function fill(kid = S.kid) {
    let n = 0; know[kid] ||= {};
    S.chars.forEach(c => { const w = works[kid + '/' + c.id]; if (w?.st !== 'end' || !w.at) return; const k = entry(c.ch + c.eum, kid);
      if (k.rev?.from === w.at) return; k.rev = { s: 0, due: addDays(dayKey(w.at), DAYS[0]), why: 'write', from: w.at }; n++; });
    if (n) save(kid);
  }
  const chOf = key => [...key][0], eumOf = key => [...key].slice(1).join('');
  const list = (kid = S.kid) => { fill(kid); return Object.entries(know[kid]).filter(([key, k]) => k.rev?.due && letter(chOf(key), eumOf(key)) && (k.rev.why !== 'write' || S.chars.some(c => c.ch === chOf(key) && works[kid + '/' + c.id]?.st === 'end'))).sort((a, b) => a[1].rev.due < b[1].rev.due ? -1 : a[1].rev.due > b[1].rev.due ? 1 : 0); };
  // 오늘 복습할 글자. 많으면 하루 몫만 하고 나머지는 다음 날로 간다
  function due(kid = S.kid) { return list(kid).filter(([, k]) => k.rev.due <= today()).slice(0, Math.max(0, PER_DAY - did(kid))).map(([key]) => key); }
  const done = {};   // 오늘 복습한 글자 수
  const did = (kid = S.kid) => done[kid]?.day === today() ? done[kid].n : 0;
  const count = (kid = S.kid) => { const d = done[kid]?.day === today() ? done[kid] : done[kid] = { day: today(), n: 0 }; d.n++; Store.set('revday/' + kid, d).catch(failed); };
  const card = key => ({ w: chOf(key), r: '', f: '-', l: [letter(chOf(key), eumOf(key))] });
  // 복습할 글자가 든 단어: 다른 글자도 배운 짧은 단어를 먼저. 복습할 때마다 다른 단어가 나온다
  function word(key, kid = S.kid) {
    const ch = chOf(key), e = eumOf(key), s = know[kid][key].rev?.s || 0;
    const all = Object.values(S.sheets).flat().filter(w => w.r && [...w.w].some((c, j) => c === ch && w.l[j][1] === e)), c = S.chars.find(x => x.ch === ch);
    const good = all.filter(w => [...w.w].length <= 4 && [...w.w].every(x => x === ch || knows(x)));
    const own = (c?.words || []).map(v => ({ w: v.w, r: v.r, f: '-'.repeat([...v.w].length), l: [...v.w].map((x, j) => letter(x, v.r[j]) || [[''], v.r[j]]) }));
    const from = good.length ? good : own.length ? own : all;
    return from.length ? from[s % from.length] : null;
  }
  // 읽기 기록 지우기: 맞음·틀림과 복습을 비운다. 쓰기를 끝낸 글자의 복습은 fill이 쓴 날부터 다시 잡는다
  function wipe(kid = S.kid) { know[kid] = {}; done[kid] = { day: '', n: 0 }; Store.set('revday/' + kid, done[kid]).catch(failed); save(kid); }
  // 실수로 누른 것 지우기. part가 없으면 틀린 수는 그대로 두고 복습만 살핀다. 틀린 것이 하나도 안 남으면 틀려서 생긴 복습도 없앤다
  function undo(key, part, kid = S.kid) {
    const k = know[kid]?.[key]; if (!k) return;
    if (part && !k[part][1]) part = part === 'e' ? 'h' : 'e';
    if (part && k[part][1] && !--k[part][1]) fix(k, part);
    calm(k); save(kid);
  }
  const fix = (k, part) => { if (k[part][0]) k['l' + part] = true; else delete k['l' + part]; };
  const calm = k => { if (!k.e[1] && !k.h[1] && k.rev?.why === 'miss') delete k.rev; };
  async function forgive(key) {
    const kid = S.kid, k = know[kid][key], a = await ask(`<h2><span lang="ko">${chOf(key)}</span> ${esc(show(key))}</h2><p>이 글자를 틀린 기록을 모두 지울까요? 맞힌 기록은 남습니다.</p>`, '지우기');
    if (!a.ok || know[kid][key] !== k) return;
    for (const p of ['e', 'h']) { if (k[p][1] || k['l' + p] === false) { k[p][1] = 0; fix(k, p); } } calm(k); save(kid); render(); say('지웠습니다.');
  }
  async function load() { for (let kid = 0; kid < S.names.length; kid++) { know[kid] ||= await Store.get('know/' + kid) || {}; done[kid] ||= await Store.get('revday/' + kid) || { day: '', n: 0 }; } }

  /* ---------- 부모님 메뉴 ---------- */
  function groups(kid = S.kid) {
    const g = { can: [], mixed: [], half: [], review: list(kid) };
    for (const [key, k] of Object.entries(know[kid])) { const l = letter(chOf(key), eumOf(key)); if (!l || !(k.e[0] + k.e[1] + k.h[0] + k.h[1])) continue;
      if (!knows(chOf(key))) continue;
      if (k.le === false || k.lh === false || k.rev?.why === 'miss' && k.rev.due) g.mixed.push(key); else if (k.le && k.lh) g.can.push(key); else g.half.push(key); }
    return g;
  }
  // 마지막에 틀린 글자, 많이 틀린 것부터. 시험과 단어 고르기에 쓴다
  const bad = k => k && (k.le === false || k.lh === false) ? k.e[1] + k.h[1] : 0;
  const hard = (kid = S.kid) => Object.entries(know[kid]).filter(([key, k]) => bad(k) && knows(chOf(key)) && letter(chOf(key), eumOf(key))).sort((a, b) => bad(b[1]) - bad(a[1])).map(([key]) => key);
  const wrongs = (w, kid = S.kid) => [...w.w].reduce((n, ch, j) => n + bad(know[kid]?.[ch + w.l[j][1]]), 0);
  const show = key => `${letter(chOf(key), eumOf(key))[0][0]} ${eumOf(key)}`;
  function report() {
    const g = groups(), day = d => `${+d.slice(5, 7)}월 ${+d.slice(8)}일`, when = {}; g.review.forEach(([key, k]) => { (when[k.rev.due <= today() ? '오늘' : day(k.rev.due)] ||= []).push(key); });
    return `<dl class="know"><dt>읽을 줄 아는 글자 <b>${g.can.length}</b></dt><dd lang="ko">${g.can.map(chOf).join(' ') || '아직 없습니다.'}</dd>
      <dt>헷갈리는 글자 <b>${g.mixed.length}</b></dt><dd>${g.mixed.map(k => { const x = know[S.kid][k]; return `<mark><b lang="ko">${chOf(k)}</b> ${esc(show(k))}${x.e[1] ? `, 음 ${x.e[1]}번` : ''}${x.h[1] ? `, 뜻 ${x.h[1]}번` : ''} 틀림</mark><button class="link" data-forgive="${k}">지우기</button>`; }).join(' ') || '없습니다.'}</dd>
      <dt>복습할 글자 <b>${g.review.length}</b></dt><dd>${Object.entries(when).map(([d, ks]) => `<p>${d}: <b lang="ko">${ks.map(chOf).join(' ')}</b></p>`).join('') || '없습니다.'}</dd>
      ${g.half.length ? `<dt>음은 맞았고 뜻은 아직 묻지 않은 글자 <b>${g.half.length}</b></dt><dd lang="ko">${g.half.map(chOf).join(' ')}</dd>` : ''}</dl>`;
  }
  return { wipe, undo, forgive, forms, hard, wrongs, all: ch => chars().get(ch), eum, hun, which, note, again, passed, due, did, count, card, word, load, report, groups, syllables, same, letter, chOf, eumOf, addDays, DAYS };
})();
