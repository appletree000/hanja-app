// 쓴 글자의 획수, 모양, 획순, 획의 방향을 정답 획과 견준다. 인터넷과 AI를 쓰지 않는다.
// 획 하나는 [x, y, x, y, ...]. 정답(strokes)은 PPT의 획순 그림에서 옮긴 획의 가운데 선이다.
const Judge = (() => {
  const N = 12;          // 획마다 견주는 점의 수
  const FAR = 17;        // 글자 크기를 100으로 볼 때, 획이 이만큼 넘게 벗어나면 모양이 다르다고 본다
  const SURE = 3;        // 두 획이 바뀐 것인지 분명하지 않으면 획순은 맞은 것으로 본다

  const pairs = p => { const o = []; for (let i = 0; i < p.length; i += 2) o.push([p[i], p[i + 1]]); return o; };
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  function even(p) {   // 길이를 똑같이 나눈 N개의 점
    const a = pairs(p), at = [0];
    for (let i = 1; i < a.length; i++) at.push(at[i - 1] + dist(a[i], a[i - 1]));
    const all = at[at.length - 1], out = [];
    for (let k = 0, i = 1; k < N; k++) {
      const d = all * k / (N - 1);
      while (i < a.length - 1 && at[i] < d) i++;
      const q = a[Math.min(i, a.length - 1)], o = a[Math.min(i, a.length - 1) - 1] || q, w = at[i] - at[i - 1] || 1, f = all ? Math.max(0, Math.min(1, (d - at[i - 1]) / w)) : 0;
      out.push([o[0] + (q[0] - o[0]) * f, o[1] + (q[1] - o[1]) * f]);
    }
    return out;
  }
  function fit(list) {   // 글자를 가운데에 두고 크기를 100으로 맞춘다. 가로세로 비율은 조금만 고친다
    const all = list.flat(), xs = all.map(p => p[0]), ys = all.map(p => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0 || 1, h = Math.max(...ys) - y0 || 1;
    const lim = 1.5, sx = 100 / Math.max(w, h / lim), sy = 100 / Math.max(h, w / lim);
    return list.map(s => s.map(([x, y]) => [(x - x0 - w / 2) * sx, (y - y0 - h / 2) * sy]));
  }
  const gap = (a, b) => a.reduce((n, p, i) => n + dist(p, b[i]), 0) / N;
  const both = (a, b) => Math.min(gap(a, b), gap([...a].reverse(), b));

  // 가장 잘 맞는 짝 찾기(헝가리안). cost[i][j]: 아이의 i번째 획과 정답의 j번째 획. 돌려주는 값은 i의 짝 j
  function match(cost) {
    const n = cost.length, u = Array(n + 1).fill(0), v = Array(n + 1).fill(0), p = Array(n + 1).fill(0), way = Array(n + 1).fill(0);
    for (let i = 1; i <= n; i++) {
      p[0] = i; let j0 = 0; const min = Array(n + 1).fill(Infinity), used = Array(n + 1).fill(false);
      do {
        used[j0] = true; const i0 = p[j0]; let d = Infinity, j1 = 0;
        for (let j = 1; j <= n; j++) if (!used[j]) {
          const c = cost[i0 - 1][j - 1] - u[i0] - v[j];
          if (c < min[j]) { min[j] = c; way[j] = j0; }
          if (min[j] < d) { d = min[j]; j1 = j; }
        }
        for (let j = 0; j <= n; j++) if (used[j]) { u[p[j]] += d; v[j] -= d; } else min[j] -= d;
        j0 = j1;
      } while (p[j0]);
      do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1; } while (j0);
    }
    const out = []; for (let j = 1; j <= n; j++) out[p[j] - 1] = j - 1;
    return out;
  }
  function line(from, to) {   // to = a * from + b (치우침과 크기를 맞춘다)
    const n = from.length, mf = from.reduce((s, v) => s + v, 0) / n, mt = to.reduce((s, v) => s + v, 0) / n;
    let up = 0, dn = 0; for (let i = 0; i < n; i++) { up += (from[i] - mf) * (to[i] - mt); dn += (from[i] - mf) ** 2; }
    const a = Math.max(.75, Math.min(1.35, dn ? up / dn : 1)); return x => a * (x - mf) + mt;
  }

  // { ok } 또는 { ok: false, kind, why, at: 아이가 쓴 몇 번째 획(0부터), right: 보여 줄 정답 획 }
  function check(strokes, model) {
    const n = model.length, m = strokes.length;
    if (m !== n) return { ok: false, kind: 'count', why: `${n}획인데 ${m}획으로 썼어요.`, at: null, right: null };
    const t = fit(model.map(even)); let s = fit(strokes.map(even));
    let pair = match(s.map(a => t.map(b => both(a, b) ** 1.5)));
    for (let turn = 0; turn < 2; turn++) {
      const f = [], g = []; s.forEach((a, i) => { const b = t[pair[i]], r = gap([...a].reverse(), b) < gap(a, b) ? [...a].reverse() : a; f.push(...r); g.push(...b); });
      const fx = line(f.map(p => p[0]), g.map(p => p[0])), fy = line(f.map(p => p[1]), g.map(p => p[1]));
      s = s.map(a => a.map(([x, y]) => [fx(x), fy(y)]));
      pair = match(s.map(a => t.map(b => both(a, b) ** 1.5)));
    }
    const far = s.map((a, i) => both(a, t[pair[i]])), worst = far.indexOf(Math.max(...far));
    if (far[worst] > FAR) return { ok: false, kind: 'shape', why: '글자 모양이 달라요.', at: worst, right: pair[worst] };
    // 획순: 분명히 다른 획을 쓴 첫 자리
    const off = pair.map((j, i) => i).filter(i => pair[i] !== i);
    if (off.length) {
      const more = off.reduce((k, i) => k + both(s[i], t[i]) - far[i], 0) / off.length;
      if (more > SURE) return { ok: false, kind: 'order', why: `${off[0] + 1}번째 획의 순서가 달라요.`, at: off[0], right: off[0] };
      off.forEach(i => { pair[i] = i; });
    }
    for (let i = 0; i < n; i++) {
      const a = s[i], b = t[pair[i]], va = [a[N - 1][0] - a[0][0], a[N - 1][1] - a[0][1]], vb = [b[N - 1][0] - b[0][0], b[N - 1][1] - b[0][1]], la = Math.hypot(...va), lb = Math.hypot(...vb);
      if (la > 4 && (va[0] * vb[0] + va[1] * vb[1]) / (la * lb) < -.3) return { ok: false, kind: 'way', why: `${i + 1}번째 획을 거꾸로 그었어요.`, at: i, right: pair[i] };
    }
    return { ok: true };
  }

  // 말로 읽은 것: 음이 들어 있고, 뜻풀이(괄호 안은 빼고)의 말이 절반 넘게 들리면 통과
  const only = s => String(s || '').replace(/[^가-힣0-9]/g, '');
  function heard(text, { r, m }) {
    const t = only(text), k = only(m.replace(/\([^)]*\)/g, '')), two = []; for (let i = 0; i < k.length - 1; i++) two.push(k.slice(i, i + 2));
    const eum = t.includes(only(r)), rest = eum ? t.replace(only(r), ' ') : t, mean = two.filter(x => rest.includes(x)).length / two.length;
    return { ok: eum && mean >= .6, eum, mean };
  }
  return { check, heard };
})();
