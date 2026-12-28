// How many of N simultaneous holds for one slot succeed? Usage: node kit/measure-race.mjs [rounds] [requests]
// Runs the partner's own request handler against the database in DATABASE_URL (or .env.local), then removes its rows.
import { existsSync } from "node:fs";
import { neon } from "@neondatabase/serverless";
import { createPartner } from "./partner.js";
import { sqlStore } from "./store-sql.js";
if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const rounds = Number(process.argv[2] ?? 10), n = Number(process.argv[3] ?? 20), id = `measure-${crypto.randomUUID()}`, sql = neon(process.env.DATABASE_URL);
const partner = createPartner({ prefix: "M", items: [{ item: "Main room", detail: "", price: 240, capacity: 80 }], store: sqlStore(sql, id), allowedOrigins: [] });
const date = new Date(Date.now() + 45 * 86_400_000).toISOString().slice(0, 10), held = [], took = [];
const hold = sandbox => partner(new Request("https://partner.test/mcp", { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "hold_slot", arguments: { requestId: crypto.randomUUID(), sandbox, item: "Main room", date, price: 240, people: 60 } } }) }))
  .then(r => r.json()).then(m => m.result ? JSON.parse(m.result.content[0].text) : { state: "error" });
try {
  for (let i = 0; i < rounds; i++) {
    const sandbox = crypto.randomUUID(), from = performance.now(), all = await Promise.all(Array.from({ length: n }, () => hold(sandbox)));
    took.push(Math.round(performance.now() - from)); held.push(all.filter(r => r.state === "held").length);
    const other = all.filter(r => r.state !== "held" && r.reason !== "Just taken").map(r => r.reason ?? r.state); if (other.length) console.log(`round ${i + 1}: other answers`, other);
  }
  console.log({ rounds, requestsPerRound: n, heldPerRound: held, slowestRoundMs: Math.max(...took) });
} finally { await sql`delete from bookings where partner = ${id}`; }
