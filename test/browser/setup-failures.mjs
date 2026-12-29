// What the visitor sees when something is set up wrong. page.test.mjs runs these, because both need the same ports.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { ASK, AT_ONCE, DATE, model, none, visit } from "./driver.mjs";
const it = (name, options, fn) => test(name, async () => { const v = await visit(options); try { await fn(v); assert.deepEqual(v.errors, []); } finally { await v.close(); } });
const AV = "http://localhost:8083", BAD = { headers: { "Access-Control-Allow-Origin": "*" }, body: "{ not json" };
const stub = v => v.page.locator(".stub").last().innerText();
const reload = async v => { await v.page.reload(); await v.page.waitForFunction(() => document.body.dataset.ready === "yes"); };
const neutral = "Page check: nothing is booked in this plan.";

describe("when the setup is wrong", { concurrency: AT_ONCE }, () => {
  it("a partner's server is gone: the page says so and nothing is written", {}, async v => {
    await v.page.route(`${AV}/**`, r => r.abort()); await v.say(ASK); await v.consent(); await v.settled(); assert.match(await stub(v), /No answer\. Ask again in a moment\./); assert.equal(await v.text(".page-check"), neutral); none(v);
  });
  for (const [what, file] of [["manifest", "agent-manifest.json"], ["network file", "stagecraft_av.network.json"]]) {
    it(`a partner's ${what} is broken: the page names the site, and the price list still works`, {}, async v => {
      await v.page.route(`${AV}/${file}`, r => r.fulfill(BAD)); await v.say(ASK); await v.consent(); await v.settled(); none(v); assert.equal(await v.text(".page-check"), neutral);
      assert.match(await stub(v), /This site's agent files could not be read\. You can still choose from its price list\./); assert.match(await stub(v), /PA and projector/); assert.doesNotMatch(await v.text("#stubs li:first-child"), /could not be read/);
    });
  }
  it("a partner outside allowed_peers: not on the card, and nothing is ever sent to it", { script: model() }, async v => {
    await v.page.route("http://127.0.0.1:8080/agent-manifest.json", async r => { const m = await (await r.fetch()).json(); m.allowed_peers = m.allowed_peers.filter(o => o !== AV); await r.fulfill({ json: m }); }); await reload(v); v.sent.length = 0;
    await v.say(ASK); await v.page.locator(".ask-card").waitFor(); assert.doesNotMatch(await v.text(".ask-card"), /Stagecraft AV/); await v.consent(); await v.settled(); // the model still proposes all three
    assert.match(await stub(v), /Holdfast is not set up to contact this site, so nothing is sent to it\./); assert.deepEqual(v.sent.filter(s => s.site === "stagecraft_av"), []); none(v); assert.equal(await v.page.locator("dialog[open]").count(), 0); assert.equal(await v.text(".page-check"), neutral);
    for (const n of [/^Garden room/, /^Snack trays/]) await v.page.getByRole("radio", { name: n }).check(); await v.page.click("#book"); await v.confirm(); await v.outcome("booked"); await v.page.click("#over"); // starting over does not lift the block
    await v.page.fill("#date", "2027-02-13"); await v.page.fill("#people", "60"); assert.equal(await v.text("#ask"), "Ask 2 sites myself"); await v.page.click("#ask"); await v.consent(); await v.page.getByRole("radio", { name: /^Garden room/ }).waitFor(); assert.deepEqual(v.sent.filter(s => s.site === "stagecraft_av"), []);
  });
  it("Holdfast's own network file is broken: the board still books", {}, async v => {
    await v.page.route("http://127.0.0.1:8080/holdfast.network.json", r => r.fulfill(BAD)); await reload(v); assert.match(await v.text("#assistant-status"), /assistant could not load\. You can still ask the sites and book from the plan\./); none(v);
    await v.page.fill("#date", DATE); await v.page.fill("#people", "60"); await v.page.click("#ask"); await v.consent(); for (const name of [/^Garden room/, /^Snack trays/, /^Projector only/]) await v.page.getByRole("radio", { name }).check();
    await v.page.click("#book"); await v.confirm(); await v.outcome("booked"); assert.deepEqual(await v.truth(), ["booked", "booked", "booked"]);
  });
  it("the visitor says no to the card: the page says nothing was sent, and nothing was", {}, async v => {
    await v.say(ASK); await v.consent(false); await v.settled(); assert.match(await v.text(".ask-card"), /You said no\. Nothing was sent\./); assert.deepEqual(v.sent, []); assert.equal(await v.text(".page-check"), neutral);
  });
  it("a real key goes to its provider only, and a refused key is reported", {}, async v => {
    // Served under a public name, as when deployed. On 127.0.0.1 alone the runtime also keeps the key in a cookie.
    const seen = [], checks = []; v.page.on("request", r => checks.push(r.allHeaders().then(h => { if ((JSON.stringify(h) + r.url() + (r.postData() ?? "")).includes("sk-test-123")) seen.push(new URL(r.url()).origin); }).catch(() => {})));
    await v.ctx.route("https://holdfast.example/**", async r => { const u = new URL(r.request().url()), a = await fetch(`http://127.0.0.1:8080${u.pathname}`); await r.fulfill({ status: a.status, headers: { "Content-Type": a.headers.get("Content-Type") ?? "" }, body: Buffer.from(await a.arrayBuffer()) }); });
    await v.page.route("https://provider.test/**", r => r.fulfill({ status: 401, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" }, json: { error: { message: "Invalid API key" } } }));
    await v.page.goto("https://holdfast.example/"); await v.page.waitForFunction(() => document.body.dataset.ready === "yes");
    await v.page.locator(".ns-settings > summary").click(); await v.page.locator(".ns-settings-advanced > summary").click();
    await v.page.fill("#ns-router", "https://provider.test/v1"); await v.page.fill("#ns-model", "m"); await v.page.fill("#ns-key", "sk-test-123"); await v.page.click("#ns-apply");
    await v.page.getByText("A real AI model is answering, using your key.").waitFor();
    await v.say(ASK); await v.settled(); await Promise.all(checks); assert.ok(checks.length > 20); assert.deepEqual([...new Set(seen)], ["https://provider.test"]); none(v); assert.match(await v.text("#ns-msgs"), /401|Invalid API key/);
  });
});
