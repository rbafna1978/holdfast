// The server-side cleanup for plans whose page never came back.
import test, { after, describe } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { neon } from "@neondatabase/serverless";
import { memoryPlans, sqlPlans, sweep } from "../kit/sweep.js";
import { memoryStore } from "../kit/store-memory.js";
import { createPartner } from "../kit/partner.js";
import { plansApi } from "../dist/site/plans-api.js";
import { SAMPLE } from "./helpers/rig.mjs";
import { pglite } from "./helpers/pglite.mjs";
if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const uuid = () => crypto.randomUUID(), MIN = 60_000, IDS = ["hall", "food", "av"], SITES = Object.fromEntries(IDS.map(id => [id, `https://${id}.test/mcp`]));
const legs = () => IDS.map(partner => ({ partner, requestId: uuid() }));

const suite = (name, plans) => describe(name, () => {
  const mine = async (id, before) => (await plans.due(before, 1000)).find(p => p.id === id);
  test(`${name}: a plan is due once it is old enough, keeps its first record, and goes when settled`, async () => {
    const at = Date.now(), p = { id: uuid(), legs: legs() }; await plans.save(p, at - 11 * MIN, null); await plans.save({ ...p, legs: [] }, at, null);
    assert.equal(await mine(p.id, at - 12 * MIN), undefined); assert.deepEqual((await mine(p.id, at - 10 * MIN)).legs, p.legs);
    await plans.remove(p.id); assert.equal(await mine(p.id, at), undefined);
  });
  test(`${name}: one network can only leave so many plans open`, async () => {
    const at = Date.now(), caller = uuid(), all = Array.from({ length: 4 }, () => ({ id: uuid(), legs: legs() })); for (const p of all) await plans.save(p, at - MIN, caller, { caller: 2, total: 1e6 });
    const kept = (await Promise.all(all.map(p => mine(p.id, at)))).filter(Boolean); assert.equal(kept.length, 2); for (const p of all) await plans.remove(p.id);
  });
  test(`${name}: a plan nobody could settle is dropped after two days`, async () => {
    const at = Date.now(), p = { id: uuid(), legs: legs() }; await plans.save(p, at - 49 * 60 * MIN, null); await plans.purge(at - 48 * 60 * MIN); assert.equal(await mine(p.id, at), undefined);
  });
});
suite("plans in memory", memoryPlans());
const lite = await pglite(); suite("plans in Postgres (PGlite)", sqlPlans(lite)); after(() => lite.close());
if (process.env.DATABASE_URL) suite("plans in Neon", sqlPlans(neon(process.env.DATABASE_URL)));

// Three sites with a clock the test moves. `states`: what each site had reached when the page died.
async function crash(states) {
  let clock = Date.now(); const now = () => clock, silent = new Set(), calls = [], plans = memoryPlans(), plan = { id: uuid(), legs: legs() }, sandbox = uuid();
  const sites = Object.fromEntries(IDS.map(id => [id, createPartner({ prefix: "T", items: [SAMPLE.big], store: memoryStore(), allowedOrigins: [], now })]));
  const fetchImpl = async (url, o) => { const id = new URL(url).hostname.split(".")[0], { params } = JSON.parse(o.body); calls.push(`${id} ${params.name}`); return silent.has(id) ? new Response(null, { status: 503 }) : sites[id](new Request(url, { method: "POST", body: o.body })); };
  const call = async (i, name, args) => JSON.parse((await (await fetchImpl(SITES[IDS[i]], { body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: { requestId: plan.legs[i].requestId, ...args } } }) })).json()).result.content[0].text).state;
  for (const [i, s] of states.entries()) if (s !== "none") { await call(i, "hold_slot", { sandbox, item: "Main room", date: "2099-02-12", price: 240, people: 60 }); if (s === "booked") await call(i, "confirm_slot", { contact: { name: "Demo Guest", email: "guest@example.com" } }); }
  await plans.save(plan, now(), null); calls.length = 0;
  return { silent, calls, plans, plan, later: ms => { clock += ms; }, run: () => sweep({ store: plans, sites: SITES, now, fetchImpl, waits: [] }), truth: () => { silent.clear(); return Promise.all(IDS.map((_, i) => call(i, "slot_status"))); } };
}
test("one site booked and the page is gone: the sweep cancels it", async () => {
  const c = await crash(["booked", "held", "held"]); c.later(11 * MIN); assert.deepEqual(await c.run(), { booked: 0, undone: 1, waiting: 0 });
  assert.deepEqual(await c.truth(), ["released", "expired", "expired"]); assert.deepEqual(await c.run(), { booked: 0, undone: 0, waiting: 0 });
});
test("all three booked: the sweep leaves the booking alone", async () => {
  const c = await crash(["booked", "booked", "booked"]); c.later(11 * MIN); assert.deepEqual(await c.run(), { booked: 1, undone: 0, waiting: 0 });
  assert.ok(!c.calls.some(s => /release|confirm|hold/.test(s))); assert.deepEqual(await c.truth(), ["booked", "booked", "booked"]);
});
test("a plan whose holds may still be confirmed is not touched", async () => { const c = await crash(["booked", "held", "held"]); c.later(9 * MIN); assert.deepEqual(await c.run(), { booked: 0, undone: 0, waiting: 0 }); assert.deepEqual(c.calls, []); });
test("a silent site proves nothing: the others stay booked until it answers", async () => {
  const c = await crash(["booked", "booked", "booked"]); c.later(11 * MIN); c.silent.add("av"); assert.deepEqual(await c.run(), { booked: 0, undone: 0, waiting: 1 }); assert.ok(!c.calls.some(s => /release/.test(s)));
  c.silent.clear(); assert.deepEqual(await c.run(), { booked: 1, undone: 0, waiting: 0 });
});
test("one site is not booked and one is silent: the booked one is cancelled now, the silent one at a later sweep", async () => {
  const c = await crash(["booked", "held", "booked"]); c.later(11 * MIN); c.silent.add("av"); assert.deepEqual(await c.run(), { booked: 0, undone: 0, waiting: 1 });
  c.silent.clear(); assert.deepEqual(await c.run(), { booked: 0, undone: 1, waiting: 0 }); assert.deepEqual(await c.truth(), ["released", "expired", "released"]);
});
test("the sweep never confirms anything", async () => { for (const s of [["held", "held", "held"], ["none", "none", "none"], ["booked", "held", "none"]]) { const c = await crash(s); c.later(11 * MIN); await c.run(); assert.ok(!c.calls.some(x => /confirm|hold/.test(x))); assert.ok(!(await c.truth()).includes("booked")); } });

test("the endpoint takes only known sites and proper IDs, from this page, and never an address", async () => {
  const store = memoryPlans(), api = plansApi({ store, sites: SITES, secret: "s" }), id = uuid(), good = { id, legs: legs() }, quiet = console.error; console.error = () => {};
  const send = async (method, body, origin = "https://holdfast.test") => (await api.plans(new Request("https://holdfast.test/api/plans", { method, headers: { Origin: origin }, body: typeof body === "string" ? body : JSON.stringify(body) }))).status, count = async () => (await store.due(Date.now() + 1, 99)).length;
  for (const bad of ["{", "null", {}, { ...good, id: "x" }, { ...good, legs: [] }, { ...good, legs: "x" }, { ...good, legs: [null] }, { ...good, legs: [...good.legs, good.legs[0]] }, { ...good, legs: [{ partner: "evil", requestId: uuid() }] }, { ...good, legs: [{ partner: "constructor", requestId: uuid() }] }, { ...good, legs: [{ partner: "hall", requestId: "1" }] }, "x".repeat(5000)]) assert.equal(await send("POST", bad), 400, JSON.stringify(bad).slice(0, 80));
  assert.equal(await send("POST", good, "https://evil.test"), 403); assert.equal(await count(), 0);
  assert.equal(await send("POST", { ...good, email: "a@b.c", legs: good.legs.map(l => ({ ...l, mcpUrl: "https://evil.test" })) }), 204); assert.deepEqual((await store.due(Date.now() + 1, 9))[0].legs, good.legs);
  assert.equal(await send("DELETE", { id: "x" }), 400); assert.equal(await send("DELETE", { id }), 204); assert.equal(await count(), 0); assert.equal(await send("PUT", good), 405); console.error = quiet;
});
