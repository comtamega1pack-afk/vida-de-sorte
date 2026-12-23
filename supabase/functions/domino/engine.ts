// Regras do dominó clássico (sena) e bot. Sem dependências.
export type Tile = [number, number];
export type Side = "L" | "R";
export type Move = { i: number; side: Side };
export type Game = {
  n: number; hands: Tile[][]; stock: Tile[]; chain: Tile[]; turn: number;
  voids: number[][]; passes: number; scores: number[]; round: number;
  must: Tile | null; over: null | { winner: number; points: number; blocked: boolean };
  champion: number; log: string[];
};
export const TARGET = 100;
const rnd = (n: number) => Math.floor(Math.random() * n);
export function shuffle<T>(a: T[]): T[] {
  for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const allTiles = () => { const t: Tile[] = []; for (let a = 0; a <= 6; a++) for (let b = a; b <= 6; b++) t.push([a, b]); return t; };
export const pips = (h: Tile[]) => h.reduce((s, t) => s + t[0] + t[1], 0);
const same = (a: Tile, b: Tile) => (a[0] === b[0] && a[1] === b[1]) || (a[0] === b[1] && a[1] === b[0]);
export const ends = (g: Game) => g.chain.length ? [g.chain[0][0], g.chain[g.chain.length - 1][1]] : null;

export function deal(n: number, prev?: Game): Game {
  const all = shuffle(allTiles());
  const hands = Array.from({ length: n }, () => all.splice(0, 7));
  let turn = 0, must: Tile | null = null;
  if (prev && prev.over && prev.over.winner >= 0) turn = prev.over.winner;
  else {
    // maior carroça abre; sem carroça, a pedra mais alta
    const rank = (t: Tile) => (t[0] === t[1] ? 100 : 0) + t[0] + t[1];
    let best = -1;
    hands.forEach((h, p) => h.forEach((t) => { if (rank(t) > best) { best = rank(t); turn = p; must = t; } }));
  }
  const reset = !prev || prev.champion >= 0;
  return {
    n, hands, stock: all, chain: [], turn, voids: Array.from({ length: n }, () => []), passes: 0,
    scores: reset ? Array(n).fill(0) : prev!.scores, round: reset ? 1 : prev!.round + 1,
    must, over: null, champion: -1, log: [],
  };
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

function finish(g: Game, winner: number, blocked: boolean) {
  const points = winner < 0 ? 0 : g.hands.reduce((s, h, p) => s + (p === winner ? 0 : pips(h)), 0);
  if (winner >= 0) g.scores[winner] += points;
  g.over = { winner, points, blocked };
  if (winner >= 0 && g.scores[winner] >= TARGET) g.champion = winner;
}

export function play(g: Game, m: Move) {
  const p = g.turn;
  if (g.over || !moves(g).some((x) => x.i === m.i && x.side === m.side)) throw new Error("Jogada inválida");
  const [t] = g.hands[p].splice(m.i, 1);
  const e = ends(g);
  if (!e) g.chain.push(t);
  else if (m.side === "L") g.chain.unshift(t[1] === e[0] ? t : [t[1], t[0]]);
  else g.chain.push(t[0] === e[1] ? t : [t[1], t[0]]);
  g.must = null; g.passes = 0;
  g.log.push(`${p}:${t[0]}-${t[1]}`);
  if (!g.hands[p].length) return finish(g, p, false);
  g.turn = (p + 1) % g.n;
}

// Quem não tem jogada compra do monte; monte vazio, passa.
export function drawOrPass(g: Game) {
  if (g.over || moves(g).length) throw new Error("Você tem jogada");
  const p = g.turn, e = ends(g)!;
  for (const v of e) if (!g.voids[p].includes(v)) g.voids[p].push(v);
  if (g.stock.length) {
    g.hands[p].push(g.stock.pop()!);
    g.voids[p] = []; // a pedra comprada pode servir
    g.log.push(`${p}:compra`);
    return;
  }
  g.log.push(`${p}:passa`);
  g.passes++; g.turn = (p + 1) % g.n;
  if (g.passes >= g.n) {
    const tot = g.hands.map(pips), min = Math.min(...tot);
    finish(g, tot.filter((x) => x === min).length === 1 ? tot.indexOf(min) : -1, true);
  }
}

// ---------- Bot: simula mãos possíveis usando só informação pública ----------
const clone = (g: Game): Game => ({
  ...g, hands: g.hands.map((h) => h.slice()), stock: g.stock.slice(), chain: g.chain.slice(),
  voids: g.voids.map((v) => v.slice()), scores: g.scores.slice(), log: [],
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

export function botMove(g: Game, budgetMs = 350): Move {
  const me = g.turn, ms = moves(g);
  if (ms.length === 1) return ms[0];
  const total = ms.map(() => 0), end = Date.now() + budgetMs;
  for (let k = 0; k < 600 && (k < 20 || Date.now() < end); k++) {
    const world = sample(g, me);
    ms.forEach((m, j) => {
      const s = clone(world);
      play(s, m);
      for (let step = 0; !s.over && step < 100; step++) moves(s).length ? play(s, quick(s)) : drawOrPass(s);
      const o = s.over!;
      total[j] += o.winner === me ? 50 + o.points : o.winner < 0 ? 0 : -(30 + o.points / 2);
    });
  }
  return ms[total.indexOf(Math.max(...total))];
}
