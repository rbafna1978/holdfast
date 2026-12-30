// Every fault in the page's demo menu, chosen as a visitor would. page.test.mjs runs these, because both need the same ports.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ASK, AT_ONCE, GOOD, closeMidConfirm, cutConfirms, kill, model, profile, tried, visit } from "./driver.mjs";
const it = (name, options, fn) => test(name, async () => { const v = await visit(options); try { await fn(v); assert.deepEqual(v.errors, []); } finally { await v.close(); } });
const stamps = v => v.page.locator(".stub").evaluateAll(l => l.map(e => e.querySelector(".stamp").textContent));
const book = async v => { await v.say(ASK); await v.consent(); await v.confirm(); };

describe("when a site misbehaves", { concurrency: AT_ONCE }, () => {
  it("someone takes the slot first: the rest is released", { fault: "taken" }, async v => {
    await book(v); await v.outcome("none"); assert.deepEqual(await stamps(v), ["Released", "Released", "Said no"]); assert.match(await v.text("#stubs"), /Just taken/);
    assert.equal(await v.text("#outcome"), "Stagecraft AV said no, so nothing is booked. Every other hold was released."); assert.deepEqual((await v.truth()).sort(), ["refused", "released", "released"]); assert.equal(v.writes("confirm_slot").length, 0);
  });
  it("the site is down: the rest is released", { fault: "down" }, async v => {
    await book(v); await v.outcome("none"); assert.deepEqual(await stamps(v), ["Released", "Released", "Not booked"]);
    assert.equal(await v.text("#outcome"), "Stagecraft AV did not answer, so nothing is booked. The unpaid hold runs out by itself."); assert.ok(!(await v.truth()).some(s => ["held", "booked"].includes(s)), "no site holds anything"); assert.equal(v.writes("confirm_slot").length, 0);
  });
  it("it books, but the reply is lost: read back, never sent twice", { fault: "lost-confirm-reply" }, async v => {
    await book(v); await v.outcome("booked"); assert.deepEqual(await stamps(v), ["Booked", "Booked", "Booked"]); assert.equal(await v.text("#outcome"), "Booked. All 3 sites confirmed.");
    assert.deepEqual(await v.truth(), ["booked", "booked", "booked"]); assert.equal(v.writes("confirm_slot").length, 3); assert.ok(v.writes("slot_status").length >= 1);
  });
  it("silent, then lapsed: shown as unknown, survives a reload, then everything is cancelled by itself", { fault: "silent-then-expired" }, async v => {
    v.page.setDefaultTimeout(45_000); await v.say(ASK); await v.consent(); await v.confirm(); await v.outcome("unknown"); await v.settled();
    assert.deepEqual(await stamps(v), ["Booked", "Booked", "No answer yet"]); assert.match(await v.text("#outcome"), /^We don't know yet\. Stagecraft AV stopped answering/); assert.match(await v.text(".page-check"), /Stagecraft AV has not answered/); assert.ok(await v.page.locator("#again").isVisible()); assert.ok(await v.page.locator("#cancel").isHidden(), "too early to cancel");
    await v.page.reload(); await v.outcome("unknown"); assert.match(await v.text("#plan"), /Main room|Garden room/); assert.equal(v.writes("confirm_slot").length, 3);
    await v.outcome("none"); assert.deepEqual(await stamps(v), ["Released", "Released", "Hold ran out"]); assert.equal(await v.text("#outcome"), "Stagecraft AV did not book in time, so nothing is booked. Every other hold was released."); assert.equal(v.n.clicks, 2, "no click undid it"); assert.deepEqual((await v.truth()).sort(), ["expired", "released", "released"]); assert.equal(v.writes("confirm_slot").length, 3);
  });
  it("silent, then booked: the page ends up right, and Cancel everything appears once the hold time has passed", { fault: "silent-then-booked" }, async v => {
    v.page.setDefaultTimeout(30_000); await v.say(ASK); await v.consent(); await v.confirm(); await v.outcome("unknown"); await v.page.click("#again"); await v.outcome("unknown");
    await v.page.locator("#cancel").waitFor(); await v.page.waitForTimeout(5500); await v.page.click("#again").catch(() => {}); await v.outcome("booked"); assert.deepEqual(await v.truth(), ["booked", "booked", "booked"]);
  });
  it("a claim while a site is silent is not called wrong until the page knows", { fault: "silent-then-expired", script: model({ answer: "All three are booked." }) }, async v => {
    v.page.setDefaultTimeout(45_000); await v.say(ASK); await v.consent(); await v.confirm(); await v.outcome("unknown"); await v.settled(); assert.match(await v.text(".page-check"), /^Page check: not known yet/); assert.equal(await v.page.locator(".page-check.wrong").count(), 0);
    await v.outcome("none"); assert.equal(await v.text(".page-check"), "Page check: the agent said this is booked, but nothing is booked in this plan."); assert.equal(await v.page.locator(".page-check.wrong").count(), 1);
  });
  it("the tab with the plan is closed: the waiting tab takes over and finishes it", { fault: "silent-then-booked" }, async v => {
    v.page.setDefaultTimeout(40_000); await v.say(ASK); await v.consent(); await v.confirm(); await v.outcome("unknown"); const w = await visit({ context: v.ctx }); w.page.setDefaultTimeout(40_000);
    await w.page.getByText(/open in another tab/).waitFor(); await v.page.close(); await w.outcome("booked"); assert.ok(w.writes("slot_status").length); assert.equal(w.writes("confirm_slot").length, 0); assert.deepEqual(await v.truth(), ["booked", "booked", "booked"]);
  });
  for (const sent of [1, 2]) it(`the tab closes after ${sent} of 3 confirms were sent: reopening the page undoes them all`, { script: model() }, async v => {
    await cutConfirms(v, sent); await v.say(ASK); await v.consent(); await v.confirm(); await closeMidConfirm(v, sent);
    const w = await visit({ context: v.ctx }); await w.outcome("none"); assert.equal(w.n.clicks, 0); assert.equal(w.writes("confirm_slot").length, 0); assert.deepEqual(await v.truth(), ["released", "released", "released"]);
  });
  it("the tab closes after all 3 confirms were sent: reopening the page shows the booking", { script: model() }, async v => {
    await cutConfirms(v, 3); await v.say(ASK); await v.consent(); await v.confirm(); await closeMidConfirm(v, 3);
    const w = await visit({ context: v.ctx }); await w.outcome("booked"); assert.equal(w.writes("confirm_slot").length, 0); assert.deepEqual(await v.truth(), ["booked", "booked", "booked"]);
  });
  it("Chrome is killed after 1 of 3 confirms: reopening still undoes it", {}, async () => {
    const dir = mkdtempSync(join(tmpdir(), "holdfast-")); let ctx = await profile(dir);
    try {
      const v = await visit({ context: ctx }); await cutConfirms(v, 1); await v.say(ASK); await v.consent(); await v.confirm(); await tried(v, 1);
      kill(dir); await ctx.close().catch(() => {}); assert.equal((await v.truth()).filter(s => s === "booked").length, 1);
      ctx = await profile(dir); const w = await visit({ context: ctx });
      await w.outcome("none"); assert.equal(w.n.clicks, 0); assert.deepEqual(await v.truth(), ["released", "released", "released"]);
    } finally { await ctx.close().catch(() => {}); rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
  });
  it("two tabs: the second shows the first one's booking instead of replacing its record", { script: model() }, async v => {
    const w = await visit({ context: v.ctx, script: model({ plan: { ...GOOD, date: "2027-02-13" } }) });
    await v.say(ASK); await v.consent(); await v.confirm(); await v.outcome("booked"); await w.say(ASK.replace("Friday 12", "Saturday 13")); await w.consent(); await w.confirm(); await w.outcome("booked");
    assert.equal(w.writes("hold_slot").length, 0); assert.match(await w.text("#problems"), /Another tab already booked a plan/); assert.equal(await w.page.inputValue("#date"), "2027-02-12"); assert.deepEqual(await v.truth(), ["booked", "booked", "booked"]);
  });
  // No request interception here: with it, the browser never does the real preflight that a closing tab cuts short.
  it("the tab closes just after the confirms go out, on a slow network: every site still gets its confirm", { userAgent: "slow-preflight" }, async v => {
    await v.page.evaluate(() => { const send = window.fetch; window.fetch = (u, o) => { if (/"confirm_slot"/.test(o?.body)) window.sent = true; return send(u, o); }; });
    await v.say(ASK); await v.consent(); await v.confirm(); await v.page.waitForFunction(() => window.sent); await v.page.waitForTimeout(50); await v.page.close(); await new Promise(r => setTimeout(r, 1500));
    assert.deepEqual(await v.truth(), ["booked", "booked", "booked"]);
  });
  // The known limit: with the page closed nothing runs, so a site that confirmed stays booked until the page is opened again.
  it("the tab closes after 1 confirm and the other holds run out: that 1 stays booked until the page is reopened", { script: model() }, async v => {
    await cutConfirms(v, 1, 10); await v.say(ASK); await v.consent(); await v.confirm(); await closeMidConfirm(v, 1);
    await new Promise(r => setTimeout(r, 11_000)); assert.deepEqual((await v.truth()).sort(), ["booked", "expired", "expired"]);
    const w = await visit({ context: v.ctx }); await w.outcome("none"); assert.equal(w.n.clicks, 0); assert.deepEqual((await v.truth()).sort(), ["expired", "expired", "released"]);
  });
});
