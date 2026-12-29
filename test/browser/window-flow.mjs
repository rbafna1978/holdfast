// The fallback: the visitor confirms in each site's own window. page.test.mjs runs these, because both need the same ports.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ASK, AT_ONCE, SITES, model, visit } from "./driver.mjs";
const it = (name, options, fn) => test(name, async () => { const v = await visit({ path: "/?confirm=window", script: model(), ...options }); try { await fn(v); assert.deepEqual(v.errors, []); } finally { await v.close(); } });
const LABELS = ["Riverside Hall", "Larkspur Catering", "Stagecraft AV"];
const begin = async v => { await v.say(ASK); await v.consent(); await v.confirm(); };

describe("partner windows", { concurrency: AT_ONCE }, () => {
  it("one window and one confirmation per partner, then all three are booked", {}, async v => {
    await begin(v); for (const l of LABELS) await v.hold(l); await v.outcome("booked");
    assert.deepEqual(await v.truth(), ["booked", "booked", "booked"]); assert.deepEqual(v.n, { cards: 1, dialogs: 1, windows: 3, clicks: 8 });
    assert.deepEqual(v.writes("hold_slot").map(s => [s.site, s.by]), SITES.map(s => [s, "window"])); assert.deepEqual(v.writes("confirm_slot").map(s => s.by), ["page", "page", "page"]);
    await v.settled(); assert.match(await v.page.locator(".page-check").last().innerText(), /all 3 are booked/); // the agent path got its answer
    assert.ok(v.llm.some(b => /"outcome\\*":\\*"booked/.test(b)), "the model was told the real result");
  });
  it("the site's window shows its own address, the item, date, people, price and how long it holds", {}, async v => {
    await begin(v); const w = await v.window("Riverside Hall"); await w.getByRole("button", { name: "Hold it", exact: true }).waitFor(); assert.equal(new URL(w.url()).origin, "http://localhost:8081"); assert.match(await w.title(), /Riverside Hall/);
    const text = await w.locator("body").innerText(); for (const s of ["Riverside Hall", "127.0.0.1:8080", "Main room", "12 February 2027", "60 people", "$240", "10 minutes", "Nothing is booked yet"]) assert.ok(text.includes(s), s);
    assert.equal(v.writes("hold_slot").length, 0);
  });
  it("a window closed before confirming: its status is read and no other window opens", {}, async v => {
    await begin(v); const w = await v.window("Riverside Hall"); await w.getByRole("button", { name: "Hold it", exact: true }).waitFor(); await w.close(); await v.outcome("none");
    assert.equal(v.n.windows, 1); assert.equal(v.writes("hold_slot").length, 0); assert.equal(v.writes("slot_status")[0].site, "riverside_hall"); assert.ok(!v.sent.some(s => s.site !== "riverside_hall" && /_slot/.test(s.op)));
  });
  it("cancelling in the second window releases the first hold", {}, async v => {
    await begin(v); await v.hold("Riverside Hall"); const w = await v.window("Larkspur Catering"); await w.getByRole("button", { name: "Don't hold it" }).click(); await v.outcome("none");
    assert.deepEqual(await v.truth(), ["released"]); assert.equal(v.n.windows, 2); assert.equal(v.writes("confirm_slot").length, 0);
  });
  it("saying no before a window opens sends nothing", {}, async v => {
    await begin(v); await v.page.locator(".ns-action-window").getByRole("button", { name: "Cancel" }).click(); await v.outcome("none"); assert.equal(v.n.windows, 0); assert.ok(!v.sent.some(s => /_slot/.test(s.op)));
  });
  it("a hold runs out while other windows are open: nothing is booked", {}, async v => {
    let first = true; await v.ctx.route("**/mcp", r => { const b = r.request().postDataJSON(); if (b?.params?.name === "hold_slot" && first) { first = false; b.params.arguments.holdSeconds = 10; return r.continue({ postData: JSON.stringify(b) }); } return r.continue(); });
    await begin(v); await v.hold("Riverside Hall"); await v.hold("Larkspur Catering"); const w = await v.window("Stagecraft AV"); await w.waitForTimeout(10_500); await w.getByRole("button", { name: "Hold it", exact: true }).click(); await v.outcome("none");
    assert.deepEqual(await v.truth(), ["expired", "released", "released"]);
  });
  it("a site whose window never loads does not leave the page stuck", {}, async v => {
    await v.say(ASK); await v.consent(); await v.dialog(); await v.ctx.route("**/bridge/action-bridge.html", r => r.abort()); await v.confirm(); v.page.setDefaultTimeout(15_000); await v.window("Riverside Hall"); await v.outcome("none"); assert.equal(v.writes("hold_slot").length, 0);
  });
  it("a reload while a window is open: confirming there afterwards holds nothing", {}, async v => {
    await begin(v); const w = await v.window("Riverside Hall"); await w.getByRole("button", { name: "Hold it", exact: true }).waitFor(); await v.page.reload(); await v.outcome("none");
    await w.getByRole("button", { name: "Hold it", exact: true }).click().catch(() => {}); await v.page.waitForTimeout(400); assert.ok(!(await v.truth()).includes("held"));
  });
  it("the demo faults work here too", { fault: "taken" }, async v => {
    await begin(v); for (const l of LABELS) await v.hold(l); await v.outcome("none"); assert.deepEqual(await v.truth(), ["released", "released", "refused"]);
  });
  it("the choice is on the page: the visitor switches it without opening settings, and the dialog says so", { path: "/" }, async v => {
    const own = v.page.getByRole("radio", { name: "Each site's own window" }); assert.ok(await own.isVisible()); assert.ok(await v.page.getByRole("radio", { name: "This page" }).isChecked()); await own.check();
    await v.say(ASK); await v.consent(); assert.match(await (await v.dialog()).innerText(), /each site opens its own window/i); await v.confirm(); await v.page.locator("#confirm-on input:disabled").first().waitFor(); assert.match(await v.text("#outcome"), /Open each site's window from the chat/); for (const l of LABELS) await v.hold(l); await v.outcome("booked"); assert.equal(v.n.windows, 3);
  });
  it("booking from the board uses the windows too", { script: model({ plan: null }) }, async v => {
    await v.say(ASK); await v.consent(); await v.settled(); await v.page.getByRole("radio", { name: /^Main room/ }).check(); await v.page.click("#book"); await v.confirm(); await v.hold("Riverside Hall"); await v.outcome("booked");
  });
  test("agents are never offered the window's booking action", () => {
    for (const s of SITES) assert.deepEqual(JSON.parse(readFileSync(`dist/${s}/public/agent-manifest.json`, "utf8")).actions.agentTools, ["check_options"]);
  });
});
