// Partners on real local HTTP servers that can be broken, so a failure is a real dropped connection.
import { createServer } from "node:http";
import { createPartner } from "../../kit/partner.js";
import { memoryStore } from "../../kit/store-memory.js";
import { SAMPLE } from "./rig.mjs";

export async function startPartner({ origins = [], store = memoryStore() } = {}) {
  let mode = "", skew = 0; const log = [], now = () => Date.now() + skew;
  const handler = createPartner({ prefix: "T", items: Object.values(SAMPLE), store, allowedOrigins: origins, now });
  const server = createServer(async (req, res) => {
    let body = ""; for await (const c of req) body += c;
    const msg = req.method === "POST" ? JSON.parse(body) : null, op = msg?.params?.name, id = msg?.params?.arguments?.requestId;
    if (op && op !== "slot_status" && op !== "list_options") log.push({ op, id });
    const drop = () => req.socket.destroy();
    if (mode === "down" || mode === `down-at-${op}`) { mode = "down"; return drop(); }
    if (mode === `500-at-${op}`) { res.writeHead(500); return res.end(); }
    if (mode === `garbage-at-${op}`) { res.writeHead(200, { "Content-Type": "application/json" }); return res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text: JSON.stringify({ requestId: id, state: "BOOKED!!" }) }] } })); }
    if (mode === `refuse-${op}`) await store.release(id, now()); // the site gave the slot up itself
    const r = await handler(new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers: req.headers, ...(msg && { body }) }));
    if (mode === `lost-${op}`) { mode = ""; return drop(); }
    if (mode === `down-after-${op}`) { mode = "down"; return drop(); }
    if (mode === `hang-${op}`) { mode = ""; return; }
    res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(await r.text());
  });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  return {
    mcpUrl: `http://127.0.0.1:${server.address().port}/mcp`, log, store,
    break: m => { mode = m; }, mend: () => { mode = ""; }, advance: ms => { skew += ms; },
    writes: op => log.filter(l => l.op === op).length, state: async id => (await store.get(id, now()))?.state ?? "none",
    stop: () => { server.close(); server.closeAllConnections(); },
  };
}
