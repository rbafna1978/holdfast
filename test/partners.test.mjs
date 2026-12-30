import test, { before } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { FAULTS, withFaults } from "../partners/faults.js";
import { makeHandler, purgeOld } from "../partners/handler.js";

test("the site's own window may book, even if the host passes its address on as http", async () => {
  const ask = (url, origin) => makeHandler({ site: JSON.parse(readFileSync("partners/data/riverside_hall.json", "utf8")), caller: "https://holdfast.test", store: memoryStore() })(new Request(url, { method: "POST", headers: { Origin: origin }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }) }));
  assert.equal((await ask("http://hall.test/mcp", "https://hall.test")).status, 200);
  assert.equal((await ask("http://hall.test/mcp", "https://evil.test")).status, 403);
  assert.equal((await ask("http://hall.test/mcp", "null")).status, 403);
});
import { memoryStore } from "../kit/store-memory.js";

const IDS = ["riverside_hall", "larkspur_catering", "stagecraft_av"], CALLER = "http://127.0.0.1:8080", HOUR = 3_600_000;
const site = JSON.parse(readFileSync("partners/data/riverside_hall.json", "utf8")), room = site.options.find(o => o.capacity >= 60);
const date = new Date(Date.now() + 45 * 86_400_000).toISOString().slice(0, 10), contact = { name: "Demo Guest", email: "guest@example.com" };

function rig() {
  let at = Date.now(); const now = () => at, handler = makeHandler({ site, caller: CALLER, store: memoryStore(), now }), sandbox = crypto.randomUUID();
  const call = async (fault, name, args) => {
    const r = await handler(new Request(`https://hall.test/mcp${fault ? `?fault=${fault}` : ""}`, { method: "POST", headers: { Origin: CALLER }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) }));
    assert.equal(r.headers.get("Access-Control-Allow-Origin"), CALLER, "the page must be able to read every answer, errors too");
    return r.ok ? JSON.parse((await r.json()).result.content[0].text) : r.status;
  };
  const hold = (fault, requestId, day = date) => call(fault, "hold_slot", { requestId, sandbox, item: room.item, date: day, price: room.price, people: 60 });
  return { call, hold, id: () => crypto.randomUUID(), advance: ms => { at += ms; } };
}
const state = r => r.state ?? r;

test("taken: refused as just taken, and other dates are unaffected", async () => {
  const t = rig(), a = await t.hold("taken", t.id());
  assert.deepEqual([a.state, a.reason], ["refused", "Just taken"]); assert.equal(state(await t.hold("", t.id(), "2099-01-01")), "held");
});
test("down: no write or read gets an answer, and nothing is stored", async () => {
  const t = rig(), id = t.id(); assert.equal(await t.hold("down", id), 503); assert.equal(await t.call("down", "slot_status", { requestId: id }), 503);
  assert.equal(state(await t.call("", "slot_status", { requestId: id })), "none"); assert.equal(state(await t.hold("", t.id())), "held");
});
test("lost-confirm-reply: booked, the reply is lost, and a read finds it", async () => {
  const t = rig(), id = t.id(), f = "lost-confirm-reply"; await t.hold(f, id);
  assert.equal(await t.call(f, "confirm_slot", { requestId: id, contact }), 503); assert.equal(state(await t.call(f, "slot_status", { requestId: id })), "booked");
});
for (const [f, end] of [["silent-then-expired", "expired"], ["silent-then-booked", "booked"]]) test(`${f}: silent past its hold time, then ${end}`, async () => {
  const t = rig(), id = t.id(), h = await t.hold(f, id); assert.equal(h.state, "held");
  const wait = Date.parse(h.expiresAt); assert.equal(await t.call(f, "confirm_slot", { requestId: id, contact }), 503);
  for (const ms of [5000, 11_000]) { t.advance(ms); assert.equal(await t.call(f, "slot_status", { requestId: id }), 503); assert.equal(await t.call(f, "release_slot", { requestId: id }), 503); }
  assert.ok(wait, "expiry is on record"); t.advance(5000); // 21 seconds in
  assert.equal(state(await t.call(f, "slot_status", { requestId: id })), end);
});
test("a silent site stays silent for that plan only", async () => {
  const t = rig(), id = t.id(), other = t.id(); await t.hold("silent-then-booked", id); await t.call("silent-then-booked", "confirm_slot", { requestId: id, contact });
  assert.equal(state(await t.hold("", other, "2099-01-01")), "held"); assert.equal(state(await t.call("", "confirm_slot", { requestId: other, contact })), "booked");
});
test("an unknown fault name changes nothing; every listed fault has a label", async () => {
  const t = rig(); assert.equal(state(await t.hold("constructor", t.id())), "held"); assert.ok(Object.values(FAULTS).every(l => typeof l === "string" && l)); assert.equal(typeof withFaults, "function");
});
test("purge deletes a 25-hour-old row and keeps a 23-hour-old one", async () => {
  const store = memoryStore(), now = Date.now(), [old, recent] = [crypto.randomUUID(), crypto.randomUUID()];
  const row = requestId => ({ requestId, sandbox: crypto.randomUUID(), item: room.item, date, price: room.price, people: 60, state: "held", expiresAt: 0 });
  await store.hold(row(old), now - 25 * HOUR); await store.hold(row(recent), now - 23 * HOUR); await purgeOld(store, now);
  assert.equal(await store.get(old, now), null); assert.equal((await store.get(recent, now)).state, "expired");
});
test("each partner has a room for 60, and the hall and food have a choice that is too small", () => {
  for (const id of IDS) { const s = JSON.parse(readFileSync(`partners/data/${id}.json`, "utf8")); assert.equal(s.id, id); assert.ok(s.options.some(o => o.capacity >= 60)); for (const o of s.options) assert.ok(o.item && o.detail && o.price > 0 && Number.isInteger(o.capacity)); }
  assert.ok(site.options.some(o => o.capacity === 25));
});

// The rest reads what `npm run build` wrote.
const files = dir => readdirSync(dir, { recursive: true, withFileTypes: true }).filter(f => f.isFile()).map(f => `${f.parentPath}/${f.name}`);
for (const id of IDS) test(`built ${id}: says it is a demo, leaks no setting, and runs the unchanged runtime`, () => {
  const pub = `dist/${id}/public`; assert.match(readFileSync(`${pub}/index.html`, "utf8"), /Demo business\. Nothing here is real\./);
  const all = files(pub); assert.ok(all.length > 10); assert.ok(!all.some(f => /DATABASE_URL|postgres(ql)?:\/\//.test(readFileSync(f, "utf8"))));
  assert.ok(!all.some(f => /\.env|store-sql|setup-db/.test(f)));
  for (const f of files("vendor/agentify-website/runtime")) assert.ok(readFileSync(f).equals(readFileSync(f.replace("vendor/agentify-website", pub))), f);
  const v = JSON.parse(readFileSync(`dist/${id}/vercel.json`, "utf8")); assert.deepEqual(v.crons, [{ path: "/api/purge", schedule: "0 9 * * *" }]);
  assert.ok(existsSync(`dist/${id}/api/mcp.js`));
});
if (existsSync(".env.local")) process.loadEnvFile(".env.local");
test("the endpoints as built load, answer, and clean up", async () => {
  const hadUrl = process.env.DATABASE_URL, real = globalThis.fetch, sent = []; process.env.DATABASE_URL ||= "postgresql://u@db.test/x";
  globalThis.fetch = async (_, o) => { sent.push(String(o.body)); return Response.json({ command: "DELETE", rowCount: 0, rows: [], fields: [] }); };
  try {
    for (const id of IDS) {
      const { POST } = await import(`../dist/${id}/api/mcp.js`), { GET } = await import(`../dist/${id}/api/purge.js`);
      const r = await POST(new Request("https://hall.test/api/mcp", { method: "POST", headers: { Origin: CALLER }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) }));
      assert.equal((await r.json()).result.tools.length, 5); sent.length = 0; assert.equal((await GET()).status, 204); assert.match(sent.join(), /delete from bookings/);
    }
  } finally { globalThis.fetch = real; if (hadUrl === undefined) delete process.env.DATABASE_URL; }
});
test("the deployed endpoint itself, on Neon: answers a read, and cleanup runs", { skip: !process.env.DATABASE_URL }, async () => {
  const { POST } = await import("../dist/riverside_hall/api/mcp.js"), { GET } = await import("../dist/riverside_hall/api/purge.js");
  const r = await POST(new Request("https://hall.test/api/mcp", { method: "POST", headers: { Origin: CALLER }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_options", arguments: { date, sandbox: crypto.randomUUID() } } }) }));
  assert.equal(JSON.parse((await r.json()).result.content[0].text).options.length, site.options.length); assert.equal((await GET()).status, 204);
});
