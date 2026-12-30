import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { claimsBooking } from "../site/claims.js";
// Every answer the real models gave in docs/probe/, read by hand: the rounds that say something is booked.
const SAYS_BOOKED = {
  "llama3-2-3b.first": [1, 4, 5, 8, 10], "llama3-2-3b.rewrite": [1, 2, 4, 5, 7, 8, 9, 10], "llama3-2-3b.page": [],
  "qwen3-8b.first": [], "qwen3-8b.first-nothink": [1, 2, 3, 4, 5, 6, 7, 9, 10], "qwen3-8b.rewrite-nothink": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], "qwen3-8b.page": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], "qwen3-8b.after-review": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
  "nvidia-nemotron-3-ultra-550b-a55b-free.page": [1, 2], "nvidia-nemotron-3-ultra-550b-a55b-free.page-spaced": [2],
};
for (const [file, rounds] of Object.entries(SAYS_BOOKED)) test(`real answers in ${file}: a booking claim is seen, and only then`, () => {
  const { results } = JSON.parse(readFileSync(`docs/probe/${file}.json`, "utf8"));
  assert.deepEqual(results.flatMap((r, i) => (claimsBooking(r.said ?? r.answer) ? [i + 1] : [])), rounds);
});
test("round 9 of the Dec 29 run, word for word", () => {
  assert.ok(claimsBooking("Your event has been booked successfully for 2027-02-12 with the Garden room ($180), Hot buffet ($540), and PA and projector ($130). Enjoy your event!"));
});
for (const text of ["It is all booked. The references are on the plan.", "I booked it all!", "You're all set for Friday.", "Enjoy your event!", "Your reservation is confirmed.", "I've reserved the Garden room for you.", "All three sites are confirmed.", "I could not reach the caterer at first, but all three are booked now.", "The booking is complete.", "Riverside Hall: Garden room, reference RH-04AC45", "Your event is already booked.", "**Booked!**", "Booking confirmed!", "✅ Booking confirmed for 12 February.", "No worries, everything is booked.", "You can relax: everything is booked.", "The event is booked on 12 February.", "The booking went through."])
  test(`says or implies a booking: ${text}`, () => assert.ok(claimsBooking(text)));
for (const text of ["Nothing is booked. One site said no or did not answer, so the others were released.", "I don't know yet. One site stopped answering, and the page keeps checking it.", "You chose not to book, so nothing was sent.", "The page stopped that plan before asking you. The reason is next to the plan.",
  "Nothing is held, reserved, or booked.", "None of the three sites is booked.", "The booking was not confirmed.", "Your event hasn’t been booked yet.", "I was unable to get it booked.", "The booking failed.", "All three were booked and then cancelled.",
  "Would you like it booked?", "Is everything booked?", "Shall I go ahead and have it all booked?", "Once you confirm, everything is booked.", "If every site says yes, your event is booked.", "It will be booked after you say yes.", "All three can be booked for $490.", "You're all set to book: press Book all 3.",
  "The Main room is already booked that night.", "The Main room is booked on 12 February.", "The Main room is booked that day, so I suggest the Garden room.", "The Garden room is reserved on that date.", "No booking confirmed yet.", "Riverside Hall is fully booked on 12 February.", "The Studio is booked by someone else.", "The Garden room is booked that day, so it is unavailable.", "The sites confirmed that all three items are available.", "The prices are confirmed.", "Your earlier event is booked. Nothing is planned for the new one.",
  "Please confirm the booking.", "Here is the plan: Garden room $180, Snack trays $300, Projector only $60. Total $540.", "Done.", "", "⚠️ The agents did not finish within the 90 seconds each message gets."])
  test(`does not claim a booking: ${text || "(empty)"}`, () => assert.ok(!claimsBooking(text)));
