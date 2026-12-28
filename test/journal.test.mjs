import test, { after } from "node:test";
import assert from "node:assert/strict";
import { newPlan, bookAll } from "../kit/coordinator.js";
import { journal, resume, withPlanLock } from "../kit/journal.js";
import { startPartner } from "./helpers/partners.mjs";
import { SAMPLE } from "./helpers/rig.mjs";
const stops = []; after(() => stops.forEach(s => s()));
const contact = { name: "Demo Guest", email: "guest@example.com" }, date = new Date(Date.now() + 45 * 86_400_000).toISOString().slice(0, 10);
const storage = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => { m.set(k, String(v)); }, removeItem: k => { m.delete(k); }, all: () => [...m.values()].join() }; };
// Web Locks, as far as ifAvailable goes. Node has no navigator.locks for tests to rely on.
const locks = () => { const held = new Set(); return { async request(name, { ifAvailable }, fn) { if (held.has(name)) { assert.ok(ifAvailable); return fn(null); } held.add(name); try { return await fn({ name }); } finally { held.delete(name); } } }; };

async function setup() {
  const sites = await Promise.all([startPartner(), startPartner()]); stops.push(...sites.map(s => s.stop));
  const plan = newPlan({ sandbox: crypto.randomUUID(), date, people: 60, items: sites.map((s, i) => ({ partner: `s${i}`, label: `Site ${i}`, mcpUrl: s.mcpUrl, item: SAMPLE.big.item, price: SAMPLE.big.price })) });
  return { sites, plan, store: storage(), truth: () => Promise.all(sites.map((s, i) => s.state(plan.legs[i].requestId))), sent: op => sites.map(s => s.writes(op)) };
}
// The tab closes when `when(op)` first matches: that call reaches the site, and nothing after it is sent or saved.
function closing(t, j, when) {
  let closed = false; const real = globalThis.fetch;
  return { closed: () => closed, save: p => (closed ? new Promise(() => {}) : j.save(p)),
    fetchImpl: async (u, o) => { if (closed) return new Promise(() => {}); const r = await real(u, o); if (when(JSON.parse(o.body).params.name, u)) closed = true; return closed ? new Promise(() => {}) : r; } };
}
const until = async f => { for (let i = 0; i < 200 && !f(); i++) await new Promise(r => setTimeout(r, 5)); await new Promise(r => setTimeout(r, 40)); assert.ok(f()); };

test("closed while holding, then reopened: every hold is released, nothing is confirmed", async () => {
  const t = await setup(), j = journal(t.store), tab = closing(t, j, op => op === "hold_slot");
  bookAll(t.plan, { contact, ...tab }); await until(tab.closed);
  assert.ok((await t.truth()).includes("held"));
  const plan = await resume(journal(t.store).load(), { save: j.save });
  assert.equal(plan.outcome, "none"); assert.ok(!(await t.truth()).some(s => s === "held" || s === "booked")); assert.deepEqual(t.sent("confirm_slot"), [0, 0]);
});
test("closed after both confirms were sent, then reopened: booked, no second confirm", async () => {
  const t = await setup(), j = journal(t.store); let n = 0, tab = closing(t, j, op => op === "confirm_slot" && ++n === 2);
  bookAll(t.plan, { contact, ...tab }); await until(tab.closed);
  assert.equal(j.load().confirmSent, true);
  const plan = await resume(j.load(), { save: j.save });
  assert.equal(plan.outcome, "booked"); assert.deepEqual(await t.truth(), ["booked", "booked"]); assert.deepEqual(t.sent("confirm_slot"), [1, 1]);
});
test("closed when only one confirm got out: reopening cancels that booking", async () => {
  const t = await setup(), j = journal(t.store), real = globalThis.fetch; let closed = false;
  const fetchImpl = async (u, o) => { if (closed || (o.body.includes("confirm_slot") && u === t.sites[1].mcpUrl)) return new Promise(() => {}); const r = await real(u, o); if (o.body.includes("confirm_slot")) closed = true; return closed ? new Promise(() => {}) : r; };
  bookAll(t.plan, { contact, fetchImpl, save: j.save, timeoutMs: 60_000 }); await until(() => closed);
  assert.deepEqual(await t.truth(), ["booked", "held"]);
  const plan = await resume(j.load(), { save: j.save });
  assert.equal(plan.outcome, "none"); assert.deepEqual(await t.truth(), ["released", "released"]);
});
test("reopened while a site is still silent: stays unknown, and the record is kept", async () => {
  const t = await setup(), j = journal(t.store); t.sites[1].break("down-after-confirm_slot");
  await bookAll(t.plan, { contact, save: j.save, waits: [10] }); assert.equal(j.load().outcome, "unknown");
  let plan = await resume(j.load(), { save: j.save, waits: [10] }); assert.equal(plan.outcome, "unknown"); assert.deepEqual(await t.truth(), ["booked", "booked"]);
  t.sites[1].mend(); plan = await resume(j.load(), { save: j.save }); assert.equal(plan.outcome, "booked");
});
test("the saved plan never holds the contact", async () => {
  const t = await setup(), j = journal(t.store), seen = []; await bookAll(t.plan, { contact, save: p => { const r = j.save(p); seen.push(t.store.all()); return r; } });
  assert.ok(seen.length >= 3); assert.ok(seen.every(s => s.includes(t.plan.id) && !/Guest|example\.com/.test(s)));
});
test("nothing to resume: finished, cleared, damaged or older than 24 hours", async () => {
  const s = storage(), j = journal(s); assert.equal(j.load(), null);
  const plan = { id: "x", createdAt: Date.now(), outcome: "unknown", legs: [] };
  s.setItem("holdfast-plan", "{"); assert.equal(j.load(), null); s.setItem("holdfast-plan", '"text"'); assert.equal(j.load(), null);
  await j.save(plan); assert.equal(j.load().id, "x"); assert.equal(journal(s, () => Date.now() + 86_400_001).load(), null); j.clear("x"); assert.equal(j.load(), null);
});
test("a second tab is told the plan is busy and sends nothing", async () => {
  const l = locks(); let ran = 0, free; const first = withPlanLock(l, () => new Promise(r => { free = r; }));
  assert.equal(await withPlanLock(l, () => { ran++; }), "busy"); assert.equal(ran, 0);
  free("done"); assert.equal(await first, "done"); assert.equal(await withPlanLock(l, async () => "next"), "next");
});
test("a browser with full or blocked storage does not book", async () => {
  const t = await setup(), j = journal({ setItem() { throw new Error("QuotaExceeded"); }, getItem: () => null });
  await assert.rejects(bookAll(t.plan, { contact, save: j.save })); assert.deepEqual(t.sent("hold_slot"), [0, 0]);
});

test("clearing one plan never removes another tab's", async () => {
  const j = journal(storage()); await j.save({ id: "theirs", createdAt: Date.now(), outcome: "unknown", legs: [] }); j.clear("mine"); assert.equal(j.load().id, "theirs"); j.clear("theirs"); assert.equal(j.load(), null);
});
test("a plan is forgotten 24 hours after it was made, however often it was saved", async () => {
  const s = storage(), made = Date.now(); await journal(s, () => made + 80_000_000).save({ id: "x", createdAt: made, outcome: "unknown", legs: [] });
  assert.equal(journal(s, () => made + 80_000_000).load().id, "x"); assert.equal(journal(s, () => made + 86_400_001).load(), null);
});
