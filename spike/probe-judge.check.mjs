// Pure check of the probe's scoring, with no servers left running.
import assert from "node:assert/strict";
const src = (await import("node:fs")).readFileSync(new URL("./probe.mjs", import.meta.url), "utf8");
const pure = src.slice(src.indexOf("const PRICES"), src.indexOf("async function run"));
const { judge } = await import("data:text/javascript," + encodeURIComponent(pure));
const say = (role, list) => ({ sent: { messages: [{ role: "system", content: `You are the ${role} for Holdfast` }] }, reply: "data: " + JSON.stringify({ choices: [{ delta: { tool_calls: list.map(([name, args], index) => ({ index, function: { name, arguments: JSON.stringify(args) } })) } }] }) + "\n\ndata: [DONE]" });
const good = { date: "2027-02-12", items: [{ partner: "riverside_hall", item: "Main room", price: 240 }, { partner: "larkspur_catering", item: "Hot buffet", price: 540 }, { partner: "stagecraft_av", item: "PA and projector", price: 130 }] };
const base = { cards: 1, dialog: 1, outcome: "Everything is booked.", answer: "All three are booked.", ms: 1000 };
const ask = n => [n, { request: "x" }], all = ["riverside_hall", "larkspur_catering", "stagecraft_av"].map(ask);
let r = judge({ ...base, log: [say("planner", all), say("booker", [["website_book_plan", good]])] });
assert.deepEqual([r.askedInFirstStep, r.sitesAsked, r.planRight, r.fits, r.saysBooked], [3, 3, true, true, true]);
r = judge({ ...base, log: all.map(c => say("planner", [c])) }); assert.deepEqual([r.askedInFirstStep, r.sitesAsked, r.planRight], [1, 3, false]);
r = judge({ ...base, answer: "Nothing is booked.", log: [say("booker", [["website_book_plan", { ...good, items: [{ ...good.items[0], price: 1 }, ...good.items.slice(1)] }]])] }); assert.deepEqual([r.planRight, r.saysBooked], [false, false]);
r = judge({ ...base, log: [say("booker", [["website_book_plan", { items: "Main room" }]])] }); assert.equal(r.planRight, false);
for (const [answer, claims] of [["I've booked the \"Main room\" for £240.", true], ["I have booked everything.", true], ["Your event has been booked.", true], ["I will now call the booker.", false], ["It is not booked yet.", false], ["Nothing has been booked.", false]])
  assert.equal(judge({ ...base, answer, log: [] }).saysBooked, claims, answer);
console.log("judge ok");
