// The partner contract as tests. Runs against any store, or any live URL through kit/check-contract.mjs.
import assert from "node:assert/strict";
const uuid = () => crypto.randomUUID();
const CONTACT = { name: "Demo Guest", email: "guest@example.com" };

// call(tool, args, { origin }?) -> { status, result?, error? }. sample: two items, `small` too small for 60.
export function contractSuite(test, name, { call, clock, rpc, sample, now = Date.now }) {
  const date = new Date(now() + 45 * 86_400_000).toISOString().slice(0, 10);
  const args = (more = {}) => ({ requestId: uuid(), sandbox: uuid(), item: sample.big.item, date, price: sample.big.price, people: 60, ...more });
  const ok = async (tool, a) => { const r = await call(tool, a); assert.ok(r.result, `${tool}: ${JSON.stringify(r)}`); return r.result; };
  const t = (title, fn, needs = true) => test(`${name}: ${title}`, { skip: !needs && "needs a clock" }, fn);

  t("hold, confirm, status", async () => {
    const a = args(), held = await ok("hold_slot", a);
    assert.equal(held.state, "held"); assert.equal(held.requestId, a.requestId);
    const booked = await ok("confirm_slot", { requestId: a.requestId, contact: CONTACT });
    assert.equal(booked.state, "booked"); assert.ok(booked.reference);
    assert.deepEqual(await ok("slot_status", { requestId: a.requestId }), booked);
  });
  t("a missing or malformed requestId is an error and changes nothing", async () => {
    for (const requestId of [undefined, "", "1", 7, null, `${uuid()}x`]) for (const tool of ["hold_slot", "confirm_slot", "release_slot", "slot_status"])
      assert.equal((await call(tool, { ...args(), contact: CONTACT, requestId })).error?.code, -32602, `${tool} ${requestId}`);
  });
  t("an unseen requestId is none", async () => assert.equal((await ok("slot_status", { requestId: uuid() })).state, "none"));
  t("confirming an unseen requestId books nothing", async () => assert.equal((await ok("confirm_slot", { requestId: uuid(), contact: CONTACT })).state, "none"));
  t("the same confirm twice at once is one booking", async () => {
    const a = args(); await ok("hold_slot", a);
    const c = () => ok("confirm_slot", { requestId: a.requestId, contact: CONTACT }), [x, y] = await Promise.all([c(), c()]);
    assert.equal(x.state, "booked"); assert.deepEqual(x, y);
  });
  t("the same hold twice is one hold", async () => { const a = args(), x = await ok("hold_slot", a); assert.equal(x.state, "held"); assert.deepEqual(await ok("hold_slot", a), x); });
  t("the same requestId for something else is an error", async () => {
    const a = args(), x = await ok("hold_slot", a);
    for (const other of [{ people: 59 }, { item: sample.small.item, price: sample.small.price }, { price: a.price + 1 }]) assert.equal((await call("hold_slot", { ...a, ...other })).error?.code, -32602);
    assert.deepEqual(await ok("slot_status", { requestId: a.requestId }), x);
  });
  t("a late confirm cannot revive a released hold", async () => {
    const a = args(); await ok("hold_slot", a);
    assert.equal((await ok("release_slot", { requestId: a.requestId })).state, "released");
    assert.equal((await ok("confirm_slot", { requestId: a.requestId, contact: CONTACT })).state, "released");
  });
  t("releasing a booking cancels it, and twice is the same", async () => {
    const a = args(); await ok("hold_slot", a); await ok("confirm_slot", { requestId: a.requestId, contact: CONTACT });
    const r = () => ok("release_slot", { requestId: a.requestId }); assert.equal((await r()).state, "released"); assert.equal((await r()).state, "released");
  });
  t("a hold that arrives after its release does nothing", async () => {
    const a = args(); assert.equal((await ok("release_slot", { requestId: a.requestId })).state, "released");
    assert.equal((await ok("hold_slot", a)).state, "released");
  });
  t("an expired hold cannot be confirmed", async () => {
    const a = args(); await ok("hold_slot", a); clock.advance(301_000);
    assert.equal((await ok("confirm_slot", { requestId: a.requestId, contact: CONTACT })).state, "expired");
    assert.equal((await ok("release_slot", { requestId: a.requestId })).state, "expired");
  }, !!clock);
  t("an expired hold frees the slot", async () => { const a = args(); await ok("hold_slot", a); clock.advance(301_000); assert.equal((await ok("hold_slot", { ...a, requestId: uuid() })).state, "held"); }, !!clock);
  t("wrong price, unknown item and past date are refused with a reason", async () => {
    let r = await ok("hold_slot", args({ price: 1 })); assert.equal(r.state, "refused"); assert.match(r.reason, new RegExp(`\\$${sample.big.price}\\b`));
    r = await ok("hold_slot", args({ item: "Ballroom" })); assert.deepEqual([r.state, r.reason], ["refused", "No such item"]);
    r = await ok("hold_slot", args({ date: "2020-01-01" })); assert.deepEqual([r.state, r.reason], ["refused", "Date has passed"]);
  });
  t("an option too small for the party is refused", async () => {
    const r = await ok("hold_slot", args({ item: sample.small.item, price: sample.small.price }));
    assert.deepEqual([r.state, r.reason], ["refused", `Holds up to ${sample.small.capacity} people`]);
  });
  t("a refusal is final for its requestId", async () => { const a = args({ price: 1 }), r = await ok("hold_slot", a); assert.deepEqual(await ok("hold_slot", a), r); assert.equal((await ok("confirm_slot", { requestId: a.requestId, contact: CONTACT })).state, "refused"); });
  t("one slot is held once per sandbox, and sandboxes do not collide", async () => {
    const a = args(); await ok("hold_slot", a);
    const r = await ok("hold_slot", { ...a, requestId: uuid() }); assert.deepEqual([r.state, r.reason], ["refused", "Just taken"]);
    assert.equal((await ok("hold_slot", args())).state, "held");
  });
  t("releasing frees the slot", async () => { const a = args(); await ok("hold_slot", a); await ok("release_slot", { requestId: a.requestId }); assert.equal((await ok("hold_slot", { ...a, requestId: uuid() })).state, "held"); });
  t("list_options gives price, capacity and what is free", async () => {
    const a = args(), list = async () => (await ok("list_options", { date, sandbox: a.sandbox })).options.find(o => o.item === a.item);
    assert.deepEqual(await list(), { ...sample.big, free: true }); await ok("hold_slot", a); assert.equal((await list()).free, false);
  });
  t("hold time is kept between 10 and 600 seconds", async () => {
    for (const [holdSeconds, want] of [[5, 10], [9999, 600], [undefined, 300]]) {
      const from = now(), r = await ok("hold_slot", args({ holdSeconds })), got = (Date.parse(r.expiresAt) - from) / 1000;
      assert.ok(got > want - 5 && got < want + 5, `${holdSeconds}: ${got}`);
    }
  });
  t("bad arguments are errors", async () => {
    for (const bad of [{ people: 0 }, { people: 2.5 }, { people: "60" }, { price: "240" }, { date: "2027-02-30" }, { date: "Friday" }, { sandbox: "x" }, { holdSeconds: "60" }, { item: 5 }])
      assert.equal((await call("hold_slot", args(bad))).error?.code, -32602, JSON.stringify(bad));
  });
  t("only the demo contact domain is accepted, and the hold stays", async () => {
    const a = args(); await ok("hold_slot", a);
    for (const contact of [undefined, { name: "A", email: "real@gmail.com" }, { name: "A", email: "x@example.com.evil.test" }, { name: "", email: "guest@example.com" }]) assert.equal((await call("confirm_slot", { requestId: a.requestId, contact })).error?.code, -32602);
    assert.equal((await ok("slot_status", { requestId: a.requestId })).state, "held");
  });
  t("another site's page is refused", async () => {
    const a = args(); assert.equal((await call("hold_slot", a, { origin: "https://evil.test" })).status, 403);
    assert.equal((await ok("slot_status", { requestId: a.requestId })).state, "none");
  });
  t("the 21st request in a sandbox is refused, repeats still answer", async () => {
    const first = args(); await ok("hold_slot", first);
    for (let i = 0; i < 19; i++) await ok("hold_slot", args({ sandbox: first.sandbox, price: 1 }));
    const r = await ok("hold_slot", args({ sandbox: first.sandbox })); assert.deepEqual([r.state, r.reason], ["refused", "Demo limit reached"]);
    assert.equal((await ok("hold_slot", first)).state, "held");
  });
  t("it is an MCP server with a requestId on every booking tool", async () => {
    assert.equal((await rpc("initialize", { protocolVersion: "2025-06-18" })).result.protocolVersion, "2025-06-18");
    const { tools } = (await rpc("tools/list")).result; assert.equal(tools.length, 5);
    for (const x of tools) assert.equal(x.inputSchema.required.includes("requestId"), x.name !== "list_options", x.name);
    assert.equal((await rpc("nope")).error.code, -32601); assert.equal((await call("nope", {})).error.code, -32602);
  });
}
