// 아이가 읽는 말을 글자로 받는다. 패드 사파리에 들어 있는 음성 인식을 쓴다(말은 애플 서버로 갈 수 있다).
const Voice = (() => {
  const Make = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null;
  // hear(글): 들을 때마다. 참을 돌려주면 그만 듣는다. done(글, 문제): 끝났을 때 한 번
  // quiet: 말이 끝나고 이만큼(1/1000초) 조용하면 끝낸다. 0이면 기다린다
  function listen(hear, done, quiet = 0) {
    stop();
    let text = '', bad = '', over = false, still = 0;
    const end = () => { if (over) return; over = true; clearTimeout(timer); clearTimeout(still); if (rec === r) rec = null; done(text.trim(), bad); };
    const r = rec = new Make(), timer = setTimeout(() => { try { r.stop(); } catch (e) { /* 이미 끝남 */ } setTimeout(end, 1500); }, 40000);
    r.lang = 'ko-KR'; r.continuous = true; r.interimResults = true;
    r.onresult = e => { text = [...e.results].map(x => x[0].transcript).join(' '); if (over || r !== rec) return; clearTimeout(still); if (quiet) still = setTimeout(r.halt, quiet); if (hear(text)) { try { r.stop(); } catch (err) { /* 이미 끝남 */ } end(); } };
    r.onerror = e => { if (e.error !== 'no-speech' && e.error !== 'aborted') bad = e.error; };
    r.onend = end;
    r.halt = () => { try { r.stop(); } catch (e) { /* 이미 끝남 */ } setTimeout(end, 1500); };
    try { r.start(); } catch (e) { bad = 'start'; end(); }
  }
  const stop = () => rec?.halt();
  const drop = () => { const r = rec; rec = null; try { r?.abort(); } catch (e) { /* 이미 끝남 */ } };   // 들은 것을 버린다
  return { can: () => !!Make, listen, stop, drop, on: () => !!rec };
})();
