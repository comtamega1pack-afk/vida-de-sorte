import { createClient } from "npm:@supabase/supabase-js@2";
import { botMove, deal, drawOrPass, ends, Game, moves, play, TARGET } from "./engine.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info" };
type Seat = { name: string; token: string | null; bot: boolean; seen: number };
type Room = { code: string; host: string; seats: Seat[]; game: Game | null; version: number; moved_at: number };
const AWAY = 30_000;

class Bad extends Error {}
const clean = (s: unknown) => String(s ?? "").trim().slice(0, 14) || "Jogador";

// Cada jogador recebe apenas a própria mão.
function view(r: Room, me: number) {
  const g = r.game, now = Date.now();
  return {
    code: r.code, version: r.version, me, isHost: r.seats[me].token === r.host,
    seats: r.seats.map((s, i) => ({
      name: s.name, bot: s.bot, away: !s.bot && now - s.seen > AWAY,
      tiles: g?.hands[i]?.length ?? 0, score: g?.scores[i] ?? 0,
    })),
    game: g && {
      chain: g.chain, ends: ends(g), turn: g.turn, stock: g.stock.length, round: g.round,
      hand: g.hands[me], moves: g.turn === me && !g.over ? moves(g) : [],
      over: g.over && { ...g.over, hands: g.hands }, champion: g.champion, target: TARGET, log: g.log.slice(-12),
    },
  };
}

async function handle(b: any) {
  const token = String(b.token ?? "");
  if (token.length < 20) throw new Bad("Sessão inválida");
  if (b.action === "create") {
    await db.from("domino_rooms").delete().lt("updated_at", new Date(Date.now() - 86400_000).toISOString());
    for (let i = 0; i < 5; i++) {
      const code = Array.from(crypto.getRandomValues(new Uint8Array(5)), (x) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[x % 32]).join("");
      const room = { code, host: token, seats: [{ name: clean(b.name), token, bot: false, seen: Date.now() }], game: null, version: 1, moved_at: Date.now() };
      const { error } = await db.from("domino_rooms").insert(room);
      if (!error) return view(room, 0);
    }
    throw new Bad("Não foi possível criar a sala");
  }
  const code = String(b.code ?? "").toUpperCase();
  for (let attempt = 0; attempt < 4; attempt++) {
    const { data: r } = await db.from("domino_rooms").select("*").eq("code", code).maybeSingle<Room>();
    if (!r) throw new Bad("Sala não encontrada");
    let me = r.seats.findIndex((s) => s.token === token);
    let changed = false;
    const now = Date.now(), g = r.game;
    if (me < 0) {
      if (b.action !== "join") throw new Bad("Você não está nesta sala");
      if (g) throw new Bad("A partida já começou");
      if (r.seats.length >= 4) throw new Bad("Sala cheia");
      me = r.seats.push({ name: clean(b.name), token, bot: false, seen: now }) - 1;
      changed = true;
    }
    if (now - r.seats[me].seen > 10_000) { r.seats[me].seen = now; changed = true; }

    if (b.action === "start") {
      if (r.seats[me].token !== r.host) throw new Bad("Só o dono da sala inicia");
      if (g) throw new Bad("A partida já começou");
      const want = b.bots ? 4 : r.seats.length;
      for (let i = 1; r.seats.length < want; i++) r.seats.push({ name: `Bot ${i}`, token: null, bot: true, seen: now });
      if (r.seats.length < 2) throw new Bad("Chame um amigo ou complete com bots");
      r.game = deal(r.seats.length); r.moved_at = now; changed = true;
    } else if (b.action === "next") {
      if (g?.over) { r.game = deal(g.n, g); r.moved_at = now; changed = true; }
    } else if (b.action === "play" || b.action === "pass") {
      if (!g || g.over || g.turn !== me) throw new Bad("Não é a sua vez");
      try { b.action === "play" ? play(g, { i: b.i, side: b.side }) : drawOrPass(g); }
      catch (e) { throw new Bad((e as Error).message); }
      r.moved_at = now; changed = true;
    } else if (b.action === "state" && g && !g.over) {
      // bots (e quem caiu) jogam uma vez por chamada, com pausa visível
      const s = r.seats[g.turn];
      if ((s.bot || now - s.seen > AWAY) && now - r.moved_at > 900) {
        moves(g).length ? play(g, botMove(g)) : drawOrPass(g);
        r.moved_at = now; changed = true;
      }
    }
    if (!changed) return view(r, me);
    const { data } = await db.from("domino_rooms")
      .update({ seats: r.seats, game: r.game, moved_at: r.moved_at, version: r.version + 1, updated_at: new Date().toISOString() })
      .eq("code", code).eq("version", r.version).select("version");
    if (data?.length) { r.version++; return view(r, me); }
  }
  throw new Bad("Sala ocupada, tente de novo");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    return Response.json(await handle(await req.json()), { headers: cors });
  } catch (e) {
    if (!(e instanceof Bad)) console.error(e);
    return Response.json({ error: e instanceof Bad ? e.message : "Erro no servidor" }, { status: 400, headers: cors });
  }
});
