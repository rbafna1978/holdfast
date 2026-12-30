import test, { after, describe } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { neon } from "@neondatabase/serverless";
import { createPartner } from "../kit/partner.js";
import { sqlStore } from "../kit/store-sql.js";
import { contractSuite } from "./contract-suite.mjs";
import { partnerRig, SAMPLE } from "./helpers/rig.mjs";
import { pglite } from "./helpers/pglite.mjs";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const url = process.env.DATABASE_URL, uuid = () => crypto.randomUUID();

const suite = (name, sql) => describe(name, { concurrency: 8 }, () => {
  const partner = `test-${uuid()}`, store = sqlStore(sql, partner), rig = partnerRig(createPartner, store);
  contractSuite(test, name, { ...rig, sample: SAMPLE });
  const row = more => ({ requestId: uuid(), sandbox: uuid(), item: "Main room", date: "2027-02-12", price: 240, people: 60, state: "held", expiresAt: Date.now() + 60_000, ...more });

  test(`${name}: 20 holds for one slot at once give exactly one`, async () => {
    const same = row(), all = await Promise.all(Array.from({ length: 20 }, () => store.hold({ ...same, requestId: uuid() }, Date.now())));
    assert.equal(all.filter(r => r.state === "held").length, 1); assert.equal(all.filter(r => r.reason === "Just taken").length, 19);
  });
  test(`${name}: a confirm and a release at once agree on one ending`, async () => {
    for (let i = 0; i < 5; i++) {
      const r = row(), at = Date.now(); await store.hold(r, at);
      await Promise.all([store.confirm(r.requestId, "R-1", at), store.release(r.requestId, at)]);
      assert.equal((await store.get(r.requestId, at)).state, "released"); // either order ends cancelled
    }
  });
  test(`${name}: rows older than the limit are deleted, newer ones stay`, async () => {
    const old = row(), fresh = row(), at = Date.now(); await store.hold(old, at - 25 * 3_600_000); await store.hold(fresh, at - 23 * 3_600_000);
    await store.purge(at - 24 * 3_600_000);
    assert.equal(await store.get(old.requestId, at), null); assert.ok(await store.get(fresh.requestId, at));
  });
  test(`${name}: new rows are counted per caller since a time`, async () => {
    const at = Date.now(), me = uuid(), n = async since => (await store.counts(uuid(), me, since)).caller; await store.hold({ ...row(), caller: me }, at - 2 * 3_600_000); await store.hold({ ...row(), caller: me }, at); await store.release(uuid(), at, me); await store.hold(row(), at);
    assert.equal(await n(at - 3_600_000), 2); assert.equal(await n(0), 3); assert.equal((await store.counts(uuid(), null, 0)).caller, 0);
  });
  test(`${name}: a limit holds for requests that arrive together`, async () => {
    const me = uuid(), at = Date.now(), limit = { caller: 5, sandbox: 20, total: 5000, since: at - 1000 };
    const all = await Promise.all(Array.from({ length: 20 }, () => store.hold({ ...row(), caller: me }, at, limit))); assert.equal(all.filter(r => r?.state === "held").length, 5); assert.equal(all.filter(r => r === null).length, 15);
    const other = uuid(); await Promise.all(Array.from({ length: 20 }, () => store.release(uuid(), at, other, limit))); assert.equal((await store.counts(null, other, 0)).caller, 5);
    const mine = row(); await store.hold(mine, at); assert.equal((await store.release(mine.requestId, at, me, limit)).state, "released"); // over the limit, and still able to undo
  });
  test(`${name}: an ID nobody used is forgotten after an hour`, async () => {
    const old = uuid(), fresh = uuid(), at = Date.now(); await store.release(old, at - 2 * 3_600_000); await store.release(fresh, at); await store.purge(at - 24 * 3_600_000);
    assert.equal(await store.get(old, at), null); assert.ok(await store.get(fresh, at));
  });
  test(`${name}: partners do not see each other's bookings`, async () => {
    const r = row(); await store.hold(r, Date.now()); assert.equal(await sqlStore(sql, `other-${uuid()}`).get(r.requestId, Date.now()), null);
  });
  test(`${name}: no column holds a contact`, async () => {
    const cols = (await sql`select column_name from information_schema.columns where table_name = 'bookings'`).map(c => c.column_name);
    assert.ok(cols.includes("request_id")); assert.deepEqual(cols.filter(c => /name|mail|contact|phone|key/.test(c)), []);
  });
  after(async () => { await sql`delete from bookings where partner = ${partner}`; await sql.close?.(); });
});
const local = await pglite();
suite("Postgres in Node", local);
if (url) suite("Neon", neon(url)); else test("Neon", { skip: "DATABASE_URL is not set" }, () => {});
