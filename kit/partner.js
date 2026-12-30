// A booking site's side of the contract (contract.md): five MCP tools over stateless HTTP.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
// Per site: new rows one visitor may add in a day and one network address in an hour, and rows in all.
const LIMIT = { sandbox: 20, caller: 60, total: 5000, people: 100_000 }, HOUR = 3_600_000, DAY = 24 * HOUR;

const id = { type: "string", format: "uuid", description: "Made by the caller, one per item per plan. The same ID always means the same booking." };
const date = { type: "string", description: "YYYY-MM-DD" }, sandbox = { type: "string", format: "uuid", description: "The visitor's own copy of the demo calendar." };
const tool = (name, description, properties, optional = []) => ({ name, description, inputSchema: { type: "object", additionalProperties: false, properties, required: Object.keys(properties).filter(k => !optional.includes(k)) } });
const TOOLS = [
  tool("list_options", "Read what this site offers on a date. Changes nothing.", { date, sandbox }),
  tool("hold_slot", "Hold one item for a short time. Free, and it expires by itself.", { requestId: id, sandbox, item: { type: "string" }, date, price: { type: "number" }, people: { type: "integer" }, holdSeconds: { type: "number", description: "10 to 600, 300 by default" } }, ["holdSeconds"]),
  tool("confirm_slot", "Turn a hold into a booking.", { requestId: id, contact: { type: "object", properties: { name: { type: "string" }, email: { type: "string" } }, required: ["name", "email"] } }),
  tool("release_slot", "Give up a hold, or cancel a booking.", { requestId: id }),
  tool("slot_status", "Read the state of one request. Changes nothing.", { requestId: id }),
];

class BadArgs extends Error {}
const need = (ok, message) => { if (!ok) throw new BadArgs(message); };
const isDate = d => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(`${d}T00:00:00Z`).toJSON()?.slice(0, 10) === d;
const isText = (s, max) => typeof s === "string" && s.trim() !== "" && s.length <= max;
const answer = (requestId, r) => ({ requestId, state: r?.state ?? "none", ...(r?.state === "held" && { expiresAt: new Date(r.expiresAt).toISOString() }), ...(r?.reference && { reference: r.reference }), ...(r?.reason && { reason: r.reason }) });

export function createPartner({ prefix, items, store, allowedOrigins, now = Date.now, callerOf = () => null }) {
  const run = {
    async list_options({ date, sandbox }) {
      need(isDate(date), "date must be YYYY-MM-DD"); need(UUID.test(sandbox), "sandbox must be a UUID");
      const taken = await store.taken(sandbox.toLowerCase(), date, now());
      return { options: items.map(i => ({ item: i.item, detail: i.detail, price: i.price, capacity: i.capacity, free: !taken.includes(i.item) })) };
    },
    async hold_slot({ requestId, sandbox, item, date, price, people, holdSeconds = 300 }, caller) {
      need(UUID.test(sandbox), "sandbox must be a UUID"); need(isText(item, 80), "item is required"); need(isDate(date), "date must be YYYY-MM-DD");
      need(Number.isFinite(price), "price must be a number"); need(Number.isInteger(people) && people > 0 && people <= LIMIT.people, "people must be a whole number from 1 to 100000"); need(Number.isFinite(holdSeconds), "holdSeconds must be a number");
      const at = now(), want = { sandbox: sandbox.toLowerCase(), item, date, price, people };
      let row = await store.get(requestId, at);
      if (!row) {
        await store.purge(at - DAY);
        const used = await store.counts(want.sandbox, caller, at - HOUR);
        if (used.caller >= LIMIT.caller) return answer(requestId, { state: "refused", reason: "Too many tries from your network. Try again in an hour" });
        if (used.sandbox >= LIMIT.sandbox || used.total >= LIMIT.total) return answer(requestId, { state: "refused", reason: "Demo limit reached" });
        const real = items.find(i => i.item === item);
        const reason = !real ? "No such item" : date < new Date(at - DAY / 2).toISOString().slice(0, 10) ? "Date has passed" : price !== real.price ? `The price is $${real.price}` : people > real.capacity ? `Holds up to ${real.capacity} people` : undefined;
        row = await store.hold({ requestId, ...want, caller, state: reason ? "refused" : "held", reason, expiresAt: at + Math.min(600, Math.max(10, holdSeconds)) * 1000 }, at);
      }
      // A release that came first left no details to compare.
      need(row.item == null || Object.entries(want).every(([k, v]) => row[k] === v), "This requestId was used for something else");
      return answer(requestId, row);
    },
    async confirm_slot({ requestId, contact }) {
      need(isText(contact?.name, 80) && typeof contact.email === "string" && /^[^@\s]{1,64}@example\.com$/.test(contact.email), "Demo only: contact needs a name and an @example.com address");
      // The contact is checked and dropped, never stored.
      return answer(requestId, await store.confirm(requestId, `${prefix}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`, now()));
    },
    async release_slot({ requestId }, caller) {
      const at = now(); await store.purge(at - DAY);
      // Anyone can release an ID nobody has used, so those rows have their own limit and never block a hold.
      if (!await store.get(requestId, at)) {
        const used = await store.counts(null, caller, at - HOUR);
        if (used.unused >= LIMIT.total || used.caller >= LIMIT.caller) return answer(requestId, { state: "released" });
      }
      return answer(requestId, await store.release(requestId, at, caller));
    },
    slot_status: async ({ requestId }) => answer(requestId, await store.get(requestId, now())),
  };

  async function handle(method, params, caller) {
    if (method === "initialize") return { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "holdfast-partner", version: "1.0.0" } };
    if (method === "ping") return {};
    if (method === "tools/list") return { tools: TOOLS };
    if (method !== "tools/call") throw Object.assign(new Error("Unknown method"), { code: -32601 });
    const { name, arguments: args = {} } = params ?? {};
    need(Object.hasOwn(run, name ?? ""), "Unknown tool"); need(args && typeof args === "object", "arguments must be an object");
    if (name !== "list_options") need(typeof args.requestId === "string" && UUID.test(args.requestId), "requestId is required and must be a UUID");
    return { content: [{ type: "text", text: JSON.stringify(await run[name](name === "list_options" ? args : { ...args, requestId: args.requestId.toLowerCase() }, caller)) }] };
  }

  return async function partner(request) {
    const origin = request.headers.get("Origin"), allowed = origin && (allowedOrigins.includes(origin) || (URL.canParse(origin) && new URL(origin).host === new URL(request.url).host)); // the host only: a proxy may pass https on as http
    const headers = { Vary: "Origin", "Cache-Control": "no-store", ...(allowed && { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "Content-Type, Accept, MCP-Protocol-Version, Mcp-Session-Id" }) };
    const reply = (body, status = 200) => Response.json(body, { status, headers }), fail = (code, message, id = null, status) => reply({ jsonrpc: "2.0", id, error: { code, message } }, status);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (request.method !== "POST") return fail(-32600, "Use POST", null, 405);
    // Stops other pages, not scripts. The unguessable requestId is what lets a caller touch a booking.
    if (origin && !allowed) return fail(-32600, "Origin not allowed", null, 403);
    const text = await request.text();
    if (text.length > 10_000) return fail(-32600, "Too large", null, 413);
    let m; try { m = JSON.parse(text); } catch { return fail(-32700, "Not JSON"); }
    if (!m || Array.isArray(m) || typeof m.method !== "string") return fail(-32600, "Send one JSON-RPC message");
    if (m.id === undefined) return new Response(null, { status: 202, headers }); // a notification
    try { return reply({ jsonrpc: "2.0", id: m.id, result: await handle(m.method, m.params, callerOf(request)) }); }
    catch (e) {
      if (e instanceof BadArgs) return fail(-32602, e.message, m.id);
      if (e.code === -32601) return fail(-32601, e.message, m.id);
      console.error(e); return fail(-32603, "Server error", m.id, 500); // the caller must treat this as unknown
    }
  };
}
