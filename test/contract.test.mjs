import test from "node:test";
import assert from "node:assert/strict";
import { createPartner } from "../kit/partner.js";
import { memoryStore } from "../kit/store-memory.js";
import { contractSuite } from "./contract-suite.mjs";
import { partnerRig, SAMPLE } from "./helpers/rig.mjs";

const store = memoryStore(), rig = partnerRig(createPartner, store);
contractSuite(test, "memory", { ...rig, sample: SAMPLE });

test("the contact is never stored", async () => {
  const requestId = crypto.randomUUID(), date = new Date(rig.now() + 9e8).toISOString().slice(0, 10);
  await rig.call("hold_slot", { requestId, sandbox: crypto.randomUUID(), item: SAMPLE.big.item, date, price: SAMPLE.big.price, people: 60 });
  await rig.call("confirm_slot", { requestId, contact: { name: "Demo Guest", email: "guest@example.com" } });
  const row = JSON.stringify(await store.get(requestId, rig.now())); assert.match(row, /booked/); assert.doesNotMatch(row, /Guest|@/);
});
test("CORS: the caller's origin is named, others are not", async () => {
  const pre = origin => rig.handler(new Request("https://hall.test/mcp", { method: "OPTIONS", headers: { Origin: origin } }));
  assert.equal((await pre("https://holdfast.test")).headers.get("access-control-allow-origin"), "https://holdfast.test");
  assert.equal((await pre("https://evil.test")).headers.get("access-control-allow-origin"), null);
});
test("bad JSON, a batch, a huge body and GET are refused", async () => {
  const send = (body, method = "POST") => rig.handler(new Request("https://hall.test/mcp", { method, body }));
  assert.equal((await (await send("{")).json()).error.code, -32700);
  assert.equal((await (await send("[]")).json()).error.code, -32600);
  assert.equal((await send("x".repeat(20_000))).status, 413); assert.equal((await send(undefined, "GET")).status, 405);
});
