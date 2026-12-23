// Regras do dominó clássico (sena) e bot. Sem dependências.
export type Tile = [number, number];
export type Side = "L" | "R";
export type Move = { i: number; side: Side };
export type Mode = "classico" | "duplas" | "burrinho";
export type Over = { winner: number; loser: number; points: number; blocked: boolean; partidaEnd: boolean; freed: boolean };
export type Game = {
  mode: Mode; total: number; partida: number; n: number; hands: Tile[][]; stock: Tile[]; chain: Tile[]; turn: number;
  voids: number[][]; passes: number; scores: number[]; wins: number[]; buch: number[]; losses: number[]; out: number[];
  bonus: number; must: Tile | null; over: Over | null; end: boolean; log: string[];
};
export const TARGET = 6;
export const team = (g: Game, p: number) => g.mode === "duplas" ? p % 2 : p;
const rnd = (n: number) => Math.floor(Math.random() * n);
export function shuffle<T>(a: T[]): T[] {
  for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const allTiles = () => { const t: Tile[] = []; for (let a = 0; a <= 6; a++) for (let b = a; b <= 6; b++) t.push([a, b]); return t; };
export const pips = (h: Tile[]) => h.reduce((s, t) => s + t[0] + t[1], 0);
const same = (a: Tile, b: Tile) => (a[0] === b[0] && a[1] === b[1]) || (a[0] === b[1] && a[1] === b[0]);
export const ends = (g: Game) => g.chain.length ? [g.chain[0][0], g.chain[g.chain.length - 1][1]] : null;

export function deal(n: number, mode: Mode, total: number, prev?: Game): Game {
  const zero = () => Array(n).fill(0);
  const newPartida = !prev || prev.end || !!prev.over?.partidaEnd;
  const fresh = !prev || prev.end;
  const losses = newPartida ? zero() : prev!.losses.slice();
  const all = shuffle(allTiles());
  const size = losses.map((l) => mode === "burrinho" ? 3 + l : 6);
  const hands: Tile[][] = Array.from({ length: n }, () => []);
  // mãos menores primeiro: se faltar pedra, falta para quem tem a maior
  [...hands.keys()].sort((a, b) => size[a] - size[b]).forEach((p) => hands[p] = all.splice(0, size[p]));
  let turn = 0, must: Tile | null = null;
  if (prev?.over && prev.over.winner >= 0) turn = prev.over.winner;
  else {
    const rank = (t: Tile) => (t[0] === t[1] ? 100 : 0) + t[0] + t[1];
    let best = -1;
    hands.forEach((h, p) => h.forEach((t) => { if (rank(t) > best) { best = rank(t); turn = p; must = t; } }));
  }
  const g: Game = {
    mode, total, n, hands, stock: all, chain: [], turn, voids: Array.from({ length: n }, () => []), passes: 0,
    partida: fresh ? 1 : prev!.partida + (newPartida ? 1 : 0),
    scores: newPartida ? zero() : prev!.scores.slice(), wins: fresh ? zero() : prev!.wins.slice(),
    buch: fresh ? zero() : prev!.buch.slice(), losses, out: [], bonus: newPartida ? 0 : prev!.bonus,
    must, over: null, end: false, log: [],
  };
  if (mode === "burrinho" && !g.stock.length) {
    const sum = size.reduce((a, b) => a + b), max = Math.max(...size);
    if (sum >= 28 || max > sum - max) burrinho(g, size.indexOf(max), -1);
  }
  return g;
}

function burrinho(g: Game, p: number, winner: number) {
  g.buch[p]++;
  g.wins.forEach((_, i) => { if (i !== p) g.wins[i]++; });
  g.over = { winner, loser: p, points: 0, blocked: false, partidaEnd: true, freed: false };
  g.end = g.partida >= g.total;
}

export function moves(g: Game, p = g.turn): Move[] {
  const out: Move[] = [], e = ends(g);
  g.hands[p].forEach((t, i) => {
    if (!e) { if (!g.must || same(t, g.must)) out.push({ i, side: "R" }); return; }
    if (t[0] === e[0] || t[1] === e[0]) out.push({ i, side: "L" });
    if ((t[0] === e[1] || t[1] === e[1]) && !(e[0] === e[1] && (t[0] === e[0] || t[1] === e[0]))) out.push({ i, side: "R" });
  });
  return out;
}

// Fim de rodada no clássico/duplas: pontos, partida e buchudas.
function finish(g: Game, winner: number, points: number, blocked: boolean) {
  let partidaEnd = false, freed = false;
  if (winner < 0) { g.bonus++; points = 0; }
  else {
    points += g.bonus; g.bonus = 0;
    const w = team(g, winner);
    g.scores.forEach((_, p) => { if (team(g, p) === w) g.scores[p] += points; });
    if (g.scores[winner] >= TARGET) {
      partidaEnd = true; freed = g.buch[winner] > 0;
      g.wins.forEach((_, p) => {
        if (team(g, p) === w) { g.wins[p]++; if (freed) g.buch[p]--; }
        else if (!freed) g.buch[p]++;
      });
      g.end = g.partida >= g.total;
    }
  }
  g.over = { winner, loser: -1, points, blocked, partidaEnd, freed };
}

// Fim de rodada no burrinho: quem sobrou leva +1 pedra na próxima.
function burroRound(g: Game, losers: number[], blocked: boolean) {
  losers.forEach((p) => g.losses[p]++);
  g.over = { winner: g.out[0] ?? -1, loser: losers[0], points: 0, blocked, partidaEnd: false, freed: false };
}

const next = (g: Game) => { do g.turn = (g.turn + 1) % g.n; while (!g.hands[g.turn].length); };

export function play(g: Game, m: Move) {
  const p = g.turn;
  if (g.over || !moves(g).some((x) => x.i === m.i && x.side === m.side)) throw new Error("Jogada inválida");
  const before = ends(g);
  const [t] = g.hands[p].splice(m.i, 1);
  if (!before) g.chain.push(t);
  else if (m.side === "L") g.chain.unshift(t[1] === before[0] ? t : [t[1], t[0]]);
  else g.chain.push(t[0] === before[1] ? t : [t[1], t[0]]);
  g.must = null; g.passes = 0;
  g.log.push(`${p}:${t[0]}-${t[1]}`);
  if (!g.hands[p].length) {
    if (g.mode === "burrinho") {
      g.out.push(p);
      const left = [...g.hands.keys()].filter((i) => g.hands[i].length);
      if (left.length === 1) return burroRound(g, left, false);
    } else {
      // carroça 2, lá-e-lô 3, cruzada 4, simples 1
      const both = !!before && t.includes(before[0]) && t.includes(before[1]);
      return finish(g, p, t[0] === t[1] ? (both ? 4 : 2) : (both && before![0] !== before![1] ? 3 : 1), false);
    }
  }
  next(g);
}

// Sem jogada: no burrinho busca no monte; senão passa.
export function drawOrPass(g: Game) {
  if (g.over || moves(g).length) throw new Error("Você tem jogada");
  const p = g.turn;
  if (g.mode === "burrinho" && g.stock.length) {
    g.hands[p].push(g.stock.pop()!);
    g.voids[p] = [];
    g.log.push(`${p}:busca`);
    if (!g.stock.length) {
      // burrinho: monte acabou e a mão inicial dele + compras é maioria
      const size = g.losses.map((l) => 3 + l), max = Math.max(...size);
      if (max > size.reduce((a, b) => a + b) - max) burrinho(g, size.indexOf(max), g.out[0] ?? -1);
    }
    return;
  }
  for (const v of ends(g)!) if (!g.voids[p].includes(v)) g.voids[p].push(v);
  g.log.push(`${p}:passa`);
  g.passes++; next(g);
  const active = [...g.hands.keys()].filter((i) => g.hands[i].length);
  if (g.passes >= active.length) {
    const tot = g.hands.map(pips);
    if (g.mode === "burrinho") {
      const max = Math.max(...active.map((i) => tot[i]));
      return burroRound(g, active.filter((i) => tot[i] === max), true);
    }
    const min = Math.min(...tot), best = active.filter((i) => tot[i] === min);
    finish(g, best.every((i) => team(g, i) === team(g, best[0])) ? best[0] : -1, 1, true);
  }
}

// ---------- Bot: simula mãos possíveis usando só informação pública ----------
const clone = (g: Game): Game => ({
  ...g, hands: g.hands.map((h) => h.slice()), stock: g.stock.slice(), chain: g.chain.slice(),
  voids: g.voids.map((v) => v.slice()), scores: g.scores.slice(), wins: g.wins.slice(), buch: g.buch.slice(),
  losses: g.losses.slice(), out: g.out.slice(), log: [],
});

function quick(g: Game): Move {
  const ms = moves(g), h = g.hands[g.turn];
  let best = ms[0], bv = -1e9;
  for (const m of ms) {
    const t = h[m.i];
    const v = t[0] + t[1] + (t[0] === t[1] ? 6 : 0) + Math.random() * 4 +
      h.filter((x, i) => i !== m.i && (x.includes(t[0]) || x.includes(t[1]))).length * 2;
    if (v > bv) { bv = v; best = m; }
  }
  return best;
}

// Sorteia as pedras ocultas respeitando quantidades e passes.
function sample(g: Game, me: number): Game {
  const s = clone(g);
  const hidden = [...g.stock, ...g.hands.filter((_, p) => p !== me).flat()];
  for (let tries = 0; tries < 30; tries++) {
    const pool = shuffle(hidden.slice());
    let ok = true;
    for (let p = 0; p < g.n && ok; p++) {
      if (p === me) continue;
      const hand: Tile[] = [];
      for (let i = pool.length - 1; i >= 0 && hand.length < g.hands[p].length; i--) {
        if (tries < 29 && g.voids[p].some((v) => pool[i].includes(v))) continue;
        hand.push(...pool.splice(i, 1));
      }
      ok = hand.length === g.hands[p].length;
      s.hands[p] = hand;
    }
    if (ok) { s.stock = pool; return s; }
  }
  return s;
}

function value(s: Game, me: number) {
  const o = s.over!;
  if (s.mode === "burrinho") return (o.loser === me ? -100 : 0) + (s.out[0] === me ? 20 : 0);
  if (o.winner < 0) return 0;
  return team(s, o.winner) === team(s, me) ? 50 + o.points * 10 : -(30 + o.points * 10);
}

export function botMove(g: Game, budgetMs = 350): Move {
  const me = g.turn, ms = moves(g);
  if (ms.length === 1) return ms[0];
  const total = ms.map(() => 0), end = Date.now() + budgetMs;
  for (let k = 0; k < 600 && (k < 20 || Date.now() < end); k++) {
    const world = sample(g, me);
    ms.forEach((m, j) => {
      const s = clone(world);
      play(s, m);
      for (let step = 0; !s.over && step < 200; step++) moves(s).length ? play(s, quick(s)) : drawOrPass(s);
      total[j] += value(s, me);
    });
  }
  return ms[total.indexOf(Math.max(...total))];
}
