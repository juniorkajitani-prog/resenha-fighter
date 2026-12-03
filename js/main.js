// Resenha Fighter — telas, renderização, controles, juiz, sons e rede
import { FPS, W, BODY, MOVES, ROUND_SECONDS, newMatch, step, snapshot, applySnapshot, emptyInput, getupNeed } from './sim.js?v=23';
import { createAI } from './ai.js?v=23';
import { Net, cleanCode } from './net.js?v=23';

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const VW = 1280, VH = 720, SCALE = 1.3, OX = (VW - W * SCALE) / 2, GY = 604;
const FONT = '"Big Shoulders Display", Impact, "Arial Narrow", sans-serif';
const C = { paper: '#ffe500', ink: '#17130f', pink: '#ff2d87', blue: '#1f3fd8', white: '#fffdf5' };

const S = {
  roster: [], chars: {}, imgs: {}, ref: null, refImg: null,
  mode: null, p1: null, p2: null, slot: 1, lvl: 'medio',
  net: null, me: 0, oppPick: null, ready: [false, false], again: [false, false],
  M: null, ai: null, paused: false, running: false, resultShown: false,
};

/* ---------- carregamento ---------- */
const loadImg = src => new Promise((ok, err) => { const i = new Image(); i.decoding = 'async'; i.onload = () => ok(i); i.onerror = err; i.src = src; });
function charImg(id) { return S.imgs[id] || (S.imgs[id] = loadImg(`assets/chars/${id}/sheet.webp`)); }

async function boot() {
  S.roster = await (await fetch('assets/roster.json?v=23', { cache: 'no-cache' })).json();
  const datas = await Promise.all(S.roster.map(r => fetch(`assets/chars/${r.id}/data.json?v=23`, { cache: 'no-cache' }).then(x => x.json())));
  datas.forEach(d => { S.chars[d.id] = prepChar(d); });
  S.ref = await (await fetch('assets/ref/data.json?v=23', { cache: 'no-cache' })).json();
  try { S.fatList = await (await fetch('assets/fatality/index.json?v=23', { cache: 'no-cache' })).json(); } catch (_) { S.fatList = []; }
  buildGrid();
  // pré-carrega tudo em segundo plano
  setTimeout(() => { S.refImg = loadImg('assets/ref/sheet.webp'); S.roster.forEach(r => charImg(r.id)); }, 300);
  const q = new URLSearchParams(location.search);
  const code = cleanCode(q.get('sala') || '');
  if (code) { show('s-online'); $('#join-code').value = code; joinRoom(code); }
}

// separa cada golpe em preparação / impacto / recuperação, para o desenho casar com o acerto
function prepChar(d) {
  const act = new Set(d.act || []);
  const split = list => {
    const a = list.findIndex(n => act.has(n)); if (a < 0) return { pre: list.slice(0, 1), act: list.slice(1, 2), post: list.slice(2) };
    let b = a; while (b + 1 < list.length && act.has(list[b + 1])) b++;
    return { pre: list.slice(0, a), act: list.slice(a, b + 1), post: list.slice(b + 1) };
  };
  d.strongSeg = split(d.anims.punch.f);
  d.jabSeg = d.anims.jab ? split(d.anims.jab.f) : { pre: [], act: d.strongSeg.act.slice(0, 1), post: d.strongSeg.post.slice(-1) };
  return d;
}

/* ---------- telas ---------- */
function show(id) {
  $$('.screen').forEach(s => s.classList.toggle('active', s.id === id));
  document.body.classList.toggle('fighting', id === 's-fight');
  if (id !== 's-fight') stopLoop();
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-go]'); if (!b) return;
  sfx.ui();
  const go = b.dataset.go;
  if (go === 'cpu') { S.mode = 'cpu'; resetSelect(); show('s-select'); }
  else if (go === 'online') { leaveNet(); resetOnline(); show('s-online'); }
  else if (go === 'help') show('s-help');
  else if (go === 'title') { leaveNet(); show('s-title'); }
});

function buildGrid() {
  const g = $('#grid'); g.innerHTML = '';
  for (const r of S.roster) {
    const b = document.createElement('button'); b.dataset.id = r.id; b.setAttribute('role', 'option');
    b.innerHTML = `<img src="assets/chars/${r.id}/portrait.webp" alt="" loading="lazy"><span></span>`;
    b.querySelector('span').textContent = r.name; b.setAttribute('aria-label', r.name);
    if (r.name.length > 9) b.classList.add('long');
    b.addEventListener('click', () => pickChar(r.id));
    g.appendChild(b);
  }
}

function resetSelect() {
  S.p1 = null; S.p2 = null; S.slot = 1; S.ready = [false, false];
  const online = S.mode === 'online';
  $('#cpu-opts').hidden = online; $('#btn-random').hidden = online;
  $('#who1').textContent = online ? (S.me === 0 ? 'Você' : 'Amigo') : 'Você';
  $('#who2').textContent = online ? (S.me === 1 ? 'Você' : 'Amigo') : 'Computador';
  $('#sel-net').textContent = online ? 'Online' : '';
  renderSelect();
}

function pickChar(id) {
  sfx.ui();
  if (S.mode === 'online') {
    if (S.ready[S.me]) return;
    if (S.me === 0) S.p1 = id; else S.p2 = id;
    S.net.send({ t: 'pick', id });
  } else {
    if (S.slot === 1) { S.p1 = id; if (!S.p2) S.slot = 2; }
    else S.p2 = id;
  }
  renderSelect();
}

function renderSelect() {
  const set = (n, id) => {
    const img = $('#pick' + n), cap = $('#name' + n);
    if (id) { img.src = `assets/chars/${id}/full.webp`; img.alt = S.chars[id].name; img.style.visibility = ''; cap.textContent = S.chars[id].name; }
    else { img.src = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=='; img.alt = ''; img.style.visibility = 'hidden'; cap.textContent = 'Escolha abaixo'; }
  };
  set(1, S.p1); set(2, S.p2);
  $$('#grid button').forEach(b => { b.classList.toggle('s1', b.dataset.id === S.p1); b.classList.toggle('s2', b.dataset.id === S.p2); });
  const fight = $('#btn-fight');
  if (S.mode === 'online') {
    const mine = S.me === 0 ? S.p1 : S.p2;
    $('#sel-title').textContent = S.ready[S.me] ? 'Esperando o amigo' : 'Escolha seu lutador';
    fight.textContent = S.ready[S.me] ? 'Cancelar' : 'Estou pronto';
    fight.disabled = !mine;
    $('#who1').classList.toggle('ready', S.ready[0]); $('#who2').classList.toggle('ready', S.ready[1]);
    $('#who1').textContent = (S.me === 0 ? 'Você' : 'Amigo') + (S.ready[0] ? ' · pronto' : '');
    $('#who2').textContent = (S.me === 1 ? 'Você' : 'Amigo') + (S.ready[1] ? ' · pronto' : '');
  } else {
    $('#sel-title').textContent = S.slot === 1 ? 'Escolha seu lutador' : 'Escolha o adversário';
    fight.textContent = 'Lutar'; fight.disabled = !(S.p1 && S.p2);
    $('#who1').classList.toggle('ready', S.slot === 1 && !S.p1);
  }
}
$('.pick.p1').addEventListener('click', () => { if (S.mode === 'cpu') { S.slot = 1; renderSelect(); } });
$('.pick.p2').addEventListener('click', () => { if (S.mode === 'cpu') { S.slot = 2; renderSelect(); } });
$$('#cpu-opts button').forEach(b => b.addEventListener('click', () => {
  S.lvl = b.dataset.lvl; $$('#cpu-opts button').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', x === b); });
}));
$('#btn-random').addEventListener('click', () => {
  const pool = S.roster.filter(r => r.id !== S.p1); S.p2 = pool[Math.random() * pool.length | 0].id; S.slot = 2; sfx.ui(); renderSelect();
});
$('#sel-back').addEventListener('click', () => { if (S.mode === 'online') { leaveNet(); show('s-online'); resetOnline(); } else show('s-title'); });
$('#btn-fight').addEventListener('click', () => {
  sfx.ui();
  if (S.mode === 'online') {
    S.ready[S.me] = !S.ready[S.me]; S.net.send({ t: 'ready', v: S.ready[S.me] }); renderSelect(); hostMaybeStart();
  } else startLocal();
});

/* ---------- online ---------- */
function resetOnline() {
  $('#host-wait').hidden = true; $('#btn-host').hidden = false; $('#btn-host').disabled = false;
  setStatus('#host-status', 'Esperando o amigo entrar…'); setStatus('#join-status', '');
}
function setStatus(sel, txt, err) { const e = $(sel); e.textContent = txt; e.classList.toggle('err', !!err); }

function makeNet() {
  return new Net({
    onConnected: () => {
      S.mode = 'online'; S.me = S.net.role === 'host' ? 0 : 1; sfx.bell();
      resetSelect(); show('s-select');
    },
    onMsg: onCtl,
    onGame: onGame,
    onRtt: ms => { $('#sel-net').textContent = `Online · ${Math.round(ms)} ms`; S.rtt = ms; },
    onError: msg => { setStatus(S.net && S.net.role === 'host' ? '#host-status' : '#join-status', msg, true); $('#btn-host').disabled = false; },
    onLost: msg => {
      if ($('#s-online').classList.contains('active')) { setStatus('#join-status', msg, true); return; }
      stopLoop(); show('s-fight'); hideOverlays();
      $('#msg-title').textContent = 'Conexão encerrada'; $('#msg-text').textContent = msg; $('#o-msg').hidden = false;
    },
  });
}
$('#btn-host').addEventListener('click', () => {
  leaveNet(); S.net = makeNet(); $('#btn-host').disabled = true; setStatus('#host-status', 'Criando sala…');
  S.net.host(code => {
    S.code = code; $('#room-code').textContent = code; $('#host-wait').hidden = false; $('#btn-host').hidden = true;
    setStatus('#host-status', 'Esperando o amigo entrar…');
  });
});
$('#btn-copy-code').addEventListener('click', () => copy(S.code, '#btn-copy-code', 'Código copiado'));
$('#btn-copy-link').addEventListener('click', () => copy(location.origin + location.pathname + '?sala=' + S.code, '#btn-copy-link', 'Link copiado'));
function copy(text, btn, done) {
  const b = $(btn), old = b.textContent;
  const fin = () => { b.textContent = done; setTimeout(() => { b.textContent = old; }, 1600); };
  (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(fin, () => { prompt('Copie:', text); });
}
$('#join-form').addEventListener('submit', e => {
  e.preventDefault(); const code = cleanCode($('#join-code').value);
  if (code.length !== 5) { setStatus('#join-status', 'O código tem 5 letras ou números.', true); return; }
  joinRoom(code);
});
$('#join-code').addEventListener('input', e => { e.target.value = cleanCode(e.target.value); });
function joinRoom(code) { leaveNet(); S.net = makeNet(); setStatus('#join-status', 'Conectando…'); S.net.join(code); }
function leaveNet() { if (S.net) { try { S.net.send({ t: 'leave' }); } catch (_) {} S.net.closed = true; S.net.destroy(); S.net = null; } }

function onCtl(d) {
  if (!d || !d.t) return;
  const opp = 1 - S.me;
  switch (d.t) {
    case 'full': setStatus('#join-status', 'Essa sala já tem dois jogadores.', true); leaveNet(); break;
    case 'pick': if (S.chars[d.id]) { if (opp === 0) S.p1 = d.id; else S.p2 = d.id; renderSelect(); } break;
    case 'ready': S.ready[opp] = !!d.v; renderSelect(); hostMaybeStart(); break;
    case 'start': startOnline(d.c[0], d.c[1]); break;
    case 'again': S.again[opp] = true; updateWait(); hostMaybeRematch(); break;
    case 'select': backToSelectOnline(false); break;
    case 'leave': S.net && S.net._lost('A outra pessoa saiu da partida.'); break;
    case 'fatal': startFatality(true); break;
  }
}
function hostMaybeStart() {
  if (S.mode !== 'online' || S.me !== 0) return;
  if (S.ready[0] && S.ready[1] && S.p1 && S.p2) { S.net.send({ t: 'start', c: [S.p1, S.p2] }); startOnline(S.p1, S.p2); }
}
function hostMaybeRematch() {
  if (S.me === 0 && S.again[0] && S.again[1]) { S.net.send({ t: 'start', c: [S.p1, S.p2] }); startOnline(S.p1, S.p2); }
}
function backToSelectOnline(notify) {
  if (notify) S.net.send({ t: 'select' });
  hideOverlays(); stopLoop(); S.ready = [false, false]; S.again = [false, false];
  resetSelect(); const keep1 = S.M && S.M.f[0].cid, keep2 = S.M && S.M.f[1].cid; S.p1 = keep1; S.p2 = keep2; renderSelect(); show('s-select');
}

/* ---------- partida ---------- */
const remote = { held: { l: 0, r: 0, block: 0 }, j: 0, s: 0, m: 0, lj: 0, ls: 0, lm: 0 };

async function ensureAssets(ids) {
  const ld = $('#loading'); let shown = false;
  const t = setTimeout(() => { ld.hidden = false; shown = true; }, 150);
  let n = 0; const all = [...ids.map(charImg), S.refImg || (S.refImg = loadImg('assets/ref/sheet.webp')), document.fonts.load('900 40px "Big Shoulders Display"')];
  all.forEach(p => p.then(() => { n++; $('#load-bar').style.setProperty('--p', (n / all.length * 100) + '%'); }));
  const res = await Promise.all(all); clearTimeout(t); if (shown) ld.hidden = true;
  return res;
}

async function startLocal() {
  await ensureAssets([S.p1, S.p2]);
  S.me = 0; S.ai = createAI(S.lvl, (Math.random() * 1e9) | 0);
  beginMatch(S.p1, S.p2);
}
async function startOnline(c1, c2) {
  S.p1 = c1; S.p2 = c2; S.again = [false, false];
  await ensureAssets([c1, c2]);
  Object.assign(remote, { held: { l: 0, r: 0, block: 0 }, j: 0, s: 0, m: 0, lj: 0, ls: 0, lm: 0 });
  beginMatch(c1, c2);
}
async function beginMatch(c1, c2) {
  S.M = newMatch(S.chars[c1], S.chars[c2]);
  S.imgA = await charImg(c1); S.imgB = await charImg(c2); S.refSheet = await S.refImg;
  S.paused = false; S.resultShown = false; fx.reset(); refBot.reset();
  clearTimeout(S.fatOffer); clearTimeout(S.fatWait); S.fat = null; S.fatDone = false; S.lastOver = null; $('#btn-fatal').hidden = true;
  hideOverlays(); show('s-fight'); resize(); updateTouch();
  local.reset();
  startLoop();
}
function hideOverlays() { ['#o-pause', '#o-result', '#o-msg'].forEach(s => { $(s).hidden = true; }); }

/* ---------- controles ---------- */
const local = {
  held: { l: 0, r: 0, block: 0 }, j: 0, s: 0, m: 0, lj: 0, ls: 0, lm: 0, seq: 0,
  reset() { this.held = { l: 0, r: 0, block: 0 }; this.lj = this.j; this.ls = this.s; this.lm = this.m; $$('.touch button').forEach(b => b.classList.remove('on')); },
  take() { // entrada do quadro atual
    const i = emptyInput(); Object.assign(i, this.held);
    i.jab = this.j > this.lj ? 1 : 0; i.strong = this.s > this.ls ? 1 : 0; i.mash = this.m - this.lm;
    this.lj = this.j; this.ls = this.s; this.lm = this.m; return i;
  },
};
function takeRemote() {
  const i = emptyInput(); Object.assign(i, remote.held);
  i.jab = remote.j > remote.lj ? 1 : 0; i.strong = remote.s > remote.ls ? 1 : 0; i.mash = Math.min(4, Math.max(0, remote.m - remote.lm));
  remote.lj = remote.j; remote.ls = remote.s; remote.lm = remote.m; return i;
}
function myFighter() { return S.M && S.M.f[S.me]; }
function isDownMe() { const f = myFighter(); return f && f.state === 'down'; }

const KEYS = { KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r', KeyL: 'block', KeyS: 'block', ArrowDown: 'block', ShiftLeft: 'block' };
addEventListener('keydown', e => {
  if (!$('#s-fight').classList.contains('active')) return;
  if (e.code === 'Escape' || e.code === 'KeyP') { togglePause(); return; }
  if (e.repeat) { if (KEYS[e.code]) e.preventDefault(); return; }
  if (isDownMe() && (e.code === 'Space' || e.code === 'KeyJ' || e.code === 'KeyK' || e.code === 'Enter')) { local.m++; e.preventDefault(); return; }
  if (KEYS[e.code]) { local.held[KEYS[e.code]] = 1; e.preventDefault(); }
  else if (e.code === 'KeyJ' || e.code === 'KeyZ') local.j++;
  else if (e.code === 'KeyK' || e.code === 'KeyX') local.s++;
});
addEventListener('keyup', e => { if (KEYS[e.code]) local.held[KEYS[e.code]] = 0; });
addEventListener('blur', () => local.reset());

// toque
for (const b of $$('.touch button[data-k]')) {
  const k = b.dataset.k;
  const down = e => {
    e.preventDefault(); b.classList.add('on'); try { b.setPointerCapture(e.pointerId); } catch (_) {}
    if (k === 'l' || k === 'r' || k === 'block') local.held[k] = 1;
    else if (k === 'jab') { if (isDownMe()) local.m++; else local.j++; }
    else if (k === 'strong') { if (isDownMe()) local.m++; else local.s++; }
    else if (k === 'mash') local.m++;
    if (navigator.vibrate && k !== 'l' && k !== 'r') navigator.vibrate(8);
  };
  const up = e => { b.classList.remove('on'); if (k === 'l' || k === 'r' || k === 'block') local.held[k] = 0; };
  b.addEventListener('pointerdown', down); b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('lostpointercapture', up);
}
// clicar/tocar na tela também enche o termômetro
$('#cv').addEventListener('pointerdown', e => { if (isDownMe()) { local.m++; e.preventDefault(); } });
// celular e tablet: botões na tela sempre aparecem na luta
let touchMode = matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints || 0) > 0 || innerWidth < 1024;
addEventListener('touchstart', () => { if (!touchMode) { touchMode = true; updateTouch(); } }, { passive: true });
function updateTouch() {
  $('#touch').hidden = !touchMode;
  // quem está à esquerda anda para a frente com ▶; quem está à direita, com ◀
  const leftIsBack = S.me === 0, a = $('#tl small'), b = $('#tr small');
  if (a && b) { a.textContent = leftIsBack ? 'Trás' : 'Frente'; b.textContent = leftIsBack ? 'Frente' : 'Trás'; }
}
$('#btn-pause').addEventListener('click', togglePause);
function togglePause() {
  if (!S.M || S.M.phase === 'over') return;
  const p = $('#o-pause');
  if (S.mode === 'online') { p.hidden = !p.hidden; $('#btn-resume').textContent = 'Voltar para a luta'; return; }
  S.paused = !S.paused; p.hidden = !S.paused; local.reset(); sfx.ui();
}
$('#btn-resume').addEventListener('click', togglePause);
$('#btn-quit').addEventListener('click', () => { leaveNet(); hideOverlays(); show('s-title'); });
$('#btn-msg-ok').addEventListener('click', () => { leaveNet(); hideOverlays(); show('s-title'); });
$('#btn-menu').addEventListener('click', () => { leaveNet(); hideOverlays(); show('s-title'); });
$('#btn-change').addEventListener('click', () => {
  if (S.mode === 'online') backToSelectOnline(true);
  else { hideOverlays(); S.slot = 1; renderSelect(); show('s-select'); }
});
$('#btn-again').addEventListener('click', () => {
  sfx.ui();
  if (S.mode === 'online') { S.again[S.me] = true; S.net.send({ t: 'again' }); updateWait(); hostMaybeRematch(); }
  else { hideOverlays(); S.ai = createAI(S.lvl, (Math.random() * 1e9) | 0); beginMatch(S.p1, S.p2); }
});
function updateWait() {
  if (S.mode !== 'online') { $('#res-wait').textContent = ''; return; }
  $('#res-wait').textContent = S.again[S.me] && !S.again[1 - S.me] ? 'Esperando o amigo aceitar a revanche…' : (S.again[1 - S.me] ? 'O amigo quer revanche!' : '');
}

/* ---------- laço principal ---------- */
let raf = 0, last = 0, acc = 0, hiddenTimer = 0;
function startLoop() { stopLoop(); S.running = true; last = performance.now(); acc = 0; raf = requestAnimationFrame(frame); hostBackground(); }
function stopLoop() { S.running = false; cancelAnimationFrame(raf); clearInterval(hiddenTimer); hiddenTimer = 0; }
function hostBackground() {
  // quem hospeda a sala continua simulando mesmo com a aba em segundo plano
  clearInterval(hiddenTimer); hiddenTimer = 0;
  if (S.running && document.hidden && S.mode === 'online' && S.me === 0) {
    hiddenTimer = setInterval(() => { let n = 0; const now = performance.now(); acc += Math.min(2, (now - last) / 1000); last = now; while (acc >= 1 / FPS && n++ < 120) { tick(); acc -= 1 / FPS; } }, 16);
  } else last = performance.now();
}
document.addEventListener('visibilitychange', hostBackground);

function frame(now) {
  if (!S.running) return;
  raf = requestAnimationFrame(frame);
  let dt = (now - last) / 1000; last = now; if (dt > 0.25) dt = 0.25;
  if (S.mode === 'online' && S.me === 1) { guestFrame(dt); }
  else if (!S.paused) { acc += dt; let n = 0; while (acc >= 1 / FPS && n++ < 8) { tick(); acc -= 1 / FPS; } }
  render(dt);
}

function tick() {
  const M = S.M; if (!M) return;
  let inputs;
  if (S.mode === 'cpu') inputs = [local.take(), S.ai(M, 1)];
  else inputs = [local.take(), takeRemote()];
  step(M, inputs);
  const ev = M.events; M.events = [];
  handleEvents(ev);
  if (S.mode === 'online') S.net && S.net.sendGame({ s: snapshot(M), e: ev });
}

// convidado: manda o controle a ~60/s e desenha o estado que chega
let gAcc = 0;
function guestFrame(dt) {
  gAcc += dt;
  if (gAcc >= 1 / 60) {
    gAcc = 0; const h = local.held;
    S.net && S.net.sendGame({ q: ++local.seq, h: (h.l ? 1 : 0) | (h.r ? 2 : 0) | (h.block ? 4 : 0), j: local.j, s: local.s, m: local.m });
  }
  const M = S.M; if (!M) return;
  for (const f of M.f) if (f.tx !== undefined) f.x += (f.tx - f.x) * Math.min(1, dt * 22);
}
function onGame(d) {
  if (!S.M) return;
  if (S.net.role === 'host') {
    if (d.q === undefined || d.q <= (remote.q || 0)) return;
    remote.q = d.q;
    remote.held = { l: d.h & 1, r: (d.h >> 1) & 1, block: (d.h >> 2) & 1 }; remote.j = d.j; remote.s = d.s; remote.m = d.m;
  } else if (d.s) {
    if (d.s.fr <= (S.lastFr || 0) && S.M.phase !== 'intro') { if (d.s.fr < (S.lastFr || 0) - 600) S.lastFr = 0; else return; }
    S.lastFr = d.s.fr;
    applySnapshot(S.M, d.s); handleEvents(d.e || []);
  }
}

/* ---------- eventos: som e efeitos ---------- */
function handleEvents(ev) {
  for (const e of ev) {
    switch (e.type) {
      case 'round': fx.banner(`Round ${e.n}`, 90); sfx.bell(); refBot.play('signal'); break;
      case 'fight': fx.banner('Luta!', 50, C.pink); break;
      case 'hit': sfx.hit(e.strong); fx.spark(e.x, e.strong); if (e.strong) fx.shake(7); break;
      case 'block': sfx.block(); fx.spark(e.x, false, true); break;
      case 'knockdown': sfx.ko(); fx.shake(14); fx.banner(e.kd > 1 ? `Caiu de novo!` : 'Derrubou!', 80, C.pink); refBot.play('react', 34); break;
      case 'count': sfx.count(e.n); fx.count(e.n); break;
      case 'getup': sfx.getup(); fx.banner('Levantou!', 60); break;
      case 'bell': sfx.bell(); fx.banner('Fim do round', 120); refBot.play('break'); break;
      case 'over': onOver(e); break;
    }
  }
}
function onOver(e) {
  sfx.bell(); refBot.play(e.winner >= 0 ? 'win' : 'idle');
  const M = S.M;
  fx.banner(e.reason === 'Nocaute' ? 'Nocaute!' : e.reason === 'Empate' ? 'Empate!' : 'Decisão', 150, C.pink);
  if (S.resultShown) return; S.resultShown = true;
  const w = e.winner, wcid = w >= 0 ? M.f[w].cid : null;
  const canFat = e.reason === 'Nocaute' && wcid && (S.fatList || []).includes(wcid);
  S.lastOver = e;
  if (canFat) {
    const mine = S.mode === 'cpu' ? w === 0 : w === S.me;
    loadFat(wcid);
    S.fatWait = setTimeout(() => {
      if (!S.M || S.M !== M || S.fat) return;
      if (mine) { $('#btn-fatal').hidden = false; S.fatOffer = setTimeout(() => { $('#btn-fatal').hidden = true; if (!S.fat) showResult(e, M); }, 6000); }
      else S.fatOffer = setTimeout(() => { if (!S.fat) showResult(e, M); }, 6400); // o outro jogador pode estar escolhendo o fatality
    }, 1500);
    return;
  }
  setTimeout(() => showResult(e, M), e.reason === 'Nocaute' ? 2600 : 1800);
}
function showResult(e, M) {
  if (!S.M || S.M !== M || !$('#o-result').hidden) return;
  $('#btn-fatal').hidden = true;
  const w = e.winner, name = w >= 0 ? S.chars[M.f[w].cid].name : '';
  $('#res-img').src = w >= 0 ? `assets/chars/${M.f[w].cid}/full.webp` : `assets/chars/${M.f[0].cid}/full.webp`;
  $('#res-img').alt = name;
  let title;
  if (w < 0) title = 'Empate';
  else if (S.mode === 'cpu') title = w === 0 ? 'Você venceu!' : 'Você perdeu';
  else title = w === S.me ? 'Você venceu!' : 'Você perdeu';
  $('#res-title').textContent = title;
  $('#res-sub').textContent = w < 0 ? 'Ninguém levou essa. Bora de novo?' : `${name} venceu por ${S.fatDone ? 'FATALITY' : e.reason.toLowerCase()}.`;
  updateWait(); $('#o-result').hidden = false; $('#btn-again').focus();
}

/* ---------- fatality ---------- */
const fatCache = {};
function loadFat(cid) {
  if (!fatCache[cid]) fatCache[cid] = Promise.all([
    fetch(`assets/fatality/${cid}/data.json?v=23`, { cache: 'no-cache' }).then(r => r.json()),
    loadImg(`assets/fatality/${cid}/sheet.webp?v=23`),
  ]);
  return fatCache[cid];
}
async function startFatality(fromNet) {
  const M = S.M, e = S.lastOver; if (!M || !e || S.fat || e.winner < 0) return;
  clearTimeout(S.fatOffer); clearTimeout(S.fatWait); $('#btn-fatal').hidden = true;
  if (!fromNet && S.mode === 'online') S.net && S.net.send({ t: 'fatal' });
  const w = e.winner, cid = M.f[w].cid;
  const [data, img] = await loadFat(cid);
  if (S.M !== M) return;
  const W1 = M.f[w], L = M.f[1 - w];
  let face = L.x >= W1.x ? 1 : -1;
  // posições: o alvo fica exatamente onde o fogo alcança, dentro do ringue
  let wx = W1.x, lx = wx + face * data.gap;
  if (lx > W - 70) { wx -= lx - (W - 70); lx = W - 70; } if (lx < 70) { wx += 70 - lx; lx = 70; }
  if (data.reach) { // a cena inteira (carro chegando e parado) tem que caber no ringue
    const lo = data.back - 20, hi = W + 30 - data.reach;
    wx = face > 0 ? Math.min(Math.max(wx, lo), hi) : Math.max(Math.min(wx, W - lo), W - hi);
    lx = wx + face * data.gap;
  }
  S.fat = { data, img, w, cid, face, wx, lx, t: 0, step: -1, M, e };
  S.fatDone = false;
}
$('#btn-fatal').addEventListener('click', () => startFatality(false));
addEventListener('keydown', e => { if (!$('#btn-fatal').hidden && (e.code === 'KeyF' || e.code === 'Enter' || e.code === 'KeyK')) { e.preventDefault(); startFatality(false); } });

function fatSfx(name) {
  switch (name) {
    case 'mask': tone(180, .25, 'sawtooth', .12, .6); break;
    case 'swirl': noise(.9, .35, 1200); tone(220, .9, 'sine', .25, 3); break;
    case 'laugh': [0, 130, 260, 390].forEach((d, i) => setTimeout(() => tone(520 + i * 60, .09, 'square', .09), d)); break;
    case 'inhale': noise(.7, .25, 700); break;
    case 'fire': noise(1.6, .8, 900); tone(90, 1.4, 'sawtooth', .25, .5); break;
    case 'guns': for (let k = 0; k < 8; k++) setTimeout(() => { noise(.07, .7, 3500); tone(140, .06, 'square', .2, .5); }, k * 85); break;
    case 'pull': tone(200, .5, 'sawtooth', .2, .4); noise(.4, .4, 1500); setTimeout(() => tone(700, .1, 'sine', .3, 2), 380); break;
    case 'roar': tone(60, 1.2, 'sawtooth', .45, .6); noise(1, .6, 700); break;
    case 'kiss': tone(900, .12, 'sine', .2, 1.6); setTimeout(() => tone(1300, .1, 'sine', .15), 120); break;
    case 'sizzle': noise(1.4, .45, 5000); noise(1.4, .2, 800); break;
    case 'zap': for (let k = 0; k < 6; k++) setTimeout(() => { tone(1800 + Math.random() * 1200, .05, 'square', .15); noise(.05, .4, 7000); }, k * 55); break;
    case 'grow': tone(90, .9, 'sawtooth', .25, 3); noise(.8, .4, 900); break;
    case 'bip': tone(1800, .08, 'square', .12); setTimeout(() => tone(1800, .08, 'square', .12), 160); break;
    case 'engine': tone(70, .8, 'sawtooth', .3, 2.2); noise(.6, .3, 600); break;
    case 'crash': noise(.6, 1, 2500); tone(60, .6, 'square', .4, .4); break;
    case 'skid': noise(1, .5, 3000); tone(900, .9, 'triangle', .1, .6); break;
    case 'oxente': tone(300, .5, 'sawtooth', .3, 1.8); setTimeout(() => tone(420, .6, 'sawtooth', .3, .6), 180); noise(.5, .3, 2500); break;
    case 'swing': noise(.25, .6, 4000); break;
    case 'slice': noise(.18, .8, 6000); tone(1400, .15, 'square', .15, .3); break;
    case 'pop': tone(600, .12, 'sine', .3, 2.5); break;
    case 'cig': for (let k = 0; k < 6; k++) setTimeout(() => noise(.08, .3, 5000), k * 60); break;
    case 'fatality': tone(110, 1.6, 'sawtooth', .35, .5); setTimeout(() => tone(82, 1.8, 'square', .25, .6), 250); noise(.4, .5, 400); break;
  }
}

function drawFatality(dt) {
  const F = S.fat, D = F.data, M = F.M;
  F.t += dt * 60;
  // qual etapa
  let acc = 0, idx = 0;
  for (idx = 0; idx < D.steps.length; idx++) { if (F.t < acc + D.steps[idx].d) break; acc += D.steps[idx].d; }
  const done = idx >= D.steps.length;
  if (done) idx = D.steps.length - 1;
  const st = D.steps[idx], lt = F.t - acc;
  if (idx !== F.step) {
    F.step = idx; if (st.sfx) fatSfx(st.sfx); if (st.shake) fx.shake(st.shake);
    if (st.flash) F.flash = { col: st.flash, a: 1 };
  }
  // escurece a arena
  ctx.fillStyle = 'rgba(10,0,0,.5)'; ctx.fillRect(0, 0, VW, VH);
  if (st.glow) { const g = ctx.createRadialGradient(OX + F.lx * SCALE, GY - 120, 20, OX + F.lx * SCALE, GY - 120, 420); g.addColorStop(0, 'rgba(255,122,26,.45)'); g.addColorStop(1, 'rgba(255,122,26,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, VW, VH); }
  const CW = D.cw || D.cell, CH = D.ch || D.cell, AX = D.ax !== undefined ? D.ax : CW / 2;
  const drawFat = (name, x, flip, k = 1) => {
    const xy = D.frames[name]; ctx.save(); ctx.translate(OX + x * SCALE, GY); ctx.scale(flip * SCALE * k, SCALE * k);
    ctx.drawImage(F.img, xy[0], xy[1], CW, CH, -AX, -D.base, CW, CH); ctx.restore();
  };
  // adversário
  const L = M.f[1 - F.w], ch = S.chars[L.cid], limg = F.w === 0 ? S.imgB : S.imgA;
  if (st.foe === 'dizzy') {
    const xy = ch.frames.hurt_0 || ch.frames.idle_0, sway = Math.sin(F.t / 9) * 4;
    ctx.fillStyle = 'rgba(0,0,0,.38)'; ctx.beginPath(); ctx.ellipse(OX + F.lx * SCALE, GY + 2, 62, 12, 0, 0, 7); ctx.fill();
    ctx.save(); ctx.translate(OX + F.lx * SCALE + sway, GY); ctx.scale(-F.face * SCALE, SCALE);
    ctx.drawImage(limg, xy[0], xy[1], ch.cell, ch.cell, -ch.cell / 2, -ch.base, ch.cell, ch.cell); ctx.restore();
    // estrelinhas de tonto
    for (let k = 0; k < 3; k++) { const a = F.t / 14 + k * 2.1; ctx.fillStyle = C.paper; ctx.font = `900 22px ${FONT}`; ctx.textAlign = 'center'; ctx.fillText('★', OX + F.lx * SCALE + Math.cos(a) * 34, GY - 300 + Math.sin(a) * 9); }
  }
  const drawFx = () => {
    if (!st.fx) return;
    const flick = st.fx === 'burn' ? 1 + Math.sin(F.t / 2.3) * .025 : 1;
    const fxx = F.lx + F.face * (st.fxdx || 0);
    ctx.save(); ctx.translate(OX + fxx * SCALE, GY); ctx.scale(F.face * SCALE * flick, SCALE * (2 - flick));
    const xy = D.frames[st.fx]; ctx.drawImage(F.img, xy[0], xy[1], CW, CH, -AX, -D.base, CW, CH); ctx.restore();
    if (st.fx === 'burn' && Math.random() < .6) fx.parts.push({ x: OX + F.lx * SCALE + (Math.random() - .5) * 90, y: GY - 60 - Math.random() * 200, vx: (Math.random() - .5) * 2, vy: -2 - Math.random() * 3, life: .8, col: Math.random() < .5 ? '#ffb020' : '#ff4a1a', w: 4 });
  };
  if (!st.fxTop) drawFx();
  // vencedor
  const bob = st.me === 'party' ? Math.abs(Math.sin(F.t / 8)) * -10 : 0;
  const pop = st.pop && lt < 10 ? 1 + (10 - lt) / 10 * .12 : 1;
  const dx = st.dx ? st.dx[0] + (st.dx[1] - st.dx[0]) * Math.min(1, lt / st.d) : 0;
  if (!st.dx) { ctx.fillStyle = 'rgba(0,0,0,.38)'; ctx.beginPath(); ctx.ellipse(OX + F.wx * SCALE, GY + 2, 62, 12, 0, 0, 7); ctx.fill(); }
  if (st.also) drawFat(st.also.f, F.wx + F.face * st.also.dx, F.face);
  ctx.save(); ctx.translate(0, bob); drawFat(st.me, F.wx + F.face * dx, F.face, pop); ctx.restore();
  if (st.fxTop) drawFx();
  if (st.proj) { // objeto voando do vencedor até o alvo
    const k = Math.min(1, lt / st.d), px = st.proj.a + (st.proj.b - st.proj.a) * k;
    const spin = st.proj.f === 'spinheart' ? 1 + Math.sin(F.t / 3) * .06 : 1;
    drawFat(st.proj.f, F.wx + F.face * px, F.face, spin);
  }
  if (st.slash) { // rastro do golpe
    ctx.save(); ctx.translate(OX + F.wx * SCALE, GY - 150 * SCALE); ctx.scale(F.face, 1);
    ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineCap = 'round';
    for (let k = 0; k < 3; k++) { ctx.lineWidth = 14 - k * 4; ctx.beginPath(); ctx.arc(40, 0, 150 + k * 16, -1.1 + lt * .05, .9); ctx.stroke(); }
    ctx.restore();
  }
  if (st.spray) { // cigarros voando
    for (let k = 0; k < 2; k++) fx.parts.push({ x: OX + (F.wx + F.face * 70) * SCALE, y: GY - (150 + Math.random() * 40) * SCALE, vx: F.face * (11 + Math.random() * 6), vy: (Math.random() - .6) * 2, life: .7, col: Math.random() < .5 ? '#ff7a1a' : '#fff4d6', w: 5 });
  }
  // clarão
  if (F.flash) { ctx.globalAlpha = F.flash.a * .55; ctx.fillStyle = F.flash.col; ctx.fillRect(0, 0, VW, VH); ctx.globalAlpha = 1; F.flash.a -= dt * 2.2; if (F.flash.a <= 0) F.flash = null; }
  // letreiro
  if (st.title) {
    const p = Math.min(1, lt / 14), s = 2.4 - p * 1.4;
    ctx.save(); ctx.translate(VW / 2, 250); ctx.scale(s, s); ctx.rotate(-.03); ctx.textAlign = 'center';
    ctx.font = `900 150px ${FONT}`; ctx.lineWidth = 16; ctx.strokeStyle = C.ink; ctx.strokeText('FATALITY', 0, 0);
    const g = ctx.createLinearGradient(0, -110, 0, 0); g.addColorStop(0, '#ff5a3a'); g.addColorStop(1, '#a5000f'); ctx.fillStyle = g; ctx.fillText('FATALITY', 0, 0);
    ctx.font = `900 34px ${FONT}`; ctx.lineWidth = 8; const nm = S.chars[F.cid].name.toUpperCase() + ' VENCE';
    ctx.strokeText(nm, 0, 52); ctx.fillStyle = C.white; ctx.fillText(nm, 0, 52); ctx.restore();
  }
  if (done && !F.ended) { F.ended = true; S.fatDone = true; setTimeout(() => showResult(F.e, M), 600); }
}

/* ---------- juiz ---------- */
const refBot = {
  x: W / 2, anim: 'idle', t: 0, hold: 0, face: 1,
  reset() { this.x = W / 2; this.anim = 'idle'; this.t = 0; this.hold = 0; },
  play(a, hold = 0) { this.anim = a; this.t = 0; this.hold = hold; },
  update(M, dt) {
    this.t += dt;
    const [a, b] = M.f;
    const down = M.f.findIndex(f => f.state === 'down');
    // fica no fundo, do lado onde há mais espaço, para não sumir atrás dos lutadores
    const mid = (a.x + b.x) / 2, side = mid < W / 2 ? 1 : -1;
    let tx = mid + side * (Math.abs(a.x - b.x) / 2 + 95);
    if (this.anim === 'react' && this.t * 60 > this.hold) this.anim = down >= 0 ? 'count' : 'idle';
    if (down >= 0) {
      const f = M.f[down], dir = f.x < W / 2 ? 1 : -1;
      tx = f.x + dir * 120; this.face = -dir;
      if (this.anim !== 'react') this.anim = f.count > 0 ? 'count' : 'stopwatch';
    } else {
      if (this.anim === 'count' || this.anim === 'stopwatch') this.anim = 'idle';
      if (this.anim === 'signal' && this.t > 2.4) this.anim = 'idle';
      if (this.anim === 'break' && M.phase !== 'break' && this.t > 1) this.anim = 'idle';
      this.face = -side;
      if (M.phase === 'over' && M.winner >= 0) { this.anim = 'win'; this.face = M.f[M.winner].x > this.x ? 1 : -1; }
    }
    this.x += (Math.max(70, Math.min(W - 70, tx)) - this.x) * Math.min(1, dt * 3);
  },
};

/* ---------- efeitos ---------- */
const fx = {
  parts: [], banners: [], shakeA: 0, countN: 0, countT: 0, trail: [100, 100],
  reset() { this.parts = []; this.banners = []; this.shakeA = 0; this.countN = 0; this.trail = [100, 100]; },
  spark(x, strong, blocked) {
    const sx = OX + x * SCALE, sy = GY - 205 - Math.random() * 30;
    const n = strong ? 16 : 9;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = (strong ? 7 : 4.5) * (0.5 + Math.random());
      this.parts.push({ x: sx, y: sy, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, col: blocked ? '#9fd0ff' : (i % 3 ? C.paper : C.white), w: strong ? 5 : 3 });
    }
    this.parts.push({ ring: 1, x: sx, y: sy, life: 1, r: strong ? 46 : 26, col: blocked ? '#9fd0ff' : C.paper });
  },
  shake(a) { this.shakeA = Math.max(this.shakeA, a); },
  banner(text, frames, col) { this.banners = [{ text, life: frames / 60, max: frames / 60, col: col || C.paper }]; },
  count(n) { this.countN = n; this.countT = 0.85; },
};

/* ---------- sons (gerados na hora, sem arquivos) ---------- */
let actx = null, muted = false;
try { muted = localStorage.getItem('rf-mute') === '1'; } catch (_) {}
$('#btn-sound').classList.toggle('off', muted);
$('#btn-sound').addEventListener('click', () => { muted = !muted; $('#btn-sound').classList.toggle('off', muted); $('#btn-sound').setAttribute('aria-label', muted ? 'Som desligado' : 'Som ligado'); try { localStorage.setItem('rf-mute', muted ? '1' : '0'); } catch (_) {} });
function ac() {
  if (muted) return null;
  if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (_) { return null; } }
  if (actx.state === 'suspended') actx.resume();
  return actx;
}
addEventListener('pointerdown', () => ac(), { once: true });
function tone(f, d, type = 'sine', vol = .2, slide = 0) {
  const a = ac(); if (!a) return; const t = a.currentTime;
  const o = a.createOscillator(), g = a.createGain(); o.type = type; o.frequency.setValueAtTime(f, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, f * slide), t + d);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + d);
  o.connect(g).connect(a.destination); o.start(t); o.stop(t + d + .02);
}
let noiseBuf = null;
function noise(d, vol, freq) {
  const a = ac(); if (!a) return; const t = a.currentTime;
  if (!noiseBuf) { noiseBuf = a.createBuffer(1, a.sampleRate * .4, a.sampleRate); const ch = noiseBuf.getChannelData(0); for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1; }
  const s = a.createBufferSource(); s.buffer = noiseBuf; const f = a.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq;
  const g = a.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + d);
  s.connect(f).connect(g).connect(a.destination); s.start(t); s.stop(t + d);
}
const sfx = {
  ui() { tone(520, .06, 'square', .05); },
  hit(strong) { noise(strong ? .22 : .12, strong ? .7 : .45, strong ? 900 : 1600); tone(strong ? 90 : 140, strong ? .25 : .12, 'sine', .5, .5); },
  block() { noise(.06, .3, 3500); tone(900, .05, 'triangle', .12); },
  bell() { tone(1320, 1.2, 'sine', .18); tone(1980, .9, 'sine', .08); setTimeout(() => tone(1320, 1, 'sine', .15), 180); },
  ko() { tone(70, .9, 'sine', .7, .4); noise(.5, .6, 500); },
  count(n) { tone(n >= 8 ? 880 : 660, .12, 'square', .08); },
  getup() { tone(392, .1, 'square', .08); setTimeout(() => tone(523, .1, 'square', .08), 90); setTimeout(() => tone(784, .16, 'square', .08), 180); },
};

/* ---------- renderização ---------- */
const cv = $('#cv'), ctx = cv.getContext('2d', { alpha: false });
let K = 1, bg = null, fgRopes = null;
function resize() {
  const ww = innerWidth, wh = innerHeight, portrait = touchMode && wh > ww;
  let w = Math.min(ww, wh * 16 / 9), h = w * 9 / 16;
  const dpr = Math.min(devicePixelRatio || 1, ww * wh > 1.2e6 ? 1.5 : 2);
  cv.style.width = w + 'px'; cv.style.height = h + 'px';
  // celular em pé: luta em cima, controles embaixo
  if (portrait) { cv.style.top = 'calc(env(safe-area-inset-top, 0px) + 64px)'; cv.style.transform = 'translateX(-50%)'; }
  else { cv.style.top = '50%'; cv.style.transform = 'translate(-50%,-50%)'; }
  $('#s-fight').classList.toggle('portrait', portrait);
  cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  K = cv.width / VW;
  bg = makeLayer(drawBackground); fgRopes = makeLayer(drawFrontRopes);
  const tip = $('#rotate'); tip.hidden = !portrait;
  clearTimeout(resize.t); if (portrait) resize.t = setTimeout(() => { tip.hidden = true; }, 5000);
}
addEventListener('resize', () => { if ($('#s-fight').classList.contains('active')) resize(); });
function makeLayer(fn) { const c = document.createElement('canvas'); c.width = cv.width; c.height = cv.height; const x = c.getContext('2d'); x.setTransform(K, 0, 0, K, 0, 0); fn(x); return c; }

function drawBackground(g) {
  // céu de noite sobre a laje
  let gr = g.createLinearGradient(0, 0, 0, 460); gr.addColorStop(0, '#0a0d2c'); gr.addColorStop(.7, '#2b1552'); gr.addColorStop(1, '#5a1f5e');
  g.fillStyle = gr; g.fillRect(0, 0, VW, 470);
  // morro com casinhas
  g.fillStyle = '#1a1033'; g.beginPath(); g.moveTo(0, 360); g.quadraticCurveTo(300, 250, 640, 330); g.quadraticCurveTo(980, 400, 1280, 300); g.lineTo(1280, 470); g.lineTo(0, 470); g.fill();
  let seed = 7; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 140; i++) {
    const x = r() * VW, base = 330 + Math.sin(x / 210) * 40 + r() * 80, w = 18 + r() * 34, h = 14 + r() * 28;
    g.fillStyle = ['#241645', '#2c1a52', '#1f1340'][i % 3]; g.fillRect(x, base, w, h);
    if (r() < .55) { g.fillStyle = r() < .8 ? '#ffcf5a' : '#7fd7ff'; g.globalAlpha = .55 + r() * .45; g.fillRect(x + 4 + r() * (w - 10), base + 4, 4, 5); g.globalAlpha = 1; }
  }
  // prédios da frente
  for (let i = 0; i < 14; i++) {
    const x = i * 96 - 20 + r() * 30, w = 70 + r() * 50, h = 70 + r() * 90;
    g.fillStyle = '#120b26'; g.fillRect(x, 470 - h, w, h);
    for (let wy = 470 - h + 10; wy < 460; wy += 16) for (let wx = x + 8; wx < x + w - 10; wx += 14) if (r() < .3) { g.fillStyle = r() < .85 ? 'rgba(255,207,90,.75)' : 'rgba(127,215,255,.7)'; g.fillRect(wx, wy, 6, 7); }
  }
  // varal de lâmpadas
  for (const [y0, sag] of [[40, 70], [96, 60]]) {
    g.strokeStyle = '#05050c'; g.lineWidth = 2; g.beginPath(); g.moveTo(-10, y0); g.quadraticCurveTo(VW / 2, y0 + sag * 2, VW + 10, y0); g.stroke();
    for (let i = 0; i <= 26; i++) {
      const t = i / 26, x = -10 + t * (VW + 20), y = (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * (y0 + sag * 2) + t * t * y0;
      const glow = g.createRadialGradient(x, y + 8, 0, x, y + 8, 26); glow.addColorStop(0, 'rgba(255,214,120,.55)'); glow.addColorStop(1, 'rgba(255,214,120,0)');
      g.fillStyle = glow; g.fillRect(x - 26, y - 18, 52, 52);
      g.fillStyle = ['#ffe27a', '#ff8fc0', '#9ee7ff', '#ffe27a'][i % 4]; g.beginPath(); g.ellipse(x, y + 8, 5, 7, 0, 0, 7); g.fill();
    }
  }
  // chão da laje
  gr = g.createLinearGradient(0, 470, 0, VH); gr.addColorStop(0, '#3b3446'); gr.addColorStop(1, '#221d2a'); g.fillStyle = gr; g.fillRect(0, 470, VW, VH - 470);
  // lona do ringue
  g.fillStyle = '#2440c8'; g.beginPath(); g.moveTo(70, 500); g.lineTo(VW - 70, 500); g.lineTo(VW - 10, 650); g.lineTo(10, 650); g.closePath(); g.fill();
  gr = g.createLinearGradient(0, 500, 0, 650); gr.addColorStop(0, 'rgba(0,0,0,.25)'); gr.addColorStop(1, 'rgba(255,255,255,.07)'); g.fillStyle = gr; g.fill();
  g.save(); g.globalAlpha = .13; g.fillStyle = C.paper; g.font = `900 112px ${FONT}`; g.textAlign = 'center'; g.setTransform(K, 0, 0, K * .42, 0, 0);
  g.fillText('RESENHA', VW / 2, 600 / .42 - 20); g.restore(); g.setTransform(K, 0, 0, K, 0, 0);
  // saia do ringue
  g.fillStyle = C.pink; g.fillRect(10, 650, VW - 20, 56);
  g.fillStyle = C.ink; g.fillRect(10, 650, VW - 20, 5);
  g.font = `900 38px ${FONT}`; g.textAlign = 'center'; g.fillStyle = C.white; g.fillText('RESENHA FIGHTER', VW / 2, 694);
  g.fillStyle = C.paper; g.font = `800 22px ${FONT}`; g.fillText('NA LAJE', 160, 688); g.fillText('SEM CHORO', VW - 160, 688);
  // postes e cordas de trás
  for (const x of [70, VW - 70]) { g.fillStyle = '#d9d9e6'; g.fillRect(x - 6, 330, 12, 172); g.fillStyle = C.paper; g.fillRect(x - 9, 326, 18, 22); }
  const ropes = [[350, C.white], [395, C.pink], [440, C.paper]];
  for (const [y, col] of ropes) { g.strokeStyle = col; g.globalAlpha = .55; g.lineWidth = 4; g.beginPath(); g.moveTo(70, y); g.lineTo(VW - 70, y); g.stroke(); }
  g.globalAlpha = 1;
}
function drawFrontRopes(g) {
  for (const x of [10, VW - 10]) { g.fillStyle = '#e8e8f2'; g.fillRect(x - 8, 460, 16, 192); g.fillStyle = C.pink; g.fillRect(x - 11, 454, 22, 26); }
  const ropes = [[492, C.white], [548, C.pink], [604, C.paper]];
  for (const [y, col] of ropes) {
    g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 7; g.beginPath(); g.moveTo(10, y + 3); g.quadraticCurveTo(VW / 2, y + 12, VW - 10, y + 3); g.stroke();
    g.strokeStyle = col; g.lineWidth = 5; g.beginPath(); g.moveTo(10, y); g.quadraticCurveTo(VW / 2, y + 9, VW - 10, y); g.stroke();
  }
}

// escolhe o quadro do sprite conforme o estado do lutador
function frameOf(ch, f, M) {
  const A = ch.anims, at = (anim, t) => { const a = A[anim]; if (!a) return 'idle_0'; const i = Math.floor(t * a.fps / 60); return a.f[i % a.f.length]; };
  const hold = (anim, t) => { const a = A[anim]; const i = Math.min(a.f.length - 1, Math.floor(t * a.fps / 60)); return a.f[i]; };
  switch (f.state) {
    case 'idle': return at('idle', M.frame + (f === M.f[1] ? 23 : 0));
    case 'walk': return at(f.walk > 0 ? 'walk_fwd' : 'walk_back', f.t);
    case 'jab': case 'strong': {
      const mv = MOVES[f.move || f.state], seg = f.state === 'jab' ? ch.jabSeg : ch.strongSeg, su = mv.startup + (f.slow || 0);
      if (f.t <= su) { const L = seg.pre.length ? seg.pre : ['idle_0']; return L[Math.min(L.length - 1, Math.floor(f.t / su * L.length))]; }
      if (f.t <= su + mv.active) { const L = seg.act; return L[Math.min(L.length - 1, Math.floor((f.t - su) / mv.active * L.length))]; }
      const L = seg.post.length ? seg.post : seg.act; const r = (f.t - su - mv.active) / mv.recovery; return L[Math.min(L.length - 1, Math.floor(r * L.length))];
    }
    case 'block': return 'block_0';
    case 'blockhit': return f.t < 8 ? 'block_hit_0' : 'block_0';
    case 'hurt': return 'hurt_0';
    case 'down': return hold('knockdown', f.t);
    case 'getup': return hold('get_up', f.t);
    case 'ko': return hold('knockdown', f.t + 40);
  }
  return 'idle_0';
}

function drawFighter(M, i) {
  const f = M.f[i], ch = S.chars[f.cid], img = i === 0 ? S.imgA : S.imgB;
  const name = frameOf(ch, f, M), xy = ch.frames[name] || ch.frames.idle_0;
  const sx = OX + f.x * SCALE; let ox = 0;
  if (f.state === 'hurt') ox = (f.t % 4 < 2 ? -3 : 3);
  ctx.fillStyle = 'rgba(0,0,0,.38)'; ctx.beginPath(); ctx.ellipse(sx, GY + 2, 62, 12, 0, 0, 7); ctx.fill();
  ctx.save(); ctx.translate(sx + ox, GY); ctx.scale(f.face * SCALE, SCALE);
  ctx.drawImage(img, xy[0], xy[1], ch.cell, ch.cell, -ch.cell / 2, -ch.base, ch.cell, ch.cell);
  ctx.restore();
}

function drawRef(M) {
  if (!S.refSheet) return;
  const R = S.ref, a = R.anims[refBot.anim] || R.anims.idle, i = Math.floor(refBot.t * a.fps) % a.f.length;
  const xy = R.frames[a.f[a.f.length === 1 ? 0 : i]], s = SCALE * 0.84, sx = OX + refBot.x * SCALE, gy = GY - 34;
  ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.beginPath(); ctx.ellipse(sx, gy + 2, 48, 9, 0, 0, 7); ctx.fill();
  ctx.save(); ctx.translate(sx, gy); ctx.scale(refBot.face * s, s); ctx.globalAlpha = .96;
  ctx.drawImage(S.refSheet, xy[0], xy[1], R.cell, R.cell, -R.cell / 2, -R.base, R.cell, R.cell); ctx.restore();
}

const portraits = {};
function portrait(id) { if (!portraits[id]) { const i = new Image(); i.src = `assets/chars/${id}/portrait.webp`; portraits[id] = i; } return portraits[id]; }

function drawHUD(M, dt) {
  const bw = 430, by = 34;
  for (let i = 0; i < 2; i++) {
    const f = M.f[i], ch = S.chars[f.cid], L = i === 0;
    const px = L ? 26 : VW - 26 - 92, bx = L ? 132 : VW - 132 - bw;
    // retrato colado
    ctx.save(); ctx.translate(px + 46, by + 40); ctx.rotate(L ? -.05 : .05);
    ctx.fillStyle = L ? C.white : C.pink; ctx.fillRect(-48, -48, 96, 96);
    const p = portrait(f.cid); if (p.complete) ctx.drawImage(p, -43, -43, 86, 86);
    ctx.restore();
    // vida
    fx.trail[i] = Math.max(f.hp, fx.trail[i] - dt * 22);
    ctx.fillStyle = C.ink; ctx.fillRect(bx - 4, by - 4, bw + 8, 38);
    ctx.fillStyle = '#3a0d1c'; ctx.fillRect(bx, by, bw, 30);
    const tw = bw * fx.trail[i] / 100, hw = bw * f.hp / 100;
    ctx.fillStyle = C.white; L ? ctx.fillRect(bx + bw - tw, by, tw, 30) : ctx.fillRect(bx, by, tw, 30);
    ctx.fillStyle = f.hp > 35 ? C.paper : (Math.floor(M.frame / 8) % 2 ? '#ff4b3a' : C.paper);
    L ? ctx.fillRect(bx + bw - hw, by, hw, 30) : ctx.fillRect(bx, by, hw, 30);
    if (f.regen) { // recuperando: brilho verde pulsando na ponta da barra
      ctx.globalAlpha = .55 + Math.sin(performance.now() / 160) * .3; ctx.fillStyle = '#3dff8a';
      L ? ctx.fillRect(bx + bw - hw, by, Math.min(hw, 14), 30) : ctx.fillRect(bx + hw - Math.min(hw, 14), by, Math.min(hw, 14), 30);
      ctx.globalAlpha = 1; ctx.font = `900 22px ${FONT}`; ctx.textAlign = L ? 'right' : 'left'; ctx.fillStyle = '#3dff8a';
      ctx.fillText('+', L ? bx + bw - hw - 4 : bx + hw + 4, by + 23);
    }
    // fôlego
    ctx.fillStyle = C.ink; ctx.fillRect(bx - 4, by + 36, bw * .62 + 8, 14);
    ctx.fillStyle = f.st < 20 ? '#ff4b3a' : '#4fd2ff'; const sw = bw * .62 * f.st / 100;
    L ? ctx.fillRect(bx + bw - bw * .62, by + 39, sw, 8) : ctx.fillRect(bx, by + 39, sw, 8);
    // nome e quedas
    ctx.font = `900 30px ${FONT}`; ctx.textAlign = L ? 'left' : 'right';
    const nx = L ? bx : bx + bw; ctx.lineWidth = 6; ctx.strokeStyle = C.ink; ctx.strokeText(ch.name.toUpperCase(), nx, by + 84); ctx.fillStyle = C.white; ctx.fillText(ch.name.toUpperCase(), nx, by + 84);
    for (let k = 0; k < f.kd; k++) { ctx.fillStyle = C.pink; ctx.strokeStyle = C.ink; ctx.lineWidth = 3; const kx = L ? bx + bw - 14 - k * 22 : bx + 14 + k * 22; ctx.beginPath(); ctx.arc(kx, by + 70, 8, 0, 7); ctx.fill(); ctx.stroke(); }
    if (S.mode === 'online' && i === S.me && M.phase !== 'over') {
      const sx = OX + f.x * SCALE; ctx.fillStyle = C.paper; ctx.strokeStyle = C.ink; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(sx - 12, GY - 300); ctx.lineTo(sx + 12, GY - 300); ctx.lineTo(sx, GY - 284); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.font = `900 22px ${FONT}`; ctx.textAlign = 'center'; ctx.strokeText('VOCÊ', sx, GY - 306); ctx.fillText('VOCÊ', sx, GY - 306);
    }
  }
  // relógio
  const secs = Math.ceil(M.timer / FPS);
  ctx.save(); ctx.translate(VW / 2, by + 30); ctx.rotate(-.03);
  ctx.fillStyle = C.ink; ctx.fillRect(-58, -36, 116, 84); ctx.fillStyle = C.paper; ctx.fillRect(-52, -30, 104, 72);
  ctx.fillStyle = C.ink; ctx.font = `900 56px ${FONT}`; ctx.textAlign = 'center'; ctx.fillText(String(Math.max(0, secs)), 0, 22);
  ctx.font = `900 18px ${FONT}`; ctx.fillStyle = C.white; ctx.fillText(`ROUND ${M.round}`, 0, 66);
  ctx.restore();
}

// termômetro para levantar
function drawThermo(M, i) {
  const f = M.f[i]; if (f.state !== 'down') return;
  const mine = S.mode === 'cpu' ? i === 0 : i === S.me;
  const need = getupNeed(f.kd), p = Math.min(1, f.mash / need);
  const big = mine, x = i === 0 ? (big ? 120 : 90) : (big ? VW - 120 : VW - 90);
  const tubeH = big ? 250 + Math.min(110, (f.kd - 1) * 36) : 170, top = 430 - tubeH, w = big ? 44 : 28;
  ctx.save();
  ctx.fillStyle = 'rgba(23,19,15,.85)'; ctx.fillRect(x - w / 2 - 10, top - 10, w + 20, tubeH + 20);
  ctx.beginPath(); ctx.arc(x, 438 + w * .3, w * .9, 0, 7); ctx.fill();
  ctx.fillStyle = '#2a1c2a'; ctx.fillRect(x - w / 2, top, w, tubeH);
  const fh = tubeH * p, hot = p > .75 ? C.paper : p > .4 ? '#ff8a2a' : '#ff3b4a';
  ctx.fillStyle = hot; ctx.fillRect(x - w / 2, top + tubeH - fh, w, fh + 2);
  ctx.beginPath(); ctx.arc(x, 438 + w * .3, w * .72, 0, 7); ctx.fillStyle = '#ff3b4a'; ctx.fill();
  ctx.strokeStyle = 'rgba(255,253,245,.35)'; ctx.lineWidth = 2;
  const ticks = Math.min(need, 40);
  for (let k = 1; k < ticks; k++) { const y = top + tubeH * (1 - k / ticks); ctx.beginPath(); ctx.moveTo(x - w / 2, y); ctx.lineTo(x - w / 2 + (k % 5 ? 8 : 16), y); ctx.stroke(); }
  ctx.fillStyle = C.white; ctx.fillRect(x - w / 2 - 10, top - 4, w + 20, 6);
  ctx.textAlign = 'center'; ctx.font = `900 ${big ? 24 : 18}px ${FONT}`; ctx.lineWidth = 5; ctx.strokeStyle = C.ink;
  ctx.strokeText('LEVANTA!', x, top - 14); ctx.fillStyle = C.paper; ctx.fillText('LEVANTA!', x, top - 14);
  ctx.font = `800 16px ${FONT}`; ctx.strokeText(`${f.kd}ª QUEDA`, x, 500 + w * .3); ctx.fillStyle = C.white; ctx.fillText(`${f.kd}ª QUEDA`, x, 500 + w * .3);
  ctx.restore();
  if (mine && f.count > 0) {
    const pulse = 1 + Math.sin(performance.now() / 70) * .04;
    ctx.save(); ctx.translate(VW / 2, 470); ctx.scale(pulse, pulse); ctx.textAlign = 'center';
    ctx.font = `900 64px ${FONT}`; ctx.lineWidth = 10; ctx.strokeStyle = C.ink; ctx.strokeText('LEVANTE-SE!', 0, 0); ctx.fillStyle = C.pink; ctx.fillText('LEVANTE-SE!', 0, 0);
    ctx.font = `800 24px ${FONT}`; ctx.lineWidth = 6; const tip = touchMode ? 'TOQUE SEM PARAR' : 'APERTE ESPAÇO, J OU K SEM PARAR';
    ctx.strokeText(tip, 0, 34); ctx.fillStyle = C.white; ctx.fillText(tip, 0, 34); ctx.restore();
  }
}

function drawFX(dt) {
  for (const p of fx.parts) {
    p.life -= dt * (p.ring ? 3.2 : 2.4);
    if (p.ring) { ctx.strokeStyle = p.col; ctx.globalAlpha = Math.max(0, p.life); ctx.lineWidth = 6 * p.life; ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (1.6 - p.life), 0, 7); ctx.stroke(); }
    else { p.x += p.vx; p.y += p.vy; p.vy += .25; ctx.strokeStyle = p.col; ctx.globalAlpha = Math.max(0, p.life); ctx.lineWidth = p.w; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 2.2, p.y - p.vy * 2.2); ctx.stroke(); }
  }
  ctx.globalAlpha = 1; fx.parts = fx.parts.filter(p => p.life > 0);
  // contagem do juiz
  if (fx.countT > 0) {
    fx.countT -= dt; const t = 1 - fx.countT / .85, s = 1 + (1 - t) * .6;
    ctx.save(); ctx.translate(VW / 2, 250); ctx.scale(s, s); ctx.globalAlpha = Math.min(1, fx.countT * 3); ctx.textAlign = 'center';
    ctx.font = `900 170px ${FONT}`; ctx.lineWidth = 14; ctx.strokeStyle = C.ink; ctx.strokeText(String(fx.countN), 0, 60);
    ctx.fillStyle = fx.countN >= 8 ? C.pink : C.white; ctx.fillText(String(fx.countN), 0, 60); ctx.restore();
  }
  for (const b of fx.banners) {
    b.life -= dt; const t = 1 - b.life / b.max, a = Math.min(1, b.life * 4, t * 8);
    ctx.save(); ctx.translate(VW / 2, 300); ctx.rotate(-.04); ctx.globalAlpha = Math.max(0, a);
    const s = t < .12 ? 1.5 - t * 4 : 1; ctx.scale(s, s);
    ctx.font = `900 120px ${FONT}`; ctx.textAlign = 'center'; const w = ctx.measureText(b.text.toUpperCase()).width;
    ctx.fillStyle = C.ink; ctx.fillRect(-w / 2 - 26, -98, w + 52, 124);
    ctx.fillStyle = b.col; ctx.fillText(b.text.toUpperCase(), 0, 4); ctx.restore();
  }
  fx.banners = fx.banners.filter(b => b.life > 0);
}

function render(dt) {
  const M = S.M; if (!M || !bg) return;
  refBot.update(M, dt);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  let sh = 0; if (fx.shakeA > .3) { sh = fx.shakeA; fx.shakeA *= Math.pow(.02, dt); } else fx.shakeA = 0;
  const shx = sh ? (Math.random() - .5) * sh * K : 0, shy = sh ? (Math.random() - .5) * sh * K : 0;
  ctx.drawImage(bg, shx, shy);
  ctx.setTransform(K, 0, 0, K, shx, shy);
  if (S.fat && S.fat.M === M) drawFatality(dt);
  else {
    drawRef(M);
    // quem está caído fica atrás
    const order = M.f[0].state === 'down' || M.f[0].state === 'ko' ? [0, 1] : [1, 0];
    drawFighter(M, order[0]); drawFighter(M, order[1]);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(fgRopes, shx, shy);
  ctx.setTransform(K, 0, 0, K, 0, 0);
  drawFX(dt);
  drawHUD(M, dt);
  drawThermo(M, 0); drawThermo(M, 1);
  const showMash = isDownMe() && myFighter().t > 20;
  $('#mash').hidden = !(touchMode && showMash);
  $('.pad-r').style.visibility = $('.pad-l').style.visibility = showMash ? 'hidden' : '';
}

if (new URLSearchParams(location.search).has('debug')) window.__S = S;
boot().catch(e => { console.error(e); document.body.insertAdjacentHTML('beforeend', '<p style="position:fixed;bottom:10px;left:10px;background:#fff;padding:8px">Não deu para carregar o jogo. Recarregue a página.</p>'); });
