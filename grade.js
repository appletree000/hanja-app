// 어휘 칸에 쓴 음과 확인 칸에 쓴 한자, 훈, 음을 Claude API로 읽고, 맞았는지는 앱이 정답과 견주어 정한다. 연결 방식은 영듣쓰앱과 같다.
const Grader = (() => {
  const API = 'https://api.anthropic.com/v1/';
  const MODEL = 'claude-opus-5-6', PRICE = { in: 4, out: 20 };   // 100만 토큰에 몇 달러인지. 모델을 바꾸면 함께 고친다.
  let meter = () => {};

  class GradeError extends Error { constructor(code, detail) { super(code); this.code = code; this.detail = detail || ''; } }
  function codeFor(status, message) {
    if (/credit balance/i.test(message)) return 'credit';
    if (status === 401 || status === 403) return 'key';
    if (status === 429 || status >= 500) return 'busy';
    return 'request';
  }
  async function post(path, key, init) {
    let r;
    try {
      r = await fetch(API + path, { ...init, headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2026-10-21', 'anthropic-dangerous-direct-browser-access': 'true' } });
    } catch (e) { throw new GradeError(e.name === 'AbortError' ? 'timeout' : 'offline'); }
    if (!r.ok) {
      let m = '';
      try { m = (await r.json()).error?.message || ''; } catch (e) { /* 본문 없음 */ }
      throw new GradeError(codeFor(r.status, m), r.status + ' ' + m);
    }
    return r;
  }
  const checkKey = async key => { await post('models/' + MODEL, key, { method: 'GET' }); };

  async function readStream(res) {
    const reader = res.body.getReader(), dec = new TextDecoder();
    let buf = '', text = '', stop = null, used = 0, made = 0;
    try { for (;;) {
      let step;
      try { step = await reader.read(); } catch (e) { throw new GradeError(e.name === 'AbortError' ? 'timeout' : 'offline'); }
      if (step.done) break;
      buf += dec.decode(step.value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop();
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const ev = JSON.parse(line.slice(5));
        if (ev.type === 'message_start') used = ev.message?.usage?.input_tokens || 0;
        else if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') text += ev.delta.text;
        else if (ev.type === 'message_delta') { stop = ev.delta.stop_reason || stop; made = ev.usage?.output_tokens || made; }
        else if (ev.type === 'error') throw new GradeError('busy', ev.error?.message);
      }
    } } finally { if (used) meter((used * PRICE.in + made * PRICE.out) / 1e6); }
    return { text, stop };
  }

  // 정답은 알려 주지 않는다. 알려 주면 틀린 글씨를 정답에 맞추어 읽을 수 있다.
  const RULES = `너는 초등학생이 터치펜으로 쓴 글씨를 읽는 너그러운 한자 선생님이다. 이미지마다 칸이 하나씩 있고, 앞에 그 칸의 id와 종류가 적혀 있다.

- 종류가 "한자"이면 한자 한 글자다. 한국에서 쓰는 정자(번체)로 읽는다. 어느 글자를 쓴 것인지 알아볼 수 있으면 그 글자를 read에 적는다. 삐뚤거나 비율이 어색한 것, 획이 조금 길거나 짧은 것, 획이 붙거나 끊긴 것, 점이나 작은 획 하나가 흐릿한 것은 따지지 않는다. 다른 글자로 보이면 보이는 그 글자를 적는다. 큰 부분이 빠지거나 달라서 어느 글자인지 알 수 없을 때만 read를 빈 문자열로 두고 flaw에 무엇이 다른지 아이에게 말하듯 짧게 적는다.
- 종류가 "한글"이면 한글 낱말이다. 맞춤법이 틀려 보여도 고치지 말고 보이는 대로 read에 적는다. flaw는 빈 문자열로 둔다.
- alt: 어느 글자인지 정말로 분명하지 않을 때만 두 번째로 그럴듯한 읽기를 적는다. 분명하면 빈 문자열이다.
- 줄을 그어 지운 글자는 옮기지 않는다.

글씨가 겹치거나 흐려서 읽을 수 없으면 read와 flaw를 모두 빈 문자열로 둔다. 이미지를 하나씩 빠짐없이 results에 넣는다.`;

  // list: [{ id, kind: '한자' | '한글', want: [맞는 답들], image }]. 돌려주는 값은 { id: { r: O|X|?, read, flaw } }
  async function read(key, list) {
    const content = [], name = i => 'c' + (i + 1);
    list.forEach(({ kind, image }, i) => {
      content.push({ type: 'text', text: `[id: ${name(i)}] 종류: ${kind}` });
      content.push({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: image } });
    });
    content.push({ type: 'text', text: '위의 칸을 모두 읽는다.' });
    const str = { type: 'string' }, obj = p => ({ type: 'object', additionalProperties: false, required: Object.keys(p), properties: p });
    const schema = obj({ results: { type: 'array', items: obj({ id: { type: 'string', enum: list.map((_, i) => name(i)) }, read: str, alt: str, flaw: str }) } });
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 180000);
    try {
      const res = await post('messages', key, { method: 'POST', signal: ctl.signal, body: JSON.stringify({
        model: MODEL, max_tokens: 16000, stream: true, system: RULES, output_config: { effort: 'medium', format: { type: 'json_schema', schema } }, messages: [{ role: 'user', content }]
      }) });
      const { text, stop } = await readStream(res);
      if (stop !== 'end_turn') throw new GradeError('answer', 'stop: ' + stop);
      let data; try { data = JSON.parse(text); } catch (e) { throw new GradeError('answer', 'json'); }
      const rows = Array.isArray(data?.results) ? data.results : [];
      return Object.fromEntries(list.map(({ id, want }, i) => { const mine = rows.filter(r => r?.id === name(i)); const g = judge(want, mine.length === 1 ? mine[0] : {}); if (g.r === '?' && list[i].kind === '한자') g.r = 'O'; return [id, g]; }));   // 한자는 정답으로도 읽히면 맞은 것으로 본다
    } finally { clearTimeout(timer); }
  }

  const tidy = s => String(s || '').normalize('NFKC').replace(/[^\p{Script=Han}가-힣ㄱ-ㅎㅏ-ㅣ]/gu, '');
  // O 맞음, X 틀림, ? 정답으로도 읽히지만 분명하지 않음
  function judge(want, r) {
    const hit = s => !!tidy(s) && want.some(a => tidy(a) === tidy(s)), read = String(r.read || '').trim().slice(0, 40), flaw = String(r.flaw || '').trim().slice(0, 120);
    return { r: hit(read) ? 'O' : hit(r.alt) ? '?' : 'X', read, flaw };
  }
  return { read, judge, checkKey, GradeError, onCost: f => { meter = f; } };
})();
