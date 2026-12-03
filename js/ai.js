// Resenha Fighter — computador
import { MOVES, BODY, emptyInput } from './sim.js?v=13';

export const LEVELS = {
  facil:   { react: 26, block: 0.22, aggro: 0.012, mash: 4.2, jab: 0.7, retreat: 0.004 },
  medio:   { react: 15, block: 0.5,  aggro: 0.03,  mash: 7.0, jab: 0.6, retreat: 0.006 },
  dificil: { react: 8,  block: 0.78, aggro: 0.06,  mash: 9.5, jab: 0.5, retreat: 0.008 },
};

export function createAI(level = 'medio', seed = 1) {
  const L = LEVELS[level] || LEVELS.medio;
  let s = seed >>> 0 || 1;
  const rnd = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 10000) / 10000; };
  let seen = null, reactAt = 0, willBlock = false, holdBlock = 0, plan = 0, planT = 0, cd = 0;
  return function think(M, me) {
    const f = M.f[me], o = M.f[1 - me], inp = emptyInput();
    if (f.state === 'down') { if (rnd() < L.mash / 60) inp.mash = 1; return inp; }
    if (M.phase !== 'fight') return inp;
    const dist = Math.abs(o.x - f.x), fwd = f.face > 0 ? 'r' : 'l', back = f.face > 0 ? 'l' : 'r';
    // o adversário começou um golpe? decide se vai defender (com tempo de reação)
    const oAtk = (o.state === 'jab' || o.state === 'strong') ? o.state + o.t : null;
    if ((o.state === 'jab' || o.state === 'strong') && o.t === 1) {
      seen = M.frame; reactAt = M.frame + L.react * (0.7 + rnd() * 0.6); willBlock = rnd() < L.block;
    }
    if (willBlock && seen && M.frame >= reactAt && (o.state === 'jab' || o.state === 'strong')) {
      const reach = o.state === 'jab' ? o.jabReach : o.reach;
      if (dist - BODY <= reach + 30) { holdBlock = 10; }
    }
    if (!oAtk && M.frame > reactAt + 30) seen = null;
    if (holdBlock > 0) { holdBlock--; inp.block = 1; return inp; }
    if (cd > 0) cd--;
    const myReach = f.reach;
    // sem fôlego: recua
    if (f.st < 18 && dist < myReach + 80) { inp[back] = 1; return inp; }
    if (planT > 0) { planT--; if (plan === 1) inp[fwd] = 1; else if (plan === -1) inp[back] = 1; }
    else {
      const r = rnd();
      if (dist > myReach + 10) { plan = r < 0.55 + L.aggro * 6 ? 1 : 0; planT = 8 + (r * 20 | 0); }
      else if (r < L.retreat * 10) { plan = -1; planT = 10 + (r * 30 | 0); }
      else { plan = 0; planT = 4 + (r * 10 | 0); }
    }
    const inRange = dist - BODY <= myReach - 6;
    if (inRange && cd === 0 && (f.state === 'idle' || f.state === 'walk') && rnd() < L.aggro * 3) {
      const useJab = rnd() < L.jab;
      if (useJab && dist - BODY <= f.jabReach - 4) inp.jab = 1; else inp.strong = 1;
      cd = 18 + (rnd() * 26 | 0);
      inp.l = inp.r = 0;
    }
    return inp;
  };
}
