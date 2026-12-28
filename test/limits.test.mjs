import test from "node:test";
import assert from "node:assert/strict";
import { createPartner } from "../kit/partner.js";
import { memoryStore } from "../kit/store-memory.js";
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
