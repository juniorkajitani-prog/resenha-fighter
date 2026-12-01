// Resenha Fighter — simulação da luta (60 quadros/s, sem depender da tela)
export const FPS = 60;
export const W = 950;            // largura do ringue em unidades do mundo (pixels do sprite)
export const LEFT = 60, RIGHT = W - 60;
export const BODY = 42;          // meia largura do corpo (área atingível)
export const MIN_GAP = 92;
// regra da casa: todo mundo tem a mesma força, velocidade e alcance de soco
export const REACH = 124, JAB_REACH = 112;
// vida volta aos poucos para quem fica um tempo sem levar soco que tire vida
export const REGEN_DELAY = 3 * 60, REGEN_PER_FRAME = 1.5 / 60;
export const ROUND_SECONDS = 60;
export const ROUNDS = 3;

const WALK_F = 2.9, WALK_B = 2.2;   // px por quadro

export const MOVES = {
  jab:    { startup: 5,  active: 3, recovery: 9,  dmg: 3.2, cost: 6,  push: 14, hurt: 14 },
  strong: { startup: 11, active: 4, recovery: 16, dmg: 6.8, cost: 13, push: 24, hurt: 20 },
};

// Nocaute: quantos toques precisa e quanto a barra esvazia por quadro, por número de quedas
export function getupNeed(kd) { return 14 + (kd - 1) * 9; }          // 14, 23, 32, 41...
export function getupDecay(kd) { return 0.035 + (kd - 1) * 0.022; }  // a barra esvazia mais rápido a cada queda
export function getupHp(kd) { return Math.max(12, 50 - (kd - 1) * 13); } // volta com 50, 37, 24, 12 de vida
const COUNT_START = 50, COUNT_STEP = 52; // a contagem começa após ~0,8s e anda ~0,87s por número

export function newFighter(char, side) {
  return {
    cid: char.id, reach: REACH, jabReach: JAB_REACH,
    x: side === 0 ? 330 : W - 330, face: side === 0 ? 1 : -1,
    hp: 100, st: 100, state: 'idle', t: 0, move: null, hitDone: false,
    kd: 0, mash: 0, count: 0, pts: 0, walk: 0, blockT: 0, calm: 0, regen: 0,
  };
}

export function newMatch(c1, c2, opts = {}) {
  return {
    f: [newFighter(c1, 0), newFighter(c2, 1)],
    phase: 'intro', pt: 0, round: 1, timer: ROUND_SECONDS * FPS,
    winner: -1, reason: '', events: [], frame: 0, cpu: !!opts.cpu,
  };
}

export const emptyInput = () => ({ l: 0, r: 0, block: 0, jab: 0, strong: 0, mash: 0 });

function setState(f, s) { f.state = s; f.t = 0; }

function canAct(f) { return f.state === 'idle' || f.state === 'walk' || f.state === 'block'; }

function startMove(f, kind) {
  const m = MOVES[kind];
  if (f.st < m.cost * 0.5) return; // sem fôlego nem para soltar o golpe
  f.move = kind; f.hitDone = false; setState(f, kind);
  f.st = Math.max(0, f.st - m.cost);
  f.slow = f.st < 20 ? 3 : 0;
}

function moveTotal(f) { const m = MOVES[f.move]; return m.startup + f.slow + m.active + m.recovery; }

function stepFighter(M, i, inp) {
  const f = M.f[i], o = M.f[1 - i];
  f.t++;
  f.face = o.x >= f.x ? 1 : -1;
  switch (f.state) {
    case 'idle': case 'walk': case 'block': {
      if (inp.jab) { startMove(f, 'jab'); break; }
      if (inp.strong) { startMove(f, 'strong'); break; }
      if (inp.block) { if (f.state !== 'block') setState(f, 'block'); break; }
      const dir = (inp.r ? 1 : 0) - (inp.l ? 1 : 0);
      if (dir) {
        const fwd = dir === f.face;
        f.x += dir * (fwd ? WALK_F : WALK_B) * (f.st < 15 ? 0.8 : 1);
        if (f.state !== 'walk') setState(f, 'walk');
        f.walk = fwd ? 1 : -1;
      } else if (f.state !== 'idle') setState(f, 'idle');
      break;
    }
    case 'jab': case 'strong': {
      const m = MOVES[f.move], s = m.startup + f.slow;
      if (f.t > s && f.t <= s + m.active && !f.hitDone) tryHit(M, i);
      if (!f.move) break; // o golpe derrubou o adversário
      if (f.t >= moveTotal(f)) { f.move = null; setState(f, 'idle'); }
      break;
    }
    case 'hurt': if (f.t >= f.hurtT) setState(f, 'idle'); break;
    case 'blockhit': if (f.t >= 12) setState(f, inp.block ? 'block' : 'idle'); break;
    case 'down': {
      if (f.t >= COUNT_START) {
        const c = 1 + Math.floor((f.t - COUNT_START) / COUNT_STEP);
        if (c !== f.count) { f.count = c; M.events.push({ type: 'count', n: c, who: i }); }
        if (c >= 10) { endMatch(M, 1 - i, 'Nocaute'); break; }
        f.mash += inp.mash;
        f.mash = Math.max(0, f.mash - getupDecay(f.kd));
        if (f.mash >= getupNeed(f.kd)) {
          f.hp = getupHp(f.kd); f.st = Math.max(f.st, 60); f.calm = 0;
          setState(f, 'getup'); M.events.push({ type: 'getup', who: i });
        }
      } else f.mash = 0;
      break;
    }
    case 'getup':
      if (f.t >= 40) { setState(f, 'idle'); M.phase = 'fight'; M.events.push({ type: 'resume' }); }
      break;
  }
  // vida volta aos poucos (só em luta, de pé, sem levar soco que tire vida)
  f.calm++;
  f.regen = 0;
  if (M.phase === 'fight' && f.calm > REGEN_DELAY && f.hp > 0 && f.hp < 100 && f.state !== 'down' && f.state !== 'getup' && f.state !== 'ko') {
    f.hp = Math.min(100, f.hp + REGEN_PER_FRAME); f.regen = 1;
  }
  // fôlego volta aos poucos
  if (f.state === 'idle' || f.state === 'walk') f.st = Math.min(100, f.st + 0.26);
  else if (f.state === 'block') f.st = Math.min(100, f.st + 0.12);
}

function tryHit(M, i) {
  const f = M.f[i], o = M.f[1 - i], m = MOVES[f.move];
  const reach = f.move === 'jab' ? f.jabReach : f.reach;
  const dist = Math.abs(o.x - f.x);
  if (dist - BODY > reach) return;
  if (o.state === 'down' || o.state === 'getup' || o.state === 'ko') return;
  f.hitDone = true;
  const blocking = (o.state === 'block' || o.state === 'blockhit');
  if (blocking) {
    // regra da casa: soco defendido não tira vida
    o.st = Math.max(0, o.st - (f.move === 'strong' ? 7 : 3));
    setState(o, 'blockhit');
    o.x += f.face * m.push * 0.6;
    M.events.push({ type: 'block', who: 1 - i, x: o.x - f.face * BODY, strong: f.move === 'strong' });
    return;
  }
  let dmg = m.dmg * (f.slow ? 0.7 : 1);
  if (o.state === 'jab' || o.state === 'strong') dmg *= 1.25; // contra-ataque
  o.hp = Math.max(0, o.hp - dmg); o.calm = 0;
  f.pts += dmg;
  o.x += f.face * m.push;
  o.move = null; o.hurtT = m.hurt; setState(o, 'hurt');
  M.events.push({ type: 'hit', who: 1 - i, x: o.x - f.face * BODY * 0.6, strong: f.move === 'strong' });
  if (o.hp <= 0) {
    o.kd++; o.mash = 0; o.count = 0; setState(o, 'down');
    f.pts += 10;
    M.phase = 'down';
    if (f.state !== 'idle') { f.move = null; setState(f, 'idle'); }
    M.events.push({ type: 'knockdown', who: 1 - i, kd: o.kd });
  }
}

function separate(M) {
  const [a, b] = M.f;
  const gap = Math.abs(b.x - a.x);
  if (gap < MIN_GAP) {
    const push = (MIN_GAP - gap) / 2, s = a.x <= b.x ? 1 : -1;
    a.x -= s * push; b.x += s * push;
  }
  for (const f of M.f) f.x = Math.min(RIGHT, Math.max(LEFT, f.x));
  // se um ficou preso no corner, empurra o outro
  if (Math.abs(b.x - a.x) < MIN_GAP - 1) {
    if (a.x <= LEFT + 1 || b.x <= LEFT + 1) { const r = a.x > b.x ? a : b; r.x = Math.min(RIGHT, Math.min(a.x, b.x) + MIN_GAP); }
    else { const l = a.x < b.x ? a : b; l.x = Math.max(LEFT, Math.max(a.x, b.x) - MIN_GAP); }
  }
}

function endMatch(M, winner, reason) {
  M.phase = 'over'; M.winner = winner; M.reason = reason; M.pt = 0;
  const loser = M.f[1 - winner] || null;
  if (reason === 'Nocaute' && loser) setState(loser, 'ko');
  M.events.push({ type: 'over', winner, reason });
}

function decision(M) {
  const [a, b] = M.f;
  const sa = a.pts + a.hp * 0.3, sb = b.pts + b.hp * 0.3;
  if (Math.abs(sa - sb) < 1.5) endMatch(M, -1, 'Empate');
  else endMatch(M, sa > sb ? 0 : 1, 'Decisão');
}

// avança um quadro. inputs = [input do lado 0, input do lado 1]
export function step(M, inputs) {
  M.frame++; M.pt++;
  const idle = [emptyInput(), emptyInput()];
  switch (M.phase) {
    case 'intro':
      if (M.pt === 1) M.events.push({ type: 'round', n: M.round });
      if (M.pt >= 120) { M.phase = 'fight'; M.pt = 0; M.events.push({ type: 'fight' }); }
      inputs = idle; break;
    case 'fight':
      M.timer--;
      if (M.timer <= 0) {
        if (M.round >= ROUNDS) { decision(M); return; }
        M.phase = 'break'; M.pt = 0; M.events.push({ type: 'bell' });
        return;
      }
      break;
    case 'down': {
      // só quem caiu "joga" (aperta para levantar); o outro espera
      const d = M.f.findIndex(f => f.state === 'down' || f.state === 'getup');
      inputs = inputs.map((inp, k) => k === d ? inp : emptyInput());
      break;
    }
    case 'break':
      if (M.pt >= 150) {
        M.round++; M.timer = ROUND_SECONDS * FPS; M.phase = 'intro'; M.pt = 0;
        M.f.forEach((f, k) => { f.x = k === 0 ? 330 : W - 330; f.hp = Math.min(100, f.hp + 15); f.st = 100; f.move = null; setState(f, 'idle'); });
      }
      return;
    case 'over':
      for (const f of M.f) f.t++;
      return;
  }
  stepFighter(M, 0, inputs[0]);
  stepFighter(M, 1, inputs[1]);
  if (M.phase !== 'down') separate(M);
  else for (const f of M.f) f.x = Math.min(RIGHT, Math.max(LEFT, f.x));
}

// estado compacto para a rede
export function snapshot(M) {
  return {
    p: M.phase, pt: M.pt, r: M.round, tm: M.timer, w: M.winner, rs: M.reason, fr: M.frame,
    f: M.f.map(f => [Math.round(f.x * 10) / 10, f.face, Math.round(f.hp * 10) / 10, Math.round(f.st), f.state, f.t, f.move, f.kd, Math.round(f.mash * 10) / 10, f.count, f.slow || 0, f.regen]),
  };
}
export function applySnapshot(M, s) {
  M.phase = s.p; M.pt = s.pt; M.round = s.r; M.timer = s.tm; M.winner = s.w; M.reason = s.rs; M.frame = s.fr;
  s.f.forEach((a, i) => {
    const f = M.f[i];
    f.tx = a[0]; if (f.x === undefined || Math.abs(f.x - a[0]) > 120) f.x = a[0];
    f.face = a[1]; f.hp = a[2]; f.st = a[3]; f.state = a[4]; f.t = a[5]; f.move = a[6]; f.kd = a[7]; f.mash = a[8]; f.count = a[9]; f.slow = a[10]; f.regen = a[11] || 0;
  });
}
