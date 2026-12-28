// The "unknown" case against real HTTP partners. Run: node --test unknown.test.mjs
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { servers } from "./server.mjs";
import { bookAll, recheck, watch } from "./src/coordinator.js";
const A = "http://localhost:8081", B = "http://[::1]:8083";
const get = u => fetch(u).then(r => r.json());
const items = [{ label: "Hall", origin: A, item: "Room", date: "2027-02-12", price: 240 }, { label: "AV", origin: B, item: "PA", date: "2027-02-12", price: 130 }];
const setup = (a, b, holdMs = 1500) => Promise.all([get(`${A}/test/fault?set=${a}&holdMs=${holdMs}`), get(`${B}/test/fault?set=${b}&holdMs=${holdMs}`)]);
const online = o => get(`${o}/test/fault?keep=1`);
const truth = async () => [(await get(`${A}/test/log`)).states[0], (await get(`${B}/test/log`)).states[0]];
const count = async (o, op) => (await get(`${o}/test/log`)).writes.filter(w => w === op).length;
after(() => servers.forEach(s => { s.close(); s.closeAllConnections(); }));

test("hold expires unconfirmed while AV is silent: hall is cancelled by itself", async () => {
  await setup("", "dies-at-confirm");
  const plan = await bookAll(items, {});
  assert.equal(plan.outcome, "unknown"); assert.equal((await truth())[0], "booked");
  setTimeout(() => online(B), 1700);
  await watch(plan, { every: 150, forMs: 5000 });
  assert.equal(plan.outcome, "none"); assert.equal((await truth())[0], "released"); assert.notEqual((await truth())[1], "booked");
});
test("AV booked before going silent: waiting ends in booked, nothing is cancelled", async () => {
  await setup("", "dies-after-confirm");
  const plan = await bookAll(items, {}); assert.equal(plan.outcome, "unknown");
  await online(B); await recheck(plan); // the "check again" button
  assert.equal(plan.outcome, "booked"); assert.deepEqual(await truth(), ["booked", "booked"]);
});
test("AV stays silent past its hold: never called booked or free, hall kept", async () => {
  await setup("", "dies-after-confirm", 400);
  const plan = await bookAll(items, {}); await watch(plan, { every: 150, forMs: 900 });
  assert.equal(plan.outcome, "unknown"); assert.equal((await truth())[0], "booked");
});
test("visitor cancels a plan stuck on unknown: AV's booking is cancelled when it returns", async () => {
  await setup("", "dies-after-confirm");
  const plan = await bookAll(items, {}); await recheck(plan, { cancel: true });
  assert.equal((await truth())[0], "released"); assert.equal(plan.outcome, "unknown");
  await online(B); await recheck(plan);
  assert.equal(plan.outcome, "none"); assert.deepEqual(await truth(), ["released", "released"]);
});
test("cancelling the hall loses its reply: it is read, then finished", async () => {
  await setup("lost-release-reply", "refuses-confirm");
  const plan = await bookAll(items, {});
  assert.equal(plan.outcome, "none"); assert.equal((await truth())[0], "released");
});
test("the same confirm delivered twice is one booking", async () => {
  await setup("", ""); const requestId = crypto.randomUUID();
  const post = op => fetch(`${A}/api/${op}`, { method: "POST", body: JSON.stringify({ requestId }) }).then(r => r.json());
  await post("hold"); const [x, y] = await Promise.all([post("confirm"), post("confirm")]);
  assert.equal(x.state, "booked"); assert.deepEqual(x, y); assert.equal((await truth()).length, 2); assert.equal(await count(A, "confirm"), 2);
});
test("a late confirm cannot revive a cancelled hold", async () => {
  await setup("", ""); const requestId = crypto.randomUUID();
  const post = op => fetch(`${A}/api/${op}`, { method: "POST", body: JSON.stringify({ requestId }) }).then(r => r.json());
  await post("hold"); await post("release"); assert.equal((await post("confirm")).state, "released");
});
