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
// The sites the demo asks after the visitor's messages so far.
const asked = async (...said) => [...(await (await ask(said.map(content => ({ role: "user", content })))).text()).matchAll(/"name":"(\w+)"/g)].map(m => m[1].split("_")[0]).join(" ");
const ALL = "riverside larkspur stagecraft", ON = "for 45 people on 30th January 2027";
for (const [said, sites] of [
  [[`Book a venue ${ON}`], "riverside"], [[`I need a room ${ON}.`], "riverside"], [[`Just catering ${ON}`], "larkspur"], [[`Get me a projector and speakers ${ON}`], "stagecraft"],
  [[`Room and food ${ON}`], "riverside larkspur"], [[`Book a room, food and AV ${ON}`], ALL], [[`Plan our club night ${ON}`], ALL], [[`Book everything ${ON}`], ALL], [[`Book a venue and everything else ${ON}`], ALL],
  [[`Room and food ${ON}, no AV`], "riverside larkspur"], [[`Plan our club night ${ON} without food or AV`], "riverside"], [[`Book everything except food ${ON}`], "riverside stagecraft"], [[`A venue ${ON}. We don't need food.`], "riverside"],
  [["Book a venue", "45 people on 30 January 2027"], "riverside"], [[`Book a venue ${ON}`, "Add food too"], "riverside larkspur"], [[`Room, food and AV ${ON}`, "Actually no AV"], "riverside larkspur"], [[`Room, food and AV ${ON}`, "Only the room"], "riverside"], [[`Book a venue ${ON}`, "Now book catering"], "larkspur"],
]) test(`the demo asks only for what was named: ${said.join(" / ")}`, async () => assert.equal(await asked(...said), sites));
test("a plan with one site is booked and reported as one", async () => {
  const user = { role: "user", content: `Book a venue ${ON}` }, tool = content => ({ role: "tool", content }), offer = tool("Main room, $240, up to 80 people; Garden room, $180, up to 60 people; Studio, $120, up to 25 people");
  assert.match((await (await ask([user, offer])).text()), /Date 2027-01-30\. riverside_hall: Garden room, 180\./);
  for (const [outcome, words] of [["booked", /"It is booked\. The reference is on the plan\."/], ["none", /"Nothing is booked\. The site said no or did not answer\."/], ["unknown", /"I don't know yet\. The site stopped answering, and the page keeps checking it\."/]]) assert.match(await (await ask([user, offer, tool(JSON.stringify({ outcome }))])).text(), words);
  assert.match(await (await ask([{ role: "user", content: "Book catering for 500 people on 2027-01-30" }, tool("Hot buffet, $540, up to 80 people")])).text(), /the caterer gave me nothing for 500 people/);
});
