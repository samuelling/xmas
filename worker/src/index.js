// Xmas gift board server: one Durable Object holds the board's shared edits.
// GET  /removed                         -> { "<item id>": "<ISO time removed>", ... }
// POST /removed {pass, check:true}      -> 200 if the passphrase is right (used to unlock editing)
// POST /removed {pass, id, remove:bool} -> removes or restores one item, returns the new set
// GET  /tags                            -> { "<item id>": <wrap tag number>, ... }
// POST /tags {pass, id, tag:n|null}     -> sets or clears one gift's tag number (409 if n is taken)

const ORIGINS = ["https://linglab.org", "https://www.linglab.org", "https://samuelling.github.io"];

export class Board {
  constructor(ctx, env) { this.ctx = ctx; }
  async fetch(req) {
    const key = new URL(req.url).pathname === "/tags" ? "tags" : "removed";
    const current = (await this.ctx.storage.get(key)) || {};
    if (req.method === "GET") return Response.json(current);
    const body = await req.json();
    if (key === "removed") {
      if (body.remove) current[body.id] = new Date().toISOString();
      else delete current[body.id];
    } else {
      if (body.tag == null) delete current[body.id];
      else {
        const holder = Object.keys(current).find(k => current[k] === body.tag && k !== body.id);
        if (holder) return Response.json({ error: "taken", holder }, { status: 409 });
        current[body.id] = body.tag;
      }
    }
    await this.ctx.storage.put(key, current);
    return Response.json(current);
  }
}

export default {
  async fetch(req, env) {
    const origin = req.headers.get("Origin") || "";
    const cors = {
      "Access-Control-Allow-Origin": ORIGINS.includes(origin) ? origin : ORIGINS[0],
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Vary": "Origin",
    };
    const reply = (body, status = 200) =>
      new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });

    if (req.method === "OPTIONS") return new Response(null, { headers: cors });
    const path = new URL(req.url).pathname;
    if (path !== "/removed" && path !== "/tags") return reply({ error: "not found" }, 404);

    const board = env.BOARD.get(env.BOARD.idFromName("xmas"));
    if (req.method === "GET") return reply(await (await board.fetch("https://board" + path)).json());
    if (req.method !== "POST") return reply({ error: "method not allowed" }, 405);

    let body;
    try { body = await req.json(); } catch { return reply({ error: "bad request" }, 400); }
    if (!env.PASSPHRASE) return reply({ error: "editing isn't set up yet" }, 503);
    if (typeof body.pass !== "string" || body.pass !== env.PASSPHRASE) return reply({ error: "wrong passphrase" }, 401);
    if (body.check) return reply({ ok: true });
    if (typeof body.id !== "string" || !/^[a-z0-9-]{1,150}$/.test(body.id)) return reply({ error: "bad item id" }, 400);

    let payload;
    if (path === "/removed") payload = { id: body.id, remove: !!body.remove };
    else {
      const tag = body.tag;
      if (tag !== null && !(Number.isInteger(tag) && tag >= 1 && tag <= 999)) return reply({ error: "tag must be 1-999 or null" }, 400);
      payload = { id: body.id, tag };
    }
    const res = await board.fetch("https://board" + path, { method: "POST", body: JSON.stringify(payload) });
    return reply(await res.json(), res.status);
  },
};
