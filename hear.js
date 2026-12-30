// 아이가 읽은 말이 그 단어의 뜻·음·읽기와 맞는지 본다. 소리를 자모로 풀어 견주므로 받침을 이어 읽어도 된다.
const Hear = (() => {
  const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ', DIG = '영일이삼사오육칠팔구';
  const JUNG = [...'ㅏㅔㅑㅖㅓㅔㅕㅖㅗㅘㅞㅞㅛㅜㅝㅞㅟㅠㅡㅢㅣ'];   // ㅐ와 ㅔ처럼 비슷한 소리는 같은 것으로
  const JONG = ['', 'ㄱ', 'ㄲ', 'ㄱㅅ', 'ㄴ', 'ㄴㅈ', 'ㄴㅎ', 'ㄷ', 'ㄹ', 'ㄹㄱ', 'ㄹㅁ', 'ㄹㅂ', 'ㄹㅅ', 'ㄹㅌ', 'ㄹㅍ', 'ㄹㅎ', 'ㅁ', 'ㅂ', 'ㅂㅅ', 'ㅅ', 'ㅆ', 'ŋ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
  const num = s => [...s].map((d, i) => { const u = ['', '십', '백', '천'][s.length - 1 - i] || ''; return d === '0' ? '' : (d === '1' && u ? '' : DIG[d]) + u; }).join('') || '영';
  const jamo = s => [...String(s).replace(/\d{1,4}/g, num)].map(ch => {
    const c = ch.charCodeAt(0) - 0xAC00; if (c < 0 || c > 11171) return '';
    const h = CHO[Math.floor(c / 588)]; return (h === 'ㅇ' ? '' : h) + JUNG[Math.floor(c % 588 / 28)] + JONG[c % 28];
  }).join('');
  function lev(a, b) {
    let p = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) { const q = [i]; for (let j = 1; j <= b.length; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = q; }
    return p[b.length];
  }
  // 두음 법칙: 흐를 류 → 유, 여자 녀 → 여
  const eums = e => { const j = jamo(e); return j[0] === 'ㄹ' ? [j, j.slice(1), 'ㄴ' + j.slice(1)] : j[0] === 'ㄴ' ? [j, j.slice(1)] : [j]; };
  // s의 from 뒤에서 r과 비슷한 소리가 처음 끝나는 자리. 없으면 -1
  function find(s, from, r, tol, then) {
    for (let p = from; p < s.length; p++) for (let L = Math.max(1, r.length - tol); L <= r.length + tol && p + L <= s.length; L++) if (lev(s.slice(p, p + L), r) <= tol) { const e = then ? then(p + L) : p + L; if (e > 0) return e; }
    return -1;
  }
  const near = n => n >= 8 ? 2 : n >= 4 ? 1 : 0, tight = n => n >= 10 ? 2 : n >= 7 ? 1 : 0;
  // word: { r: 읽기(없으면 뜻과 음만), l: [[[뜻들], 음]] }. 단어 읽기는 꼭 들려야 하고, 뜻과 음은 너그럽게 본다:
  // 글자의 절반 넘게 뜻과 음이 들리거나, 잘못 받아써졌어도 뜻과 음까지 읽은 만큼 길게 말했으면 맞음. 단어만 말하면 다시 듣는다.
  // 앞에서 잘못 읽었다가 고쳐 읽어도 맞음(맞는 소리가 차례로 나오기만 하면 된다)
  function check(text, word) {
    const s = jamo(text); let pos = 0, n = 0;
    for (const [huns, eum] of word.l) {
      let best = -1;
      for (const h of huns) { const j = jamo(h), stem = /[할일을를릴실울]$/.test(h) && h.length > 2 ? jamo(h.slice(0, -1)) : null;
        for (const r of stem ? [j, stem] : [j]) { const e = find(s, pos, r, near(r.length), at => { for (let k = 0; k <= 4; k++) for (const x of eums(eum)) if (s.startsWith(x, at + k)) return at + k + x.length; return -1; }); if (e > 0 && (best < 0 || e < best)) best = e; } }
      if (best > 0) { pos = best; n++; }
    }
    const r = jamo(word.r), tol = tight(r.length), long = s.length >= .6 * word.l.reduce((k, [h, e]) => k + jamo(h[0] + e).length, r.length);
    // 뜻과 음을 찾다가 끝의 단어까지 지나쳤을 수 있다(윗 상 최상). 길게 말했고 단어로 끝나면 단어를 읽은 것이다
    const said = !word.r || find(s, word.l.length > 1 && n === word.l.length ? pos : 0, r, tol) > 0 || (long && s.length > 1.5 * r.length && find(s, Math.max(0, s.length - r.length - 1), r, tol) > 0);
    return { ok: said && (word.r ? n * 2 >= word.l.length || long : n === word.l.length), n, said };
  }
  // 모른다는 말
  const asks = t => /알려|가르쳐|모르|몰라|안\s*배|못\s*배|배운\s*적/.test(t);
  // 알려 달라는 말 없이 모르겠다고만 하면 △
  const gives = t => /모르|몰라/.test(t) && !/알려|가르쳐|안\s*배|못\s*배|배운\s*적/.test(t);
  return { check, asks, gives, jamo };
})();
