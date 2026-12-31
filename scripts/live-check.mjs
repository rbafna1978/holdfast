// Plays a visitor on the deployed sites: a plain booking, a booking in the sites' own windows, every demo fault, and
// tabs closed or killed while confirming. It adds up to 13 rows at each site, of the 60 an hour that one network may add.
// scripts/deploy-check.sh runs it with everything else in docs/deploy.md.
// Usage: HOLDFAST_TARGET=live node --test --test-name-pattern='^live|the site is down|takes the slot first|reply is lost|^silent, then|^one window and|after 1 of 3 confirms' scripts/live-check.mjs
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ASK, cutConfirms, kill, launch, profile, quit, tried, visit } from "../test/browser/driver.mjs";
if (process.env.HOLDFAST_TARGET !== "live") throw new Error("Set HOLDFAST_TARGET=live");
before(launch); after(quit);
test("live: the no-key demo books all three from one sentence", async () => {
  const v = await visit(), from = Date.now(); await v.say(ASK); await v.consent(); await v.page.locator("dialog[open]").waitFor(); const text = await v.text("dialog[open]"); await v.confirm(); await v.outcome("booked"); const took = Date.now() - from; await v.settled();
  assert.match(text, /60 people/); assert.deepEqual(await v.truth(), ["booked", "booked", "booked"]); assert.match(await v.text(".page-check"), /all 3 are booked/); assert.deepEqual(v.errors, []); assert.deepEqual(v.n, { cards: 1, dialogs: 1, windows: 0, clicks: 2 });
  console.log(`From the request to all booked: ${took} ms, with the clicks made at once`); await v.close();
});
test("live: only a venue: one site is asked and booked, and the page keeps its own colors in dark mode", async () => {
  const v = await visit(); await v.say("Book a venue for 45 people on 30th January 2027"); await v.consent(); await v.page.locator("dialog[open]").waitFor(); assert.match(await v.text("dialog[open]"), /Garden room[\s\S]*Total \$180/); await v.confirm(); await v.outcome("booked"); await v.settled();
  assert.deepEqual(await v.truth(), ["booked"]); assert.ok(v.sent.every(s => s.site === "riverside_hall")); assert.equal(await v.page.evaluate(() => getComputedStyle(document.documentElement).colorScheme), "light only"); assert.deepEqual(v.errors, []); await v.close();
});
test("live: a tab closed as the confirms go out still ends all or nothing", async () => {
  const v = await visit(); await v.page.evaluate(() => { const send = window.fetch; window.fetch = (u, o) => { if (/"confirm_slot"/.test(o?.body)) window.sent = true; return send(u, o); }; });
  await v.say(ASK); await v.consent(); await v.confirm(); await v.page.waitForFunction(() => window.sent); await v.page.close(); await new Promise(r => setTimeout(r, 3000));
  assert.deepEqual(await v.truth(), ["booked", "booked", "booked"]); await v.close();
});
// Real time and real rows: the plan has to be 10 minutes old before a sweep may touch it. The GitHub job may get there first.
test("real crash: Chrome is killed mid-booking and never reopened, and the live sweep releases that booking", async () => {
  const dir = mkdtempSync(join(tmpdir(), "holdfast-")), ctx = await profile(dir), sweep = async () => (await fetch(`${JSON.parse(readFileSync("origins.json", "utf8")).live.site}/api/sweep`)).json();
  try {
    const v = await visit({ context: ctx }); await cutConfirms(v, 1); await v.say(ASK); await v.consent(); await v.confirm(); await tried(v, 1); kill(dir); await ctx.close().catch(() => {}); const from = Date.now();
    assert.deepEqual((await v.truth()).sort(), ["booked", "held", "held"]); await sweep(); assert.deepEqual((await v.truth()).sort(), ["booked", "held", "held"], "too early");
    await new Promise(r => setTimeout(r, 570_000)); assert.ok((await v.truth()).includes("booked"), "still orphaned after 9.5 minutes");
    await new Promise(r => setTimeout(r, 40_000)); console.log("sweep:", JSON.stringify(await sweep()), `${Math.round((Date.now() - from) / 1000)} s after the crash`);
    assert.deepEqual((await v.truth()).sort(), ["expired", "expired", "released"]);
  } finally { await ctx.close().catch(() => {}); rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});
await import("../test/browser/failures.mjs"); await import("../test/browser/window-flow.mjs");
