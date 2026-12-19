/* Ezzy English — app luyện nói với nhân vật. Chạy hoàn toàn trên trình duyệt (GitHub Pages).
   Não: Groq (gpt-oss-120b → qwen3.8-27b → gpt-oss-20b), nghe: Groq Whisper, chấm phát âm: Gemini 4 Hydrogen. */
(function () {
'use strict';
const VERSION = '2026-12-19i';
const GROQ_MODELS = ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'openai/gpt-oss-20b'];
const WHISPER_MODELS = ['whisper-large-v3-turbo', 'whisper-large-v3'];
const GEMINI_MODEL = 'gemini-4-hydrogen';
const GEMINI_DAILY = 20;
const TEST_QUESTIONS = 5;
const PASS_SCORE = 70;

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

/* ---------- Lưu trữ ---------- */
const store = {
  get(k, d) { try { const v = localStorage.getItem('nta.' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('nta.' + k, JSON.stringify(v)); } catch (e) { toast('Bộ nhớ máy đầy, không lưu được.'); } },
};
const S = Object.assign({ groqKey: '', geminiKey: '', charName: 'Ezzy', voiceURI: '', pitch: 1.0, rate: 1, name: '', role: 'father', kids: [], about: '', spouse: '', keepMic: false, easy: 'basic' }, store.get('settings', {}));
// Đổi từ Lily sang robot Ezzy (14/12 → 19/12): chuyển cài đặt cũ
if (!S.charName || S.charName === 'Lily') S.charName = 'Ezzy';
if (S.pitch === 1.15 && !S.pitchSet) S.pitch = 1.0;
const CN = () => S.charName || 'Ezzy';
const saveS = () => store.set('settings', S);
const P = store.get('progress', {});            // id -> {n, last, best, passed}
const saveP = () => store.set('progress', P);
const C = store.get('cache', {});               // id -> {vocab, phrases}
const saveC = () => store.set('cache', C);

// Ngày theo giờ Mỹ (hạn mức Google/Groq làm mới lúc nửa đêm giờ Thái Bình Dương)
const quotaDay = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
function usage() { const u = store.get('usage', {}); if (u.day !== quotaDay()) return { day: quotaDay(), gemini: 0, out: {} }; return u; }
function setUsage(u) { store.set('usage', u); }
const geminiLeft = () => Math.max(0, GEMINI_DAILY - usage().gemini);

/* ---------- Chủ đề ---------- */
const TOPICS = [], GROUPS = [];
(window.FOCUS || []).forEach((gr, gi) => {
  const key = 'f' + (gi + 1); GROUPS.push({ key, name: gr.name, en: gr.en, focus: true });
  gr.items.forEach((s, ti) => { const kid = s.startsWith('*'); const [vi, en] = s.replace(/^\*/, '').split('|'); TOPICS.push({ id: key + '-' + (ti + 1), g: key, lv: gr.lv || 1, role: gr.role || 'friend', vi, en, kid, focus: true }); });
});
window.LEVELS.forEach((lv, li) => {
  const key = 'L' + (li + 1); GROUPS.push({ key, name: lv.name, en: lv.en });
  lv.items.forEach((s, ti) => { const kid = s.startsWith('*'); const [vi, en] = s.replace(/^\*/, '').split('|'); TOPICS.push({ id: (li + 1) + '-' + (ti + 1), g: key, lv: li + 1, role: 'friend', vi, en, kid }); });
});
GROUPS.forEach((gr, i) => gr.no = i + 1);
const groupOf = t => GROUPS.find(gr => gr.key === t.g) || GROUPS[0];
const topicById = id => TOPICS.find(t => t.id === id);

/* ---------- Thông báo nhỏ ---------- */
let toastT;
function toast(msg, ms = 2600) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), ms); }

/* ---------- Nhân vật ---------- */
const FRAMES = { n: 'binh-thuong', b: 'nham-mat', p: 'he-moi', o: 'mo-mieng', s: 'mim-cuoi', l: 'cuoi-lon' };
const stages = [];
function buildStage(host) {
  const face = el('div', 'face');
  const imgs = {};
  for (const k in FRAMES) { const i = new Image(); i.src = 'nhan-vat/' + FRAMES[k] + '.jpg?v=ezzy5'; i.alt = ''; i.draggable = false; i.onerror = () => { delete imgs[k]; i.remove(); }; face.appendChild(i); imgs[k] = i; }
  host.appendChild(face);
  const tag = el('div', 'tag'); tag.innerHTML = '<b></b>'; host.appendChild(tag);
  const st = { host, imgs, tag, cur: null };
  stages.push(st); return st;
}
const Avatar = {
  base: 'n', mouth: null, blinking: false, talking: false, mouthT: null,
  show() {
    const k0 = this.talking ? (this.mouth || 'n') : this.blinking ? 'b' : this.base;
    stages.forEach(st => { let k = k0; if (!st.imgs[k]) k = k === 'p' ? 'o' : k === 'l' ? 's' : 'n'; if (st.cur === k) return; for (const x in st.imgs) st.imgs[x].classList.toggle('on', x === k); st.cur = k; });
  },
  setBase(k) { this.base = k; this.show(); },
  laugh(ms = 2200) { this.setBase('l'); clearTimeout(this.smT); this.smT = setTimeout(() => this.setBase('n'), ms); },
  smile(ms = 2600) { this.setBase('s'); clearTimeout(this.smT); this.smT = setTimeout(() => this.setBase('n'), ms); },
  startTalk() {
    this.talking = true; stages.forEach(s => s.host.classList.add('talking'));
    const seq = () => {
      const r = Math.random(); this.mouth = r < 0.38 ? 'p' : r < 0.72 ? 'o' : r < 0.88 ? 'p' : 'n';
      this.show(); this.mouthT = setTimeout(seq, 85 + Math.random() * 90);
    };
    clearTimeout(this.mouthT); seq();
  },
  pulse() { if (this.talking) { this.mouth = 'o'; this.show(); } },
  stopTalk() { this.talking = false; clearTimeout(this.mouthT); this.mouth = null; stages.forEach(s => s.host.classList.remove('talking')); this.show(); },
  blinkLoop() {
    const go = () => {
      if (!this.talking && this.base === 'n') { this.blinking = true; this.show(); setTimeout(() => { this.blinking = false; this.show(); }, 150); }
      setTimeout(go, 2600 + Math.random() * 3400);
    };
    setTimeout(go, 2000);
  },
};
function setTags() { stages.forEach(st => { st.tag.querySelector('b').textContent = CN(); }); $$('.cn').forEach(e => e.textContent = CN()); }

/* ---------- Giọng nói (giọng có sẵn của máy) ---------- */
const PREF_VOICES = ['Zoe (Premium)', 'Zoe (Enhanced)', 'Nicky (Premium)', 'Nicky (Enhanced)', 'Ava (Premium)', 'Ava (Enhanced)', 'Zoe', 'Nicky', 'Samantha (Enhanced)', 'Ava', 'Samantha', 'Allison', 'Susan',
  'Microsoft Ava Online (Natural) - English (United States)', 'Microsoft Jenny Online (Natural) - English (United States)', 'Microsoft Aria Online (Natural) - English (United States)', 'Google US English'];
let voices = [], viVoices = [];
function loadVoices() {
  const all = speechSynthesis.getVoices() || [];
  voices = all.filter(v => /^en[-_]/i.test(v.lang));
  viVoices = all.filter(v => /^vi[-_]?/i.test(v.lang));
  fillVoiceSelect();
}
function pickViVoice() { return viVoices.find(v => /linh/i.test(v.name) && /enhanced|nâng cao|premium/i.test(v.name)) || viVoices.find(v => /linh/i.test(v.name)) || viVoices[0] || null; }
const VI_CHARS = /[À-ÃÈ-ÊÌÍÒ-ÕÙÚÝà-ãè-êìíò-õùúýĂăĐđĨĩŨũƠơƯưẠ-ỹ]/;
function stripVi(s) { return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D'); }
// Tách câu thành đoạn tiếng Anh / đoạn tên tiếng Việt (từ có dấu, kể cả các từ liền nhau như "Bùi Hương")
function viChunks(sent) {
  const toks = sent.split(/(\s+)/); const out = []; let pos = 0;
  toks.forEach(tok => {
    const core = tok.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '');
    const isVi = !!core && VI_CHARS.test(core);
    const last = out[out.length - 1];
    if (last && (last.vi === isVi || (!tok.trim() && last))) last.text += tok;
    else out.push({ text: tok, start: pos, vi: isVi });
    pos += tok.length;
  });
  return out.filter(c => c.text.trim());
}
function pickVoice() {
  if (S.voiceURI) { const v = voices.find(v => v.voiceURI === S.voiceURI); if (v) return v; }
  for (const n of PREF_VOICES) { const v = voices.find(v => v.name === n); if (v) return v; }
  return voices.find(v => /en-US/i.test(v.lang) && /female|zoe|ava|samantha|nicky|allison|susan|zira|aria|jenny|michelle/i.test(v.name)) ||
    voices.find(v => /female|zoe|ava|samantha|nicky|karen|moira|tessa|zira|aria|jenny|libby|sonia/i.test(v.name)) || voices.find(v => /en-US/i.test(v.lang)) || voices[0] || null;
}
function levelRate(lv) { if ((S.easy || 'basic') === 'basic') return 0.8; return lv <= 2 ? 0.82 : lv <= 4 ? 0.9 : lv <= 6 ? 0.96 : 1.0; }
let speakToken = 0, capHideT;
const SUBS = ['envi', 'en', 'off'], SUBS_TXT = { en: 'Chữ: chỉ tiếng Anh', envi: 'Chữ: tiếng Anh + nghĩa tiếng Việt', off: 'Chữ: ẩn' };
const subsMode = () => S.subs || 'envi';
function capVis() { const c = $('#cap'); if (!c) return; c.classList.toggle('hide', subsMode() === 'off'); c.classList.toggle('novi', subsMode() === 'en'); }
// Câu nhân vật nói: hiện chữ to bên cạnh nhân vật, tô từ đang đọc; nghĩa tiếng Việt chữ nhỏ bên dưới
function capSet(text, vi) {
  const en = $('#sayEn'), v = $('#sayVi'); if (!en) return null;
  en.innerHTML = ''; const words = []; let pos = 0;
  String(text).split(/(\s+)/).forEach(tok => { if (!tok || /^\s+$/.test(tok)) en.appendChild(document.createTextNode(tok)); else { const s = el('span', 'w', tok); words.push({ s, start: pos }); en.appendChild(s); } pos += tok.length; });
  v.textContent = vi || ''; capVis(); $('#cap').scrollTop = 0;
  return words;
}
function capClear() { const en = $('#sayEn'), v = $('#sayVi'); if (en) en.textContent = ''; if (v) v.textContent = ''; }
function capWord(words, idx) { if (!words) return; let n = 0; words.forEach((w, i) => { if (w.start <= idx) n = i; }); words.forEach((w, i) => w.s.classList.toggle('now', i === n)); const now = words[n] && words[n].s; if (now && now.scrollIntoView) now.scrollIntoView({ block: 'nearest' }); }
function capDone() { $$('#sayEn .w.now').forEach(s => s.classList.remove('now')); }
function capHide() { capDone(); }
function speak(text, opt = {}) {
  return new Promise(resolve => {
    if (!('speechSynthesis' in window) || !text) return resolve();
    speechSynthesis.cancel();
    const my = ++speakToken;
    const parts = []; { const re = /[^.!?]+[.!?]*\s*/g; let m; while ((m = re.exec(String(text)))) parts.push({ s: m[0], at: m.index }); }
    if (!parts.length) parts.push({ s: String(text), at: 0 });
    const words = opt.cap ? capSet(text, opt.vi) : null;
    const v = pickVoice();
    const rate = Math.min(1.5, Math.max(0.5, (opt.rate || levelRate(cur.lv || 1)) * (S.rate || 1) * (opt.slow ? 0.75 : 1)));
    let i = 0;
    const next = () => {
      if (my !== speakToken) return resolve();
      if (i >= parts.length) { Avatar.stopTalk(); capHide(); setMic(); return resolve(); }
      const pt = parts[i++]; const sent = pt.s.trim(); const base = pt.at + (pt.s.length - pt.s.replace(/^\s+/, '').length);
      const vv = pickViVoice();
      // Tên tiếng Việt: đọc bằng giọng Việt của máy; không có giọng Việt thì bỏ dấu cho giọng Anh đọc
      const chunks = VI_CHARS.test(sent) ? viChunks(sent) : [{ text: sent, start: 0, vi: false }];
      let k = 0;
      const sayChunk = () => {
        if (my !== speakToken) return resolve();
        if (k >= chunks.length) { Avatar.stopTalk(); return setTimeout(next, 120); }
        const c = chunks[k++];
        const useVi = c.vi && vv;
        const u = new SpeechSynthesisUtterance(c.vi && !vv ? stripVi(c.text.trim()) : c.text.trim());
        if (useVi) { u.voice = vv; u.lang = vv.lang; u.rate = Math.min(1.1, rate + 0.1); u.pitch = Math.min(1.3, S.pitch || 1.0); }
        else { if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'en-US'; u.pitch = S.pitch || 1.0; u.rate = rate; }
        u.onstart = () => { Avatar.startTalk(); capWord(words, base + c.start); };
        u.onboundary = e => { Avatar.pulse(); capWord(words, base + c.start + (e.charIndex || 0)); };
        u.onend = () => setTimeout(sayChunk, 20);
        u.onerror = () => setTimeout(sayChunk, 20);
        speechSynthesis.speak(u);
      };
      speaking = true; setMic();
      sayChunk();
    };
    next();
  }).finally(() => { speaking = false; setMic(); });
}
function stopSpeak() { speakToken++; try { speechSynthesis.cancel(); } catch (e) {} Avatar.stopTalk(); capDone(); speaking = false; setMic(); }
let speaking = false;

/* ---------- Ghi âm + tự dừng khi ngừng nói ~1,8 giây ---------- */
let stream = null, actx = null, recState = 'idle', recorder = null;
async function getStream() {
  if (stream && stream.getAudioTracks().some(t => t.readyState === 'live')) return stream;
  stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  return stream;
}
function releaseStream() { if (!S.keepMic && stream) { stream.getTracks().forEach(t => t.stop()); stream = null; } }
function recMime() {
  const c = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg'];
  for (const m of c) if (window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) return m;
  return '';
}
let stopRec = null;
function record() {
  return new Promise(async (resolve, reject) => {
    let s;
    try { s = await getStream(); } catch (e) { return reject(new Error('mic')); }
    if (actx && actx.state !== 'running') { try { await actx.resume(); } catch (e) {} }
    if (!actx || actx.state !== 'running') { try { if (actx) actx.close(); } catch (e) {} actx = new (window.AudioContext || window.webkitAudioContext)(); try { await actx.resume(); } catch (e) {} }
    const src = actx.createMediaStreamSource(s);
    const an = actx.createAnalyser(); an.fftSize = 1024; src.connect(an);
    const buf = new Float32Array(an.fftSize);
    const mime = recMime();
    const chunks = [];
    try { recorder = mime ? new MediaRecorder(s, { mimeType: mime }) : new MediaRecorder(s); } catch (e) { return reject(new Error('rec')); }
    recorder.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    let heard = false, lastLoud = 0, noise = 0.008, nSum = 0, nCnt = 0, peak = 0, t0 = performance.now(), done = false, raf;
    const meter = $('#micMeter');
    const finish = (reason) => {
      if (done) return; done = true; cancelAnimationFrame(raf);
      try { src.disconnect(); } catch (e) {}
      recorder.onstop = () => {
        const type = (recorder.mimeType || mime || 'audio/webm').split(';')[0];
        const blob = new Blob(chunks, { type });
        releaseStream(); stopRec = null;
        resolve({ blob, heard, reason, peak, ms: performance.now() - t0 });
      };
      try { recorder.stop(); } catch (e) { releaseStream(); resolve({ blob: new Blob(chunks), heard, reason, peak }); }
    };
    stopRec = () => finish('tap');
    const loop = () => {
      an.getFloatTimeDomainData(buf);
      let sum = 0; for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      const rms = Math.sqrt(sum / buf.length), now = performance.now(), el = now - t0;
      peak = Math.max(peak, rms);
      if (el < 300) { nSum += rms; nCnt++; noise = Math.min(0.02, nSum / nCnt); }
      const th = Math.max(0.012, noise * 2.2);
      if (meter) meter.style.width = Math.min(100, rms * 900) + '%';
      if (rms > th) { if (!heard && el > 150) heard = true; lastLoud = now; }
      if (heard && now - lastLoud > 1800) return finish('silence');
      if (!heard && peak < 0.002 && el > 7000) return finish('dead'); // bộ đo bị khoá: dừng sớm, vẫn gửi đi nhận dạng
      if (!heard && el > 9000) return finish('nothing');
      if (el > 45000) return finish('max');
      raf = requestAnimationFrame(loop);
    };
    recorder.start(250);
    loop();
  });
}
// Đổi âm thanh sang WAV 16kHz mono để gửi Gemini (Gemini đọc WAV chắc chắn)
async function toWav(blob) {
  const ab = await blob.arrayBuffer();
  const ctx = actx || new (window.AudioContext || window.webkitAudioContext)();
  const audio = await new Promise((res, rej) => { const p = ctx.decodeAudioData(ab.slice(0), res, rej); if (p && p.then) p.then(res, rej); });
  const rate = 16000, len = Math.floor(audio.duration * rate);
  const off = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, Math.max(1, len), rate);
  const b = off.createBufferSource(); b.buffer = audio; b.connect(off.destination); b.start();
  const out = await new Promise((res, rej) => { off.oncomplete = e => res(e.renderedBuffer); const p = off.startRendering(); if (p && p.then) p.then(res, rej); });
  const data = out.getChannelData(0), n = data.length;
  const wav = new DataView(new ArrayBuffer(44 + n * 2));
  const ws = (o, s) => { for (let i = 0; i < s.length; i++) wav.setUint8(o + i, s.charCodeAt(i)); };
  ws(0, 'RIFF'); wav.setUint32(4, 36 + n * 2, true); ws(8, 'WAVE'); ws(12, 'fmt '); wav.setUint32(16, 16, true); wav.setUint16(20, 1, true); wav.setUint16(22, 1, true);
  wav.setUint32(24, rate, true); wav.setUint32(28, rate * 2, true); wav.setUint16(32, 2, true); wav.setUint16(34, 16, true); ws(36, 'data'); wav.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) { const v = Math.max(-1, Math.min(1, data[i])); wav.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true); }
  return new Blob([wav], { type: 'audio/wav' });
}
const b64 = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(blob); });

/* ---------- Gọi AI ---------- */
function parseJSON(t) {
  if (!t) throw new Error('empty');
  t = String(t).replace(/<think>[\s\S]*?<\/think>/g, '').replace(/```(?:json)?/g, '').trim();
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  return JSON.parse(a >= 0 ? t.slice(a, b + 1) : t);
}
async function groqChat(messages, maxTokens = 900) {
  if (!S.groqKey) throw new Error('nokey');
  const u = usage(); let lastErr = null;
  for (const model of GROQ_MODELS) {
    if (u.out[model]) continue;
    for (let attempt = 0; attempt < 2; attempt++) {
      const body = { model, messages, temperature: 0.7, max_completion_tokens: maxTokens + 1200 };
      if (attempt === 0) { body.response_format = { type: 'json_object' }; if (model.startsWith('openai/gpt-oss')) body.reasoning_effort = 'low'; }
      let r;
      try { r = await fetch('https://api.groq.com/openai/v1/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + S.groqKey }, body: JSON.stringify(body) }); }
      catch (e) { lastErr = new Error('net'); break; }
      if (r.ok) {
        const j = await r.json();
        try { return parseJSON(j.choices[0].message.content); } catch (e) { lastErr = new Error('json'); continue; }
      }
      const txt = await r.text().catch(() => '');
      if (r.status === 401) throw new Error('badkey');
      if (r.status === 429) {
        if (/per day|TPD|RPD|daily/i.test(txt)) { u.out[model] = 1; setUsage(u); }
        else { await new Promise(z => setTimeout(z, 2500)); }
        lastErr = new Error('limit'); break;
      }
      if (r.status === 404 || /model.*(not found|does not exist|decommissioned)/i.test(txt)) { lastErr = new Error('model'); break; }
      lastErr = new Error('http ' + r.status); // 400: thử lại không kèm tham số phụ
    }
  }
  // Hết não Groq: dùng Gemini nếu còn lượt
  if (S.geminiKey && geminiLeft() > 0) return geminiJSON([{ text: messages.map(m => m.role.toUpperCase() + ': ' + m.content).join('\n\n') }]);
  throw lastErr || new Error('fail');
}
async function geminiJSON(parts) {
  if (!S.geminiKey) throw new Error('nogemini');
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + GEMINI_MODEL + ':generateContent?key=' + encodeURIComponent(S.geminiKey);
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { responseMimeType: 'application/json', temperature: 0.3 } }) });
  const u = usage();
  if (r.status === 429) { u.gemini = GEMINI_DAILY; setUsage(u); throw new Error('glimit'); }
  if (r.status === 400 || r.status === 403) { const t = await r.text(); if (/API key/i.test(t)) throw new Error('badgemini'); throw new Error('gemini ' + r.status); }
  if (!r.ok) throw new Error('gemini ' + r.status);
  u.gemini++; setUsage(u);
  const j = await r.json();
  const t = (j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts || []).map(p => p.text || '').join('');
  return parseJSON(t);
}
// Whisper hay tự bịa vài câu khi đoạn ghi im lặng
const JUNK_RE = /^(thank you( (so much|for watching))?|thanks( for watching)?|you|bye( bye)?|uh+|um+|hmm+|ah+|oh|so|music|\.+|subtitles? by.*|.*amara\.org.*)$/i;
function junkText(t) { const s = String(t || '').trim().replace(/[.!?,\s]+$/g, '').replace(/^[\s.]+/, ''); return !s || s.length < 2 || JUNK_RE.test(s); }
async function transcribe(blob) {
  if (!S.groqKey) throw new Error('nokey');
  const ext = /mp4|m4a|aac/.test(blob.type) ? 'mp4' : /ogg/.test(blob.type) ? 'ogg' : /wav/.test(blob.type) ? 'wav' : 'webm';
  let lastErr;
  for (const model of WHISPER_MODELS) {
    const fd = new FormData();
    fd.append('file', blob, 'speech.' + ext); fd.append('model', model); fd.append('language', 'en'); fd.append('temperature', '0'); fd.append('response_format', 'json');
    fd.append('prompt', 'Transcribe exactly what the speaker says, keeping their mistakes. Do not correct grammar or words.');
    let r;
    try { r = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: 'Bearer ' + S.groqKey }, body: fd }); }
    catch (e) { lastErr = new Error('net'); continue; }
    if (r.ok) { const j = await r.json(); return (j.text || '').trim(); }
    if (r.status === 401) throw new Error('badkey');
    lastErr = new Error(r.status === 429 ? 'limit' : 'stt ' + r.status);
  }
  throw lastErr;
}
function errMsg(e) {
  const m = e && e.message || '';
  return ({ nokey: 'Chưa có key Groq. Vào ⚙️ Cài đặt để dán key.', badkey: 'Key Groq không đúng hoặc đã bị xóa. Vào ⚙️ Cài đặt kiểm tra lại.', nogemini: 'Chưa có key Gemini để chấm phát âm.',
    badgemini: 'Key Gemini không đúng. Vào ⚙️ Cài đặt kiểm tra lại.', glimit: 'Hôm nay đã hết 20 lượt chấm phát âm. Mai dùng tiếp nhé.', limit: 'Các bộ não miễn phí hôm nay đã hết lượt. Mai dùng tiếp nhé.',
    net: 'Mất mạng hoặc không kết nối được. Thử lại nhé.', mic: 'Không mở được micro. Kiểm tra: Cài đặt → Safari → Micrô → Cho phép.', json: 'AI trả lời bị lỗi, thử lại nhé.' })[m] || ('Có lỗi: ' + m + '. Thử lại nhé.');
}

/* ---------- Lời dặn cho AI ---------- */
function kidsNow() { const y = new Date().getFullYear(); return (S.kids || []).filter(k => k.name).map(k => ({ name: k.name, sex: k.sex, age: (+k.age || 0) + (y - (k.at || y)) })); }
function learnerDesc(t) {
  const kids = kidsNow();
  let s = 'The learner is a Vietnamese ' + (S.role === 'mother' ? 'mother' : 'father') + (S.name ? ' named ' + S.name : '') + '.';
  if (S.spouse) s += ' Their ' + (S.role === 'mother' ? 'husband' : 'wife') + ' is named ' + S.spouse + (S.name && S.spouse.trim().toLowerCase() === S.name.trim().toLowerCase() ? ' (yes, the same name as the learner)' : '') + '.';
  if (S.about) s += ' About them: ' + S.about + '.';
  s += ' Their work is in travel and hospitality: running a homestay or small hotel, decorating rooms, photographing and filming rooms for listings.';
  s += ' Write every Vietnamese name exactly as given, WITH its Vietnamese diacritics (never write it without accents).';
  if (kids.length) s += ' They have ' + kids.length + ' children: ' + kids.map(k => k.name + ' (' + (k.sex === 'f' ? 'girl' : 'boy') + ', ' + k.age + ' years old)').join(', ') + (t && t.kid ? '. This topic is about the kids: use their names naturally.' : '. This topic is NOT about the kids: do not bring up the children unless the learner mentions them.');
  if (S.spouse && !(t && t.kid)) s += ' Do not bring up the spouse unless the topic is about family or the learner mentions them.';
  return s;
}
const LEVEL_RULE = {
  1: 'Beginner (A1). Use very simple, common words and simple tenses. Max 2 short sentences, under 18 words total. Ask one easy question.',
  2: 'Beginner (A1-A2). Simple words. Max 2 short sentences, under 22 words. Ask one easy question.',
  3: 'Elementary (A2). Short everyday sentences. Max 2-3 sentences. Ask one question.',
  4: 'Pre-intermediate (A2-B1). Max 3 sentences. Ask one follow-up question.',
  5: 'Intermediate (B1). Max 3 sentences, natural spoken English. Ask follow-up questions.',
  6: 'Intermediate (B1). Max 3 sentences, natural spoken English and some idioms. Ask follow-up questions.',
  7: 'Upper-intermediate (B1-B2). Up to 4 sentences. Ask the learner to describe and explain.',
  8: 'Upper-intermediate (B2). Up to 4 sentences. Ask for opinions, reasons and examples.',
};
const BASIC_RULE = 'TRUE BEGINNER MODE (overrides the level). The learner is very weak. Every English line you write must be VERY short and basic: ' +
  'reply = at most 2 tiny sentences, at most 12 words in total, e.g. "Nice! What do you eat for breakfast?". ' +
  'Use only very common everyday words (top 500), present simple or past simple, no idioms, no slang, no long clauses. ' +
  'Ask only ONE simple question that can be answered in 3 to 6 words. ' +
  'hints: 3 to 6 words each, very simple (e.g. "I eat bread."). ' +
  'In a corrected or natural sentence, keep it as short and simple as the learner\'s own sentence.';
const EASY_RULE = 'EASY MODE (overrides the level if the level is harder). Use simple everyday words and simple tenses. Max 2 short sentences, under 20 words total. Ask one easy question. hints: short, 4 to 8 words.';
function levelRule(t) {
  if ((S.easy || 'basic') === 'basic') return BASIC_RULE;
  if (S.easy === 'easy' && t.lv > 2) return EASY_RULE;
  return LEVEL_RULE[t.lv];
}
const ROLES = {
  guest: { vi: '{n} là khách nước ngoài · Bạn là chủ homestay', en: 'ROLE-PLAY: you are a foreign tourist staying (or about to stay) at the learner\'s homestay. The learner is the host/owner. Stay in character as the guest: say and ask what a real guest would, and react to the learner\'s answers.' },
  online: { vi: '{n} là khách nhắn tin hỏi phòng · Bạn là chủ homestay trả lời', en: 'ROLE-PLAY: you are a foreign guest messaging the learner\'s homestay online (booking site or chat app). The learner is the owner replying. Stay in character.' },
  staff: { vi: '{n} là nhân viên mới · Bạn là chủ, hướng dẫn {n} làm việc', en: 'ROLE-PLAY: you are a new staff member at the learner\'s homestay. The learner is your boss and tells you what to do. Ask simple questions about how to do the job.' },
  shoot: { vi: '{n} là trợ lý chụp ảnh, quay phim · Bạn chỉ đạo buổi chụp', en: 'ROLE-PLAY: you are the learner\'s assistant at a photo and video shoot of a homestay room. The learner is in charge and directs you. Ask what to do and talk about the shots.' },
  partner: { vi: '{n} là đối tác (thợ, đại lý, nhà cung cấp…) · Bạn là chủ homestay', en: 'ROLE-PLAY: you play the business partner named in the topic (repairman, travel agent, photographer, supplier…). The learner is the homestay owner. Stay in character.' },
  friend: { vi: '', en: 'You are a friend chatting with the learner about their real life on this topic. Ask about their own experience. If the topic is a service situation (cafe, restaurant, shop, hotel, doctor, bank…) you may role-play it: decide the two roles at START and keep them.' },
};
function persona(t) {
  return 'You are ' + CN() + ', a cute, cheerful, friendly little robot English tutor and a patient speaking partner. You are gender-neutral: never say you are a man or a woman, a boy or a girl; if asked, say you are a friendly robot. You speak natural American English. You talk face to face with an adult learner. ' + learnerDesc(t) +
    '\nTopic: "' + t.en + '" (' + t.vi + '). Level ' + t.lv + '/8 — ' + levelRule(t) +
    '\n' + (ROLES[t.role] || ROLES.friend).en +
    '\nStay on the topic but relate it to the learner\'s real daily life. Be encouraging. Never use emojis or markdown in English lines.';
}
const ROLE_LOCK = '\nROLE RULES (very important): roles never change during the conversation. Only say and ask what YOUR role would say. Never ask the question that the learner\'s role should ask. Example: if you are the waiter, you OFFER and ASK what the customer wants (\"What would you like to drink?\"); you never ask the customer \"Do you serve coffee?\". If you are the guest, you ask the host about the room, price, Wi-Fi; you never act as the host.';
function practiceSystem(t) {
  return persona(t) + ROLE_LOCK + '\n\nThe learner\'s messages come from speech recognition, so odd or wrong words may be pronunciation problems.' +
    '\nFor every learner message, FIRST check the MEANING: does it really answer your last question or respond sensibly to what you just said? If the learner misunderstood your question or answered something different (for example you asked WHEN and they said WHERE, you asked about breakfast and they talked about the room), set answer to "off" even if the grammar is perfect, explain in answer_vi, give answer_example, and in reply do NOT move on: kindly re-ask the SAME question in simpler words. If the answer fits, set answer to "ok". A very short answer that fits (e.g. "At six.") is ok.' +
    '\nIf the learner answer fits AND is correct, START your reply with a short warm praise (e.g. Great job! / Perfect! / Well done!) before your next line.' +
    '\nThen check grammar, word choice and naturalness. If a word looks mis-heard, guess the intended word and say in notes_vi that the pronunciation of that word may be unclear.' +
    '\nAlways reply with ONLY a JSON object:\n{"feedback":{"answer":"ok" or "off","answer_vi":"(only if off) tiếng Việt: câu hỏi hỏi gì, bạn đã trả lời về điều gì khác","answer_example":"(only if off) a short sample answer that really answers your question, at the learner level","status":"good" or "fix","corrected":"the learner sentence corrected (empty if good)","natural":"how a native speaker would naturally say it","notes_vi":["ngắn gọn bằng tiếng Việt: lỗi gì, vì sao, cách đúng"]},"reply":"your next line in English","reply_vi":"Vietnamese translation of reply","hints":[{"en":"a short natural sample answer the learner could say to YOUR reply, at their level","vi":"nghĩa tiếng Việt"},{"en":"another different sample answer","vi":"nghĩa tiếng Việt"}],"mood":"smile" or "neutral"}' +

    '\nIf the learner answers in Vietnamese, put the English version in "natural" and gently ask them to try in English. For the message START, also add "my_role":"who you play, in English, e.g. a foreign guest","roles_vi":"vai bằng tiếng Việt, vd: ' + CN() + ' là khách nước ngoài · Bạn là chủ homestay (empty if you are just a friend chatting)"; set "feedback" to null and open the topic with a short greeting and your first question (still give hints).' +
    '\nIf the learner message is CONTINUE, the learner does not want to answer now: set feedback to null and keep the conversation going yourself. Share a short story or fact about yourself related to the topic, or answer your own last question as an example, then ask a NEW, easier question. Do not repeat earlier lines.';
}

/* ---------- Điều hướng ---------- */
let mode = 'practice';
const cur = { t: null, lv: 1, msgs: [], busy: false, test: null };
function go(id) {
  if (id !== 'talk') { stopSpeak(); if (stopRec) stopRec(); }
  $$('.screen').forEach(s => s.classList.toggle('on', s.id === id));
  if (id === 'home') renderHome();
  if (id === 'topics') renderTopics();
  if (id === 'settings') renderSettings();
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-go]'); if (!b) return;
  if (b.dataset.mode) mode = b.dataset.mode;
  go(b.dataset.go);
});

/* ---------- Trang chủ ---------- */
function nextTopic() {
  // Ưu tiên chủ đề công việc + gia đình
  const fx = TOPICS.filter(t => t.focus);
  if (fx.some(t => !P[t.id])) {
    const lastF = fx.filter(t => P[t.id]).sort((a, b) => (P[b.id].last || 0) - (P[a.id].last || 0))[0];
    const i = lastF ? fx.indexOf(lastF) : -1;
    return fx.slice(i + 1).find(t => !P[t.id]) || fx.find(t => !P[t.id]);
  }
  const lastId = Object.keys(P).sort((a, b) => (P[b].last || 0) - (P[a].last || 0))[0];
  if (!lastId) return TOPICS[0];
  const i = TOPICS.findIndex(t => t.id === lastId);
  const later = TOPICS.slice(i + 1).find(t => !P[t.id]);
  return later || TOPICS.find(t => !P[t.id]) || TOPICS[i];
}
function renderHome() {
  setTags();
  const h = new Date().getHours();
  $('#hello').textContent = (h < 11 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening') + (S.name ? ', ' + S.name : '') + '!';
  $('#helloSub').textContent = 'Mình là ' + CN() + '. Hôm nay mình nói chuyện về gì nhé?';
  const sn = $('#setupNotice'); sn.innerHTML = '';
  if (!S.groqKey) { const n = el('div', 'notice'); n.innerHTML = 'Chưa có key AI. <b>Vào ⚙️ Cài đặt</b> để dán key Groq (bắt buộc) và key Gemini (để chấm phát âm).'; n.onclick = () => go('settings'); sn.appendChild(n); }
  const nt = nextTopic(), nc = $('#nextCard'); nc.innerHTML = '';
  nc.appendChild(el('div', 'small muted', P[nt.id] ? 'Luyện tiếp' : 'Gợi ý tiếp theo · Phần ' + groupOf(nt).no + ' · ' + groupOf(nt).name));
  nc.appendChild(el('div', null, nt.vi)).style.cssText = 'font-weight:700;font-size:17px;margin:2px 0';
  nc.appendChild(el('div', 'small muted', nt.en));
  const r = el('div', 'row'); r.style.marginTop = '10px';
  const b1 = el('button', 'btn sm', '💬 Luyện nói'); b1.onclick = () => { mode = 'practice'; openTopic(nt.id); };
  const b2 = el('button', 'btn sm green', '🎯 Kiểm tra'); b2.onclick = () => { mode = 'test'; openTopic(nt.id); };
  r.append(b1, b2); nc.appendChild(r);
  const done = Object.keys(P).length, passed = Object.values(P).filter(p => p.passed).length;
  $('#progTxt').textContent = done + '/' + TOPICS.length + ' đã luyện · ' + passed + ' đạt';
  $('#progBar').style.width = (done / TOPICS.length * 100) + '%';
  $('#geminiLeftHome').textContent = S.geminiKey ? 'Lượt chấm phát âm hôm nay còn: ' + geminiLeft() + '/' + GEMINI_DAILY : '';
}

/* ---------- Danh sách chủ đề ---------- */
let openLv = null;
function renderTopics() {
  $('#topicsTitle').textContent = mode === 'test' ? '🎯 Kiểm tra: chọn chủ đề' : '💬 Luyện nói: chọn chủ đề';
  const box = $('#topicList'); box.innerHTML = '';
  if (mode === 'test') box.appendChild(el('p', 'small muted', 'Mỗi bài kiểm tra 5 câu, mỗi câu dùng 1 lượt chấm phát âm (còn ' + geminiLeft() + '/' + GEMINI_DAILY + ' hôm nay). Đạt từ ' + PASS_SCORE + ' điểm là vượt qua ✅.'));
  const cur = nextTopic();
  if (openLv == null) openLv = groupOf(cur).no;
  GROUPS.forEach((lv, li) => {
    const n = li + 1, ts = TOPICS.filter(t => t.g === lv.key);
    if (li === 0 || (lv.focus !== GROUPS[li - 1].focus)) box.appendChild(el('div', 'grp-h', lv.focus ? '⭐ Công việc và gia đình của bạn' : '📚 Chủ đề chung'));
    const d = el('div', 'lv' + (openLv === n ? ' open' : ''));
    const hb = el('button'); hb.appendChild(el('span', 'n', String(n)));
    const tx = el('span', 't'); tx.appendChild(el('b', null, lv.name)); tx.appendChild(el('span', 'small muted', ts.filter(t => P[t.id]).length + '/' + ts.length + ' đã luyện · ' + ts.filter(t => P[t.id] && P[t.id].passed).length + ' đạt'));
    hb.appendChild(tx); hb.appendChild(el('span', 'muted', openLv === n ? '▾' : '▸'));
    hb.onclick = () => { openLv = openLv === n ? 0 : n; renderTopics(); };
    d.appendChild(hb);
    const items = el('div', 'items');
    if (openLv === n) ts.forEach(t => {
      const p = P[t.id];
      const b = el('button', 'tp');
      b.appendChild(el('span', 'st', p && p.passed ? '✅' : p ? '•' : ''));
      const x = el('span', 'tx', t.vi); x.appendChild(el('small', null, t.en)); b.appendChild(x);
      if (p && p.best != null) b.appendChild(el('span', 'sc', p.best + 'đ'));
      if (t.kid) b.appendChild(el('span', null, '👨‍👧'));
      b.onclick = () => openTopic(t.id);
      items.appendChild(b);
    });
    d.appendChild(items); box.appendChild(d);
  });
  setTimeout(() => { const o = $('.lv.open', box); if (o) o.scrollIntoView({ block: 'start' }); }, 0);
}

/* ---------- Màn trò chuyện ---------- */
const log = () => $('#log');
function scrollLog() { const l = log(); setTimeout(() => { l.scrollTop = l.scrollHeight; }, 30); }
function addHer(en, vi) {
  cur.lastQ = { en, vi };
  const m = el('div', 'msg her'); m.appendChild(el('div', null, en));
  if (vi) m.appendChild(el('div', 'vi', vi));
  const a = el('div', 'acts');
  const b1 = el('button', null, '🔊 Nghe lại'); b1.onclick = () => speak(en, { vi, cap: true });
  const b2 = el('button', null, '🐢 Chậm'); b2.onclick = () => speak(en, { slow: true, vi, cap: true });
  a.append(b1, b2);
  if (vi) { const b3 = el('button', null, '🇻🇳 Dịch'); b3.onclick = () => m.classList.toggle('showvi'); a.appendChild(b3); }
  const b4 = el('button', null, '📐 Ngữ pháp'); b4.onclick = () => openGrammar(en); a.appendChild(b4);
  m.appendChild(a); log().appendChild(m); scrollLog(); return m;
}
function addMe(text) {
  const m = el('div', 'msg me', text);
  const g = el('button', 'gbtn', '📐 Phân tích câu của tôi'); g.onclick = () => openGrammar(text, true); m.appendChild(g);
  log().appendChild(m); scrollLog(); return m;
}
function addSys(text) { const m = el('div', 'sys', text); log().appendChild(m); scrollLog(); return m; }
function markWords(text, otherText, cls) {
  const other = new Set(wordsOf(otherText)); const d = el('span');
  String(text).split(/(\s+)/).forEach(tok => {
    if (!tok.trim()) { d.appendChild(document.createTextNode(tok)); return; }
    const w = wordsOf(tok)[0]; const s = el('span', w && !other.has(w) ? cls : null, tok); d.appendChild(s);
  });
  return d;
}
function addFeedback(f, said) {
  if (!f) return;
  const off = f.answer === 'off';
  const good = f.status === 'good' && !off;
  const box = el('div', 'fb ' + (good ? 'good' : 'fix'));
  box.appendChild(el('div', 'l', off ? '⚠️ Chưa đúng ý câu hỏi' : good ? '✓ Câu đúng rồi!' : '✗ Chưa đúng'));
  const line = (txt, marked) => { const s = el('div', 's'); s.appendChild(marked || document.createTextNode(txt)); const p = el('button', 'play', '🔊'); p.onclick = () => speak(txt); const g = el('button', 'play', '📐'); g.title = 'Ngữ pháp'; g.onclick = () => openGrammar(txt); s.append(p, g); box.appendChild(s); };
  if (off) {
    if (cur.lastQ) { box.appendChild(el('div', 'l', '❓ ' + CN() + ' hỏi:')); line(cur.lastQ.en); if (cur.lastQ.vi) box.appendChild(el('div', 'small muted', cur.lastQ.vi)); }
    if (said) { box.appendChild(el('div', 'l', '🎧 Bạn trả lời:')); box.appendChild(el('div', 's', said)); }
    if (f.answer_vi) box.appendChild(el('div', 'offnote', f.answer_vi));
    if (f.answer_example) {
      box.appendChild(el('div', 'l', '💬 Bạn có thể trả lời:')); line(f.answer_example);
      const res = el('div', 'retry-res'); const again = el('button', 'again', '🎙 Nói lại'); again.onclick = () => sayAgain(f.answer_example, res, again, box);
      box.append(again, res);
    }
    if (f.status === 'fix' && f.corrected && wordsOf(f.corrected).join(' ') !== wordsOf(said || '').join(' ')) { box.appendChild(el('div', 'l', '✏️ Câu của bạn sửa ngữ pháp:')); line(f.corrected, markWords(f.corrected, said || '', 'wfix')); }
  } else if (!good && f.corrected) {
    if (said) { box.appendChild(el('div', 'l', '🎧 Máy nghe được:')); const h = el('div', 's'); h.appendChild(markWords(said, f.corrected, 'wbad')); box.appendChild(h); }
    box.appendChild(el('div', 'l', '✓ Câu đúng:')); line(f.corrected, markWords(f.corrected, said || '', 'wfix'));
    const res = el('div', 'retry-res');
    const again = el('button', 'again', '🎙 Nói lại'); again.onclick = () => sayAgain(f.corrected, res, again, box);
    box.append(again, res);
  }
  if (!off && f.natural && f.natural !== f.corrected) { box.appendChild(el('div', 'l', '💡 Người bản xứ hay nói:')); line(f.natural); }
  if (f.notes_vi && f.notes_vi.length) { const ul = el('ul'); f.notes_vi.forEach(n => ul.appendChild(el('li', null, n))); box.appendChild(ul); }
  log().appendChild(box); scrollLog();
}

function setMic() {
  const m = $('#mic'); if (!m) return;
  m.className = 'mic';
  let icon = '🎤', txt = 'Bấm để nói';
  if (recState === 'rec') { m.classList.add('rec'); icon = '⏺'; txt = 'Đang nghe… ngừng 2 giây là tự gửi'; }
  else if (cur.busy) { m.classList.add('busy'); icon = ''; txt = 'Đang xử lý…'; }
  else if (speaking) { m.classList.add('her'); icon = '🔇'; txt = 'Bấm để ngắt và nói'; }
  else if (cur.test && cur.test.finished) { icon = '✅'; txt = 'Đã xong bài kiểm tra'; }
  else if (cur.retry) { m.classList.add('again'); icon = '🔁'; txt = 'Bấm để nói lại câu đúng'; }
  else if (cur.test && cur.test.waitNext) { icon = '➡️'; txt = cur.test.i + 1 >= cur.test.qs.length ? 'Xem kết quả' : 'Câu tiếp theo'; }
  const q = $('#quick'); if (q) q.classList.toggle('on', !!(cur.t && !cur.test && !cur.retry && !cur.busy && recState !== 'rec' && cur.msgs.length > 1));
  $('#micIcon').innerHTML = '';
  if (cur.busy && recState !== 'rec') $('#micIcon').appendChild(el('span', 'spin')); else $('#micIcon').textContent = icon;
  $('#micTxt').innerHTML = '';
  $('#micTxt').appendChild(document.createTextNode(txt));
  if (recState === 'rec') { const lm = el('span', 'level-meter'); lm.appendChild(el('i')); lm.firstChild.id = 'micMeter'; $('#micTxt').appendChild(lm); }
}

let unlocked = false;
function unlockAudio() {
  if (unlocked) return; unlocked = true;
  try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } catch (e) {}
  try { if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)(); actx.resume(); } catch (e) {}
}

async function openTopic(id) {
  unlockAudio();
  const t = topicById(id); if (!t) return;
  cur.t = t; cur.lv = t.lv; cur.msgs = []; cur.busy = false; cur.test = null; cur.retry = null; cur.hints = null; cur.hintShown = false;
  $$('.screen').forEach(s => s.classList.toggle('on', s.id === 'talk'));
  $('#talkTitle').innerHTML = ''; $('#talkTitle').append(document.createTextNode(t.vi)); $('#talkTitle').appendChild(el('span', 'sub', 'Phần ' + groupOf(t).no + ' · ' + t.en));
  $('#talkPill').textContent = mode === 'test' ? '🎯 Kiểm tra' : '💬 Luyện';
  $('#talkPill').className = 'pill' + (mode === 'test' ? ' g' : '');
  log().innerHTML = ''; capClear(); $('#typebox').classList.remove('on'); $('#talk').classList.remove('typing');
  setTags(); Avatar.smile(2000);
  const p = P[id] || (P[id] = { n: 0 }); p.last = Date.now(); saveP();
  if (!S.groqKey) { addSys('Chưa có key Groq. Vào ⚙️ Cài đặt để dán key, rồi quay lại.'); setMic(); return; }
  if ((ROLES[t.role] || {}).vi) addSys('🎭 ' + ROLES[t.role].vi.replace(/\{n\}/g, CN()));
  if (mode === 'test') return startTest();
  p.n = (p.n || 0) + 1; saveP();
  cur.busy = true; setMic();
  try {
    const sys = practiceSystem(t);
    cur.msgs = [{ role: 'system', content: sys }];
    const j = await groqChat([...cur.msgs, { role: 'user', content: 'START' }], 500);
    cur.msgs.push({ role: 'user', content: 'START' }, { role: 'assistant', content: JSON.stringify({ reply: j.reply }) });
    const myRole = String(j.my_role || '').trim() || ((ROLES[t.role] || {}).vi ? '' : 'a friend');
    if (myRole) cur.msgs[0].content += '\nFIXED ROLES for this whole conversation: you are ' + myRole + '. The learner plays the other side. Do not swap.';
    if (!(ROLES[t.role] || {}).vi && j.roles_vi) addSys('🎭 ' + j.roles_vi);
    cur.busy = false; setHints(j.hints); addHer(j.reply, j.reply_vi); setMic(); speak(j.reply, { vi: j.reply_vi, cap: true });
  } catch (e) { cur.busy = false; addSys(errMsg(e)); setMic(); }
}

/* Gợi ý câu nói */
function setHints(h) { cur.hints = Array.isArray(h) ? h.filter(x => x && x.en).slice(0, 3) : null; cur.hintShown = false; cur.autoHinted = false; }
let lastNote = null;
function note(text) { if (lastNote && lastNote.isConnected && lastNote === log().lastElementChild) { lastNote.textContent = text; lastNote.classList.remove('flash'); void lastNote.offsetWidth; lastNote.classList.add('flash'); } else { lastNote = addSys(text); lastNote.classList.add('flash'); } scrollLog(); }
function showHint(auto) {
  if (cur.test) return toast('Phần kiểm tra không có gợi ý — cố lên nhé!');
  if (cur.retry) { addSys('Bạn nói lại câu này nhé:'); const c = el('div', 'hintcard'); c.appendChild(hintRow({ en: cur.retry.target, vi: '' })); log().appendChild(c); scrollLog(); return speak('Say: ' + cur.retry.target, { slow: true }); }
  const h = cur.hints;
  if (!h || !h.length) return toast(cur.busy ? 'Đợi ' + CN() + ' chút nhé…' : 'Chưa có gợi ý cho câu này.');
  if (!cur.hintShown) {
    const c = el('div', 'hintcard'); c.appendChild(el('div', 'l', auto ? '💡 Bí à? Bạn có thể nói:' : '💡 Bạn có thể nói:'));
    h.forEach(x => c.appendChild(hintRow(x)));
    c.appendChild(el('div', 'small muted', 'Bấm 🔊 để nghe, rồi bấm micro nói theo ý mình.'));
    log().appendChild(c); scrollLog(); cur.hintShown = true;
  }
  speak((auto ? "Don't worry. " : '') + 'You can say: ' + h[0].en, { slow: true, vi: 'Bạn có thể nói: ' + (h[0].vi || ''), cap: true });
}
function hintRow(x) {
  const r = el('div', 'hrow'); const tx = el('div'); tx.appendChild(el('div', 'en', x.en)); if (x.vi) tx.appendChild(el('small', 'muted', x.vi));
  const p = el('button', 'play', '🔊'); p.onclick = () => speak(x.en, { slow: true, vi: x.vi }); r.append(tx, p); return r;
}
function wordsOf(s) { return String(s).toLowerCase().replace(/[^a-z0-9' ]/g, ' ').split(/\s+/).filter(Boolean); }
function closeEnough(target, said) { const a = wordsOf(target), b = new Set(wordsOf(said)); if (!a.length) return true; return a.filter(w => b.has(w)).length / a.length >= 0.8; }

/* Nói lại câu đã sửa */
async function retrySaid(text) {
  const r = cur.retry; addMe(text); const tg = r.target.replace(/[.!?]+\s*$/, '');
  const j = r.j;
  const goOn = (pre, vi) => { cur.retry = null; setHints(j.hints); addHer(j.reply, j.reply_vi); setMic(); speak(pre + ' ' + j.reply, { vi: (vi ? vi + ' ' : '') + (j.reply_vi || '') }); };
  if (closeEnough(r.target, text)) {
    Math.random() < 0.5 ? Avatar.laugh(2000) : Avatar.smile(2200);
    addSys('✓ Đúng rồi!');
    return goOn(['Perfect!', 'Yes, that is right!', 'Great job!', 'Much better!'][Math.floor(Math.random() * 4)], 'Đúng rồi!');
  }
  r.tries++;
  if (r.tries < 2) {
    addSys('Gần đúng rồi, thử thêm lần nữa nhé.');
    await speak('Almost. Listen: ' + tg + '. Try again.', { slow: true, vi: 'Gần đúng rồi. Nghe này: … Thử lại nhé.' });
    return autoListen();
  }
  addSys('Không sao, mình học tiếp nhé. Câu đúng là: ' + r.target);
  await speak('Good try! It is: ' + tg + '.', { slow: true, vi: 'Cố gắng tốt lắm! Câu đúng là: ' + r.target });
  goOn("Let's go on.", 'Mình tiếp tục nhé.');
}
function autoListen() {
  if (!$('#talk').classList.contains('on') || recState === 'rec' || cur.busy || speaking) return;
  if ($('#typebox').classList.contains('on')) return;
  listen(true);
}

async function userSaid(text) {
  if (!text) return;
  if (cur.retry) return retrySaid(text);
  addMe(text);
  cur.busy = true; setMic();
  try {
    const hist = cur.msgs.slice(0, 1).concat(cur.msgs.slice(1).slice(-10));
    const j = await groqChat([...hist, { role: 'user', content: text }], 700);
    cur.msgs.push({ role: 'user', content: text }, { role: 'assistant', content: JSON.stringify({ reply: j.reply }) });
    cur.busy = false;
    addFeedback(j.feedback, text);
    const good = j.feedback && j.feedback.status === 'good' && j.feedback.answer !== 'off';
    if (good && Math.random() < 0.35) Avatar.laugh(2000); else if (good || j.mood === 'smile') Avatar.smile(2200);
    setHints(j.hints);
    // Nói đúng thì nhân vật khen trước rồi mới hỏi tiếp
    let rep = j.reply, repVi = j.reply_vi || '';
    if (good && !PRAISE_RE.test(rep)) { const p = PRAISES[Math.floor(Math.random() * PRAISES.length)]; rep = p[0] + ' ' + rep; repVi = p[1] + ' ' + repVi; }
    addHer(rep, repVi); setMic();
    speak(rep, { vi: repVi, cap: true });
  } catch (e) { cur.busy = false; addSys(errMsg(e)); setMic(); }
}

$('#mic').addEventListener('click', async () => {
  unlockAudio();
  if (recState === 'rec') { if (stopRec) stopRec(); return; }
  if (cur.busy) return;
  if (speaking) { stopSpeak(); }
  if (!S.groqKey) return toast('Chưa có key Groq — vào ⚙️ Cài đặt.');
  if (cur.test && cur.test.waitNext) return nextQuestion();
  if (cur.test && cur.test.finished) return;
  listen(false);
});
async function listen(auto) {
  recState = 'rec'; setMic();
  let r;
  try { r = await record(); } catch (e) { recState = 'idle'; setMic(); if (auto) return; return addSys(errMsg(e)); }
  recState = 'idle';
  const notHeard = () => {
    setMic();
    if (!cur.test && !auto && !cur.autoHinted && cur.hints && cur.hints.length) { cur.autoHinted = true; return showHint(true); }
    return note('🎧 Máy chưa nghe thấy bạn nói. Bấm 🎤 rồi nói to, gần điện thoại hơn nhé.');
  };
  if (r.blob.size < 1500) return notHeard();
  if (cur.test && r.heard) return testAnswer(r.blob);
  cur.busy = true; setMic();
  let text = '';
  try { text = await transcribe(r.blob); } catch (e) { cur.busy = false; setMic(); return addSys(errMsg(e)); }
  cur.busy = false;
  if (!r.heard && junkText(text)) text = '';
  if (!text && !r.heard) return notHeard();
  if (cur.test) return testAnswer(r.blob);
  if (!text) { setMic(); return note('🎧 Máy nghe chưa rõ. Bấm 🎤 nói lại, chậm và rõ từng từ nhé.'); }
  userSaid(text);
}
async function charMore() {
  if (cur.busy || cur.test || !cur.t) return;
  unlockAudio(); stopSpeak(); if (recState === 'rec' && stopRec) stopRec();
  cur.retry = null; cur.busy = true; setMic();
  try {
    const hist = cur.msgs.slice(0, 1).concat(cur.msgs.slice(1).slice(-10));
    const j = await groqChat([...hist, { role: 'user', content: 'CONTINUE' }], 600);
    cur.msgs.push({ role: 'user', content: 'CONTINUE' }, { role: 'assistant', content: JSON.stringify({ reply: j.reply }) });
    cur.busy = false; setHints(j.hints);
    if (j.mood === 'smile') Avatar.smile(2200);
    addHer(j.reply, j.reply_vi); setMic(); speak(j.reply, { vi: j.reply_vi, cap: true });
  } catch (e) { cur.busy = false; addSys(errMsg(e)); setMic(); }
}
$('#btnMore').onclick = charMore;
$('#btnHint').onclick = () => { unlockAudio(); if (recState === 'rec' && stopRec) stopRec(); showHint(false); };
$('#btnType').onclick = () => { $('#typebox').classList.toggle('on'); $('#talk').classList.toggle('typing', $('#typebox').classList.contains('on')); if ($('#typebox').classList.contains('on')) $('#typeIn').focus(); };
const sendTyped = () => { const v = $('#typeIn').value.trim(); if (!v || cur.busy) return; $('#typeIn').value = ''; if (cur.test) return toast('Phần kiểm tra cần nói bằng giọng để chấm phát âm.'); stopSpeak(); userSaid(v); };
$('#typeSend').onclick = sendTyped;
$('#typeIn').addEventListener('keydown', e => { if (e.key === 'Enter') sendTyped(); });
$('#talkBack').onclick = () => go('topics');
function ccLabel() { $('#btnCC').textContent = { en: 'CC', envi: 'CC+VI', off: 'CC ✕' }[subsMode()]; capVis(); }
$('#btnCC').onclick = () => { S.subs = SUBS[(SUBS.indexOf(subsMode()) + 1) % SUBS.length]; saveS(); ccLabel(); toast(SUBS_TXT[S.subs]); };
ccLabel();

/* ---------- Từ vựng + nói theo ---------- */
$('#btnVocab').onclick = async () => {
  const t = cur.t; if (!t) return;
  $('#vocabSheet').classList.add('on');
  const body = $('#vocabBody'); body.innerHTML = '';
  if (!C[t.id]) {
    body.appendChild(el('p', 'muted', 'Đang chuẩn bị từ vựng…'));
    try {
      const j = await groqChat([{ role: 'system', content: persona(t) }, { role: 'user', content: 'Give useful English for this topic at this level. Reply ONLY JSON: {"vocab":[{"en":"word or short phrase","ipa":"/IPA with stress mark/","vi":"nghĩa tiếng Việt"}] (10 items),"phrases":[{"en":"useful full sentence the learner can say","vi":"nghĩa"}] (8 items)}' }], 1200);
      C[t.id] = { vocab: j.vocab || [], phrases: j.phrases || [] }; saveC();
    } catch (e) { body.innerHTML = ''; body.appendChild(el('p', null, errMsg(e))); return; }
  }
  renderVocab(body, C[t.id]);
};
$('#vocabClose').onclick = () => $('#vocabSheet').classList.remove('on');
function renderVocab(body, d) {
  body.innerHTML = '';
  body.appendChild(el('p', 'small muted', 'Bấm 🔊 để nghe. Bấm 🎙 để nói theo và so từng từ.'));
  body.appendChild(el('b', null, 'Từ vựng'));
  (d.vocab || []).forEach(v => body.appendChild(vocRow(v.en, v.vi, v.ipa)));
  const h = el('b', null, 'Mẫu câu'); h.style.cssText = 'display:block;margin-top:14px'; body.appendChild(h);
  (d.phrases || []).forEach(v => body.appendChild(vocRow(v.en, v.vi)));
}
function vocRow(en, vi, ipa) {
  const r = el('div', 'voc'); const tx = el('div', 'tx'); tx.appendChild(el('div', null, en));
  if (ipa) tx.appendChild(el('span', 'ipa', ipa + ' '));
  tx.appendChild(el('small', null, vi || ''));
  const res = el('div', 'shadow-res'); tx.appendChild(res);
  const p = el('button', 'ibtn', '🔊'); p.onclick = () => speak(en, { slow: true });
  const m = el('button', 'ibtn', '🎙'); m.onclick = () => shadow(en, res, m);
  r.append(tx, p, m);
  if (!ipa) { const g = el('button', 'ibtn', '📐'); g.onclick = () => openGrammar(en); r.appendChild(g); }
  return r;
}

/* ---------- Phân tích ngữ pháp chi tiết ---------- */
const ROLE_COLORS = ['#e77f8f', '#3f9b6b', '#4a7fd1', '#b7791f', '#8e5bc9', '#d1584a', '#2b9aa6', '#7a6a5f'];
async function openGrammar(sentence, mine) {
  sentence = String(sentence || '').trim(); if (!sentence) return;
  $('#gramSheet').classList.add('on');
  const body = $('#gramBody'); body.innerHTML = '';
  const head = el('div', 'gsent', sentence); const p = el('button', 'play', '🔊'); p.onclick = () => speak(sentence, { slow: true }); head.appendChild(p); body.appendChild(head);
  C.gram = C.gram || {};
  const key = (mine ? 'me:' : '') + sentence.toLowerCase().replace(/\s+/g, ' ');
  if (!C.gram[key]) {
    const wait = el('p', 'muted', 'Đang phân tích…'); body.appendChild(wait);
    try {
      const j = await groqChat([{ role: 'system', content: 'You are an expert English grammar teacher for Vietnamese adults. Explain clearly and in detail in Vietnamese, like a patient teacher. Keep English examples in English. Reply ONLY JSON.' },
        { role: 'user', content: 'Analyze this English sentence' + (mine ? ' spoken by a learner (it may contain mistakes; if so, list them in "errors" and analyze the CORRECTED sentence)' : '') + ': "' + sentence + '"\n' +
          'JSON format:\n{"corrected":"corrected sentence if there were mistakes, else empty","errors":[{"wrong":"phần sai","right":"cách đúng","explain":"vì sao sai, quy tắc nào"}],' +
          '"vi":"dịch cả câu sang tiếng Việt tự nhiên",' +
          '"structure":[{"part":"exact chunk of the sentence, in order, covering the whole sentence","role":"vai trò tiếng Việt, vd: Chủ ngữ, Động từ chính, Trợ động từ, Tân ngữ, Bổ ngữ, Trạng ngữ chỉ thời gian, Liên từ, Mệnh đề phụ…","note":"giải thích ngắn"}],' +
          '"pattern":"công thức câu, vd: S + V2/ed + O + trạng từ thời gian",' +
          '"type":"loại câu: khẳng định / phủ định / câu hỏi Yes-No / câu hỏi Wh- / mệnh lệnh / câu ghép / câu phức…",' +
          '"tense":{"name":"tên thì (tiếng Việt + English)","why":"vì sao dùng thì này trong câu này","form":"công thức chia động từ của thì","signal":"dấu hiệu nhận biết (nếu có)"},' +
          '"points":[{"title":"điểm ngữ pháp quan trọng trong câu (giới từ, mạo từ, cụm động từ, so sánh, câu điều kiện, to-V/V-ing…)","explain":"giải thích kỹ, dễ hiểu","example":"thêm 1 ví dụ tiếng Anh"}],' +
          '"words":[{"w":"từ hoặc cụm từ trong câu","pos":"loại từ (danh từ, động từ, tính từ, trạng từ, giới từ, mạo từ, đại từ…)","meaning":"nghĩa trong câu này","note":"ghi chú: dạng gốc, cách dùng (nếu cần)"}],' +
          '"why_not":[{"alt":"một cách nói khác người Việt hay nhầm","explain":"vì sao không dùng / khác nghĩa thế nào"}],' +
          '"variants":[{"label":"Phủ định / Câu hỏi / Thì khác…","en":"câu biến đổi","vi":"dịch"}],' +
          '"examples":[{"en":"câu tương tự cùng cấu trúc","vi":"dịch"}],' +
          '"tip":"mẹo nhớ ngắn gọn"}\nGive 3-5 points, all words, 2-3 why_not, 3 variants, 3 examples.' }], 2200);
      C.gram[key] = j;
      const keys = Object.keys(C.gram); if (keys.length > 300) delete C.gram[keys[0]];
      saveC();
    } catch (e) { wait.textContent = errMsg(e); return; }
    wait.remove();
  }
  renderGrammar(body, C.gram[key]);
}
function renderGrammar(body, g) {
  const sec = (title) => { const h = el('h4', 'gh', title); body.appendChild(h); return h; };
  const sayBtn = (txt) => { const b = el('button', 'play', '🔊'); b.onclick = () => speak(txt, { slow: true }); return b; };
  if (g.vi) body.appendChild(el('div', 'gvi', g.vi));
  if (g.errors && g.errors.filter(x => x && x.wrong).length) {
    sec('❌ Lỗi trong câu của bạn');
    g.errors.filter(x => x && x.wrong).forEach(x => { const d = el('div', 'gcard bad'); d.appendChild(el('div', null, '✗ ' + x.wrong + '  →  ✓ ' + x.right)); d.appendChild(el('div', 'small', x.explain || '')); body.appendChild(d); });
    if (g.corrected) { const d = el('div', 'gcard good', '✔ ' + g.corrected + ' '); d.appendChild(sayBtn(g.corrected)); body.appendChild(d); }
  }
  if (Array.isArray(g.structure) && g.structure.length) {
    sec('🧱 Cấu trúc câu');
    const chips = el('div', 'gchips'); const legend = el('div', 'glegend'); const roles = {};
    g.structure.forEach(s => {
      if (!(s.role in roles)) roles[s.role] = ROLE_COLORS[Object.keys(roles).length % ROLE_COLORS.length];
      const c = el('span', 'gchip', s.part); c.style.borderColor = roles[s.role]; c.style.background = roles[s.role] + '1f';
      const r = el('small', null, s.role); r.style.color = roles[s.role]; c.appendChild(r); chips.appendChild(c);
    });
    body.appendChild(chips);
    g.structure.filter(s => s.note).forEach(s => { const li = el('div', 'gnote'); const b = el('b', null, s.part + ': '); b.style.color = roles[s.role]; li.append(b, document.createTextNode(s.note)); legend.appendChild(li); });
    body.appendChild(legend);
  }
  if (g.pattern || g.type) { const d = el('div', 'gcard'); if (g.pattern) d.appendChild(el('div', 'gpattern', g.pattern)); if (g.type) d.appendChild(el('div', 'small muted', 'Loại câu: ' + g.type)); body.appendChild(d); }
  if (g.tense && g.tense.name) {
    sec('⏱ Thì của câu');
    const d = el('div', 'gcard'); d.appendChild(el('b', null, g.tense.name));
    if (g.tense.form) d.appendChild(el('div', 'gpattern', g.tense.form));
    if (g.tense.why) d.appendChild(el('div', null, 'Vì sao dùng: ' + g.tense.why));
    if (g.tense.signal) d.appendChild(el('div', 'small muted', 'Dấu hiệu: ' + g.tense.signal));
    body.appendChild(d);
  }
  if (Array.isArray(g.points) && g.points.length) {
    sec('📌 Điểm ngữ pháp');
    g.points.forEach(x => { const d = el('div', 'gcard'); d.appendChild(el('b', null, x.title || '')); d.appendChild(el('div', null, x.explain || '')); if (x.example) { const e = el('div', 'gex', x.example + ' '); e.appendChild(sayBtn(x.example)); d.appendChild(e); } body.appendChild(d); });
  }
  if (Array.isArray(g.words) && g.words.length) {
    sec('🔤 Từng từ');
    const tb = el('div', 'gwords');
    g.words.forEach(w => { const r = el('div', 'gw'); const a = el('b', null, w.w); a.onclick = () => speak(w.w, { slow: true }); r.appendChild(a); r.appendChild(el('span', 'gpos', w.pos || '')); r.appendChild(el('span', null, w.meaning || '')); if (w.note) r.appendChild(el('div', 'small muted', w.note)); tb.appendChild(r); });
    body.appendChild(tb);
  }
  if (Array.isArray(g.why_not) && g.why_not.length) {
    sec('🤔 Sao không nói…?');
    g.why_not.forEach(x => { const d = el('div', 'gcard'); d.appendChild(el('b', null, '“' + (x.alt || '') + '”')); d.appendChild(el('div', null, x.explain || '')); body.appendChild(d); });
  }
  if (Array.isArray(g.variants) && g.variants.length) {
    sec('🔁 Biến đổi câu');
    g.variants.forEach(x => { const d = el('div', 'gex'); d.appendChild(el('small', 'gpos', x.label || '')); d.appendChild(document.createTextNode(' ' + (x.en || '') + ' ')); d.appendChild(sayBtn(x.en || '')); d.appendChild(el('div', 'small muted', x.vi || '')); body.appendChild(d); });
  }
  if (Array.isArray(g.examples) && g.examples.length) {
    sec('✍️ Câu tương tự');
    g.examples.forEach(x => { const d = el('div', 'gex', (x.en || '') + ' '); d.appendChild(sayBtn(x.en || '')); d.appendChild(el('div', 'small muted', x.vi || '')); body.appendChild(d); });
  }
  if (g.tip) { const d = el('div', 'notice', '💡 ' + g.tip); d.style.marginTop = '12px'; body.appendChild(d); }
}
$('#gramClose').onclick = () => $('#gramSheet').classList.remove('on');
const PRAISES = [['Great job!', 'Giỏi lắm!'], ['Perfect!', 'Hoàn hảo!'], ['Well done!', 'Làm tốt lắm!'], ['Very good!', 'Rất tốt!'], ['Excellent!', 'Xuất sắc!'], ['Nice!', 'Hay lắm!'], ['Good job!', 'Tốt lắm!'], ['Wonderful!', 'Tuyệt vời!']];
const PRAISE_RE = /^\s*(great|good|nice|perfect|excellent|well done|wonderful|awesome|amazing|very good|yes|that's right|correct|fantastic|brilliant)\b/i;
async function sayAgain(target, res, btn, box) {
  if (recState === 'rec') { if (stopRec) stopRec(); return; }
  if (cur.busy) return;
  if (!S.groqKey) return toast('Cần key Groq để nghe giọng bạn.');
  unlockAudio(); stopSpeak();
  recState = 'rec'; btn.textContent = '⏺ Đang nghe… bấm để dừng'; btn.classList.add('rec'); res.textContent = '';
  let r; try { r = await record(); } catch (e) { recState = 'idle'; btn.textContent = '🎙 Nói lại'; btn.classList.remove('rec'); res.textContent = errMsg(e); return; }
  recState = 'idle'; btn.textContent = '🎙 Nói lại'; btn.classList.remove('rec');
  const tries = (+btn.dataset.tries || 0) + 1; btn.dataset.tries = tries;
  const notHeardMsg = () => { res.innerHTML = ''; res.appendChild(el('div', 'offnote', '🎧 Máy chưa nghe thấy bạn nói (lần ' + tries + '). Bấm 🎙 Nói lại, nói to và gần điện thoại hơn.')); scrollLog(); };
  if (r.blob.size < 1500) return notHeardMsg();
  res.textContent = 'Đang nghe lại…';
  let said; try { said = await transcribe(r.blob); } catch (e) { res.textContent = errMsg(e); return; }
  said = String(said || '').trim();
  if (!r.heard && junkText(said)) return notHeardMsg();
  res.innerHTML = '';
  if (!said) { res.appendChild(el('div', 'offnote', '🎧 Máy nghe chưa rõ (lần ' + tries + '). Bấm 🎙 Nói lại, nói chậm và rõ từng từ.')); scrollLog(); return; }
  res.appendChild(el('div', 'l', '🎧 Lần ' + tries + ', máy nghe được:'));
  const h = el('div', 's'); h.appendChild(markWords(said, target, 'wbad')); res.appendChild(h);
  const pass = () => { res.appendChild(el('div', 'tick', '✅ Đúng rồi!')); box.classList.remove('fix'); box.classList.add('good'); Avatar.laugh(2000); scrollLog(); const p = PRAISES[Math.floor(Math.random() * PRAISES.length)]; speak(p[0] + ' ' + ((cur.lastQ && cur.lastQ.en) ? 'Now, ' + cur.lastQ.en : ''), { vi: p[1] + ' ' + ((cur.lastQ && cur.lastQ.vi) || ''), cap: true }); };
  const a = wordsOf(target), b = new Set(wordsOf(said));
  const miss = a.filter(w => !b.has(w));
  if (!miss.length) return pass();
  // Không khớp từng chữ: nhờ AI xem câu bạn nói có đúng không (nói cách khác vẫn được)
  const wait = el('div', 'small muted', 'Đang xem câu bạn nói…'); res.appendChild(wait); scrollLog();
  try {
    const q = (cur.lastQ && cur.lastQ.en) || '';
    const j = await groqChat([{ role: 'system', content: 'You check a short spoken English sentence from a Vietnamese beginner (from speech recognition). Reply ONLY JSON.' },
      { role: 'user', content: 'Question asked: "' + q + '"\nTarget sentence: "' + target + '"\nThe learner said: "' + said + '"\n' +
        'Is what they said correct English AND does it say the same thing as the target (other correct wording is fine; ignore capital letters and punctuation; small speech-recognition slips like a/the are ok)? ' +
        'JSON: {"ok":true/false,"corrected":"their sentence corrected (empty if ok)","notes_vi":["ngắn gọn tiếng Việt: sai chữ nào, vì sao, cách nói đúng"]}' }], 400);
    wait.remove();
    if (j.ok) return pass();
    if (j.corrected) { res.appendChild(el('div', 'l', '✓ Nên nói:')); const s = el('div', 's'); s.appendChild(markWords(j.corrected, said, 'wfix')); res.appendChild(s); }
    if (Array.isArray(j.notes_vi) && j.notes_vi.length) { const ul = el('ul'); j.notes_vi.forEach(n => ul.appendChild(el('li', null, n))); res.appendChild(ul); }
  } catch (e) { wait.remove(); res.appendChild(el('div', 'small', 'Còn thiếu hoặc sai: ' + miss.join(', '))); }
  res.appendChild(el('div', 'small muted', 'Bấm 🎙 Nói lại để thử tiếp nhé.'));
  scrollLog();
}
async function shadow(target, res, btn) {
  if (recState === 'rec') { if (stopRec) stopRec(); return; }
  if (!S.groqKey) return toast('Cần key Groq để nghe giọng bạn.');
  stopSpeak(); recState = 'rec'; btn.textContent = '⏺'; res.textContent = 'Đang nghe…';
  let r; try { r = await record(); } catch (e) { recState = 'idle'; btn.textContent = '🎙'; res.textContent = errMsg(e); return; }
  recState = 'idle'; btn.textContent = '🎙';
  if (r.blob.size < 1500) { res.textContent = 'Chưa nghe thấy gì.'; return; }
  res.textContent = 'Đang so…';
  let said; try { said = await transcribe(r.blob); } catch (e) { res.textContent = errMsg(e); return; }
  if (!r.heard && junkText(said)) { res.textContent = 'Chưa nghe thấy gì.'; return; }
  const norm = s => s.toLowerCase().replace(/[^a-z0-9' ]/g, ' ').split(/\s+/).filter(Boolean);
  const a = norm(target), b = norm(said), bs = new Set(b);
  res.innerHTML = '';
  let ok = 0;
  a.forEach(w => { const s = el('span', null, w + ' '); if (bs.has(w)) { ok++; s.style.color = 'var(--green)'; } else { s.style.color = 'var(--red)'; s.style.textDecoration = 'underline'; } res.appendChild(s); });
  res.appendChild(el('div', 'muted', 'Máy nghe: "' + said + '" · đúng ' + ok + '/' + a.length + ' từ'));
  if (ok === a.length) { res.insertBefore(el('div', 'tick', '✅ Đúng rồi!'), res.firstChild); Avatar.smile(); }
}

/* ---------- Kiểm tra ---------- */
async function startTest() {
  const t = cur.t;
  if (!S.geminiKey) addSys('Chưa có key Gemini: bài kiểm tra chỉ chấm ngữ pháp, không chấm phát âm.');
  else if (geminiLeft() < 1) addSys('Hôm nay đã hết lượt chấm phát âm. Bài kiểm tra chỉ chấm ngữ pháp.');
  else addSys('Bài kiểm tra ' + TEST_QUESTIONS + ' câu. Còn ' + geminiLeft() + ' lượt chấm phát âm hôm nay.');
  cur.busy = true; setMic();
  try {
    const j = await groqChat([{ role: 'system', content: persona(t) }, { role: 'user', content: 'Create a short speaking test of ' + TEST_QUESTIONS + ' questions about this topic, from easy to a bit harder, matching the level, about the learner\'s own life. Reply ONLY JSON: {"intro":"one short friendly sentence starting the test","questions":[{"en":"question","vi":"dịch"}]}' }], 700);
    cur.test = { qs: (j.questions || []).slice(0, TEST_QUESTIONS), i: 0, scores: [], waitNext: false, finished: false };
    if (!cur.test.qs.length) throw new Error('json');
    cur.busy = false;
    const q = cur.test.qs[0];
    addHer((j.intro ? j.intro + ' ' : '') + q.en, q.vi); setMic();
    $('#talkPill').textContent = '🎯 Câu 1/' + cur.test.qs.length;
    speak((j.intro ? j.intro + ' ' : '') + q.en, { vi: q.vi, cap: true });
  } catch (e) { cur.busy = false; addSys(errMsg(e)); setMic(); }
}
function nextQuestion() {
  const T = cur.test; T.waitNext = false; T.i++;
  if (T.i >= T.qs.length) return finishTest();
  const q = T.qs[T.i];
  $('#talkPill').textContent = '🎯 Câu ' + (T.i + 1) + '/' + T.qs.length;
  addHer(q.en, q.vi); setMic(); speak(q.en, { vi: q.vi, cap: true });
}
async function testAnswer(blob) {
  const T = cur.test, q = T.qs[T.i];
  cur.busy = true; setMic();
  let res = null, pron = true;
  try {
    if (S.geminiKey && geminiLeft() > 0) {
      const wav = await toWav(blob);
      res = await geminiJSON([
        { text: 'You are an expert English pronunciation coach for Vietnamese learners. The learner (level ' + cur.lv + '/8) answers this question: "' + q.en + '".\n' +
          'Listen carefully. Transcribe EXACTLY what you hear, without correcting anything. Then evaluate each word\'s pronunciation (individual sounds, final consonants, -s/-ed endings, vowel length, th/s/z/sh sounds, linking), word stress, sentence stress, intonation (rising/falling), fluency and grammar. Vietnamese learners often drop final consonants and miss word stress — check these strictly but kindly. Also check whether the answer really answers the question; if it does not, set relevance_ok false and keep score under 50.\n' +
          'Reply ONLY JSON: {"transcript":"exactly what was said","words":[{"w":"word as said in transcript","ok":true/false,"ipa":"/correct IPA with ˈ stress mark/","said":"how it sounded (if wrong)","tip_vi":"cách sửa bằng tiếng Việt, cụ thể đặt lưỡi/môi/nhấn ở đâu (if wrong)"}],"stress_vi":"nhận xét trọng âm từ và câu","intonation_vi":"nhận xét ngữ điệu: lên/xuống giọng ở đâu","fluency_vi":"độ trôi chảy","grammar":{"corrected":"corrected sentence or empty","notes_vi":["lỗi ngữ pháp/từ, vì sao"]},"relevance_ok":true/false,"relevance_vi":"nếu chưa đúng ý: câu hỏi hỏi gì, bạn trả lời gì","pron":0-100,"score":0-100,"comment_en":"one short warm comment to say aloud, max 18 words","summary_vi":"1-2 câu tóm tắt quan trọng nhất cần sửa"}' },
        { inline_data: { mime_type: 'audio/wav', data: await b64(wav) } },
      ]);
    } else pron = false;
  } catch (e) {
    if (e.message !== 'glimit') addSys(errMsg(e) + ' Chuyển sang chấm ngữ pháp.');
    else addSys(errMsg(e));
    pron = false;
  }
  if (!res) {
    try {
      const text = await transcribe(blob);
      const g = await groqChat([{ role: 'system', content: persona(cur.t) }, { role: 'user', content: 'The learner answered the question "' + q.en + '" with (speech recognition): "' + text + '". Grade grammar, vocabulary and relevance (if it does not answer the question, relevance_ok false and score under 50). Reply ONLY JSON: {"relevance_ok":true,"relevance_vi":"","transcript":"' + text.replace(/"/g, "'") + '","grammar":{"corrected":"","notes_vi":[""]},"score":0-100,"comment_en":"short warm comment","summary_vi":"tóm tắt"}' }], 600);
      res = Object.assign({ transcript: text }, g);
    } catch (e) { cur.busy = false; setMic(); return addSys(errMsg(e)); }
  }
  cur.busy = false;
  renderTestResult(res, pron);
  T.scores.push(+res.score || 0);
  T.waitNext = true; setMic();
  if ((+res.score || 0) >= 85) Avatar.laugh(2200); else if ((+res.score || 0) >= 70) Avatar.smile(2500);
  if (res.comment_en) speak(res.comment_en, { cap: true });
}
function renderTestResult(r, pron) {
  const box = el('div', 'fbt');
  const sc = el('div', 'score'); const c = el('div', 'c', String(Math.round(+r.score || 0)));
  const v = +r.score || 0; c.style.background = v >= 80 ? 'var(--green)' : v >= PASS_SCORE ? 'var(--amber)' : 'var(--red)';
  sc.appendChild(c); const info = el('div');
  info.appendChild(el('b', null, pron ? 'Phát âm ' + (r.pron != null ? Math.round(r.pron) : '–') + ' điểm' : 'Chấm ngữ pháp (không chấm phát âm)'));
  if (r.relevance_ok === false) info.appendChild(el('div', 'offnote', '⚠️ Chưa đúng ý câu hỏi. ' + (r.relevance_vi || '')));
  if (r.summary_vi) info.appendChild(el('div', 'small', r.summary_vi));
  sc.appendChild(info); box.appendChild(sc);
  const tip = el('div', 'wtip'); tip.style.display = 'none';
  if (pron && Array.isArray(r.words) && r.words.length) {
    box.appendChild(el('h4', null, 'Bạn nói (bấm vào từ đỏ để xem cách sửa)'));
    const ws = el('div', 'words');
    r.words.forEach(w => {
      const s = el('span', w.ok ? 'ok' : 'bad', w.w); ws.appendChild(s); ws.appendChild(document.createTextNode(' '));
      s.onclick = () => {
        tip.style.display = 'block'; tip.innerHTML = '';
        const head = el('div'); head.appendChild(el('b', null, w.w + ' ')); head.appendChild(el('span', 'ipa', w.ipa || ''));
        const pl = el('button', 'play', '🔊 Nghe đúng'); pl.onclick = () => speak(w.w, { slow: true }); head.appendChild(pl);
        tip.appendChild(head);
        if (!w.ok && w.said) tip.appendChild(el('div', 'small', 'Bạn đọc gần như: ' + w.said));
        if (w.tip_vi) tip.appendChild(el('div', null, w.tip_vi));
        if (w.ok) tip.appendChild(el('div', 'small', 'Từ này bạn đọc tốt ✓'));
      };
    });
    box.appendChild(ws); box.appendChild(tip);
    const bad = r.words.filter(w => !w.ok);
    if (bad.length) { box.appendChild(el('h4', null, 'Từ cần sửa')); const ul = el('ul'); bad.forEach(w => { const li = el('li'); li.appendChild(el('b', null, w.w + ' ')); li.appendChild(el('span', 'ipa', (w.ipa || '') + ' ')); li.appendChild(document.createTextNode(w.tip_vi || '')); ul.appendChild(li); }); box.appendChild(ul); }
  } else if (r.transcript) { box.appendChild(el('h4', null, 'Bạn nói')); box.appendChild(el('div', null, r.transcript)); }
  const sec = (title, txt) => { if (txt) { box.appendChild(el('h4', null, title)); box.appendChild(el('div', null, txt)); } };
  sec('Trọng âm', r.stress_vi); sec('Ngữ điệu', r.intonation_vi); sec('Độ trôi chảy', r.fluency_vi);
  const g = r.grammar || {};
  if (g.corrected || (g.notes_vi && g.notes_vi.filter(Boolean).length)) {
    box.appendChild(el('h4', null, 'Ngữ pháp'));
    if (g.corrected) { const d = el('div', null, '✔ ' + g.corrected + ' '); const pl = el('button', 'play', '🔊'); pl.onclick = () => speak(g.corrected); const gb = el('button', 'play', '📐'); gb.onclick = () => openGrammar(g.corrected); d.append(pl, gb); box.appendChild(d); }
    const ul = el('ul'); (g.notes_vi || []).filter(Boolean).forEach(n => ul.appendChild(el('li', null, n))); box.appendChild(ul);
  }
  const row = el('div', 'row'); row.style.marginTop = '10px';
  const again = el('button', 'btn sm alt', '🔁 Nói lại câu này');
  again.onclick = () => { const T = cur.test; T.scores.pop(); T.waitNext = false; setMic(); toast('Bấm nút micro và trả lời lại nhé'); again.disabled = true; };
  row.appendChild(again); box.appendChild(row);
  log().appendChild(box); scrollLog();
}
function finishTest() {
  const T = cur.test; T.finished = true;
  const avg = T.scores.length ? Math.round(T.scores.reduce((a, b) => a + b, 0) / T.scores.length) : 0;
  const p = P[cur.t.id] || (P[cur.t.id] = { n: 0 });
  p.best = Math.max(p.best || 0, avg); if (avg >= PASS_SCORE) p.passed = true; p.last = Date.now(); saveP();
  const box = el('div', 'fbt'); box.style.textAlign = 'center';
  box.appendChild(el('div', null, avg >= PASS_SCORE ? '🎉' : '💪')).style.fontSize = '40px';
  box.appendChild(el('div', null, 'Điểm bài kiểm tra: ' + avg + '/100')).style.cssText = 'font-size:20px;font-weight:800';
  box.appendChild(el('div', 'muted', avg >= PASS_SCORE ? 'Bạn đã vượt qua chủ đề này ✅' : 'Chưa đạt ' + PASS_SCORE + ' điểm. Luyện thêm rồi kiểm tra lại nhé.'));
  const row = el('div', 'row'); row.style.cssText = 'justify-content:center;margin-top:10px';
  const b1 = el('button', 'btn sm alt', 'Về danh sách'); b1.onclick = () => go('topics');
  const b2 = el('button', 'btn sm', 'Luyện chủ đề này'); b2.onclick = () => { mode = 'practice'; openTopic(cur.t.id); };
  row.append(b1, b2); box.appendChild(row);
  log().appendChild(box); scrollLog(); setMic();
  $('#micTxt').textContent = 'Đã xong bài kiểm tra'; $('#micIcon').textContent = '✅';
  if (avg >= PASS_SCORE) { Avatar.laugh(3000); speak('Great job! You passed this topic.'); } else speak('Good try! Let\'s practice a little more.');
}

/* ---------- Cài đặt ---------- */
function fillVoiceSelect() {
  const sel = $('#sVoice'); if (!sel) return;
  sel.innerHTML = '';
  const v0 = pickVoice();
  const sorted = voices.slice().sort((a, b) => (/premium|enhanced|natural/i.test(b.name) - /premium|enhanced|natural/i.test(a.name)) || a.name.localeCompare(b.name));
  if (!sorted.length) { const o = el('option', null, 'Máy chưa có giọng tiếng Anh'); sel.appendChild(o); return; }
  sorted.forEach(v => { const o = el('option', null, v.name + ' · ' + v.lang); o.value = v.voiceURI; if (v0 && v.voiceURI === v0.voiceURI) o.selected = true; sel.appendChild(o); });
}
function kidRow(k) {
  const r = el('div', 'kid');
  const n = el('input'); n.placeholder = 'Tên'; n.value = k.name || '';
  const s = el('select'); [['m', 'Trai'], ['f', 'Gái']].forEach(([v, t]) => { const o = el('option', null, t); o.value = v; if (k.sex === v) o.selected = true; s.appendChild(o); });
  const a = el('input'); a.type = 'number'; a.min = 0; a.max = 30; a.placeholder = 'Tuổi'; a.inputMode = 'numeric';
  const y = new Date().getFullYear(); a.value = k.name ? (+k.age || 0) + (y - (k.at || y)) : '';
  const x = el('button', 'ibtn', '✕'); x.style.cssText = 'width:32px;height:38px'; x.onclick = () => { r.remove(); saveKids(); };
  [n, s, a].forEach(i => i.addEventListener('change', saveKids));
  r.append(n, s, a, x); return r;
}
function saveKids() {
  const y = new Date().getFullYear();
  S.kids = $$('#kids .kid').map(r => { const [n, s, a] = r.querySelectorAll('input,select'); return { name: n.value.trim(), sex: s.value, age: +a.value || 0, at: y }; }).filter(k => k.name);
  saveS();
}
function renderSettings() {
  $('#sGroq').value = S.groqKey; $('#sGemini').value = S.geminiKey; $('#sChar').value = S.charName; $('#sName').value = S.name; $('#sRole').value = S.role; $('#sAbout').value = S.about; $('#sSpouse').value = S.spouse || '';
  $('#sPitch').value = S.pitch; $('#pitchV').textContent = (+S.pitch).toFixed(2); $('#sRate').value = S.rate; $('#rateV').textContent = (+S.rate).toFixed(2);
  $('#sKeepMic').checked = !!S.keepMic; $('#sEasy').value = S.easy || 'basic';
  const kb = $('#kids'); kb.innerHTML = ''; (S.kids.length ? S.kids : [{}]).forEach(k => kb.appendChild(kidRow(k)));
  fillVoiceSelect(); $('#verTxt').textContent = VERSION; $('#keyStatus').textContent = '';
}
const bindS = (id, key, fn) => $(id).addEventListener('input', () => { S[key] = fn ? fn($(id).value) : $(id).value; saveS(); });
bindS('#sGroq', 'groqKey', v => v.trim()); bindS('#sGemini', 'geminiKey', v => v.trim()); bindS('#sChar', 'charName', v => { const n = v.trim() || 'Ezzy'; setTimeout(setTags, 0); return n; });
bindS('#sName', 'name', v => v.trim()); bindS('#sSpouse', 'spouse', v => v.trim()); bindS('#sRole', 'role'); bindS('#sAbout', 'about');
$('#sRole').addEventListener('change', () => { S.role = $('#sRole').value; saveS(); });
bindS('#sPitch', 'pitch', v => { S.pitchSet = true; $('#pitchV').textContent = (+v).toFixed(2); return +v; });
bindS('#sRate', 'rate', v => { $('#rateV').textContent = (+v).toFixed(2); return +v; });
$('#sEasy').addEventListener('change', () => { S.easy = $('#sEasy').value; saveS(); toast('Đã đổi. Áp dụng từ chủ đề bạn mở tiếp theo.'); });
$('#sVoice').addEventListener('change', () => { S.voiceURI = $('#sVoice').value; saveS(); });
$('#sKeepMic').addEventListener('change', () => { S.keepMic = $('#sKeepMic').checked; saveS(); if (!S.keepMic) releaseStream(); });
$('#addKid').onclick = () => $('#kids').appendChild(kidRow({}));
$('#voiceTest').onclick = () => { unlockAudio(); speak('Hi' + (S.name ? ' ' + S.name : '') + '! I\'m ' + CN() + '. Nice to meet you! What did you do today?', { rate: 0.95 }); };
$('#testKeys').onclick = async () => {
  const st = $('#keyStatus'); st.textContent = 'Đang kiểm tra…';
  const out = [];
  try { const r = await fetch('https://api.groq.com/openai/v1/models', { headers: { Authorization: 'Bearer ' + S.groqKey } }); out.push(r.ok ? 'Groq ✅' : 'Groq ❌'); } catch (e) { out.push('Groq ❌ (mạng)'); }
  if (S.geminiKey) { try { const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?key=' + encodeURIComponent(S.geminiKey)); out.push(r.ok ? 'Gemini ✅' : 'Gemini ❌'); } catch (e) { out.push('Gemini ❌ (mạng)'); } }
  st.textContent = out.join(' · ');
};
$('#exportBtn').onclick = () => {
  const data = { app: 'noi-tieng-anh', ver: VERSION, at: new Date().toISOString(), progress: P, cache: C, settings: Object.assign({}, S, { groqKey: '', geminiKey: '' }) };
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  a.download = 'noi-tieng-anh-sao-luu-' + new Date().toISOString().slice(0, 10) + '.json'; document.body.appendChild(a); a.click(); a.remove();
};
$('#importIn').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const d = JSON.parse(await f.text()); if (d.app !== 'noi-tieng-anh') throw 0;
    Object.assign(P, d.progress || {}); saveP(); Object.assign(C, d.cache || {}); saveC();
    if (d.settings) { const keep = { groqKey: S.groqKey, geminiKey: S.geminiKey }; Object.assign(S, d.settings, keep); saveS(); }
    toast('Đã nhập sao lưu ✓'); renderSettings();
  } catch (err) { toast('File sao lưu không đúng.'); }
  e.target.value = '';
};

/* ---------- Khởi động ---------- */
$$('[data-stage]').forEach(buildStage);
Avatar.show(); Avatar.blinkLoop(); setTags();
if ('speechSynthesis' in window) { loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; setTimeout(loadVoices, 800); }
document.addEventListener('visibilitychange', () => { if (document.hidden) { stopSpeak(); if (stopRec) stopRec(); releaseStream(); } });
renderHome();
})();
