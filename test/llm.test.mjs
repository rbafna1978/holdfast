import test from "node:test";
import assert from "node:assert/strict";
import { parseEvent } from "../kit/check-plan.js";
import { POST } from "../dist/site/api/llm.js";
const ask = messages => POST(new Request("https://x.test/api/llm", { method: "POST", body: JSON.stringify({ messages }) }));
const quick = async f => { const from = performance.now(); const r = await f(); assert.ok(performance.now() - from < 500, `took ${Math.round(performance.now() - from)} ms`); return r; };

test("long junk is read quickly, by the page and by the no-key demo", async () => {
  for (const junk of ["1,", "1", "$1", "for 1 ", "12 "]) await quick(() => parseEvent(junk.repeat(1500), "2027-01-01"));
  for (const junk of ["1,", '{"item":"', "A b", "x: "]) for (const system of ["", "You are the desk of X", "You are the booker"])
    await quick(() => ask([{ role: "system", content: system }, { role: "user", content: junk.repeat(1500) }, ...(system === "You are the booker" ? [] : [{ role: "tool", content: junk.repeat(1500) }])]));
});
test("a request that is too big is refused before it is read", async () => { assert.equal((await ask([{ role: "user", content: "x".repeat(200_001) }])).status, 400); });
test("when the page itself stopped the booking, the demo repeats the page's reason", async () => {
  const result = JSON.stringify({ ok: false, outcome: "none", reason: "Another Holdfast tab is still working on a plan. Nothing was sent." });
  const said = await (await ask([{ role: "user", content: "Food for 60 people on 2027-02-12" }, ...["a", "b", "c", result].map(content => ({ role: "tool", content }))])).text();
  assert.match(said, /Another Holdfast tab is still working/); assert.doesNotMatch(said, /One site said no/);
});
