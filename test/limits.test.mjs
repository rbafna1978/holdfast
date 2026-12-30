import test from "node:test";
import assert from "node:assert/strict";
import { createPartner } from "../kit/partner.js";
import { memoryStore } from "../kit/store-memory.js";
import { readFileSync } from "node:fs";
import { makeHandler } from "../partners/handler.js";
import { callerKey } from "../partners/caller.js";
import { partnerRig, SAMPLE } from "./helpers/rig.mjs";
const date = new Date(Date.now() + 45 * 86_400_000).toISOString().slice(0, 10), rig = () => partnerRig(createPartner, memoryStore());
const hold = (t, more = {}) => t.call("hold_slot", { requestId: crypto.randomUUID(), sandbox: crypto.randomUUID(), item: SAMPLE.big.item, date, price: SAMPLE.big.price, people: 60, ...more });

test("a flood of releases for unused IDs neither blocks a hold nor grows without end", async () => {
  const store = memoryStore(), t = partnerRig(createPartner, store);
  for (let i = 0; i < 5100; i++) await store.release(crypto.randomUUID(), t.now());
  const id = crypto.randomUUID(); assert.equal((await t.call("release_slot", { requestId: id })).result.state, "released"); assert.equal((await store.counts(null)).unused, 5100);
  assert.equal((await hold(t)).result.state, "held"); t.clock.advance(3_700_000); await hold(t); assert.equal((await store.counts(null)).unused, 0);
});
test("an uppercase sandbox is the same sandbox", async () => {
  const t = rig(), sandbox = crypto.randomUUID(); assert.equal((await hold(t, { sandbox: sandbox.toUpperCase() })).result.state, "held"); assert.equal((await hold(t, { sandbox })).result.reason, "Just taken");
});
test("an absurd number of people is an error, not a crash", async () => { assert.equal((await hold(rig(), { people: 3e9 })).error.code, -32602); });
test("today is not over yet for a visitor behind UTC", async () => {
  const store = memoryStore(), at = Date.parse("2027-01-06T03:00:00Z"), handler = createPartner({ prefix: "T", items: [SAMPLE.big], store, allowedOrigins: [], now: () => at }); // 9 PM on the 5th in Chicago
  const ask = async date => JSON.parse((await (await handler(new Request("https://x.test/mcp", { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "hold_slot", arguments: { requestId: crypto.randomUUID(), sandbox: crypto.randomUUID(), item: SAMPLE.big.item, date, price: 240, people: 5 } } }) }))).json()).result.content[0].text);
  assert.equal((await ask("2027-01-05")).state, "held"); assert.equal((await ask("2027-01-04")).reason, "Date has passed");
});

const FROM = ip => ({ "X-Forwarded-For": ip });
const site = JSON.parse(readFileSync("partners/data/riverside_hall.json", "utf8"));
function desk(store = memoryStore()) {
  let skew = 0; const now = () => Date.now() + skew, handler = makeHandler({ site, caller: "https://holdfast.test", store, now, secret: "s" });
  const call = async (name, args, headers = {}) => JSON.parse((await (await handler(new Request("https://hall.test/mcp", { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) }))).json()).result.content[0].text);
  const take = headers => call("hold_slot", { requestId: crypto.randomUUID(), sandbox: crypto.randomUUID(), item: "Main room", date, price: 240, people: 60 }, headers);
  return { store, call, take, advance: ms => { skew += ms; } };
}
test("one address gets 60 holds an hour, however many visitors it pretends to be, and nobody else is affected", async () => {
  const t = desk(); for (let i = 0; i < 60; i++) assert.equal((await t.take(FROM("203.0.113.7"))).state, "held");
  const over = await t.take(FROM("203.0.113.7")); assert.deepEqual([over.state, over.reason], ["refused", "Too many tries from your network. Try again in an hour"]);
  assert.equal((await t.take(FROM("198.51.100.4"))).state, "held"); t.advance(3_601_000); assert.equal((await t.take(FROM("203.0.113.7"))).state, "held");
});
test("releases of unused IDs count too, and past the limit they are answered but not stored", async () => {
  const t = desk(); for (let i = 0; i < 70; i++) assert.equal((await t.call("release_slot", { requestId: crypto.randomUUID() }, FROM("203.0.113.7"))).state, "released");
  assert.equal((await t.store.counts(null)).unused, 60);
});
test("a visitor over the limit can still finish or undo what they hold", async () => {
  const t = desk(), requestId = crypto.randomUUID(), h = FROM("203.0.113.7"); await t.call("hold_slot", { requestId, sandbox: crypto.randomUUID(), item: "Main room", date, price: 240, people: 60 }, h); for (let i = 0; i < 60; i++) await t.take(h);
  assert.equal((await t.call("confirm_slot", { requestId, contact: { name: "Demo Guest", email: "guest@example.com" } }, h)).state, "booked"); assert.equal((await t.call("release_slot", { requestId }, h)).state, "released");
});
test("the address itself is never kept, and an IPv6 household counts once", () => {
  const key = ip => callerKey(new Request("https://x.test", { headers: FROM(ip) }), "s");
  assert.match(key("203.0.113.7"), /^[0-9a-f]{32}$/); assert.notEqual(key("203.0.113.7"), key("203.0.113.8")); assert.equal(key("2001:db8:1:2::5"), key("2001:db8:1:2:aaaa:bbbb:cccc:dddd")); assert.notEqual(key("2001:db8:1:2::5"), key("2001:db8:1:3::5"));
  assert.equal(key("::ffff:203.0.113.7"), key("203.0.113.7")); assert.equal(callerKey(new Request("https://x.test"), "s"), null); assert.notEqual(key("203.0.113.7"), callerKey(new Request("https://x.test", { headers: FROM("203.0.113.7") }), "other"));
});
test("500 holds at the same moment from one address: still only 60", async () => {
  const t = desk(), all = await Promise.all(Array.from({ length: 500 }, () => t.take(FROM("203.0.113.7"))));
  assert.equal(all.filter(r => r.state === "held").length, 60); assert.ok(all.every(r => r.state === "held" || r.reason === "Too many tries from your network. Try again in an hour"));
});
test("100 releases of unused IDs at the same moment: 60 stored, all answered", async () => {
  const t = desk(), all = await Promise.all(Array.from({ length: 100 }, () => t.call("release_slot", { requestId: crypto.randomUUID() }, FROM("203.0.113.7"))));
  assert.ok(all.every(r => r.state === "released")); assert.equal((await t.store.counts(null)).unused, 60);
});
test("a site takes 5,000 rows in all, then says so", async () => {
  const store = memoryStore(), t = desk(store); for (let i = 0; i < 5000; i++) await store.hold({ requestId: crypto.randomUUID(), sandbox: crypto.randomUUID(), item: "x", date, state: "held", expiresAt: 9e15 }, Date.now());
  assert.equal((await t.take(FROM("203.0.113.7"))).reason, "Demo limit reached");
});
