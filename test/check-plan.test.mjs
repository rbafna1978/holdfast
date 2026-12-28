import test from "node:test";
import assert from "node:assert/strict";
import { parseEvent, checkPlan, mergeEvent } from "../kit/check-plan.js";
const today = "2026-12-28";
const options = {
  hall: [{ item: "Main room", price: 240, capacity: 80, free: true }, { item: "Studio", price: 120, capacity: 25, free: true }],
  food: [{ item: "Hot buffet", price: 540, capacity: 100, free: true }, { item: "Snack trays", price: 300, capacity: 100, free: false }],
};
const event = { date: "2027-02-12", people: 60, budget: 1000 };
const items = [{ partner: "hall", item: "Main room", price: 240 }, { partner: "food", item: "Hot buffet", price: 540 }];
const check = (more = {}) => checkPlan({ event, date: "2027-02-12", items, options, today, ...more });

test("a plan that fits has no problems", () => assert.deepEqual(check(), []));
test("a 25-person room for 60 people is refused", () =>
  assert.deepEqual(check({ items: [{ partner: "hall", item: "Studio", price: 120 }, items[1]] }), ["Studio holds up to 25 people, and you need 60."]));
test("capacity equal to the party is fine, one more is not", () => {
  assert.deepEqual(check({ event: { ...event, people: 80 } }), []); assert.equal(check({ event: { ...event, people: 81 } }).length, 1);
});
test("another date than the visitor's is refused", () => assert.deepEqual(check({ date: "2027-02-13" }), ["The plan is for 2027-02-13, and you asked for 2027-02-12."]));
test("a past date is refused, today is fine", () => {
  assert.deepEqual(check({ event: { ...event, date: "2026-12-27" }, date: "2026-12-27" }), ["2026-12-27 has passed."]);
  assert.deepEqual(check({ event: { ...event, date: today }, date: today }), []);
});
test("a date that does not exist is refused", () => assert.deepEqual(check({ event: { ...event, date: "2027-02-30" }, date: "2027-02-30" }), ["Add a real date to your event."]));
test("over budget is refused, exactly on budget is fine, no budget means no limit", () => {
  assert.deepEqual(check({ event: { ...event, budget: 779 } }), ["The total is $780, and your budget is $779."]);
  assert.deepEqual(check({ event: { ...event, budget: 780 } }), []); assert.deepEqual(check({ event: { ...event, budget: undefined } }), []);
});
test("the budget uses the site's price, so a low made-up price does not get past it", () => {
  const p = check({ event: { ...event, budget: 700 }, items: [{ ...items[0], price: 1 }, items[1]] });
  assert.ok(p.includes("Main room costs $240, not $1.")); assert.ok(p.includes("The total is $780, and your budget is $700."));
});
test("missing date or number of people blocks booking", () => {
  assert.deepEqual(check({ event: { budget: 1000 } }), ["Add a real date to your event.", "Add the number of people to your event."]);
  for (const people of [0, -5, 2.5, NaN, "60"]) assert.deepEqual(check({ event: { ...event, people } }), ["Add the number of people to your event."]);
});
test("a site that was not asked, an unknown option, a taken option and a repeat are refused", () => {
  assert.deepEqual(check({ items: [items[0], { partner: "av", item: "PA", price: 1 }] }), ["av has not been asked yet."]);
  assert.deepEqual(check({ items: [items[0], { partner: "constructor", item: "PA", price: 1 }] }), ["constructor has not been asked yet."]);
  assert.deepEqual(check({ items: [{ partner: "hall", item: "Ballroom", price: 240 }] }), ["hall does not offer \"Ballroom\" on this date."]);
  assert.deepEqual(check({ items: [{ partner: "food", item: "Snack trays", price: 300 }] }), ["Snack trays is not free on this date."]);
  assert.ok(check({ items: [items[0], items[0]] }).includes("hall is in the plan twice."));
});
test("an empty or malformed plan is refused, never thrown", () => {
  for (const bad of [[], undefined, "Main room", [null], [{}], [{ partner: 5 }]]) assert.ok(check({ items: bad }).length > 0, JSON.stringify(bad));
});

const p = text => parseEvent(text, today);
test("reads the event from the visitor's own words", () => {
  assert.deepEqual(p("Book a room, food and AV for 60 people on Friday 12 February 2027."), { date: "2027-02-12", people: 60 });
  assert.deepEqual(p("We're 45 guests on Feb 12, 2027, budget $1,200"), { date: "2027-02-12", people: 45, budget: 1200 });
  assert.deepEqual(p("2027-03-01 party for 30 students under $900"), { date: "2027-03-01", people: 30, budget: 900 });
  assert.deepEqual(p("Need a hall for 60 on March 5th, max 800 dollars"), { date: "2027-03-05", people: 60, budget: 800 });
});
test("a date without a year is the next one", () => { assert.equal(p("60 people on 30 December").date, "2026-12-30"); assert.equal(p("60 people on 12 Feb").date, "2027-02-12"); });
test("what it cannot read stays empty rather than guessed", () => {
  assert.deepEqual(p("Book something nice for us next Friday"), {});
  assert.deepEqual(p("Which rooms cost $240?"), {}); assert.equal(p("60 people on 30 February 2027").date, undefined);
  assert.equal(p("60 people on 02/03/2027").date, undefined); // could be February or March
  assert.equal(p("60 people on 12 Feb or 13 Feb 2027").date, undefined); assert.equal(p("40 people, maybe 60 people").people, undefined);
});
test("hours and prices are not read as people", () => { assert.equal(p("a room for 3 hours on 12 Feb 2027").people, undefined); assert.equal(p("a room for $300").people, undefined); });

test("a second number is never taken for the size of the party", () => {
  for (const t of ["A room for 60 on 12 February 2027. 5 people are vegan.", "30 students and 30 members on 12 Feb 2027", "Tables for 2, 60 people"]) assert.equal(p(t).people, undefined, t);
  assert.equal(p("A room for 60 people on 12 Feb 2027").people, 60);
});
test("a budget is read however it is worded", () => {
  for (const t of ["budget is 500", "budget of 500", "budget: 500", "$500 max", "$500 budget", "less than $500", "within $500", "not more than 500 dollars", "our budget is $500.", "keep it under $500"]) assert.equal(p(t).budget, 500, t);
  assert.equal(p("under $1,250.50").budget, 1250.5);
});
test("a budget it cannot read is flagged, and blocks booking until the visitor settles it", () => {
  for (const t of ["$500 for food and $300 for the room", "budget is tight", "around $2k", "keep it under 500", "max 300 euros", "cost at most \u20ac400"]) assert.equal(p(t).budget, "unclear", t);
  for (const t of ["60 people on 12 Feb 2027", "up to 60 people", "Room for under 60 guests"]) assert.equal(p(t).budget, undefined, t);
  assert.deepEqual(check({ event: { ...event, budget: "unclear" } }), ["Add your budget to your event, or 0 for no limit."]); assert.deepEqual(check({ event: { ...event, budget: 0 } }), []);
});
test("words and ranges that only look like a date are not dates", () => {
  for (const t of ["12-14 February 2027", "12 to 14 February", "12 and 13 Feb 2027", "February 12-14, 2027", "3 separate rooms", "2 decent mics", "we may 20 people", "1 marquee"]) assert.equal(p(t).date, undefined, t);
  assert.equal(p("12 Feb. 2028").date, "2028-02-12"); assert.equal(p("Sept 3, 2027").date, "2027-09-03"); assert.equal(p("the 1st of May 2027").date, "2027-05-01");
});
test("a later message that contradicts the event blanks it instead of changing it", () => {
  assert.deepEqual(mergeEvent({ date: "2027-02-12", people: 60 }, p("5 people are vegetarian")), { event: { date: "2027-02-12" }, clashes: ["You said 60 people before and 5 now. Set the number in your event."] });
  assert.deepEqual(mergeEvent({ people: 60 }, p("60 people, 12 Feb 2027, under $900")), { event: { people: 60, date: "2027-02-12", budget: 900 }, clashes: [] });
  assert.equal(mergeEvent({ date: "2027-02-12" }, p("or 13 February 2027")).event.date, undefined); assert.equal(mergeEvent({ budget: 500 }, p("budget is tight")).event.budget, "unclear");
});
